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

async function fetchAllRows(url, serviceKey, table, filters, order) {
    const pageSize = 500;
    const rows = [];
    let offset = 0;

    while (true) {
        const query = new URLSearchParams({
            select: filters.select,
            order,
            limit: String(pageSize),
            offset: String(offset),
        });
        for (const [key, value] of Object.entries(filters)) {
            if (key !== "select") query.set(key, value);
        }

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

        rows.push(...data);
        if (data.length < pageSize) return rows;
        offset += data.length;
    }
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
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
        console.error("Configuração incompleta para a consulta administrativa por CNPJ.");
        return sendError(res, 500, "A consulta administrativa ainda não está configurada no servidor.");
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
            return sendError(res, 403, "Esta conta não pode consultar os dados dos clientes.");
        }

        const companyId = String(req.query?.companyId || "");
        const dataType = String(req.query?.type || "");
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(companyId)) {
            return sendError(res, 400, "CNPJ inválido.");
        }

        let table;
        let select;
        let order = "id.asc";
        const filters = {
            select: "*",
            empresa_id: `eq.${companyId}`,
        };

        if (dataType === "remittances") {
            table = "rem_essas";
            select = "*";
            order = "id.desc";
            const status = String(req.query?.status || "");
            if (status && !["ABERTO", "FECHADO"].includes(status)) {
                return sendError(res, 400, "Situação de remessa inválida.");
            }
            if (status) filters.status_lote = `eq.${status}`;
        } else if (dataType === "users") {
            table = "usu_arios";
            select = "id,nome_completo,codigo_id,nivel_permissao,status";
            order = "id.asc";
        } else if (dataType === "os") {
            const status = String(req.query?.status || "");
            if (status && !["ABERTA", "ENCERRADA", "CANCELADA"].includes(status)) {
                return sendError(res, 400, "Status de OS inválido.");
            }
            table = "ordens_servico";
            select = "*";
            order = "numero_os.asc,id.asc";
            if (status) filters.status = `eq.${status}`;
        } else if (dataType === "os-items") {
            const numeroOs = String(req.query?.numeroOs || "").trim();
            if (!numeroOs || numeroOs.length > 100) {
                return sendError(res, 400, "Número da OS inválido.");
            }
            table = "itens_os";
            select = "*";
            order = "id.asc";
            filters.os_number = `eq.${numeroOs}`;
        } else {
            return sendError(res, 400, "Tipo de consulta inválido.");
        }
        filters.select = select;

        let records = await fetchAllRows(
            SUPABASE_URL,
            SUPABASE_SERVICE_ROLE_KEY,
            table,
            filters,
            order,
        );
        if (dataType === "os-items" && records.length) {
            const manufacturerIds = new Set(
                records.map((record) => record.fabricante_id)
                    .filter((id) => id !== null && id !== undefined && String(id) !== "")
                    .map(String),
            );
            if (manufacturerIds.size) {
                const manufacturers = await fetchAllRows(
                    SUPABASE_URL,
                    SUPABASE_SERVICE_ROLE_KEY,
                    "fabricantes",
                    { select: "id,nome" },
                    "id.asc",
                );
                const namesById = new Map(
                    manufacturers.map((manufacturer) => [String(manufacturer.id), manufacturer.nome]),
                );
                records = records.map((record) => ({
                    ...record,
                    fabricante_nome: namesById.get(String(record.fabricante_id)) || null,
                }));
            }
        }
        return res.status(200).json({ type: dataType, records });
    } catch (error) {
        console.error("Erro ao consultar dados administrativos por CNPJ:", error);
        if (error.code === "PGRST204"
            && ["ordens_servico", "rem_essas", "itens_os"].includes(error.table)) {
            return sendError(
                res,
                503,
                "A API REST do Supabase ainda não reconhece uma coluna necessária no schema cache. Execute novamente 20261207200000_company_os_and_seal_remittances.sql no SQL Editor e confirme que concluiu sem erro; ela solicita a recarga do cache ao finalizar.",
            );
        }
        if (error.code === "42703"
            && ["ordens_servico", "rem_essas", "itens_os"].includes(error.table)) {
            return sendError(
                res,
                503,
                "O banco ainda não encontrou uma coluna necessária para a consulta por CNPJ. Aplique 20261207200000_company_os_and_seal_remittances.sql e verifique se a execução terminou sem erro.",
            );
        }
        if (["42P01", "PGRST205"].includes(error.code)
            && ["ordens_servico", "rem_essas", "itens_os"].includes(error.table)) {
            return sendError(
                res,
                503,
                `O Supabase não encontrou a tabela ${error.table} usada nesta consulta. Confirme se ela existe no schema public antes de reaplicar a migração.`,
            );
        }
        if ([401, 403].includes(error.upstreamStatus)) {
            return sendError(
                res,
                503,
                "O Supabase negou a consulta administrativa. Verifique a chave de serviço configurada na Vercel.",
            );
        }
        return sendError(res, 502, "Não foi possível carregar os dados deste CNPJ.");
    }
};
