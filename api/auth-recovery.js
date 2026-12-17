const { randomBytes, randomUUID } = require("node:crypto");
const { getServiceKeyHeaders, insertAdminActivity } = require("../lib/admin-activity");
const {
    sendError,
    readJson,
    parseJsonBody,
    isValidOrigin,
    normalizeEmail,
    isValidEmail,
    sha256Hex,
    getClientIp,
    checkRateLimit,
    escapeHtml,
} = require("../lib/password-reset");

const RESET_TOKEN_TTL_MINUTES = 30;
const TOKEN_HEX_PATTERN = /^[0-9a-f]{64}$/i;
const GENERIC_SUCCESS_MESSAGE =
    "Se o e-mail estiver cadastrado e ativo, enviaremos um link de recuperação em instantes.";

function resolveBaseUrl(req) {
    const configured = String(process.env.APP_BASE_URL || "").trim().replace(/\/+$/, "");
    if (configured) return configured;

    const host = String(req.headers.host || "").trim();
    if (!host) throw new Error("Host da aplicação não identificado.");
    const protoHeader = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
    const protocol = protoHeader || (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${protocol}://${host}`;
}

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

async function sendRecoveryEmail({ apiKey, fromEmail, toEmail, userName, companyName, resetUrl }) {
    const safeName = escapeHtml(userName || "Colaborador");
    const safeCompany = escapeHtml(companyName || "YaSe PRO");
    const safeUrl = escapeHtml(resetUrl);

    const html = `
        <div style="font-family: Arial, Helvetica, sans-serif; background-color: #020617; color: #f8fafc; padding: 32px 16px;">
            <div style="max-width: 520px; margin: 0 auto; background-color: #0b1120; border: 1px solid #1e293b; border-radius: 16px; padding: 28px;">
                <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: #fbbf24;">YaSe PRO</p>
                <h1 style="margin: 0 0 16px; font-size: 20px; color: #ffffff;">Recuperação de Senha</h1>
                <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                    Olá, <strong>${safeName}</strong>. Recebemos uma solicitação para redefinir a senha da sua conta na unidade <strong>${safeCompany}</strong>.
                </p>
                <p style="margin: 0 0 24px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                    Clique no botão abaixo para cadastrar uma nova senha. Este link é de uso único e expira em <strong>${RESET_TOKEN_TTL_MINUTES} minutos</strong>.
                </p>
                <p style="margin: 0 0 24px; text-align: center;">
                    <a href="${safeUrl}" style="display: inline-block; background-color: #fbbf24; color: #020617; font-weight: 800; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; text-decoration: none; padding: 14px 24px; border-radius: 10px;">
                        Redefinir minha senha
                    </a>
                </p>
                <p style="margin: 0 0 8px; font-size: 12px; color: #94a3b8;">
                    Se o botão não funcionar, copie e cole este link no navegador:
                </p>
                <p style="margin: 0 0 20px; font-size: 11px; word-break: break-all; color: #38bdf8;">${safeUrl}</p>
                <p style="margin: 0; font-size: 12px; color: #64748b; border-top: 1px solid #1e293b; padding-top: 16px;">
                    Se você não solicitou esta alteração, ignore este e-mail. Sua senha atual permanecerá inalterada.
                </p>
            </div>
        </div>
    `;

    const text = [
        "YaSe PRO - Recuperação de Senha",
        "",
        `Olá, ${userName || "Colaborador"}.`,
        `Recebemos uma solicitação para redefinir sua senha na unidade ${companyName || "YaSe PRO"}.`,
        `Acesse o link abaixo (válido por ${RESET_TOKEN_TTL_MINUTES} minutos, uso único):`,
        resetUrl,
        "",
        "Se você não solicitou esta alteração, ignore este e-mail.",
    ].join("\n");

    const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            from: fromEmail,
            to: [toEmail],
            subject: "YaSe PRO - Recuperação de senha",
            html,
            text,
        }),
    });

    const payload = await readJson(response);
    if (!response.ok) {
        const reason = payload?.message || payload?.name || `HTTP ${response.status}`;
        throw new Error(`Falha ao enviar e-mail via Resend: ${reason}`);
    }
    return payload;
}

