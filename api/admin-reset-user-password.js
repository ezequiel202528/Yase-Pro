const { randomUUID } = require("node:crypto");
const { getServiceKeyHeaders, insertAdminActivity } = require("../lib/admin-activity");

function sendError(res, status, message) {
    return res.status(status).json({ error: message });
}

function formatSupabaseFailure(stage, response, payload) {
    const lines = [`Etapa: ${stage}`, `HTTP: ${response.status}`];
    const requestId = response.headers?.get?.("sb-request-id")
        || response.headers?.get?.("x-request-id")
        || response.headers?.get?.("cf-ray");
    if (requestId) lines.push(`request_id: ${requestId}`);
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
        const fields = [
            ["code", payload.code || payload.error_code],
            ["message", payload.message || payload.msg || payload.error_description],
            ["details", payload.details],
            ["hint", payload.hint],
        ];
        fields.forEach(([label, value]) => {
            if (typeof value !== "string" || !value.trim()) return;
            lines.push(`${label}: ${value.replace(/\s+/g, " ").trim().slice(0, 300)}`);
        });
    } else if (typeof payload === "string" && payload.trim()) {
        lines.push(`response: ${payload.replace(/\s+/g, " ").trim().slice(0, 300)}`);
    }
    if (response.status >= 500) {
        lines.push("O Supabase ocultou o erro interno; consulte Logs > Postgres no projeto.");
    }
    return lines.join("\n");
}

async function readJson(response) {
    const text = await response.text();
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return { message: text };
    }
}

async function fetchRows(url, serviceKey, table, filters) {
    const query = new URLSearchParams(filters);
    const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
        headers: getServiceKeyHeaders(serviceKey),
    });
    const data = await readJson(response);
    if (!response.ok || !Array.isArray(data)) {
        throw new Error(formatSupabaseFailure(`Consultar ${table}`, response, data));
    }
    return data;
}

