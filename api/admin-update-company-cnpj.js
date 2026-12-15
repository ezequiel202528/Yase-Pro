const { getServiceKeyHeaders, insertAdminActivity } = require("../lib/admin-activity");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sendError(res, status, message) {
    return res.status(status).json({ error: message });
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
        console.error("Configuração incompleta para alterar CNPJ da unidade.");
        return sendError(res, 500, "A alteração de CNPJ ainda não está configurada no servidor.");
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

    const companyId = String(input.companyId || input.company_id || "").trim();
    const newCnpj = String(input.newCnpj || input.cnpj || "").replace(/\D/g, "");
    if (!UUID_PATTERN.test(companyId)) {
        return sendError(res, 400, "Unidade inválida.");
    }
    if (!validCnpj(newCnpj)) {
        return sendError(res, 400, "Digite um CNPJ válido com 14 dígitos e dígitos verificadores corretos.");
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
            return sendError(res, 403, "Esta conta não pode alterar o CNPJ das unidades.");
        }

        const query = new URLSearchParams({ id: `eq.${companyId}` });
        const updateResponse = await fetch(`${SUPABASE_URL}/rest/v1/empresas?${query}`, {
            method: "PATCH",
            headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                "Content-Type": "application/json",
                Prefer: "return=representation",
            }),
            body: JSON.stringify({ cnpj: newCnpj }),
        });
        const updatedRows = await readJson(updateResponse);

        if (!updateResponse.ok || !Array.isArray(updatedRows)) {
            console.error("Falha ao atualizar CNPJ no Supabase:", {
                status: updateResponse.status,
                code: updatedRows?.code,
                message: updatedRows?.message,
            });
            if (updateResponse.status === 409 || updatedRows?.code === "23505") {
                return sendError(res, 409, "Este CNPJ já está cadastrado em outra unidade.");
            }
            return sendError(res, 502, "Não foi possível atualizar o CNPJ no banco de dados.");
        }
        if (updatedRows.length !== 1) {
            return sendError(res, 404, "Unidade não encontrada.");
        }

        try {
            await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
                company_id: companyId,
                actor_auth_user_id: authenticatedUser.id,
                actor_name: "Proprietário",
                source: "data",
                action: "COMPANY_CNPJ_UPDATE",
                entity_table: "empresas",
                record_id: companyId,
            });
        } catch (auditError) {
            console.error("Falha ao registrar auditoria da alteração de CNPJ:", auditError);
        }

        return res.status(200).json({ empresa: updatedRows[0] });
    } catch (error) {
        console.error("Erro ao alterar CNPJ da unidade:", error);
        return sendError(res, 502, "Não foi possível concluir a alteração do CNPJ.");
    }
};