const { getAnnouncementStorageError } = require("../lib/announcement-error");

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

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return sendError(res, 405, "Método não permitido.");
    }

    const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        console.error("Configuração incompleta para consultar avisos.");
        return sendError(res, 500, "Os avisos ainda não estão configurados no servidor.");
    }

    const query = new URLSearchParams({
        select: "id,categoria,titulo,descricao,criado_em,expira_em,link_url,link_label",
        ativo: "eq.true",
        expira_em: `gt.${new Date().toISOString()}`,
        order: "criado_em.desc",
        limit: "50",
    });

    try {
        const response = await fetch(`${SUPABASE_URL}/rest/v1/avisos_globais?${query}`, {
            headers: {
                apikey: SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            },
        });
        const avisos = await readJson(response);
        if (!response.ok || !Array.isArray(avisos)) {
            console.error("Falha ao consultar avisos ativos:", avisos);
            const failure = getAnnouncementStorageError(avisos);
            return sendError(res, failure.status, failure.message);
        }

        return res.status(200).json({ avisos });
    } catch (error) {
        console.error("Erro ao consultar avisos ativos:", error);
        const failure = getAnnouncementStorageError(error);
        return sendError(res, failure.status, failure.message);
    }
};
