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

async function fetchAllRows(url, serviceKey, table, select) {
    const pageSize = 500;
    const rows = [];
    let offset = 0;

    while (true) {
        const query = new URLSearchParams({
            select,
            limit: String(pageSize),
            offset: String(offset),
            order: "id.asc",
        });
        const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
            },
        });
        const data = await readJson(response);
        if (!response.ok || !Array.isArray(data)) {
            throw new Error(data?.message || `Falha ao consultar ${table}.`);
        }

        rows.push(...data);
        if (data.length < pageSize) return rows;
        offset += data.length;
    }
}

module.exports = async function handler(req, res) {
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendError(res, 405, "Método não permitido.");
    }

    const {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
        OWNER_AUTH_USER_ID,
    } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_AUTH_USER_ID) {
        console.error("Configuração incompleta para a visão administrativa.");
        return sendError(res, 500, "A visão administrativa ainda não está configurada no servidor.");
    }

    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) {
        return sendError(res, 403, "Origem não autorizada.");
    }

    const accessToken = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return sendError(res, 401, "Faça login como proprietário.");

    try {
        const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
        const authenticatedUser = await readJson(authResponse);
        if (!authResponse.ok || authenticatedUser?.id !== OWNER_AUTH_USER_ID) {
            return sendError(res, 403, "Esta conta não tem autorização para visualizar a administração.");
        }

        const [companies, users] = await Promise.all([
            fetchAllRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", "id,cnpj,nome_fantasia"),
            fetchAllRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", "empresa_id,status"),
        ]);

        const usersByCompany = new Map();
        let activeUsers = 0;
        let blockedUsers = 0;

        for (const user of users) {
            const counts = usersByCompany.get(user.empresa_id) || { total: 0, active: 0, blocked: 0 };
            counts.total += 1;
            if (String(user.status || "").toLowerCase() === "bloqueado") {
                counts.blocked += 1;
                blockedUsers += 1;
            } else {
                counts.active += 1;
                activeUsers += 1;
            }
            usersByCompany.set(user.empresa_id, counts);
        }

        const companiesWithCounts = companies
            .map((company) => {
                const counts = usersByCompany.get(company.id) || { total: 0, active: 0, blocked: 0 };
                return {
                    id: company.id,
                    cnpj: company.cnpj,
                    nomeFantasia: company.nome_fantasia,
                    totalUsuarios: counts.total,
                    usuariosAtivos: counts.active,
                    usuariosBloqueados: counts.blocked,
                };
            })
            .sort((left, right) => String(left.nomeFantasia || "").localeCompare(
                String(right.nomeFantasia || ""),
                "pt-BR",
            ));

        return res.status(200).json({
            resumo: {
                totalClientes: companies.length,
                totalUsuarios: users.length,
                usuariosAtivos: activeUsers,
                usuariosBloqueados: blockedUsers,
            },
            clientes: companiesWithCounts,
        });
    } catch (error) {
        console.error("Erro ao carregar visão administrativa:", error);
        return sendError(res, 502, "Não foi possível carregar os dados administrativos.");
    }
};
