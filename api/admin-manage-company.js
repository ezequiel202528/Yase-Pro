const { getServiceKeyHeaders, insertAdminActivity } = require("../lib/admin-activity");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

function isValidCnpj(cnpj) {
    if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;

    const calculateDigit = (base, weights) => {
        const sum = base
            .split("")
            .reduce((total, digit, index) => total + Number(digit) * weights[index], 0);
        const remainder = sum % 11;
        return remainder < 2 ? 0 : 11 - remainder;
    };

    const firstDigit = calculateDigit(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const secondDigit = calculateDigit(cnpj.slice(0, 12) + firstDigit, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return cnpj.endsWith(`${firstDigit}${secondDigit}`);
}

function formatCnpjDigits(digits) {
    return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

async function fetchRows(url, serviceKey, table, filters) {
    const query = new URLSearchParams(filters);
    const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
        headers: getServiceKeyHeaders(serviceKey),
    });
    const data = await readJson(response);
    if (!response.ok || !Array.isArray(data)) {
        const error = new Error(data?.message || `Falha ao consultar ${table}.`);
        error.code = data?.code;
        error.upstreamStatus = response.status;
        throw error;
    }
    return data;
}

async function deleteScopedRows(url, serviceKey, table, filterColumn, companyId) {
    const query = new URLSearchParams({
        [filterColumn]: `eq.${companyId}`,
    });
    const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
        method: "DELETE",
        headers: getServiceKeyHeaders(serviceKey, { Prefer: "return=minimal" }),
    });
    if (response.ok) return;

    const payload = await readJson(response);
    if (response.status === 404 || ["42P01", "PGRST205", "42703", "PGRST204"].includes(payload?.code)) {
        return;
    }
    const error = new Error(payload?.message || `Falha ao limpar registros em ${table}.`);
    error.code = payload?.code;
    error.table = table;
    error.upstreamStatus = response.status;
    throw error;
}

