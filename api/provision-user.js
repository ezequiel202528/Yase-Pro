const { randomUUID } = require("node:crypto");
const { normalizeEmail, isValidEmail } = require("../lib/password-reset");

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
        headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
        },
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error(data?.message || `Falha ao consultar ${table}.`);
    return data || [];
}

async function deleteAuthUser(url, serviceKey, userId) {
    try {
        const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
            method: "DELETE",
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
            },
        });
        if (!response.ok) console.error("Falha ao remover usuário Auth após erro de provisionamento.");
    } catch (error) {
        console.error("Falha ao remover usuário Auth após erro de provisionamento:", error);
    }
}

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
        console.error("Configuração incompleta para o provisionamento de usuário.");
        return sendError(res, 500, "O cadastro de usuários ainda não está configurado.");
    }

    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) {
        return sendError(res, 403, "Origem não autorizada.");
    }

    const accessToken = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return sendError(res, 401, "Faça login novamente.");

    let input = req.body;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch {
            return sendError(res, 400, "Dados inválidos.");
        }
    }

    const nome = String(input?.nome || "").trim();
    const codigoId = String(input?.codigoId || "").trim().toUpperCase();
    const email = normalizeEmail(input?.email);
    const nivel = String(input?.nivelPermissao || "");
    const senha = String(input?.senha || "");
    const permissoes = input?.permissoes;

    if (nome.length < 2 || nome.length > 120) return sendError(res, 400, "Informe um nome válido.");
    if (email && !isValidEmail(email)) {
        return sendError(res, 400, "Informe um e-mail válido.");
    }
    if (!/^[A-Z0-9._-]{3,40}$/.test(codigoId)) {
        return sendError(res, 400, "O código deve ter de 3 a 40 caracteres: letras, números, ponto, traço ou sublinhado.");
    }
    if (!["Operador", "Gerente", "Vendedor Externo"].includes(nivel)) {
        return sendError(res, 400, "Nível de permissão inválido.");
    }
    if (senha.length < 12 || senha.length > 128) {
        return sendError(res, 400, "A senha deve ter entre 12 e 128 caracteres.");
    }
    if (!Array.isArray(permissoes) || permissoes.length > 100 || permissoes.some((item) => typeof item !== "string" || item.length > 120)) {
        return sendError(res, 400, "Permissões inválidas.");
    }

    let createdAuthUserId;
    try {
        const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
        const authUser = await readJson(authResponse);
        if (!authResponse.ok || !authUser?.id) return sendError(res, 401, "Sua sessão expirou. Entre novamente.");

        const managerProfiles = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
            select: "id,empresa_id,nome_completo,nivel_permissao,status",
            auth_user_id: `eq.${authUser.id}`,
            limit: "2",
        });
        if (
            managerProfiles.length !== 1
            || !managerProfiles[0].empresa_id
            || managerProfiles[0].status === "bloqueado"
            || !["gestor", "gerente", "admin"].includes(String(managerProfiles[0].nivel_permissao || "").toLowerCase())
        ) {
            return sendError(res, 403, "Somente um gestor ativo pode cadastrar usuários.");
        }

        const manager = managerProfiles[0];
        const existingUsers = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
            select: "id",
            empresa_id: `eq.${manager.empresa_id}`,
            codigo_id: `eq.${codigoId}`,
            limit: "1",
        });
        if (existingUsers.length) return sendError(res, 409, "Já existe um usuário com esse código nesta empresa.");

        const email = `u-${randomUUID()}@auth.yase-pro.invalid`;
        const createAuthResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
            method: "POST",
            headers: {
                apikey: SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                email,
                password: senha,
                email_confirm: true,
                app_metadata: {
                    empresa_id: manager.empresa_id,
                    nivel_permissao: nivel,
                },
            }),
        });
        const createdAuthUser = await readJson(createAuthResponse);
        if (!createAuthResponse.ok || !createdAuthUser?.id) {
            if (createAuthResponse.status === 422) {
                return sendError(res, 409, "Já existe uma conta associada a esse código.");
            }
            console.error("Falha ao criar usuário Auth:", createdAuthUser);
            return sendError(res, 502, "Não foi possível criar a conta do usuário.");
        }
        createdAuthUserId = createdAuthUser.id;

        const insertResponse = await fetch(`${SUPABASE_URL}/rest/v1/usu_arios`, {
            method: "POST",
            headers: {
                apikey: SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": "application/json",
                "x-admin-actor-id": authUser.id,
                "x-admin-actor-name": manager.nome_completo || "Gestor",
                Prefer: "return=representation",
            },
            body: JSON.stringify([{
                empresa_id: manager.empresa_id,
                nome_completo: nome,
                codigo_id: codigoId,
                email: email || null,
                senha: "AUTH_ONLY",
                nivel_permissao: nivel,
                status: "ativo",
                permissoes_telas: JSON.stringify(permissoes),
                auth_user_id: createdAuthUserId,
            }]),
        });
        const insertedProfiles = await readJson(insertResponse);
        if (!insertResponse.ok || !Array.isArray(insertedProfiles) || insertedProfiles.length !== 1) {
            await deleteAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdAuthUserId);
            if (insertResponse.status === 409 || insertedProfiles?.code === "23505") {
                return sendError(res, 409, "Já existe um usuário cadastrado com esse e-mail ou código.");
            }
            console.error("Falha ao criar perfil de usuário:", insertedProfiles);
            return sendError(res, 502, "Não foi possível salvar o perfil do usuário.");
        }

        const profile = insertedProfiles[0];
        return res.status(201).json({
            user: {
                id: profile.id,
                empresa_id: profile.empresa_id,
                nome_completo: profile.nome_completo,
                codigo_id: profile.codigo_id,
                email: profile.email || null,
                nivel_permissao: profile.nivel_permissao,
                status: profile.status,
                permissoes_telas: profile.permissoes_telas,
            },
        });
    } catch (error) {
        console.error("Erro no provisionamento de usuário:", error);
        if (createdAuthUserId) {
            await deleteAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdAuthUserId);
        }
        return sendError(res, 502, "Não foi possível cadastrar o usuário.");
    }
};
