const { createHash } = require("node:crypto");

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

function loginEmail(cnpj, codigo) {
    const digest = createHash("sha256")
        .update(`${cnpj}:${codigo.trim().toUpperCase()}`)
        .digest("hex");
    return `u-${digest}@auth.yase-pro.invalid`;
}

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
        console.error("Configuração incompleta para o provisionamento do proprietário.");
        return sendError(res, 500, "O provisionamento ainda não está configurado no servidor.");
    }

    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) {
        return sendError(res, 403, "Origem não autorizada.");
    }

    const authorization = req.headers.authorization || "";
    const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return sendError(res, 401, "Faça login como proprietário.");

    let sessionResponse;
    try {
        sessionResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
            },
        });
    } catch (error) {
        console.error("Falha ao validar a sessão do proprietário:", error);
        return sendError(res, 502, "Não foi possível validar a sessão.");
    }

    const authenticatedUser = await readJson(sessionResponse);
    if (!sessionResponse.ok || authenticatedUser?.id !== OWNER_AUTH_USER_ID) {
        return sendError(res, 403, "Esta conta não tem autorização para criar empresas.");
    }

    if (req.method === "GET") return res.status(200).json({ authorized: true });

    let input = req.body;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch {
            return sendError(res, 400, "Dados inválidos.");
        }
    }

    const cnpj = String(input?.cnpj || "").replace(/\D/g, "");
    const nomeFantasia = String(input?.nomeFantasia || "").trim();
    const razaoSocial = String(input?.razaoSocial || "").trim();
    const observacoesAdmin = String(input?.observacoesAdmin || "").trim();
    const nomeGestor = String(input?.nomeGestor || "").trim();
    const codigoId = String(input?.codigoId || "").trim().toUpperCase();
    const senha = String(input?.senha || "");

    if (!isValidCnpj(cnpj)) return sendError(res, 400, "Informe um CNPJ válido.");
    if (nomeFantasia.length < 2 || nomeFantasia.length > 120) {
        return sendError(res, 400, "Informe um nome fantasia válido.");
    }
    if (razaoSocial.length > 160) {
        return sendError(res, 400, "A razão social deve ter no máximo 160 caracteres.");
    }
    if (observacoesAdmin.length > 500) {
        return sendError(res, 400, "As observações devem ter no máximo 500 caracteres.");
    }
    if (nomeGestor.length < 2 || nomeGestor.length > 120) {
        return sendError(res, 400, "Informe o nome do gestor.");
    }
    if (!/^[A-Z0-9._-]{3,40}$/.test(codigoId)) {
        return sendError(res, 400, "O código deve ter de 3 a 40 caracteres: letras, números, ponto, traço ou sublinhado.");
    }
    if (senha.length < 12 || senha.length > 128) {
        return sendError(res, 400, "A senha inicial deve ter entre 12 e 128 caracteres.");
    }

    let createdAuthUserId;
    let createdCompanyId;

    try {
        const authUserResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
            method: "POST",
            headers: {
                apikey: SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": "application/json",
                "x-admin-actor-id": authenticatedUser.id,
                "x-admin-actor-name": "Proprietário",
            },
            body: JSON.stringify({
                email: loginEmail(cnpj, codigoId),
                password: senha,
                email_confirm: true,
                app_metadata: { nivel_permissao: "Gestor" },
            }),
        });
        const authUserResult = await readJson(authUserResponse);
        if (!authUserResponse.ok || !authUserResult?.id) {
            if (authUserResponse.status === 422) {
                return sendError(res, 409, "Já existe uma conta associada a esse CNPJ e código de gestor.");
            }
            console.error("Não foi possível criar o usuário Auth:", authUserResult);
            return sendError(res, 502, "Não foi possível criar a conta do gestor.");
        }
        createdAuthUserId = authUserResult.id;

        const provisionResponse = await fetch(`${SUPABASE_URL}/rest/v1/rpc/provision_company_with_manager`, {
            method: "POST",
            headers: {
                apikey: SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                p_cnpj: cnpj,
                p_nome_fantasia: nomeFantasia,
                p_nome_gestor: nomeGestor,
                p_codigo_id: codigoId,
                p_auth_user_id: createdAuthUserId,
            }),
        });
        const provisionResult = await readJson(provisionResponse);
        if (!provisionResponse.ok || !provisionResult?.empresa_id || !provisionResult?.usuario_id) {
            const duplicate = provisionResponse.status === 409
                || provisionResult?.code === "23505"
                || /duplicate key|já cadastrado|ja cadastrado/i.test(provisionResult?.message || "");
            if (!duplicate) console.error("Falha ao criar empresa e gestor:", provisionResult);
            await deleteAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdAuthUserId);
            return sendError(res, duplicate ? 409 : 502, duplicate
                ? "Esse CNPJ já está cadastrado."
                : "Não foi possível concluir o cadastro da empresa.");
        }
        createdCompanyId = provisionResult.empresa_id;

        if (razaoSocial || observacoesAdmin) {
            const extraCompanyFields = {};
            if (razaoSocial) extraCompanyFields.razao_social = razaoSocial;
            if (observacoesAdmin) extraCompanyFields.observacoes_admin = observacoesAdmin;
            try {
                await fetch(`${SUPABASE_URL}/rest/v1/empresas?id=eq.${encodeURIComponent(createdCompanyId)}`, {
                    method: "PATCH",
                    headers: {
                        apikey: SUPABASE_SERVICE_ROLE_KEY,
                        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify(extraCompanyFields),
                });
            } catch (extraErr) {
                console.warn("Campos adicionais opcionais da empresa não gravados:", extraErr?.message || extraErr);
            }
        }

        const metadataResponse = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${createdAuthUserId}`, {
            method: "PUT",
            headers: {
                apikey: SUPABASE_SERVICE_ROLE_KEY,
                Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                app_metadata: {
                    empresa_id: createdCompanyId,
                    nivel_permissao: "Gestor",
                },
            }),
        });
        const metadataResult = await readJson(metadataResponse);
        if (!metadataResponse.ok) {
            console.error("Falha ao configurar o usuário provisionado:", metadataResult);
            await rollbackProvisioning(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdCompanyId);
            await deleteAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdAuthUserId);
            return sendError(res, 502, "Não foi possível finalizar as permissões do gestor.");
        }

        return res.status(201).json({
            empresa: { id: createdCompanyId, cnpj, nomeFantasia, razaoSocial: razaoSocial || nomeFantasia },
            gestor: { id: provisionResult.usuario_id, nome: nomeGestor, codigoId },
        });
    } catch (error) {
        console.error("Erro no provisionamento de empresa:", error);
        if (createdCompanyId) {
            await rollbackProvisioning(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdCompanyId);
        }
        if (createdAuthUserId) {
            await deleteAuthUser(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, createdAuthUserId);
        }
        return sendError(res, 502, "O servidor não conseguiu concluir o cadastro.");
    }
};

async function deleteAuthUser(url, serviceKey, userId) {
    try {
        const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
            method: "DELETE",
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
            },
        });
        if (!response.ok) console.error("Falha ao remover usuário Auth após erro de provisionamento.");
    } catch (error) {
        console.error("Falha ao remover usuário Auth após erro de provisionamento:", error);
    }
}

async function rollbackProvisioning(url, serviceKey, companyId) {
    try {
        const response = await fetch(`${url}/rest/v1/rpc/rollback_company_provisioning`, {
            method: "POST",
            headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ p_empresa_id: companyId }),
        });
        if (!response.ok) console.error("Falha ao reverter o cadastro da empresa.");
    } catch (error) {
        console.error("Falha ao reverter o cadastro da empresa:", error);
    }
}
