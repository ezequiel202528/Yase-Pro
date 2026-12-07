const ANNOUNCEMENT_CATEGORIES = new Set(["TREINAMENTO", "MANUTENCAO", "SISTEMA", "AVISO"]);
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

function parseBody(body) {
    if (typeof body !== "string") return body || {};
    try {
        return JSON.parse(body);
    } catch {
        return null;
    }
}

async function authorizeOwner(req, res) {
    const {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
        OWNER_AUTH_USER_ID,
    } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_AUTH_USER_ID) {
        console.error("Configuração incompleta para a administração de avisos.");
        sendError(res, 500, "A administração de avisos ainda não está configurada no servidor.");
        return null;
    }

    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) {
        sendError(res, 403, "Origem não autorizada.");
        return null;
    }

    const accessToken = String(req.headers.authorization || "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) {
        sendError(res, 401, "Faça login como proprietário.");
        return null;
    }

    try {
        const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
        const user = await readJson(response);
        if (!response.ok || user?.id !== OWNER_AUTH_USER_ID) {
            sendError(res, 403, "Esta conta não pode administrar avisos.");
            return null;
        }
    } catch (error) {
        console.error("Falha ao validar a conta proprietária:", error);
        sendError(res, 502, "Não foi possível validar o acesso administrativo.");
        return null;
    }

    return { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY };
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (!["GET", "POST", "PATCH"].includes(req.method)) {
        res.setHeader("Allow", "GET, POST, PATCH");
        return sendError(res, 405, "Método não permitido.");
    }

    const config = await authorizeOwner(req, res);
    if (!config) return;

    try {
        if (req.method === "GET") {
            const query = new URLSearchParams({
                select: "id,categoria,titulo,descricao,criado_em,expira_em,ativo,link_url,link_label",
                ativo: "eq.true",
                order: "criado_em.desc",
                limit: "100",
            });
            const response = await fetch(`${config.SUPABASE_URL}/rest/v1/avisos_globais?${query}`, {
                headers: {
                    apikey: config.SUPABASE_SERVICE_ROLE_KEY,
                    Authorization: `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`,
                },
            });
            const avisos = await readJson(response);
            if (!response.ok || !Array.isArray(avisos)) {
                console.error("Falha ao consultar avisos administrativos:", avisos);
                const failure = getAnnouncementStorageError(avisos);
                return sendError(res, failure.status, failure.message);
            }
            return res.status(200).json({ avisos });
        }

        const input = parseBody(req.body);
        if (!input) return sendError(res, 400, "Dados inválidos.");

        if (req.method === "PATCH") {
            const id = String(input.id || "");
            if (!/^(?:\d{1,20}|[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(id)) {
                return sendError(res, 400, "Aviso inválido.");
            }
            const query = new URLSearchParams({ id: `eq.${id}`, ativo: "eq.true" });
            const response = await fetch(`${config.SUPABASE_URL}/rest/v1/avisos_globais?${query}`, {
                method: "PATCH",
                headers: {
                    apikey: config.SUPABASE_SERVICE_ROLE_KEY,
                    Authorization: `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`,
                    "Content-Type": "application/json",
                    Prefer: "return=representation",
                },
                body: JSON.stringify({ ativo: false }),
            });
            const rows = await readJson(response);
            if (!response.ok || !Array.isArray(rows)) {
                console.error("Falha ao encerrar aviso:", rows);
                const failure = getAnnouncementStorageError(rows);
                return sendError(res, failure.status, failure.message);
            }
            if (!rows.length) return sendError(res, 404, "O aviso não foi encontrado ou já foi encerrado.");
            return res.status(200).json({ message: "Aviso encerrado." });
        }

        const categoria = String(input.categoria || "").trim().toUpperCase();
        const titulo = String(input.titulo || "").trim();
        const descricao = String(input.descricao || "").trim();
        const expiraEm = new Date(String(input.expiraEm || ""));
        const linkUrl = String(input.linkUrl || "").trim();
        const linkLabel = String(input.linkLabel || "").trim();

        if (!ANNOUNCEMENT_CATEGORIES.has(categoria)) {
            return sendError(res, 400, "Selecione um tema válido para o aviso.");
        }
        if (titulo.length < 3 || titulo.length > 120) {
            return sendError(res, 400, "O título deve ter entre 3 e 120 caracteres.");
        }
        if (!descricao || descricao.length > 2000) {
            return sendError(res, 400, "A descrição é obrigatória e deve ter até 2.000 caracteres.");
        }
        if (!Number.isFinite(expiraEm.getTime()) || expiraEm.getTime() <= Date.now()) {
            return sendError(res, 400, "Defina uma data e hora de encerramento futuras.");
        }
        if (linkUrl) {
            try {
                const url = new URL(linkUrl);
                if (url.protocol !== "https:" || !url.hostname || linkUrl.length > 2048) {
                    return sendError(res, 400, "O link deve ser uma URL HTTPS válida.");
                }
            } catch {
                return sendError(res, 400, "O link deve ser uma URL HTTPS válida.");
            }
            if (linkLabel.length > 80) {
                return sendError(res, 400, "O texto do link deve ter até 80 caracteres.");
            }
        }

        const response = await fetch(`${config.SUPABASE_URL}/rest/v1/avisos_globais`, {
            method: "POST",
            headers: {
                apikey: config.SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": "application/json",
                Prefer: "return=representation",
            },
            body: JSON.stringify({
                categoria,
                titulo,
                descricao,
                expira_em: expiraEm.toISOString(),
                ativo: true,
                link_url: linkUrl || null,
                link_label: linkUrl ? linkLabel || "Acessar link" : null,
            }),
        });
        const rows = await readJson(response);
        if (!response.ok || !Array.isArray(rows) || !rows.length) {
            console.error("Falha ao criar aviso:", rows);
            const failure = getAnnouncementStorageError(rows);
            return sendError(res, failure.status, failure.message);
        }
        return res.status(201).json({ aviso: rows[0] });
    } catch (error) {
        console.error("Erro ao administrar avisos:", error);
        const failure = getAnnouncementStorageError(error);
        return sendError(res, failure.status, failure.message);
    }
};
