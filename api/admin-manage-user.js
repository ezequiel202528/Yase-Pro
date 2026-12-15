const { getServiceKeyHeaders } = require("../lib/admin-activity");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const USER_ROLES = new Map([
    ["GESTOR", "Gestor"],
    ["GERENTE", "Gerente"],
    ["OPERADOR", "Operador"],
    ["VENDEDOR EXTERNO", "Vendedor Externo"],
    ["ADMIN", "Admin"],
]);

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

function parseBody(body) {
    if (typeof body !== "string") return body || {};
    try {
        return JSON.parse(body);
    } catch {
        return null;
    }
}

async function fetchRows(url, serviceKey, table, filters) {
    const query = new URLSearchParams(filters);
    const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
        headers: getServiceKeyHeaders(serviceKey),
    });
    const data = await readJson(response);
    if (!response.ok || !Array.isArray(data)) {
        const error = new Error(data?.message || `Falha ao consultar ${table}.`);
        error.status = response.status;
        error.code = data?.code;
        throw error;
    }
    return data;
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "PATCH") {
        res.setHeader("Allow", "PATCH");
        return sendError(res, 405, "Método não permitido.");
    }

    const {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
        OWNER_AUTH_USER_ID,
    } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_AUTH_USER_ID) {
        console.error("Configuração incompleta para a gestão administrativa de usuários.");
        return sendError(res, 500, "A gestão administrativa de usuários ainda não está configurada.");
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

    const input = parseBody(req.body);
    if (!input) return sendError(res, 400, "Dados inválidos.");

    const action = String(input.action || "");
    const userId = String(input.userId || "");
    const companyId = String(input.companyId || "");
    if (!["update", "set_status"].includes(action)) {
        return sendError(res, 400, "Ação de usuário inválida.");
    }
    if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(companyId)) {
        return sendError(res, 400, "Usuário ou empresa inválidos.");
    }

    let update;
    let requestedPermission = "";
    if (action === "update") {
        const nomeCompleto = String(input.nomeCompleto || "").trim();
        const codigoId = String(input.codigoId || "").trim().toUpperCase();
        requestedPermission = String(input.nivelPermissao || "").trim();
        const status = String(input.status || "").trim().toLowerCase();

        if (nomeCompleto.length < 2 || nomeCompleto.length > 120) {
            return sendError(res, 400, "Informe um nome válido.");
        }
        if (!/^[A-Z0-9._-]{3,40}$/.test(codigoId)) {
            return sendError(res, 400, "O código deve ter de 3 a 40 caracteres: letras, números, ponto, traço ou sublinhado.");
        }
        if (!["ativo", "bloqueado"].includes(status)) {
            return sendError(res, 400, "Status de acesso inválido.");
        }
        update = {
            nome_completo: nomeCompleto,
            codigo_id: codigoId,
            status,
        };
    } else {
        const status = String(input.status || "").trim().toLowerCase();
        if (!["ativo", "bloqueado"].includes(status)) {
            return sendError(res, 400, "Status de acesso inválido.");
        }
        update = { status };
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
            return sendError(res, 403, "Esta conta não pode administrar usuários.");
        }

        const profiles = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
            select: "id,empresa_id,auth_user_id,nome_completo,codigo_id,nivel_permissao,status",
            id: `eq.${userId}`,
            empresa_id: `eq.${companyId}`,
            limit: "2",
        });
        if (profiles.length !== 1) return sendError(res, 404, "Usuário não encontrado nesta unidade.");
        const profile = profiles[0];
        if (profile.auth_user_id === authenticatedUser.id) {
            return sendError(res, 400, "Não é permitido alterar o próprio acesso por esta tela.");
        }

        if (action === "update") {
            const canonicalRole = USER_ROLES.get(requestedPermission.toUpperCase());
            if (!canonicalRole && requestedPermission !== profile.nivel_permissao) {
                return sendError(res, 400, "Nível de permissão inválido.");
            }
            update.nivel_permissao = canonicalRole || profile.nivel_permissao;

            const duplicateCodes = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
                select: "id",
                empresa_id: `eq.${companyId}`,
                codigo_id: `eq.${update.codigo_id}`,
                limit: "2",
            });
            if (duplicateCodes.some((user) => user.id !== userId)) {
                return sendError(res, 409, "Já existe um usuário com esse código nesta unidade.");
            }
        }

        if (Object.entries(update).every(([key, value]) => {
            const currentValue = String(profile[key] == null ? "" : profile[key]);
            return key === "status"
                ? currentValue.toLowerCase() === String(value).toLowerCase()
                : currentValue === String(value);
        })) {
            return res.status(200).json({ user: profile, unchanged: true });
        }

        const query = new URLSearchParams({
            id: `eq.${userId}`,
            empresa_id: `eq.${companyId}`,
        });
        const updateResponse = await fetch(`${SUPABASE_URL}/rest/v1/usu_arios?${query}`, {
            method: "PATCH",
            headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                "Content-Type": "application/json",
                Prefer: "return=representation",
                "x-admin-actor-id": authenticatedUser.id,
                "x-admin-actor-name": "Proprietário",
            }),
            body: JSON.stringify(update),
        });
        const updatedProfiles = await readJson(updateResponse);
        if (!updateResponse.ok || !Array.isArray(updatedProfiles)) {
            console.error("Falha ao atualizar perfil de usuário:", {
                status: updateResponse.status,
                code: updatedProfiles?.code,
                message: updatedProfiles?.message,
            });
            if (updateResponse.status === 409 || updatedProfiles?.code === "23505") {
                return sendError(res, 409, "Já existe um usuário com esse código nesta unidade.");
            }
            return sendError(res, 502, "Não foi possível salvar as alterações do usuário.");
        }
        if (updatedProfiles.length !== 1) {
            return sendError(res, 409, "O perfil mudou durante a edição. Atualize a lista e tente novamente.");
        }

        return res.status(200).json({ user: updatedProfiles[0], unchanged: false });
    } catch (error) {
        console.error("Erro na gestão administrativa de usuários:", error);
        return sendError(res, 502, "Não foi possível concluir a alteração do usuário.");
    }
};