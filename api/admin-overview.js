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

async function fetchAllRows(url, serviceKey, table, select, order = "id.asc") {
    const pageSize = 500;
    const rows = [];
    let offset = 0;

    while (true) {
        const query = new URLSearchParams({
            select,
            limit: String(pageSize),
            offset: String(offset),
            order,
        });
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
            throw error;
        }

        rows.push(...data);
        if (data.length < pageSize) return rows;
        offset += data.length;
    }
}

async function fetchAllRowsSafe(url, serviceKey, table, select, order = "id.asc") {
    try {
        return await fetchAllRows(url, serviceKey, table, select, order);
    } catch (error) {
        if (["42P01", "PGRST205", "42703", "PGRST204"].includes(error?.code)) {
            return [];
        }
        console.warn(`Aviso ao consultar ${table} na visão macro:`, error?.message || error);
        return [];
    }
}

async function fetchRecentActivitiesSafe(url, serviceKey) {
    try {
        const query = new URLSearchParams({
            select: "company_id,created_at,action",
            order: "created_at.desc,id.desc",
            limit: "1000",
        });
        const response = await fetch(`${url}/rest/v1/admin_activity?${query}`, {
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
            },
        });
        const data = await readJson(response);
        if (!response.ok || !Array.isArray(data)) return [];
        return data;
    } catch {
        return [];
    }
}

function isSameYearMonth(isoString, currentYearMonth) {
    if (!isoString) return false;
    const raw = String(isoString);
    if (raw.startsWith(currentYearMonth)) return true;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return false;
    const y = parsed.getUTCFullYear();
    const m = String(parsed.getUTCMonth() + 1).padStart(2, "0");
    return `${y}-${m}` === currentYearMonth;
}

function maxIsoDate(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    return new Date(a).getTime() >= new Date(b).getTime() ? a : b;
}