async function logOwnerAction(url, serviceKey, { companyId, actorId, action, page = "/AdminEmpresas.html", recordId = null }) {
    try {
        await insertAdminActivity(url, serviceKey, {
            company_id: companyId,
            actor_auth_user_id: actorId,
            actor_name: "Proprietário",
            source: "admin",
            action,
            entity_table: "empresas",
            record_id: recordId || companyId,
            page,
        });
    } catch (error) {
        console.warn("Falha não-crítica ao gravar auditoria de empresa:", error?.message || error);
    }
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "PATCH" && req.method !== "DELETE") {
        res.setHeader("Allow", "PATCH, DELETE");
        return sendError(res, 405, "Método não permitido.");
    }

    const {
        SUPABASE_URL,
        SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_ROLE_KEY,
        OWNER_AUTH_USER_ID,
    } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !OWNER_AUTH_USER_ID) {
        console.error("Configuração incompleta para gestão administrativa de empresas.");
        return sendError(res, 500, "A gestão de empresas ainda não está configurada no servidor.");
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

    let authenticatedUser;
    try {
        const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
        authenticatedUser = await readJson(authResponse);
        if (!authResponse.ok || authenticatedUser?.id !== OWNER_AUTH_USER_ID) {
            return sendError(res, 403, "Esta conta não tem autorização para gerenciar empresas.");
        }
    } catch (error) {
        console.error("Falha ao validar sessão do proprietário:", error);
        return sendError(res, 502, "Não foi possível validar a sessão.");
    }

    let input = req.body;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch {
            return sendError(res, 400, "Dados inválidos.");
        }
    }

    const companyId = String(input?.companyId || req.query?.companyId || "").trim();
    if (!UUID_PATTERN.test(companyId)) {
        return sendError(res, 400, "Identificador da empresa inválido.");
    }

    try {
        const existingRows = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", {
            select: "*",
            id: `eq.${companyId}`,
            limit: "2",
        });
        if (existingRows.length !== 1) {
            return sendError(res, 404, "Empresa não encontrada.");
        }
        const currentCompany = existingRows[0];

        if (req.method === "DELETE") {
            const confirmCnpj = String(input?.confirmCnpj || "").replace(/\D/g, "");
            const actualCnpj = String(currentCompany.cnpj || "").replace(/\D/g, "");
            if (!confirmCnpj || confirmCnpj !== actualCnpj) {
                return sendError(res, 400, "Confirme o CNPJ completo da unidade para excluir.");
            }

            const companyUsers = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
                select: "id,auth_user_id",
                empresa_id: `eq.${companyId}`,
            });

            const authIdsToDelete = Array.from(new Set(
                companyUsers
                    .map((u) => u.auth_user_id)
                    .filter((uid) => uid && uid !== OWNER_AUTH_USER_ID),
            ));

            const tablesByEmpresaId = [
                "impressao_etiquetas_lotes",
                "etiquetas_lotes",
                "cargas",
                "itens_os",
                "ordens_servico",
                "rem_essas",
                "clientes",
                "usu_arios",
            ];

            for (const table of tablesByEmpresaId) {
                await deleteScopedRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, table, "empresa_id", companyId);
            }
            await deleteScopedRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "admin_activity", "company_id", companyId);

            const delCompanyResponse = await fetch(
                `${SUPABASE_URL}/rest/v1/empresas?id=eq.${encodeURIComponent(companyId)}`,
                {
                    method: "DELETE",
                    headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                        Prefer: "return=minimal",
                    }),
                },
            );

            if (!delCompanyResponse.ok) {
                const delPayload = await readJson(delCompanyResponse);
                console.error("Falha ao excluir empresa:", delPayload);
                if (delPayload?.code === "23503") {
                    return sendError(
                        res,
                        409,
                        "Não foi possível excluir porque ainda existem registros vinculados em outra tabela no banco.",
                    );
                }
                return sendError(res, 502, "Não foi possível excluir a empresa.");
            }

            for (const uid of authIdsToDelete) {
                try {
                    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${uid}`, {
                        method: "DELETE",
                        headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY),
                    });
                } catch (authDelError) {
                    console.warn("Falha ao excluir usuário Auth vinculado à empresa excluída:", authDelError);
                }
            }

            return res.status(200).json({
                deleted: true,
                id: companyId,
                nomeFantasia: currentCompany.nome_fantasia,
                removedUsers: authIdsToDelete.length,
            });
        }

        // PATCH
        const action = String(input?.action || "update").trim();
        let updatePayload = {};
        let auditAction = "EMPRESA_ATUALIZADA";

        if (action === "set_status") {
            const nextStatus = String(input?.status || "").trim().toLowerCase();
            if (!["ativo", "bloqueado"].includes(nextStatus)) {
                return sendError(res, 400, "Status inválido. Use ativo ou bloqueado.");
            }
            const motivo = String(input?.motivoBloqueio || "").trim().slice(0, 300);
            updatePayload = {
                status: nextStatus,
                motivo_bloqueio: nextStatus === "bloqueado" ? (motivo || null) : null,
                bloqueado_em: nextStatus === "bloqueado" ? new Date().toISOString() : null,
            };
            auditAction = nextStatus === "bloqueado" ? "EMPRESA_BLOQUEADA" : "EMPRESA_REATIVADA";
        } else if (action === "update") {
            const nomeFantasia = String(input?.nomeFantasia ?? currentCompany.nome_fantasia ?? "").trim();
            if (nomeFantasia.length < 2 || nomeFantasia.length > 120) {
                return sendError(res, 400, "Informe um nome fantasia válido (2 a 120 caracteres).");
            }
            updatePayload.nome_fantasia = nomeFantasia;

            if (input?.razaoSocial !== undefined) {
                const razaoSocial = String(input.razaoSocial || "").trim();
                if (razaoSocial.length > 160) {
                    return sendError(res, 400, "A razão social deve ter no máximo 160 caracteres.");
                }
                updatePayload.razao_social = razaoSocial || null;
            }

            if (input?.cnpj !== undefined) {
                const nextCnpj = String(input.cnpj || "").replace(/\D/g, "");
                if (!isValidCnpj(nextCnpj)) {
                    return sendError(res, 400, "Informe um CNPJ válido com 14 dígitos.");
                }
                const currentDigits = String(currentCompany.cnpj || "").replace(/\D/g, "");
                if (nextCnpj !== currentDigits) {
                    const formatted = formatCnpjDigits(nextCnpj);
                    const [byDigits, byFormatted] = await Promise.all([
                        fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", {
                            select: "id",
                            cnpj: `eq.${nextCnpj}`,
                            id: `neq.${companyId}`,
                            limit: "1",
                        }),
                        fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "empresas", {
                            select: "id",
                            cnpj: `eq.${formatted}`,
                            id: `neq.${companyId}`,
                            limit: "1",
                        }),
                    ]);
                    if (byDigits.length > 0 || byFormatted.length > 0) {
                        return sendError(res, 409, "Já existe outra empresa cadastrada com este CNPJ.");
                    }
                    updatePayload.cnpj = nextCnpj;
                }
            }

            if (input?.observacoesAdmin !== undefined) {
                const obs = String(input.observacoesAdmin || "").trim();
                if (obs.length > 500) {
                    return sendError(res, 400, "As observações administrativas devem ter no máximo 500 caracteres.");
                }
                updatePayload.observacoes_admin = obs || null;
            }

            if (input?.status !== undefined) {
                const nextStatus = String(input.status || "").trim().toLowerCase();
                if (!["ativo", "bloqueado"].includes(nextStatus)) {
                    return sendError(res, 400, "Status inválido.");
                }
                const motivo = String(input?.motivoBloqueio ?? currentCompany.motivo_bloqueio ?? "").trim().slice(0, 300);
                updatePayload.status = nextStatus;
                updatePayload.motivo_bloqueio = nextStatus === "bloqueado" ? (motivo || null) : null;
                updatePayload.bloqueado_em = nextStatus === "bloqueado"
                    ? (currentCompany.bloqueado_em || new Date().toISOString())
                    : null;
            }
        } else {
            return sendError(res, 400, "Ação administrativa inválida.");
        }

        const patchResponse = await fetch(
            `${SUPABASE_URL}/rest/v1/empresas?id=eq.${encodeURIComponent(companyId)}`,
            {
                method: "PATCH",
                headers: getServiceKeyHeaders(SUPABASE_SERVICE_ROLE_KEY, {
                    "Content-Type": "application/json",
                    Prefer: "return=representation",
                }),
                body: JSON.stringify(updatePayload),
            },
        );

        const patchedRows = await readJson(patchResponse);
        if (!patchResponse.ok || !Array.isArray(patchedRows) || patchedRows.length !== 1) {
            const errCode = patchedRows?.code;
            console.error("Falha ao atualizar empresa:", patchedRows);
            if (["42703", "PGRST204"].includes(errCode)) {
                return sendError(
                    res,
                    503,
                    "Colunas de status/bloqueio ainda não existem no Supabase. Execute a migração 20261223200000_empresas_status_bloqueio.sql no SQL Editor.",
                );
            }
            if (patchResponse.status === 409 || errCode === "23505") {
                return sendError(res, 409, "Já existe uma empresa cadastrada com este CNPJ.");
            }
            return sendError(res, 502, "Não foi possível salvar os dados da empresa.");
        }

        await logOwnerAction(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
            companyId,
            actorId: authenticatedUser.id,
            action: auditAction,
        });

        return res.status(200).json({ company: patchedRows[0] });
    } catch (error) {
        console.error("Erro na gestão administrativa da empresa:", error);
        return sendError(res, 502, "Não foi possível concluir a operação na empresa.");
    }
};