async function handleForgot(req, res, input) {
    const {
        SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY,
        RESEND_API_KEY,
        RESEND_FROM_EMAIL,
    } = process.env;

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !RESEND_API_KEY || !RESEND_FROM_EMAIL) {
        console.error("Configuração incompleta para recuperação de senha por e-mail.");
        return sendError(res, 500, "A recuperação de senha por e-mail ainda não está configurada no servidor.");
    }

    const email = normalizeEmail(input.email);
    if (!isValidEmail(email)) {
        return sendError(res, 400, "Informe um endereço de e-mail válido.");
    }

    const allowed = await checkRateLimit(
        SUPABASE_URL,
        SUPABASE_SERVICE_ROLE_KEY,
        `forgot-password:${getClientIp(req)}:${email}`,
    );
    if (!allowed) {
        return sendError(res, 429, "Muitas solicitações. Aguarde alguns minutos e tente novamente.");
    }

    const lookupResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/find_user_for_password_reset`, {
        method: "POST",
        headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
            "Content-Type": "application/json",
        }),
        body: JSON.stringify({ p_email: email }),
    });
    const users = await readJson(lookupResponse);
    if (!lookupResponse.ok || !Array.isArray(users)) {
        console.error("Falha ao consultar usuário para recuperação de senha:", users);
        return sendError(res, 503, "Não foi possível processar a solicitação agora.");
    }

    if (users.length !== 1 || String(users[0].status || "").toLowerCase() === "bloqueado") {
        return res.status(200).json({ message: GENERIC_SUCCESS_MESSAGE });
    }

    const user = users[0];

    await fetch(
        `${SUPABASE_URL}/rest/v1/password_reset_tokens?user_id=eq.${encodeURIComponent(user.id)}&used_at=is.null`,
        {
            method: "PATCH",
            headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                "Content-Type": "application/json",
            }),
            body: JSON.stringify({ used_at: new Date().toISOString() }),
        },
    );

    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();

    const insertResponse = await fetch(`${SUPABASE_URL}/rest/v1/password_reset_tokens`, {
        method: "POST",
        headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
            "Content-Type": "application/json",
            Prefer: "return=representation",
        }),
        body: JSON.stringify([{
            user_id: user.id,
            empresa_id: user.empresa_id,
            email: user.email,
            token_hash: tokenHash,
            expires_at: expiresAt,
        }]),
    });
    const insertedRows = await readJson(insertResponse);
    if (!insertResponse.ok || !Array.isArray(insertedRows) || insertedRows.length !== 1) {
        console.error("Falha ao salvar token de recuperação:", insertedRows);
        return sendError(res, 502, "Não foi possível gerar o link de recuperação.");
    }

    const resetUrl = `${resolveBaseUrl(req)}/login.html?resetToken=${rawToken}`;

    try {
        await sendRecoveryEmail({
            apiKey: RESEND_API_KEY,
            fromEmail: RESEND_FROM_EMAIL,
            toEmail: user.email,
            userName: user.nome_completo,
            companyName: user.nome_fantasia,
            resetUrl,
        });
    } catch (mailError) {
        await fetch(
            `${SUPABASE_URL}/rest/v1/password_reset_tokens?id=eq.${encodeURIComponent(insertedRows[0].id)}`,
            {
                method: "PATCH",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                }),
                body: JSON.stringify({ used_at: new Date().toISOString() }),
            },
        ).catch(() => {});
        console.error("Erro no envio de e-mail de recuperação:", mailError);
        return sendError(res, 502, "Não foi possível disparar o e-mail de recuperação. Tente novamente.");
    }

    await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        company_id: user.empresa_id,
        actor_auth_user_id: user.auth_user_id || null,
        actor_name: user.nome_completo || "Usuário",
        source: "access",
        action: "PASSWORD_RESET_REQUESTED",
        entity_table: "usu_arios",
        record_id: user.id,
        page: "/login.html",
    }).catch((err) => console.error("Falha ao registrar auditoria:", err));

    return res.status(200).json({ message: GENERIC_SUCCESS_MESSAGE });
}

async function handleReset(req, res, input) {
    const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    const rawToken = String(input.token || "").trim();
    const novaSenha = String(input.novaSenha || "");

    if (!TOKEN_HEX_PATTERN.test(rawToken)) {
        return sendError(res, 400, "Link de recuperação inválido.");
    }
    if (novaSenha.length < 8 || novaSenha.length > 128) {
        return sendError(res, 400, "A nova senha deve ter entre 8 e 128 caracteres.");
    }

    const tokenHash = sha256Hex(rawToken);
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

    await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        company_id: profile.empresa_id,
        actor_auth_user_id: authUserId || null,
        actor_name: profile.nome_completo || "Usuário",
        source: "access",
        action: "PASSWORD_RESET_COMPLETED",
        entity_table: "usu_arios",
        record_id: profile.id,
        page: "/login.html",
    }).catch((err) => console.error("Falha ao registrar auditoria:", err));

    return res.status(200).json({
        message: "Senha redefinida com sucesso! Você já pode entrar com a nova senha.",
    });
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET" && req.method !== "POST") {
        res.setHeader("Allow", "GET, POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        console.error("Configuração incompleta para recuperação de senha.");
        return sendError(res, 500, "A recuperação de senha ainda não está configurada no servidor.");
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

    const action = String(input.action || req.query?.action || "").trim().toLowerCase();
    try {
        if (action === "forgot") {
            return await handleForgot(req, res, input);
        }
        if (action === "reset") {
            return await handleReset(req, res, input);
        }
        return sendError(res, 400, "Ação de recuperação inválida.");
    } catch (error) {
        console.error("Erro em auth-recovery:", error);
        return sendError(res, 502, "Não foi possível processar a solicitação. Tente novamente.");
    }
};
