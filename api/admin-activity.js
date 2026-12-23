const { insertAdminActivity } = require("../lib/admin-activity");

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
    if (!response.ok || !Array.isArray(data)) {
        const error = new Error(data?.message || `Falha ao consultar ${table}.`);
        error.code = data?.code;
        error.table = table;
        error.upstreamStatus = response.status;
        throw error;
    }
    return data;
}

async function getAuthenticatedUser(url, anonKey, authorization) {
    const accessToken = String(authorization || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return null;

    const response = await fetch(`${url}/auth/v1/user`, {
        headers: {
            apikey: anonKey,
            Authorization: `Bearer ${accessToken}`,
        },
    });
    const user = await readJson(response);
    return response.ok && user?.id ? user : null;
}

function validOrigin(req, res) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
        return new URL(origin).host === req.headers.host;
    } catch {
        sendError(res, 403, "Origem não autorizada.");
        return false;
    }
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET" && req.method !== "POST") {
        res.setHeader("Allow", "GET, POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
        OWNER_AUTH_USER_ID,
    } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_AUTH_USER_ID) {
        console.error("Configuração incompleta para o histórico administrativo.");
        return sendError(res, 500, "O histórico administrativo ainda não está configurado no servidor.");
    }
    if (!validOrigin(req, res)) return;

    try {
        const user = await getAuthenticatedUser(
            SUPABASE_URL,
            SUPABASE_ANON_KEY,
            req.headers.authorization,
        );
        if (!user) return sendError(res, 401, "Faça login novamente.");

        if (req.method === "GET") {
            if (user.id !== OWNER_AUTH_USER_ID) {
                return sendError(res, 403, "Esta conta não pode consultar o histórico administrativo.");
            }

            const companyId = String(req.query?.companyId || "").trim();
            const actionFilter = String(req.query?.action || "").trim().toUpperCase();
            const offset = Number(req.query?.offset || 0);
            if (
                (companyId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companyId))
                || (actionFilter && !/^[A-Z0-9_]{2,40}$/.test(actionFilter))
                || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000
            ) {
                return sendError(res, 400, "Parâmetros de histórico inválidos.");
            }

            const queryParams = {
                select: "id,company_id,created_at,source,action,actor_name,entity_table,record_id,record_ids,record_count,page",
                order: "created_at.desc,id.desc",
                limit: "51",
                offset: String(offset),
            };
            if (companyId) queryParams.company_id = `eq.${companyId}`;
            if (actionFilter) queryParams.action = `eq.${actionFilter}`;

            const [entries, companies] = await Promise.all([
                fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "admin_activity", queryParams),
                fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", {
                    select: "id,nome_fantasia,cnpj",
                    limit: "1000",
                }).catch(() => []),
            ]);

            const companyMap = new Map(companies.map((c) => [c.id, c]));
            const enriched = entries.slice(0, 50).map((entry) => {
                const comp = companyMap.get(entry.company_id);
                return {
                    ...entry,
                    company_name: comp?.nome_fantasia || null,
                    company_cnpj: comp?.cnpj || null,
                };
            });

            return res.status(200).json({
                atividades: enriched,
                hasMore: entries.length > 50,
            });
        }

        if (req.body && typeof req.body === "string") {
            try {
                req.body = JSON.parse(req.body);
            } catch {
                return sendError(res, 400, "Dados inválidos.");
            }
        }

        const { SUPABASE_URL: supabaseUrl, SUPABASE_SERVICE_ROLE_KEY: serviceKey } = process.env;
        const source = String(req.body?.source || "");
        const action = String(req.body?.action || "");
        const entityTable = req.body?.entityTable == null ? null : String(req.body.entityTable);
        const page = String(req.body?.page || "");
        const recordIds = req.body?.recordIds ?? [];
        const recordCount = req.body?.recordCount ?? 0;
        if (source !== "view"
            || !["PAGE_VIEW", "DATA_READ"].includes(action)
            || (entityTable !== null && !/^[a-z][a-z0-9_]{0,62}$/.test(entityTable))
            || entityTable === "admin_activity"
            || !Array.isArray(recordIds)
            || recordIds.length > 100
            || recordIds.some((id) => typeof id !== "string" || id.length > 128)
            || !Number.isSafeInteger(recordCount)
            || recordCount < recordIds.length
            || recordCount > 1000000
            || !/^\/[a-zA-Z0-9._/-]{0,200}$/.test(page)) {
            return sendError(res, 400, "Atividade inválida.");
        }

        const profiles = await fetchRows(supabaseUrl, serviceKey, "usu_arios", {
            select: "id,empresa_id,nome_completo,status",
            auth_user_id: `eq.${user.id}`,
            limit: "2",
        });
        if (profiles.length !== 1 || !profiles[0].empresa_id
            || String(profiles[0].status || "").toLowerCase() === "bloqueado") {
            return sendError(res, 403, "Esta conta não pode registrar atividades.");
        }

        await insertAdminActivity(supabaseUrl, serviceKey, {
            company_id: profiles[0].empresa_id,
            actor_auth_user_id: user.id,
            actor_name: profiles[0].nome_completo || "Usuário",
            source,
            action,
            entity_table: entityTable,
            record_ids: recordIds,
            record_count: recordCount,
            page,
        });
        return res.status(202).json({ recorded: true });
    } catch (error) {
        console.error("Erro ao consultar ou registrar atividade administrativa:", error);
        if (error.table === "admin_activity"
            && ["42P01", "42703", "PGRST204", "PGRST205"].includes(error.code)) {
            return sendError(
                res,
                503,
                "O histórico administrativo ainda não está pronto no Supabase. Aplique a migração 20261207190000_admin_activity_audit.sql e atualize o schema cache.",
            );
        }
        if (error.table === "admin_activity" && [401, 403].includes(error.upstreamStatus)) {
            return sendError(
                res,
                503,
                "O Supabase negou o acesso ao histórico. Verifique a chave de serviço configurada na Vercel.",
            );
        }
        return sendError(res, 502, "Não foi possível registrar ou carregar o histórico.");
    }
};