module.exports = async function handler(req, res) {
    const isIbgeRoute =
        req.query?.ibge === "1" ||
        /[?&]ibge=1(?:&|$)/.test(String(req.url || ""));
    if (isIbgeRoute) {
        const ibgeHandler = require("../lib/admin-ibge-sync");
        return ibgeHandler(req, res);
    }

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
    if (origin) {
        try {
            if (new URL(origin).host !== req.headers.host) {
                return sendError(res, 403, "Origem não autorizada.");
            }
        } catch {
            return sendError(res, 403, "Origem inválida.");
        }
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

        const now = new Date();
        const currentYearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

        const [companies, users, orders, items, remittances, recentActivities] = await Promise.all([
            fetchAllRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", "*"),
            fetchAllRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", "empresa_id,status"),
            fetchAllRowsSafe(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "ordens_servico", "id,empresa_id,status,created_at"),
            fetchAllRowsSafe(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "itens_os", "empresa_id,prefixo_selo,selo_inmetro,created_at"),
            fetchAllRowsSafe(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "rem_essas", "*"),
            fetchRecentActivitiesSafe(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY),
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

        const ordersByCompany = new Map();
        const lastActivityByCompany = new Map();
        let osMesAtualTotal = 0;
        let osAbertasTotal = 0;

        for (const os of orders) {
            if (!os.empresa_id) continue;
            const entry = ordersByCompany.get(os.empresa_id) || { total: 0, month: 0, open: 0 };
            entry.total += 1;
            if (isSameYearMonth(os.created_at, currentYearMonth)) {
                entry.month += 1;
                osMesAtualTotal += 1;
            }
            if (String(os.status || "").trim().toUpperCase() === "ABERTA") {
                entry.open += 1;
                osAbertasTotal += 1;
            }
            ordersByCompany.set(os.empresa_id, entry);
            if (os.created_at) {
                lastActivityByCompany.set(
                    os.empresa_id,
                    maxIsoDate(lastActivityByCompany.get(os.empresa_id), os.created_at),
                );
            }
        }

        const itemsByCompany = new Map();
        const usedSealsByCompanyPrefix = new Map();
        let itensMesAtualTotal = 0;

        for (const item of items) {
            if (!item.empresa_id) continue;
            const entry = itemsByCompany.get(item.empresa_id) || { total: 0, month: 0 };
            entry.total += 1;
            if (isSameYearMonth(item.created_at, currentYearMonth)) {
                entry.month += 1;
                itensMesAtualTotal += 1;
            }
            itemsByCompany.set(item.empresa_id, entry);

            if (item.prefixo_selo && item.selo_inmetro != null) {
                const key = `${item.empresa_id}::${String(item.prefixo_selo).trim()}`;
                const usedSet = usedSealsByCompanyPrefix.get(key) || new Set();
                usedSet.add(String(item.selo_inmetro).trim());
                usedSealsByCompanyPrefix.set(key, usedSet);
            }
            if (item.created_at) {
                lastActivityByCompany.set(
                    item.empresa_id,
                    maxIsoDate(lastActivityByCompany.get(item.empresa_id), item.created_at),
                );
            }
        }

        const remittancesByCompany = new Map();
        let selosDisponiveisGlobal = 0;

        for (const rem of remittances) {
            if (!rem.empresa_id) continue;
            const entry = remittancesByCompany.get(rem.empresa_id) || { total: 0, openLots: 0, remainingSeals: 0 };
            entry.total += 1;
            const st = String(rem.status_lote || "").trim().toUpperCase();
            if (["ABERTO", "ABERTA", "ATIVA", "ATIVAS"].includes(st)) {
                entry.openLots += 1;
                const qtd = Number(rem.qtd_selos || 0);
                if (Number.isFinite(qtd) && qtd > 0) {
                    const prefix = String(rem.prefixo || "").trim();
                    const usedCount = prefix
                        ? (usedSealsByCompanyPrefix.get(`${rem.empresa_id}::${prefix}`)?.size || 0)
                        : 0;
                    const remaining = Math.max(0, qtd - usedCount);
                    entry.remainingSeals += remaining;
                    selosDisponiveisGlobal += remaining;
                }
            }
            remittancesByCompany.set(rem.empresa_id, entry);
        }

        for (const act of recentActivities) {
            if (!act.company_id || !act.created_at) continue;
            lastActivityByCompany.set(
                act.company_id,
                maxIsoDate(lastActivityByCompany.get(act.company_id), act.created_at),
            );
        }

        let activeCompanies = 0;
        let blockedCompanies = 0;

        const companiesWithCounts = companies
            .map((company) => {
                const counts = usersByCompany.get(company.id) || { total: 0, active: 0, blocked: 0 };
                const osStats = ordersByCompany.get(company.id) || { total: 0, month: 0, open: 0 };
                const itemStats = itemsByCompany.get(company.id) || { total: 0, month: 0 };
                const remStats = remittancesByCompany.get(company.id) || { total: 0, openLots: 0, remainingSeals: 0 };
                const status = String(company.status || "ativo").trim().toLowerCase() === "bloqueado"
                    ? "bloqueado"
                    : "ativo";
                if (status === "bloqueado") blockedCompanies += 1;
                else activeCompanies += 1;

                return {
                    id: company.id,
                    cnpj: company.cnpj,
                    nomeFantasia: company.nome_fantasia,
                    razaoSocial: company.razao_social || "",
                    status,
                    motivoBloqueio: company.motivo_bloqueio || "",
                    observacoesAdmin: company.observacoes_admin || "",
                    bloqueadoEm: company.bloqueado_em || null,
                    createdAt: company.created_at || null,
                    totalUsuarios: counts.total,
                    usuariosAtivos: counts.active,
                    usuariosBloqueados: counts.blocked,
                    totalOs: osStats.total,
                    osMesAtual: osStats.month,
                    osAbertas: osStats.open,
                    totalItens: itemStats.total,
                    itensMesAtual: itemStats.month,
                    totalRemessas: remStats.total,
                    lotesAbertos: remStats.openLots,
                    selosDisponiveis: remStats.remainingSeals,
                    ultimaAtividade: lastActivityByCompany.get(company.id) || null,
                };
            })
            .sort((left, right) => String(left.nomeFantasia || "").localeCompare(
                String(right.nomeFantasia || ""),
                "pt-BR",
            ));

        return res.status(200).json({
            resumo: {
                totalClientes: companies.length,
                clientesAtivos: activeCompanies,
                clientesBloqueados: blockedCompanies,
                totalUsuarios: users.length,
                usuariosAtivos: activeUsers,
                usuariosBloqueados: blockedUsers,
                totalOs: orders.length,
                osMesAtual: osMesAtualTotal,
                osAbertas: osAbertasTotal,
                totalItens: items.length,
                itensMesAtual: itensMesAtualTotal,
                totalRemessas: remittances.length,
                selosDisponiveis: selosDisponiveisGlobal,
            },
            clientes: companiesWithCounts,
        });
    } catch (error) {
        console.error("Erro ao carregar visão administrativa:", error);
        return sendError(res, 502, "Não foi possível carregar os dados administrativos.");
    }
};