async function removeAuthUser(url, serviceKey, userId) {
    try {
        const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
            method: "DELETE",
            headers: getServiceKeyHeaders(serviceKey),
        });
        if (!response.ok) {
            const error = await readJson(response);
            const diagnostic = formatSupabaseFailure("Remover conta Auth criada", response, error);
            console.error("Falha ao remover usuário Auth após erro na redefinição:", diagnostic);
            return { ok: false, diagnostic };
        }
        return { ok: true, diagnostic: "" };
    } catch (error) {
        const diagnostic = error instanceof Error ? error.message : String(error);
        console.error("Falha de rede ao remover usuário Auth após erro na redefinição:", diagnostic);
        return { ok: false, diagnostic };
    }
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
        OWNER_AUTH_USER_ID,
    } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_AUTH_USER_ID) {
        console.error("Configuração incompleta para redefinição administrativa de senha.");
        return sendError(res, 500, "A redefinição administrativa ainda não está configurada.");
    }

    const origin = req.headers.origin;
    if (origin) {
        try {
            if (new URL(origin).host !== req.headers.host) {
                return sendError(res, 403, "Origem não autorizada.");
            }
        } catch {
            return sendError(res, 403, "Origem não autorizada.");
        }
    }

    const accessToken = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return sendError(res, 401, "Faça login como proprietário.");

    let input = req.body;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch {
            return sendError(res, 400, "Dados inválidos.");
        }
    }

    const userId = String(input?.userId || "");
    const newPassword = String(input?.newPassword || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
        return sendError(res, 400, "Usuário inválido.");
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
        return sendError(res, 400, "A nova senha deve ter entre 6 e 128 caracteres.");
    }

    let currentStep = "validar a sessão do proprietário";
    try {
        currentStep = "validar a sessão do proprietário";
        const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
        const authenticatedUser = await readJson(authResponse);
        if (!authResponse.ok || authenticatedUser?.id !== OWNER_AUTH_USER_ID) {
            return sendError(res, 403, "Esta conta não pode redefinir senhas dos clientes.");
        }

        currentStep = "consultar o perfil do usuário";
        const profiles = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
            select: "id,empresa_id,auth_user_id,nome_completo,nivel_permissao,codigo_id",
            id: `eq.${userId}`,
            limit: "2",
        });
        if (profiles.length !== 1 || !profiles[0].empresa_id) {
            return sendError(res, 404, "Usuário não encontrado.");
        }

        const profile = profiles[0];
        let authUserId = profile.auth_user_id;
        let createAuthUser = !authUserId;
        if (authUserId) {
            currentStep = "atualizar a senha no Supabase Auth";
            const updateResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${authUserId}`, {
                method: "PUT",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                }),
                body: JSON.stringify({ password: newPassword }),
            });
            if (!updateResponse.ok) {
                const error = await readJson(updateResponse);
                const errorCode = String(error?.code || error?.error_code || "");
                const errorMessage = String(error?.message || error?.msg || "");
                const diagnostic = formatSupabaseFailure("Atualizar senha no Supabase Auth", updateResponse, error);
                console.error("Falha ao redefinir senha de usuário pelo proprietário:", {
                    diagnostic,
                });
                if (updateResponse.status === 404) {
                    console.warn("auth_user_id não existe neste projeto; será criada uma nova conta Auth.");
                    createAuthUser = true;
                } else if (updateResponse.status === 401 || /invalid jwt|invalid api key/i.test(errorMessage)) {
                    return sendError(
                        res,
                        502,
                        `Supabase Auth recusou a chave administrativa. Verifique SUPABASE_SERVICE_ROLE_KEY nas variáveis da Vercel.\n${diagnostic}`,
                    );
                } else {
                    return sendError(
                        res,
                        502,
                        `Supabase Auth recusou a redefinição${errorCode ? ` (${errorCode})` : ""}.\n${diagnostic}`,
                    );
                }
            }
        }

        if (createAuthUser) {
            currentStep = "criar a conta no Supabase Auth";
            const createResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
                method: "POST",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                }),
                body: JSON.stringify({
                    email: `u-${randomUUID()}@auth.yase-pro.invalid`,
                    password: newPassword,
                    email_confirm: true,
                    app_metadata: {
                        empresa_id: profile.empresa_id,
                        nivel_permissao: profile.nivel_permissao || "Operador",
                    },
                }),
            });
            const createdUser = await readJson(createResponse);
            if (!createResponse.ok || !createdUser?.id) {
                const diagnostic = formatSupabaseFailure("Criar conta no Supabase Auth", createResponse, createdUser);
                console.error("Falha ao criar conta Auth para usuário legado:", diagnostic);
                return sendError(res, 502, `Não foi possível criar a conta de autenticação.\n${diagnostic}`);
            }
            authUserId = createdUser.id;
            currentStep = "vincular a conta Auth ao perfil";
            const linkResponse = await fetch(
                `${SUPABASE_URL}/rest/v1/rpc/link_auth_user_profile`,
                {
                    method: "POST",
                    headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                        "Content-Type": "application/json",
                        "x-admin-actor-id": authenticatedUser.id,
                        "x-admin-actor-name": "Proprietário",
                    }),
                    body: JSON.stringify({
                        p_profile_id: userId,
                        p_company_id: profile.empresa_id,
                        p_previous_auth_user_id: profile.auth_user_id,
                        p_auth_user_id: authUserId,
                    }),
                },
            );
            const linkedProfiles = await readJson(linkResponse);
            if (!linkResponse.ok || !Array.isArray(linkedProfiles) || linkedProfiles.length !== 1) {
                const cleanup = await removeAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, authUserId);
                const rowCount = Array.isArray(linkedProfiles) ? linkedProfiles.length : "resposta inválida";
                const diagnostic = [
                    formatSupabaseFailure("Executar link_auth_user_profile", linkResponse, linkedProfiles),
                    `Linhas vinculadas: ${rowCount} (esperado: 1)`,
                    `Filtro esperado: perfil e empresa selecionados, auth_user_id ${profile.auth_user_id ? "igual ao vínculo anterior" : "nulo"}.`,
                    `Limpeza da conta Auth criada: ${cleanup.ok ? "concluída" : `falhou (${cleanup.diagnostic})`}`,
                ].join("\n");
                console.error("Falha ao vincular conta Auth redefinida ao perfil:", diagnostic);
                const status = !linkResponse.ok && linkResponse.status !== 409 ? 502 : 409;
                return sendError(res, status, `Não foi possível vincular a conta ao perfil.\n${diagnostic}`);
            }
        }

        currentStep = "registrar a auditoria da redefinição";
        await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
            company_id: profile.empresa_id,
            actor_auth_user_id: authenticatedUser.id,
            actor_name: "Proprietário",
            source: "data",
            action: "PASSWORD_RESET",
            entity_table: "usu_arios",
            record_id: profile.id,
        });
        return res.status(200).json({ message: "Senha redefinida. A senha anterior não pode ser consultada." });
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.error(`Erro na redefinição administrativa ao ${currentStep}:`, detail);
        if (currentStep === "registrar a auditoria da redefinição") {
            if (error?.table === "admin_activity"
                && ["42P01", "PGRST205"].includes(error.code)) {
                return sendError(
                    res,
                    503,
                    "A senha foi redefinida, mas o histórico não foi gravado porque a tabela de auditoria não foi encontrada. Aplique supabase/migrations/20261207190000_admin_activity_audit.sql no SQL Editor do Supabase. Não é necessário redefinir a senha novamente; confirme o acesso usando a nova senha.",
                );
            }
            return sendError(
                res,
                503,
                `A senha foi redefinida, mas não foi possível registrar a auditoria. Confirme o acesso usando a nova senha e corrija a auditoria antes de tentar outra redefinição.\n${detail}`,
            );
        }
        return sendError(res, 502, `Falha ao ${currentStep}.\n${detail}`);
    }
};