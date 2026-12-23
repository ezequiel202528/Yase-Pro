const { createHash, randomUUID, timingSafeEqual } = require("node:crypto");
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

function sameSecret(stored, supplied) {
    const left = Buffer.from(String(stored || ""), "utf8");
    const right = Buffer.from(String(supplied || ""), "utf8");
    return left.length === right.length && timingSafeEqual(left, right);
}

function validCnpj(value) {
    if (!/^\d{14}$/.test(value) || /^(\d)\1{13}$/.test(value)) return false;
    const digit = (base, weights) => {
        const sum = base.split("").reduce((total, char, index) => total + Number(char) * weights[index], 0);
        const remainder = sum % 11;
        return remainder < 2 ? 0 : 11 - remainder;
    };
    const first = digit(value.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const second = digit(value.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return value.endsWith(`${first}${second}`);
}

async function fetchRows(url, serviceKey, table, filters) {
    const query = new URLSearchParams(filters);
    const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
        headers: getServiceKeyHeaders(serviceKey),
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error(data?.message || `Falha ao consultar ${table}.`);
    return data || [];
}

async function deleteAuthUser(url, serviceKey, userId) {
    const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
        method: "DELETE",
        headers: getServiceKeyHeaders(serviceKey),
    });
    if (!response.ok) console.error("Falha ao remover usuário Auth após erro de migração.");
}

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
        console.error("Configuração incompleta para autenticação.");
        return sendError(res, 500, "A autenticação ainda não está configurada no servidor.");
    }

    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) {
        return sendError(res, 403, "Origem não autorizada.");
    }

    let input = req.body;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch {
            return sendError(res, 400, "Dados inválidos.");
        }
    }

    const cnpj = String(input?.cnpj || "").replace(/\D/g, "");
    const empresaId = String(input?.empresaId || "").trim();
    const codigo = String(input?.codigoId || "").trim();
    const senha = String(input?.senha || "");
    const novaSenha = String(input?.novaSenha || "");
    if ((!validCnpj(cnpj) && !empresaId) || !codigo || codigo.length > 80 || !senha || senha.length > 128) {
        return sendError(res, 401, "CNPJ, código ou senha inválidos.");
    }
    if (novaSenha && (novaSenha.length < 8 || novaSenha.length > 128)) {
        return sendError(res, 400, "A nova senha deve ter entre 8 e 128 caracteres.");
    }

    const clientIp = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
    const rateLimitKey = createHash("sha256")
        .update(`${clientIp}:${cnpj || empresaId}:${codigo.toUpperCase()}`)
        .digest("hex");

    try {
        const rateLimitResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/check_auth_login_rate_limit`, {
            method: "POST",
            headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                "Content-Type": "application/json",
            }),
            body: JSON.stringify({ p_key_hash: rateLimitKey }),
        });
        const allowed = await readJson(rateLimitResponse);
        if (!rateLimitResponse.ok) {
            console.error("Falha ao verificar limite de tentativas:", allowed);
            return sendError(res, 503, "Não foi possível iniciar a autenticação.");
        }
        if (allowed !== true) return sendError(res, 429, "Muitas tentativas. Aguarde alguns minutos e tente novamente.");

        let companies;
        if (empresaId) {
            companies = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", {
                select: "*",
                id: `eq.${empresaId}`,
                limit: "2",
            });
        } else {
            const cnpjFormatado = cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
            companies = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", {
                select: "*",
                cnpj: `eq.${cnpj}`,
                limit: "2",
            });
            if (companies.length === 0) {
                companies = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", {
                    select: "*",
                    cnpj: `eq.${cnpjFormatado}`,
                    limit: "2",
                });
            }
        }
        if (companies.length !== 1) return sendError(res, 401, "CNPJ, código ou senha inválidos.");
        const company = companies[0];
        const logLogin = async (action, profile = null, authUserId = profile?.auth_user_id) => {
            try {
                await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
                    company_id: company.id,
                    actor_auth_user_id: authUserId || null,
                    actor_name: profile?.nome_completo || "Tentativa não identificada",
                    source: "access",
                    action,
                    entity_table: profile ? "usu_arios" : null,
                    record_id: profile?.id || null,
                    page: "/login.html",
                });
            } catch (error) {
                console.error("Falha ao registrar auditoria de login:", error);
            }
        };

        if (String(company.status || "ativo").trim().toLowerCase() === "bloqueado") {
            await logLogin("LOGIN_FAILURE");
            const motivo = String(company.motivo_bloqueio || "").trim();
            return sendError(
                res,
                403,
                motivo
                    ? `O acesso desta empresa está bloqueado: ${motivo}`
                    : "O acesso desta empresa está temporariamente bloqueado. Entre em contato com o administrador.",
            );
        }

        const users = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
            select: "id,empresa_id,nome_completo,codigo_id,nivel_permissao,status,permissoes_telas,auth_user_id,senha",
            empresa_id: `eq.${company.id}`,
            codigo_id: `eq.${codigo}`,
            limit: "2",
        });
        if (users.length !== 1) {
            await logLogin("LOGIN_FAILURE");
            return sendError(res, 401, "CNPJ, código ou senha inválidos.");
        }
        const profile = users[0];
        if (profile.status === "bloqueado") {
            await logLogin("LOGIN_FAILURE", profile);
            return sendError(res, 403, "O acesso deste usuário está bloqueado.");
        }
        if (input?.portal === "seller" && !String(profile.nivel_permissao || "").toLowerCase().includes("vendedor")) {
            await logLogin("LOGIN_FAILURE", profile);
            return sendError(res, 403, "Este usuário não tem acesso ao portal do vendedor.");
        }
        let authUserId = profile.auth_user_id;
        let senhaAuth = senha;
        if (!authUserId) {
            if (!sameSecret(profile.senha, senha)) {
                await logLogin("LOGIN_FAILURE", profile);
                return sendError(res, 401, "CNPJ, código ou senha inválidos.");
            }
            if (novaSenha) {
                senhaAuth = novaSenha;
            } else if (senha.length < 8) {
                await logLogin("LOGIN_FAILURE", profile);
                return res.status(409).json({
                    error: "Defina uma nova senha com pelo menos 8 caracteres para concluir a migração da conta.",
                    requiresPasswordReset: true,
                });
            }

            const syntheticEmail = `u-${randomUUID()}@auth.yase-pro.invalid`;
            const createAuthResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
                method: "POST",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                }),
                body: JSON.stringify({
                    email: syntheticEmail,
                    password: senhaAuth,
                    email_confirm: true,
                    app_metadata: {
                        empresa_id: profile.empresa_id,
                        nivel_permissao: profile.nivel_permissao || "Operador",
                    },
                }),
            });
            const createdAuthUser = await readJson(createAuthResponse);
            if (!createAuthResponse.ok || !createdAuthUser?.id) {
                console.error("Falha ao migrar usuário para Supabase Auth:", createdAuthUser);
                return sendError(res, 502, "Não foi possível migrar esta conta. Tente novamente ou redefina a senha.");
            }
            authUserId = createdAuthUser.id;

            const linkResponse = await fetch(
                `${SUPABASE_URL}/rest/v1/rpc/link_auth_user_profile`,
                {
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
                },
            );
            const linkedProfiles = await readJson(linkResponse);
            if (!linkResponse.ok || !Array.isArray(linkedProfiles) || linkedProfiles.length !== 1) {
                await deleteAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, authUserId);
                console.error("Falha ao vincular usuário legado ao Supabase Auth:", linkedProfiles);
                const status = !linkResponse.ok && linkResponse.status !== 409 ? 502 : 409;
                return sendError(res, status, "Não foi possível migrar a conta. Faça uma nova tentativa.");
            }
        } else {
            // Retry with the replacement password if migration finished but session creation failed.
            if (novaSenha) senhaAuth = novaSenha;
            const authUserResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${authUserId}`, {
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY),
            });
            const authUser = await readJson(authUserResponse);
            if (!authUserResponse.ok || !authUser?.email) {
                console.error("Falha ao localizar usuário Auth:", authUser);
                return sendError(res, 502, "Não foi possível validar esta conta.");
            }
            profile.auth_email = authUser.email;
        }

        let email = profile.auth_email;
        if (!email) {
            const authUserResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${authUserId}`, {
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY),
            });
            const authUser = await readJson(authUserResponse);
            if (!authUserResponse.ok || !authUser?.email) {
                console.error("Falha ao localizar o e-mail interno da conta Auth:", authUser);
                return sendError(res, 502, "Não foi possível validar esta conta.");
            }
            email = authUser.email;
        }

        const signInResponse = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
            method: "POST",
            headers: {
                apikey: SUPABASE_ANON_KEY,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ email, password: senhaAuth }),
        });
        const session = await readJson(signInResponse);
        if (!signInResponse.ok || !session?.access_token || !session?.refresh_token) {
            console.error("Supabase Auth rejeitou a autenticação:", session?.error || session?.msg || signInResponse.status);
            await logLogin("LOGIN_FAILURE", profile, authUserId);
            return sendError(res, 401, "CNPJ, código ou senha inválidos.");
        }

        await logLogin("LOGIN_SUCCESS", profile, authUserId);
        const safeProfile = {
            id: profile.id,
            empresa_id: profile.empresa_id,
            nome_completo: profile.nome_completo,
            codigo_id: profile.codigo_id,
            nivel_permissao: profile.nivel_permissao,
            status: profile.status,
            permissoes_telas: profile.permissoes_telas,
        };
        return res.status(200).json({
            session: {
                access_token: session.access_token,
                refresh_token: session.refresh_token,
            },
            user: safeProfile,
            company: { id: company.id, nome_fantasia: company.nome_fantasia, cnpj: company.cnpj },
        });
    } catch (error) {
        console.error("Erro no endpoint de autenticação:", error);
        return sendError(res, 502, "Não foi possível autenticar. Tente novamente.");
    }
};
