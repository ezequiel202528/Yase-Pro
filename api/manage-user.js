const { randomUUID } = require("node:crypto");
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
    if (!response.ok) throw new Error(data?.message || `Falha ao consultar ${table}.`);
    return data || [];
}

async function removeAuthUser(url, serviceKey, userId) {
    const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
        method: "DELETE",
        headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
        },
    });
    if (!response.ok && response.status !== 404) {
        throw new Error("Não foi possível remover a conta de autenticação.");
    }
}

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return sendError(res, 405, "Método não permitido.");
    }

    const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
        console.error("Configuração incompleta para o gerenciamento de usuários.");
        return sendError(res, 500, "O gerenciamento de usuários ainda não está configurado.");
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

    const action = String(input?.action || "");
    const userId = String(input?.userId || "");
    if (!["reset_password", "delete"].includes(action)) {
        return sendError(res, 400, "Ação de gerenciamento inválida.");
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
        return sendError(res, 400, "Usuário inválido.");
    }

    const newPassword = String(input?.newPassword || "");
    if (action === "reset_password" && (newPassword.length < 12 || newPassword.length > 128)) {
        return sendError(res, 400, "A nova senha deve ter entre 12 e 128 caracteres.");
    }

    try {
        const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
        const authenticatedUser = await readJson(authResponse);
        if (!authResponse.ok || !authenticatedUser?.id) {
            return sendError(res, 401, "Sua sessão expirou. Entre novamente.");
        }

        const managerProfiles = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
            select: "id,empresa_id,nome_completo,nivel_permissao,status",
            auth_user_id: `eq.${authenticatedUser.id}`,
            limit: "2",
        });
        if (
            managerProfiles.length !== 1
            || !managerProfiles[0].empresa_id
            || String(managerProfiles[0].status || "").toLowerCase() === "bloqueado"
            || !["gestor", "gerente", "admin"].includes(
                String(managerProfiles[0].nivel_permissao || "").toLowerCase(),
            )
        ) {
            return sendError(res, 403, "Somente um gestor ativo pode gerenciar usuários.");
        }

        const manager = managerProfiles[0];
        const targetProfiles = await fetchRows(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, "usu_arios", {
            select: "id,empresa_id,auth_user_id,nome_completo,nivel_permissao",
            id: `eq.${userId}`,
            empresa_id: `eq.${manager.empresa_id}`,
            limit: "2",
        });
        if (targetProfiles.length !== 1) return sendError(res, 404, "Usuário não encontrado nesta empresa.");

        const target = targetProfiles[0];
        if (action === "reset_password") {
            if (target.auth_user_id) {
                const updateResponse = await fetch(
                    `${SUPABASE_URL}/auth/v1/admin/users/${target.auth_user_id}`,
                    {
                        method: "PUT",
                        headers: {
                            apikey: SUPABASE_SERVICE_ROLE_KEY,
                            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                            "Content-Type": "application/json",
                            "x-admin-actor-id": authenticatedUser.id,
                            "x-admin-actor-name": manager.nome_completo || "Gestor",
                        },
                        body: JSON.stringify({ password: newPassword }),
                    },
                );
                const updateResult = await readJson(updateResponse);
                if (!updateResponse.ok) {
                    console.error("Falha ao redefinir senha de usuário:", updateResult);
                    return sendError(res, 502, "Não foi possível atualizar a senha no Supabase Auth.");
                }
            } else {
                const createResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
                    method: "POST",
                    headers: {
                        apikey: SUPABASE_SERVICE_ROLE_KEY,
                        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        email: `u-${randomUUID()}@auth.yase-pro.invalid`,
                        password: newPassword,
                        email_confirm: true,
                        app_metadata: {
                            empresa_id: target.empresa_id,
                            nivel_permissao: target.nivel_permissao || "Operador",
                        },
                    }),
                });
                const createdAuthUser = await readJson(createResponse);
                if (!createResponse.ok || !createdAuthUser?.id) {
                    console.error("Falha ao criar conta Auth para usuário legado:", createdAuthUser);
                    return sendError(res, 502, "Não foi possível criar a conta de autenticação.");
                }

                const linkResponse = await fetch(
                    `${SUPABASE_URL}/rest/v1/usu_arios?id=eq.${encodeURIComponent(userId)}&empresa_id=eq.${encodeURIComponent(manager.empresa_id)}&auth_user_id=is.null`,
                    {
                        method: "PATCH",
                        headers: {
                            apikey: SUPABASE_SERVICE_ROLE_KEY,
                            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                            "Content-Type": "application/json",
                            "x-admin-actor-id": authenticatedUser.id,
                            "x-admin-actor-name": manager.nome_completo || "Gestor",
                            Prefer: "return=representation",
                        },
                        body: JSON.stringify({
                            auth_user_id: createdAuthUser.id,
                            senha: `AUTH_ONLY:${randomUUID()}`,
                        }),
                    },
                );
                const linkedProfiles = await readJson(linkResponse);
                if (!linkResponse.ok || !Array.isArray(linkedProfiles) || linkedProfiles.length !== 1) {
                    try {
                        await removeAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdAuthUser.id);
                    } catch (cleanupError) {
                        console.error("Falha ao remover conta Auth sem perfil:", cleanupError);
                    }
                    console.error("Falha ao vincular usuário legado ao Supabase Auth:", linkedProfiles);
                    return sendError(res, 409, "Não foi possível vincular a conta. Atualize a lista e tente novamente.");
                }
            }

            await insertAdminActivity(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
                company_id: manager.empresa_id,
                actor_auth_user_id: authenticatedUser.id,
                actor_name: manager.nome_completo || "Gestor",
                source: "data",
                action: "PASSWORD_RESET",
                entity_table: "usu_arios",
                record_id: target.id,
            });
            return res.status(200).json({ message: "Senha atualizada com sucesso." });
        }

        if (target.id === manager.id || target.auth_user_id === authenticatedUser.id) {
            return sendError(res, 400, "Não é permitido excluir o próprio usuário gestor.");
        }

        if (target.auth_user_id) {
            await removeAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, target.auth_user_id);
        }

        const deleteResponse = await fetch(
            `${SUPABASE_URL}/rest/v1/usu_arios?id=eq.${encodeURIComponent(userId)}&empresa_id=eq.${encodeURIComponent(manager.empresa_id)}`,
            {
                method: "DELETE",
                headers: {
                    apikey: SUPABASE_SERVICE_ROLE_KEY,
                    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                    "x-admin-actor-id": authenticatedUser.id,
                    "x-admin-actor-name": manager.nome_completo || "Gestor",
                    Prefer: "return=representation",
                },
            },
        );
        const deletedProfiles = await readJson(deleteResponse);
        if (!deleteResponse.ok || !Array.isArray(deletedProfiles) || deletedProfiles.length !== 1) {
            console.error("Conta Auth removida, mas falhou ao excluir o perfil:", deletedProfiles);
            return sendError(res, 502, "A conta Auth foi removida, mas o perfil não. Tente excluir novamente.");
        }

        return res.status(200).json({ message: "Usuário excluído com sucesso." });
    } catch (error) {
        console.error("Erro no gerenciamento de usuário:", error);
        return sendError(res, 502, error.message || "Não foi possível gerenciar o usuário.");
    }
};
