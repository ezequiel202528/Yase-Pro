const { randomUUID } = require("node:crypto");
const { getServiceKeyHeaders, insertAdminActivity } = require("../lib/admin-activity");
const {
    sendError,
    readJson,
    parseJsonBody,
    isValidOrigin,
    sha256Hex,
    getClientIp,
    checkRateLimit,
} = require("../lib/password-reset");

const TOKEN_HEX_PATTERN = /^[0-9a-f]{64}$/i;

async function fetchSingleRow(url, serviceKey, table, filters) {
    const query = new URLSearchParams({ ...filters, limit: "2" });
    const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
        headers: getServiceKeyHeaders(serviceKey),
    });
    const data = await readJson(response);
    if (!response.ok || !Array.isArray(data)) {
        throw new Error(data?.message || `Falha ao consultar ${table}.`);
    }
    return data.length === 1 ? data[0] : null;
}

async function deleteAuthUser(url, serviceKey, userId) {
    await fetch(`${url}/auth/v1/admin/users/${userId}`, {
        method: "DELETE",
        headers: getServiceKeyHeaders(serviceKey),
    }).catch((error) => {
        console.error("Falha ao remover usuário Auth após erro na vinculação:", error);
    });
}

function validateTokenRow(tokenRow) {
    if (!tokenRow) {
        return { valid: false, status: 400, error: "Link de recuperação inválido." };
    }
    if (tokenRow.used_at) {
        return { valid: false, status: 410, error: "Este link de recuperação já foi utilizado. Solicite um novo." };
    }
    const expiresAtMs = new Date(tokenRow.expires_at).getTime();
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
        return { valid: false, status: 410, error: "Este link de recuperação expirou. Solicite um novo." };
    }
    return { valid: true };
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET" && req.method !== "POST") {
        res.setHeader("Allow", "GET, POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        console.error("Configuração incompleta para redefinição de senha.");
        return sendError(res, 500, "A redefinição de senha ainda não está configurada no servidor.");
    }

    if (req.method === "GET") {
        const rawToken = String(req.query?.token || "").trim();
        if (!TOKEN_HEX_PATTERN.test(rawToken)) {
            return sendError(res, 400, "Link de recuperação inválido.");
        }
        try {
            const tokenRow = await fetchSingleRow(
                SUPABASE_URL,
                SUPABASE_SERVICE_ROLE_KEY,
                "password_reset_tokens",
                {
                    select: "id,expires_at,used_at",
                    token_hash: `eq.${sha256Hex(rawToken)}`,
                },
            );
            const validation = validateTokenRow(tokenRow);
            if (!validation.valid) {
                return sendError(res, validation.status, validation.error);
            }
            return res.status(200).json({ valid: true });
        } catch (error) {
            console.error("Erro ao validar token de recuperação:", error);
            return sendError(res, 502, "Não foi possível validar o link de recuperação.");
        }
    }

    if (!isValidOrigin(req)) {
        return sendError(res, 403, "Origem não autorizada.");
    }

    const input = parseJsonBody(req.body);
    if (!input) return sendError(res, 400, "Dados inválidos.");

    const rawToken = String(input.token || "").trim();
    const novaSenha = String(input.novaSenha || "");

    if (!TOKEN_HEX_PATTERN.test(rawToken)) {
        return sendError(res, 400, "Link de recuperação inválido.");
    }
    if (novaSenha.length < 8 || novaSenha.length > 128) {
        return sendError(res, 400, "A nova senha deve ter entre 8 e 128 caracteres.");
    }

    const tokenHash = sha256Hex(rawToken);

    try {
        const allowed = await checkRateLimit(
            SUPABASE_URL,
            SUPABASE_SERVICE_ROLE_KEY,
            `reset-password:${getClientIp(req)}:${tokenHash.slice(0, 16)}`,
        );
        if (!allowed) {
            return sendError(res, 429, "Muitas tentativas. Aguarde alguns minutos e tente novamente.");
        }

        const tokenRow = await fetchSingleRow(
            SUPABASE_URL,
            SUPABASE_SERVICE_ROLE_KEY,
            "password_reset_tokens",
            {
                select: "id,user_id,empresa_id,expires_at,used_at",
                token_hash: `eq.${tokenHash}`,
            },
        );
        const validation = validateTokenRow(tokenRow);
        if (!validation.valid) {
            return sendError(res, validation.status, validation.error);
        }

        const profile = await fetchSingleRow(
            SUPABASE_URL,
            SUPABASE_SERVICE_ROLE_KEY,
            "usu_arios",
            {
                select: "id,empresa_id,nome_completo,nivel_permissao,status,auth_user_id",
                id: `eq.${tokenRow.user_id}`,
                empresa_id: `eq.${tokenRow.empresa_id}`,
            },
        );
        if (!profile) {
            return sendError(res, 404, "Usuário não encontrado.");
        }
        if (String(profile.status || "").toLowerCase() === "bloqueado") {
            return sendError(res, 403, "O acesso deste usuário está bloqueado.");
        }

        let authUserId = profile.auth_user_id;
        if (authUserId) {
            const updateAuthResponse = await fetch(
                `${SUPABASE_URL}/auth/v1/admin/users/${authUserId}`,
                {
                    method: "PUT",
                    headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                        "Content-Type": "application/json",
                        "x-admin-actor-id": authUserId,
                        "x-admin-actor-name": profile.nome_completo || "Usuário",
                    }),
                    body: JSON.stringify({ password: novaSenha }),
                },
            );
            const updateAuthResult = await readJson(updateAuthResponse);
            if (!updateAuthResponse.ok) {
                console.error("Falha ao atualizar senha no Supabase Auth:", updateAuthResult);
                return sendError(res, 502, "Não foi possível atualizar a senha.");
            }
        } else {
            const createAuthResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
                method: "POST",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                }),
                body: JSON.stringify({
                    email: `u-${randomUUID()}@auth.yase-pro.invalid`,
                    password: novaSenha,
                    email_confirm: true,
                    app_metadata: {
                        empresa_id: profile.empresa_id,
                        nivel_permissao: profile.nivel_permissao || "Operador",
                    },
                }),
            });
            const createdAuthUser = await readJson(createAuthResponse);
            if (!createAuthResponse.ok || !createdAuthUser?.id) {
                console.error("Falha ao criar conta Auth na recuperação:", createdAuthUser);
                return sendError(res, 502, "Não foi possível atualizar a senha.");
            }
            authUserId = createdAuthUser.id;

            const linkResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/link_auth_user_profile`, {
                method: "POST",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                    "x-admin-actor-id": authUserId,
                    "x-admin-actor-name": profile.nome_completo || "Usuário",
                }),
                body: JSON.stringify({
                    p_profile_id: profile.id,
                    p_company_id: profile.empresa_id,
                    p_previous_auth_user_id: null,
                    p_auth_user_id: authUserId,
                }),
            });
            const linkedProfiles = await readJson(linkResponse);
            if (!linkResponse.ok || !Array.isArray(linkedProfiles) || linkedProfiles.length !== 1) {
                await deleteAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, authUserId);
                console.error("Falha ao vincular conta na recuperação:", linkedProfiles);
                return sendError(res, 409, "Não foi possível concluir a atualização da senha. Tente novamente.");
            }
        }

        // Consome o token atomicamente e invalida quaisquer outros pendentes
        const consumeResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/consume_password_reset_token`, {
            method: "POST",
            headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                "Content-Type": "application/json",
            }),
            body: JSON.stringify({ p_token_hash: tokenHash }),
        });
        const consumedRows = await readJson(consumeResponse);
        if (!consumeResponse.ok || !Array.isArray(consumedRows) || consumedRows.length !== 1) {
            return sendError(res, 410, "Este link de recuperação já foi utilizado ou expirou.");
        }

        // Garante que a coluna legada não mantenha senha em texto plano
        await fetch(
            `${SUPABASE_URL}/rest/v1/usu_arios?id=eq.${encodeURIComponent(profile.id)}&empresa_id=eq.${encodeURIComponent(profile.empresa_id)}`,
            {
                method: "PATCH",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                }),
                body: JSON.stringify({ senha: "AUTH_ONLY" }),
            },
        ).catch(() => {});

        try {
            await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
                company_id: profile.empresa_id,
                actor_auth_user_id: authUserId || null,
                actor_name: profile.nome_completo || "Usuário",
                source: "access",
                action: "PASSWORD_RESET_COMPLETED",
                entity_table: "usu_arios",
                record_id: profile.id,
                page: "/login.html",
            });
        } catch (auditError) {
            console.error("Falha ao registrar auditoria de redefinição de senha:", auditError);
        }

        return res.status(200).json({
            message: "Senha redefinida com sucesso! Você já pode entrar com a nova senha.",
        });
    } catch (error) {
        console.error("Erro em auth-reset-password:", error);
        return sendError(res, 502, "Não foi possível redefinir a senha. Tente novamente.");
    }
};
