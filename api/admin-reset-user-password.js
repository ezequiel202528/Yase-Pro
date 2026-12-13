const { randomUUID } = require("node:crypto");
const { getServiceKeyHeaders, insertAdminActivity } = require("../lib/admin-activity");

function sendError(res, status, message) {
    return res.status(status).json({ error: message });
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
        throw new Error(data?.message || `Falha ao consultar ${table}.`);
    }
    return data;
}

async function removeAuthUser(url, serviceKey, userId) {
    const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
        method: "DELETE",
        headers: getServiceKeyHeaders(serviceKey),
    });
    if (!response.ok) console.error("Falha ao remover usuário Auth após erro na redefinição.");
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
    if (origin && new URL(origin).host !== req.headers.host) {
        return sendError(res, 403, "Origem não autorizada.");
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
    if (newPassword.length < 12 || newPassword.length > 128) {
        return sendError(res, 400, "A nova senha deve ter entre 12 e 128 caracteres.");
    }

    try {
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
                console.error("Falha ao redefinir senha de usuário pelo proprietário:", {
                    status: updateResponse.status,
                    code: errorCode,
                    message: errorMessage,
                });
                if (updateResponse.status === 404) {
                    console.warn("auth_user_id não existe neste projeto; será criada uma nova conta Auth.");
                    createAuthUser = true;
                } else if (updateResponse.status === 401 || /invalid jwt|invalid api key/i.test(errorMessage)) {
                    return sendError(
                        res,
                        502,
                        "Supabase Auth recusou a chave administrativa. Verifique SUPABASE_SERVICE_ROLE_KEY nas variáveis da Vercel.",
                    );
                } else {
                    return sendError(
                        res,
                        502,
                        `Supabase Auth recusou a redefinição (HTTP ${updateResponse.status}${errorCode ? `, ${errorCode}` : ""}).`,
                    );
                }
            }
        }

        if (createAuthUser) {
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
                console.error("Falha ao criar conta Auth para usuário legado:", createdUser);
                return sendError(res, 502, "Não foi possível criar a conta de autenticação.");
            }
            authUserId = createdUser.id;
            const previousAuthUserFilter = profile.auth_user_id
                ? `auth_user_id=eq.${encodeURIComponent(profile.auth_user_id)}`
                : "auth_user_id=is.null";

            const linkResponse = await fetch(
                `${SUPABASE_URL}/rest/v1/usu_arios?id=eq.${encodeURIComponent(userId)}&empresa_id=eq.${encodeURIComponent(profile.empresa_id)}&${previousAuthUserFilter}`,
                {
                    method: "PATCH",
                    headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                        "Content-Type": "application/json",
                        Prefer: "return=representation",
                        "x-admin-actor-id": authenticatedUser.id,
                        "x-admin-actor-name": "Proprietário",
                    }),
                    body: JSON.stringify({
                        auth_user_id: authUserId,
                        senha: `AUTH_ONLY:${randomUUID()}`,
                    }),
                },
            );
            const linkedProfiles = await readJson(linkResponse);
            if (!linkResponse.ok || !Array.isArray(linkedProfiles) || linkedProfiles.length !== 1) {
                await removeAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, authUserId);
                console.error("Falha ao vincular conta Auth redefinida ao perfil:", linkedProfiles);
                return sendError(res, 409, "Não foi possível vincular a conta. Atualize os dados e tente novamente.");
            }
        }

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
        console.error("Erro na redefinição administrativa de senha:", error);
        return sendError(res, 502, "Não foi possível concluir a redefinição de senha.");
    }
};
