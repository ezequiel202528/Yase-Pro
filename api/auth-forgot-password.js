const { randomBytes } = require("node:crypto");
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
        `YaSe PRO - Recuperação de Senha`,
        ``,
        `Olá, ${userName || "Colaborador"}.`,
        `Recebemos uma solicitação para redefinir sua senha na unidade ${companyName || "YaSe PRO"}.`,
        `Acesse o link abaixo (válido por ${RESET_TOKEN_TTL_MINUTES} minutos, uso único):`,
        resetUrl,
        ``,
        `Se você não solicitou esta alteração, ignore este e-mail.`,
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

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendError(res, 405, "Método não permitido.");
    }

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

    if (!isValidOrigin(req)) {
        return sendError(res, 403, "Origem não autorizada.");
    }

    const input = parseJsonBody(req.body);
    if (!input) return sendError(res, 400, "Dados inválidos.");

    const email = normalizeEmail(input.email);
    if (!isValidEmail(email)) {
        return sendError(res, 400, "Informe um endereço de e-mail válido.");
    }

    try {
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

        if (users.length !== 1) {
            return res.status(200).json({ message: GENERIC_SUCCESS_MESSAGE });
        }

        const user = users[0];
        if (String(user.status || "").toLowerCase() === "bloqueado") {
            return res.status(200).json({ message: GENERIC_SUCCESS_MESSAGE });
        }

        // Invalida tokens anteriores ainda não utilizados deste usuário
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
            // Invalida o token se o disparo do e-mail falhar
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

        try {
            await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
                company_id: user.empresa_id,
                actor_auth_user_id: user.auth_user_id || null,
                actor_name: user.nome_completo || "Usuário",
                source: "access",
                action: "PASSWORD_RESET_REQUESTED",
                entity_table: "usu_arios",
                record_id: user.id,
                page: "/login.html",
            });
        } catch (auditError) {
            console.error("Falha ao registrar auditoria de solicitação de senha:", auditError);
        }

        return res.status(200).json({ message: GENERIC_SUCCESS_MESSAGE });
    } catch (error) {
        console.error("Erro em auth-forgot-password:", error);
        return sendError(res, 502, "Não foi possível processar a recuperação de senha.");
    }
};
