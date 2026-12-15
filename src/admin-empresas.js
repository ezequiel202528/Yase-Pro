const SUPABASE_URL = "https://gzojpxgpgjapsegerscb.supabase.co";
        const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd6b2pweGdwZ2phcHNlZ2Vyc2NiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk4Nzc2MzUsImV4cCI6MjA4NTQ1MzYzNX0.vSaIuKyEuzNEGxFsawugLwtUpwWqYpCMP_a3JfWrY5s";
        const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

        const loginPanel = document.getElementById("loginPanel");
        const companyPanel = document.getElementById("companyPanel");
        const statusMessage = document.getElementById("statusMessage");
        const loginButton = document.getElementById("loginButton");
        const createButton = document.getElementById("createButton");
        let adminClients = [];
        let companyDataRows = [];
        let companyDataAllRows = [];
        let managedUsers = [];
        let passwordUsers = [];
        let statusTargetUserId = "";
        let statusTargetUserName = "";
        let statusTargetNextValue = "";

        function showStatus(message, success) {
            statusMessage.replaceChildren();
            const messageText = document.createElement("span");
            messageText.className = "block whitespace-pre-wrap break-words";
            messageText.textContent = message;
            statusMessage.appendChild(messageText);
            statusMessage.className = success
                ? "fixed bottom-5 right-5 z-[60] max-w-3xl rounded-xl border border-emerald-500/30 bg-emerald-950/95 px-4 py-3 text-sm text-emerald-300 shadow-xl"
                : "fixed bottom-5 right-5 z-[60] max-w-3xl rounded-xl border border-red-500/30 bg-red-950/95 px-4 py-3 text-sm text-red-300 shadow-xl";

            if (!success) {
                const copyButton = document.createElement("button");
                copyButton.type = "button";
                copyButton.className = "mt-2 rounded-lg border border-red-300/30 px-3 py-1 text-xs font-bold text-red-100 transition hover:bg-red-400/10";
                copyButton.textContent = "Copiar erro";
                copyButton.addEventListener("click", async () => {
                    try {
                        await navigator.clipboard.writeText(message);
                        copyButton.textContent = "Erro copiado";
                    } catch {
                        copyButton.textContent = "Selecione o texto e copie";
                    }
                });
                statusMessage.appendChild(copyButton);
            }
        }

        function formatAdminRequestFailure(stage, endpoint, error) {
            const detail = error?.message || String(error || "Erro desconhecido.");
            if (/failed to fetch|networkerror|load failed/i.test(detail)) {
                return `${stage}: o navegador não conseguiu conectar a ${endpoint}. Verifique a URL do serviço, se ele está ativo e os detalhes de rede/CORS no navegador.`;
            }
            return `${stage}: ${detail}`;
        }

        function logAdminRequestFailure(stage, endpoint, error) {
            const detail = error?.message || String(error || "Erro desconhecido.");
            const status = Number.isInteger(error?.status) ? ` HTTP ${error.status}` : "";
            console.error(`[AdminEmpresas] ${stage} - ${endpoint}${status}: ${detail}`);
        }

        async function readApiResponse(response, endpoint = "/api/provision-company") {
            const contentType = response.headers.get("content-type") || "";
            if (!contentType.toLowerCase().includes("json")) {
                const message = response.status === 404
                    ? `A rota ${endpoint} não está publicada nesta implantação da Vercel.`
                    : `A API respondeu em formato inesperado (HTTP ${response.status}).`;
                const error = new Error(message);
                error.status = response.status;
                throw error;
            }

            const result = await response.json();
            if (!response.ok) {
                const error = new Error(result.error || `Falha na API (HTTP ${response.status}).`);
                error.status = response.status;
                throw error;
            }
            return result;
        }

        async function validateOwnerSession(accessToken) {
            const response = await fetch("/api/provision-company", {
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            const result = await readApiResponse(response);
            if (result.authorized !== true) {
                const error = new Error("Esta conta não tem acesso ao painel.");
                error.status = 403;
                throw error;
            }
        }

        async function showOwnerPanel(session) {
            await validateOwnerSession(session.access_token);
            loginPanel.classList.add("hidden");
            companyPanel.classList.remove("hidden");
            statusMessage.classList.add("hidden");
            showAdminView("overview");
            try {
                await loadAdminOverview();
            } catch (error) {
                logAdminRequestFailure("Carregar a visão geral", "/api/admin-overview", error);
                showStatus(
                    formatAdminRequestFailure("Carregar a visão geral", "/api/admin-overview", error),
                    false,
                );
            }
        }

        function escapeHtml(value) {
            return String(value ?? "").replace(/[&<>"']/g, (character) => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[character]);
        }

        function formatCnpj(value) {
            const digits = String(value || "").replace(/\D/g, "");
            if (digits.length !== 14) return value || "—";
            return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
        }

        function renderAdminClients() {
            const tbody = document.getElementById("clientTableBody");
            const resultCount = document.getElementById("clientResultCount");
            const query = document.getElementById("clientSearch").value.trim().toLowerCase();
            const queryDigits = query.replace(/\D/g, "");
            const filteredClients = adminClients.filter((client) => {
                const cnpj = String(client.cnpj || "");
                const name = String(client.nomeFantasia || "").toLowerCase();
                return !query
                    || cnpj.toLowerCase().includes(query)
                    || (queryDigits && cnpj.replace(/\D/g, "").includes(queryDigits))
                    || name.includes(query);
            });

            resultCount.textContent = `${filteredClients.length} de ${adminClients.length}`;
            if (!filteredClients.length) {
                tbody.innerHTML = '<tr><td colspan="6" class="px-5 py-8 text-center text-slate-500">Nenhum cliente encontrado.</td></tr>';
                return;
            }

            tbody.innerHTML = filteredClients.map((client) => `
                <tr class="hover:bg-white/[0.03]">
                    <td class="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-300">${escapeHtml(formatCnpj(client.cnpj))}</td>
                    <td class="px-5 py-4 font-semibold text-white">${escapeHtml(client.nomeFantasia || "—")}</td>
                    <td class="px-5 py-4 text-right text-slate-300">${Number(client.totalUsuarios) || 0}</td>
                    <td class="px-5 py-4 text-right text-emerald-300">${Number(client.usuariosAtivos) || 0}</td>
                    <td class="px-5 py-4 text-right text-rose-300">${Number(client.usuariosBloqueados) || 0}</td>
                    <td class="px-5 py-4 text-right">
                        <button type="button" data-activity-company="${escapeHtml(client.id)}" class="rounded-lg border border-amber-400/30 px-3 py-2 text-[11px] font-bold text-amber-300 transition hover:bg-amber-400/10">Consultar dados</button>
                    </td>
                </tr>
            `).join("");
        }

        function getMatchingActivityClients(rawQuery) {
            const query = String(rawQuery || "").trim().toLowerCase();
            const queryDigits = query.replace(/\D/g, "");
            if (!query) return [];
            return adminClients.filter((client) => {
                const cnpj = String(client.cnpj || "");
                const cnpjDigits = cnpj.replace(/\D/g, "");
                const name = String(client.nomeFantasia || "").toLowerCase();
                return cnpj.toLowerCase().includes(query)
                    || (queryDigits && cnpjDigits.includes(queryDigits))
                    || name.includes(query);
            });
        }

        function syncActivityCompanyByTypedValue() {
            const search = document.getElementById("activityCompanySearch");
            const companyId = document.getElementById("activityCompanyId");
            const rawValue = search.value.trim();
            if (!rawValue) {
                companyId.value = "";
                return;
            }

            const digits = rawValue.replace(/\D/g, "");
            const exactCnpjMatch = digits.length === 14
                ? adminClients.find((client) => String(client.cnpj || "").replace(/\D/g, "") === digits)
                : null;
            const matches = getMatchingActivityClients(rawValue);

            if (exactCnpjMatch) {
                companyId.value = exactCnpjMatch.id;
            } else if (matches.length === 1) {
                companyId.value = matches[0].id;
            } else {
                companyId.value = "";
            }
        }

        function renderActivityCompanyOptions() {
            const search = document.getElementById("activityCompanySearch");
            const companyId = document.getElementById("activityCompanyId");
            const options = document.getElementById("activityCompanyOptions");
            const selectedClient = adminClients.find((client) => client.id === companyId.value);
            if (companyId.value && !selectedClient) {
                companyId.value = "";
                search.value = "";
            }
            if (companyId.value && selectedClient) {
                options.innerHTML = "";
                options.classList.add("hidden");
                search.setAttribute("aria-expanded", "false");
                return;
            }

            const query = search.value.trim();
            const matchingClients = getMatchingActivityClients(query);
            if (!query) {
                options.innerHTML = "";
                options.classList.add("hidden");
                search.setAttribute("aria-expanded", "false");
                return;
            }

            if (!matchingClients.length) {
                options.innerHTML = '<div class="px-3 py-2 text-xs text-slate-400">CNPJ não encontrado.</div>';
                options.classList.remove("hidden");
                search.setAttribute("aria-expanded", "true");
                return;
            }

            options.innerHTML = matchingClients.map((client) => `
                <button type="button" role="option" aria-selected="false" data-select-activity-company="${escapeHtml(client.id)}" class="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/10">
                    <span class="font-mono text-amber-300">${escapeHtml(formatCnpj(client.cnpj))}</span>
                    <span class="ml-2 text-slate-400">${escapeHtml(client.nomeFantasia || "Sem nome fantasia")}</span>
                </button>
            `).join("");
            options.classList.remove("hidden");
            search.setAttribute("aria-expanded", "true");
        }

        function selectActivityCompany(companyId) {
            const client = adminClients.find((item) => item.id === companyId);
            if (!client) return;
            document.getElementById("activityCompanyId").value = client.id;
            document.getElementById("activityCompanySearch").value = formatCnpj(client.cnpj);
            renderActivityCompanyOptions();
        }

        function companyDataTypeLabel(type) {
            return ({
                remittances: "Remessas de selos",
                users: "Usuários cadastrados",
                os: "Ordens de serviço",
            })[type] || "";
        }

        function updateCompanyDataStatusOptions() {
            const type = document.getElementById("companyDataType").value;
            const wrapper = document.getElementById("companyDataStatusFilter");
            const select = document.getElementById("companyDataStatus");
            const osNumberWrapper = document.getElementById("companyOsNumberFilter");
            const osNumberInput = document.getElementById("companyOsNumber");
            const options = type === "remittances"
                ? [["", "Todas as remessas"], ["ABERTO", "Ativas"], ["FECHADO", "Encerradas"]]
                : type === "os"
                    ? [["", "Todas as OS"], ["ABERTA", "Ativas"], ["ENCERRADA", "Encerradas"], ["CANCELADA", "Canceladas"]]
                    : [];
            const selectedValue = select.value;
            wrapper.classList.toggle("hidden", options.length === 0);
            osNumberWrapper.classList.toggle("hidden", type !== "os");
            if (type !== "os") osNumberInput.value = "";
            select.innerHTML = options.map(([value, label]) =>
                `<option value="${value}">${label}</option>`
            ).join("");
            select.value = options.some(([value]) => value === selectedValue)
                ? selectedValue
                : "";
        }

        function displayDataValue(value) {
            if (value === null || value === undefined || value === "") return "—";
            if (typeof value === "object") return JSON.stringify(value);
            return String(value);
        }

        function formatAdminDate(value, includeTime = false) {
            if (!value) return "—";
            const raw = String(value);
            if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
                return raw.split("-").reverse().join("/");
            }
            const date = new Date(raw);
            return Number.isNaN(date.getTime())
                ? raw
                : date.toLocaleString("pt-BR", includeTime
                    ? { dateStyle: "short", timeStyle: "short" }
                    : { dateStyle: "short" });
        }

        function renderObjectRows(records, head, body) {
            if (!records.length) {
                head.innerHTML = "";
                body.innerHTML = '<tr><td class="px-5 py-8 text-center text-slate-500">Nenhum registro encontrado.</td></tr>';
                return;
            }

            const columns = [...new Set(records.flatMap((record) => Object.keys(record)))];
            head.innerHTML = `<tr>${columns.map((column) => `<th class="whitespace-nowrap px-4 py-3">${escapeHtml(column)}</th>`).join("")}</tr>`;
            body.innerHTML = records.map((record) => `
                <tr class="hover:bg-white/[0.03]">
                    ${columns.map((column) => `<td class="max-w-[360px] whitespace-nowrap px-4 py-3 text-xs text-slate-300">${escapeHtml(displayDataValue(record[column]))}</td>`).join("")}
                </tr>
            `).join("");
        }

        function renderRemittanceRows(records, head, body) {
            head.innerHTML = `<tr>
                <th class="px-5 py-3">Cadastro</th>
                <th class="px-5 py-3">Data da remessa</th>
                <th class="px-5 py-3">Prefixo</th>
                <th class="px-5 py-3">Selos</th>
                <th class="px-5 py-3">Quantidade</th>
                <th class="px-5 py-3">Solicitação / NF-e</th>
                <th class="px-5 py-3">Situação</th>
            </tr>`;
            body.innerHTML = records.length ? records.map((remittance) => {
                const status = String(remittance.status_lote || "").toUpperCase();
                const statusLabel = status === "ABERTO" ? "Ativa"
                    : status === "FECHADO" ? "Encerrada" : status || "—";
                return `<tr class="hover:bg-white/[0.03]">
                    <td class="whitespace-nowrap px-5 py-4 text-xs text-slate-400">${escapeHtml(formatAdminDate(remittance.created_at, true))}</td>
                    <td class="whitespace-nowrap px-5 py-4 text-xs text-slate-300">${escapeHtml(formatAdminDate(remittance.data_rec))}</td>
                    <td class="px-5 py-4 font-bold text-amber-300">${escapeHtml(remittance.prefixo || "—")}</td>
                    <td class="whitespace-nowrap px-5 py-4 font-mono text-xs text-slate-300">${escapeHtml(remittance.selo_inicio ?? "—")} – ${escapeHtml(remittance.selo_fim ?? "—")}</td>
                    <td class="px-5 py-4 text-center font-black text-white">${escapeHtml(remittance.qtd_selos ?? "—")}</td>
                    <td class="px-5 py-4 text-slate-300">${escapeHtml(remittance.documento || "—")}</td>
                    <td class="px-5 py-4 font-bold ${status === "ABERTO" ? "text-emerald-300" : status === "FECHADO" ? "text-slate-400" : "text-slate-300"}">${escapeHtml(statusLabel)}</td>
                </tr>`;
            }).join("") : '<tr><td colspan="7" class="px-5 py-8 text-center text-slate-500">Nenhuma remessa encontrada para este CNPJ e situação.</td></tr>';
        }

        function renderOrderItemRows(records, head, body) {
            const difference = (first, second) => {
                if (first === null || first === undefined || first === ""
                    || second === null || second === undefined || second === "") return null;
                const left = Number(first);
                const right = Number(second);
                return Number.isFinite(left) && Number.isFinite(right)
                    ? Number((left - right).toFixed(2))
                    : null;
            };
            const columns = [
                ["ID", (item, index) => index + 1],
                ["Nº Selo", (item) => `${item.prefixo_selo ? `${item.prefixo_selo}-` : ""}${item.selo_inmetro ?? "—"}`],
                ["Nº Cilindro", (item) => item.nr_cilindro || "—"],
                ["NBR", (item) => item.nbr ?? "—"],
                ["Fabricante", (item) => item.fabricante_nome || item.fabricante_id || "—"],
                ["Ano Fab.", (item) => item.ano_fab ?? "—"],
                ["Últ. Reteste", (item) => item.ult_reteste ?? "—"],
                ["Próx. Reteste", (item) => item.prox_reteste ?? "—"],
                ["Próx. Recarga", (item) => item.prox_recarga ?? "—"],
                ["Tipo / Capacidade", (item) => [item.tipo_carga, item.capacidade].filter(Boolean).join(" / ") || "—"],
                ["Operador", (item) => item.usuario_lancamento ?? "—"],
                ["Nível", (item) => item.nivel_manutencao ?? "—"],
                ["Status", (item) => item.status_servico || item.status || "APROVADO"],
                ["P. Vazio", (item) => item.p_vazio_valvula ?? "—"],
                ["P. Cheio", (item) => item.p_cheio_valvula ?? "—"],
                ["P. Atual", (item) => item.p_atual ?? "—"],
                ["% Dif", (item) => item.porcent_dif == null || item.porcent_dif === "" ? "—" : `${item.porcent_dif}%`],
                ["Tara", (item) => item.tara_cilindro ?? "—"],
                ["P. Cil. Vazio", (item) => item.p_cil_vazio_kg ?? "—"],
                ["% Perda", (item) => item.perda_massa_porcent == null || item.perda_massa_porcent === "" ? "—" : `${item.perda_massa_porcent}%`],
                ["Vol.", (item) => item.vol_litros ?? "—"],
                ["DVH", (item) => item.dvh_cubagem ?? item.dvh ?? item.dvm_et ?? "—"],
                ["DVP", (item) => item.dvp_cubagem ?? item.dvp ?? item.dvp_ep ?? "—"],
                ["EE", (item) => item.ee_cubagem ?? item.ee ?? item.ee_resultado ?? difference(item.dvh_cubagem ?? item.dvh ?? item.dvm_et, item.dvp_cubagem ?? item.dvp ?? item.dvp_ep) ?? "—"],
                ["DVM=ET", (item) => item.et_ensaio ?? item.dvm_et ?? "—"],
                ["DVP=EP", (item) => item.ep_ensaio ?? item.dvp_ep ?? "—"],
                ["EE Calc", (item) => item.ee_calculado ?? difference(item.et_ensaio ?? item.dvm_et, item.ep_ensaio ?? item.dvp_ep) ?? "—"],
                ["EP (%)", (item) => item.ep_porcent_final == null || item.ep_porcent_final === "" ? "—" : `${item.ep_porcent_final}%`],
                ["Data Lanç.", (item) => formatAdminDate(item.created_at, true)],
                ["Cód. Barras", (item) => item.cod_barras || "—"],
                ["Lote N2", (item) => item.lote_nitrogenio || "—"],
                ["Ampola", (item) => item.ampola_vinculada || "—"],
                ["Depósito", (item) => item.deposito_galpao || "—"],
                ["Nº Patrimônio", (item) => item.num_patrimonio || "—"],
                ["Local Espec.", (item) => item.local_especifico || item.local_extintor || "—"],
                ["Data Alt.", (item) => item.updated_at ? formatAdminDate(item.updated_at, true) : "—"],
                ["Usuário Alt.", (item) => item.usuario_alteracao || "—"],
            ];
            head.innerHTML = `<tr>${columns.map(([label]) => `<th class="whitespace-nowrap px-4 py-3">${escapeHtml(label)}</th>`).join("")}</tr>`;
            body.innerHTML = records.length ? records.map((item, index) => `
                <tr class="hover:bg-white/[0.03]">
                    ${columns.map(([, getValue]) => `<td class="whitespace-nowrap px-4 py-3 text-xs text-slate-300">${escapeHtml(displayDataValue(getValue(item, index)))}</td>`).join("")}
                </tr>
            `).join("") : '<tr><td colspan="37" class="px-5 py-8 text-center text-slate-500">Nenhum registro lançado nesta OS.</td></tr>';
        }

        function renderOrderHeaderDetails(os) {
            const status = String(os.status || "").trim().toUpperCase();
            const statusLabel = ({ ABERTA: "Ativa", ENCERRADA: "Encerrada", CANCELADA: "Cancelada" })[status]
                || os.status
                || "—";
            const details = [
                ["Número da OS", os.numero_os],
                ["Cliente", os.cliente],
                ["Código do cliente", os.cod_cliente],
                ["Mês de referência", os.mes_referencia],
                ["Data de abertura", formatAdminDate(os.data_abertura, true)],
                ["Data de encerramento", formatAdminDate(os.data_encerramento, true)],
                ["Situação", statusLabel],
            ];
            return details.map(([label, value]) => `
                <div class="rounded-xl border border-white/5 bg-white/[0.03] p-3">
                    <dt class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${escapeHtml(label)}</dt>
                    <dd class="mt-1 break-words text-xs text-slate-200">${escapeHtml(displayDataValue(value))}</dd>
                </div>
            `).join("");
        }

        function renderCompanyData(records, type) {
            const head = document.getElementById("companyDataTableHead");
            const body = document.getElementById("companyDataTableBody");
            companyDataAllRows = records;
            const osNumberFilter = document.getElementById("companyOsNumber").value.trim().toLowerCase();
            const visibleRecords = type === "os" && osNumberFilter
                ? records.filter((os) => String(os.numero_os || "").toLowerCase().includes(osNumberFilter))
                : records;
            companyDataRows = visibleRecords;
            document.getElementById("companyDataCount").textContent = `${visibleRecords.length} registro(s)`;

            if (type === "remittances") {
                renderRemittanceRows(visibleRecords, head, body);
                return;
            }

            if (type === "users") {
                head.innerHTML = `<tr>
                    <th class="px-5 py-3">Nome</th>
                    <th class="px-5 py-3">Código</th>
                    <th class="px-5 py-3">Nível</th>
                    <th class="px-5 py-3">Status</th>
                </tr>`;
                body.innerHTML = visibleRecords.length ? visibleRecords.map((user) => `
                    <tr class="hover:bg-white/[0.03]">
                        <td class="px-5 py-4 font-semibold text-white">${escapeHtml(user.nome_completo || "—")}</td>
                        <td class="px-5 py-4 font-mono text-xs text-slate-300">${escapeHtml(user.codigo_id || "—")}</td>
                        <td class="px-5 py-4 text-slate-300">${escapeHtml(user.nivel_permissao || "—")}</td>
                        <td class="px-5 py-4 text-slate-300">${escapeHtml(user.status || "—")}</td>
                    </tr>
                `).join("") : '<tr><td colspan="4" class="px-5 py-8 text-center text-slate-500">Nenhum usuário cadastrado.</td></tr>';
                return;
            }

            if (type === "os") {
                head.innerHTML = `<tr>
                    <th class="px-5 py-3">Número da OS</th>
                    <th class="px-5 py-3">Cliente</th>
                    <th class="px-5 py-3">Mês de referência</th>
                    <th class="px-5 py-3">Abertura</th>
                    <th class="px-5 py-3">Status</th>
                    <th class="px-5 py-3 text-right">Detalhes</th>
                </tr>`;
                body.innerHTML = visibleRecords.length ? visibleRecords.map((os, index) => `
                    <tr class="hover:bg-white/[0.03]">
                        <td class="px-5 py-4 font-black text-amber-300">#${escapeHtml(os.numero_os || "—")}</td>
                        <td class="px-5 py-4 text-slate-300">${escapeHtml(os.cliente || "—")}</td>
                        <td class="px-5 py-4 text-slate-300">${escapeHtml(os.mes_referencia || "—")}</td>
                        <td class="whitespace-nowrap px-5 py-4 text-xs text-slate-400">${escapeHtml(formatAdminDate(os.data_abertura, true))}</td>
                        <td class="px-5 py-4 text-slate-300">${escapeHtml(({ ABERTA: "Ativa", ENCERRADA: "Encerrada", CANCELADA: "Cancelada" })[String(os.status || "").trim().toUpperCase()] || os.status || "—")}</td>
                        <td class="px-5 py-4 text-right">
                            <button type="button" data-os-index="${index}" class="rounded-lg border border-amber-400/30 px-3 py-2 text-[11px] font-bold text-amber-300 transition hover:bg-amber-400/10">Ver OS e itens</button>
                        </td>
                    </tr>
                `).join("") : '<tr><td colspan="6" class="px-5 py-8 text-center text-slate-500">Nenhuma OS encontrada para este CNPJ e filtro.</td></tr>';
                return;
            }

            renderObjectRows(visibleRecords, head, body);
        }

        async function fetchAdminCompanyData(companyId, type, extra = {}) {
            const { data, error } = await supabaseClient.auth.getSession();
            if (error) throw error;
            if (!data.session) throw new Error("Sua sessão expirou. Entre novamente.");

            const query = new URLSearchParams({
                companyId,
                type,
                ...extra,
            });
            const response = await fetch(`/api/admin-company-data?${query}`, {
                headers: { Authorization: `Bearer ${data.session.access_token}` },
            });
            return readApiResponse(response, "/api/admin-company-data");
        }

        async function fetchCompanyData(type, extra = {}) {
            return fetchAdminCompanyData(
                document.getElementById("activityCompanyId").value,
                type,
                extra,
            );
        }

        function renderManagedUsers() {
            const companyId = document.getElementById("managementCompanyId").value;
            const panel = document.getElementById("managedUsersPanel");
            const emptyState = document.getElementById("managedUsersEmptyState");
            const body = document.getElementById("managedUsersTableBody");
            if (!companyId) {
                panel.classList.add("hidden");
                emptyState.classList.remove("hidden");
                return;
            }

            panel.classList.remove("hidden");
            emptyState.classList.add("hidden");
            const company = adminClients.find((item) => item.id === companyId);
            document.getElementById("managedUsersCompanyTitle").textContent =
                company ? `Usuários — ${company.nomeFantasia || formatCnpj(company.cnpj)}` : "Usuários da unidade";

            const activeCount = managedUsers.filter((user) =>
                String(user.status || "").toLowerCase() !== "bloqueado",
            ).length;
            document.getElementById("managedUsersTotal").textContent = String(managedUsers.length);
            document.getElementById("managedUsersActive").textContent = String(activeCount);
            document.getElementById("managedUsersBlocked").textContent = String(managedUsers.length - activeCount);

            const query = document.getElementById("managedUserSearch").value.trim().toLowerCase();
            const statusFilter = document.getElementById("managedUserStatusFilter").value;
            const roleFilter = document.getElementById("managedUserRoleFilter").value;
            const filteredUsers = managedUsers.filter((user) => {
                const name = String(user.nome_completo || "").toLowerCase();
                const code = String(user.codigo_id || "").toLowerCase();
                const role = String(user.nivel_permissao || "").toLowerCase();
                const status = String(user.status || "").toLowerCase() === "bloqueado" ? "bloqueado" : "ativo";
                const matchesQuery = !query || name.includes(query) || code.includes(query);
                const matchesStatus = !statusFilter || status === statusFilter;
                const matchesRole = !roleFilter
                    || (roleFilter === "vendedor" ? role.includes("vendedor") : role === roleFilter);
                return matchesQuery && matchesStatus && matchesRole;
            });

            document.getElementById("managedUsersResultCount").textContent =
                `${filteredUsers.length} de ${managedUsers.length} usuário(s)`;
            if (!filteredUsers.length) {
                const message = managedUsers.length
                    ? "Nenhum usuário corresponde aos filtros selecionados."
                    : "Esta unidade ainda não possui usuários.";
                body.innerHTML = `<tr><td colspan="5" class="px-5 py-10 text-center text-slate-500">${message}</td></tr>`;
                return;
            }

            body.innerHTML = filteredUsers.map((user) => {
                const blocked = String(user.status || "").toLowerCase() === "bloqueado";
                const name = String(user.nome_completo || "Usuário");
                const initial = name.trim().charAt(0).toUpperCase() || "?";
                const statusClass = blocked
                    ? "border-rose-400/20 bg-rose-400/10 text-rose-300"
                    : "border-emerald-400/20 bg-emerald-400/10 text-emerald-300";
                const statusIcon = blocked ? "fa-lock" : "fa-circle-check";
                const toggleClass = blocked
                    ? "border-emerald-400/20 text-emerald-300 hover:bg-emerald-400/10"
                    : "border-rose-400/20 text-rose-300 hover:bg-rose-400/10";
                const toggleLabel = blocked ? "Reativar" : "Bloquear";
                const toggleIcon = blocked ? "fa-unlock" : "fa-user-lock";
                const nextStatus = blocked ? "ativo" : "bloqueado";
                return `
                    <tr class="transition hover:bg-white/[0.03]">
                        <td class="px-5 py-4">
                            <div class="flex items-center gap-3">
                                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/10 font-black text-amber-300">${escapeHtml(initial)}</span>
                                <div class="min-w-0">
                                    <p class="truncate font-semibold text-white">${escapeHtml(name)}</p>
                                    <p class="mt-1 text-[10px] text-slate-500">ID ${escapeHtml(user.id)}</p>
                                </div>
                            </div>
                        </td>
                        <td class="px-5 py-4 font-mono text-xs text-slate-300">${escapeHtml(user.codigo_id || "—")}</td>
                        <td class="px-5 py-4"><span class="rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1 text-[11px] font-bold text-amber-300">${escapeHtml(user.nivel_permissao || "Operador")}</span></td>
                        <td class="px-5 py-4"><span class="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-bold ${statusClass}"><i class="fa-solid ${statusIcon}"></i>${blocked ? "Bloqueado" : "Ativo"}</span></td>
                        <td class="px-5 py-4">
                            <div class="flex justify-end gap-2">
                                <button type="button" data-reset-user-password="${escapeHtml(user.id)}" aria-label="Redefinir senha de ${escapeHtml(name)}" class="rounded-lg border border-amber-400/20 px-3 py-2 text-[11px] font-bold text-amber-300 transition hover:bg-amber-400/10">
                                    <i class="fa-solid fa-key mr-1"></i>Redefinir senha
                                </button>
                                <button type="button" data-edit-user="${escapeHtml(user.id)}" aria-label="Editar ${escapeHtml(name)}" class="rounded-lg border border-white/10 px-3 py-2 text-[11px] font-bold text-slate-300 transition hover:border-amber-400/30 hover:text-amber-300">
                                    <i class="fa-solid fa-pen-to-square mr-1"></i>Editar
                                </button>
                                <button type="button" data-toggle-user-status="${escapeHtml(user.id)}" data-user-name="${escapeHtml(name)}" data-next-status="${nextStatus}" aria-label="${toggleLabel} usuário ${escapeHtml(name)}" class="rounded-lg border px-3 py-2 text-[11px] font-bold transition ${toggleClass}">
                                    <i class="fa-solid ${toggleIcon} mr-1"></i>${toggleLabel}
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join("");
        }

        async function loadManagedUsers() {
            const companyId = document.getElementById("managementCompanyId").value;
            const body = document.getElementById("managedUsersTableBody");
            if (!companyId) {
                managedUsers = [];
                renderManagedUsers();
                return;
            }

            managedUsers = [];
            renderManagedUsers();
            document.getElementById("managedUsersResultCount").textContent = "Carregando usuários...";
            body.innerHTML = '<tr><td colspan="5" class="px-5 py-10 text-center text-slate-500"><i class="fa-solid fa-circle-notch fa-spin mr-2"></i>Carregando usuários...</td></tr>';
            try {
                const result = await fetchAdminCompanyData(companyId, "users");
                if (document.getElementById("managementCompanyId").value !== companyId) return;
                managedUsers = result.records;
                renderManagedUsers();
            } catch (error) {
                if (document.getElementById("managementCompanyId").value === companyId) {
                    document.getElementById("managedUsersResultCount").textContent = "Falha ao carregar";
                    body.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-rose-300">${escapeHtml(error.message || "Não foi possível carregar os usuários.")}</td></tr>`;
                }
                throw error;
            }
        }

        function syncCompanyPickerByTypedValue(searchId, companyIdInputId) {
            const search = document.getElementById(searchId);
            const companyId = document.getElementById(companyIdInputId);
            const value = search.value.trim();
            if (!value) {
                companyId.value = "";
                return;
            }

            const digits = value.replace(/\D/g, "");
            const exactCnpj = digits.length === 14
                ? adminClients.find((client) => String(client.cnpj || "").replace(/\D/g, "") === digits)
                : null;
            const exactName = adminClients.find((client) =>
                String(client.nomeFantasia || "").trim().toLowerCase() === value.toLowerCase(),
            );
            companyId.value = (exactCnpj || exactName)?.id || "";
        }

        function renderCompanyPickerOptions(searchId, companyIdInputId, optionsId, selectAttribute) {
            const search = document.getElementById(searchId);
            const companyId = document.getElementById(companyIdInputId);
            const options = document.getElementById(optionsId);
            const selectedClient = adminClients.find((client) => client.id === companyId.value);
            const query = search.value.trim();
            if (!query || (companyId.value && selectedClient)) {
                options.innerHTML = "";
                options.classList.add("hidden");
                search.setAttribute("aria-expanded", "false");
                return;
            }

            const matches = getMatchingActivityClients(query);
            options.innerHTML = matches.length
                ? matches.map((client) => `
                    <button type="button" role="option" aria-selected="false" ${selectAttribute}="${escapeHtml(client.id)}" class="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 hover:bg-white/10">
                        <span class="font-mono text-amber-300">${escapeHtml(formatCnpj(client.cnpj))}</span>
                        <span class="ml-2 text-slate-400">${escapeHtml(client.nomeFantasia || "Sem nome fantasia")}</span>
                    </button>
                `).join("")
                : '<div class="px-3 py-2 text-xs text-slate-400">Unidade não encontrada.</div>';
            options.classList.remove("hidden");
            search.setAttribute("aria-expanded", "true");
        }

        function selectCompanyPickerItem(companyId, searchId, companyIdInputId, optionsId) {
            const client = adminClients.find((item) => item.id === companyId);
            if (!client) return null;
            document.getElementById(companyIdInputId).value = client.id;
            document.getElementById(searchId).value =
                `${formatCnpj(client.cnpj)} — ${client.nomeFantasia || "Sem nome fantasia"}`;
            const options = document.getElementById(optionsId);
            options.innerHTML = "";
            options.classList.add("hidden");
            document.getElementById(searchId).setAttribute("aria-expanded", "false");
            return client;
        }

        function syncManagementCompanyByTypedValue() {
            syncCompanyPickerByTypedValue("managementCompanySearch", "managementCompanyId");
        }

        function renderManagementCompanyOptions() {
            renderCompanyPickerOptions(
                "managementCompanySearch",
                "managementCompanyId",
                "managementCompanyOptions",
                "data-select-management-company",
            );
        }

        function selectManagementCompany(companyId) {
            const client = selectCompanyPickerItem(
                companyId,
                "managementCompanySearch",
                "managementCompanyId",
                "managementCompanyOptions",
            );
            if (!client) return;
            loadManagedUsers().catch((error) => {
                showStatus(error.message || "Não foi possível carregar os usuários desta unidade.", false);
            });
        }

        function renderPasswordSelectedUser() {
            const userId = document.getElementById("passwordUserSelect").value;
            const user = passwordUsers.find((item) => String(item.id) === userId);
            const card = document.getElementById("passwordSelectedUserCard");
            const form = document.getElementById("passwordResetForm");
            const emptyState = document.getElementById("passwordUsersEmptyState");
            card.classList.toggle("hidden", !user);
            form.classList.toggle("hidden", !user);
            emptyState.classList.toggle("hidden", Boolean(user));
            if (!user) return;

            const company = adminClients.find((item) => item.id === document.getElementById("passwordCompanyId").value);
            const blocked = String(user.status || "").toLowerCase() === "bloqueado";
            document.getElementById("passwordSelectedUserName").textContent =
                user.nome_completo || "Usuário";
            document.getElementById("passwordSelectedUserDetails").textContent = [
                company?.nomeFantasia || formatCnpj(company?.cnpj),
                `Código: ${user.codigo_id || "—"}`,
                user.nivel_permissao || "Operador",
            ].filter(Boolean).join(" · ");
            const status = document.getElementById("passwordSelectedUserStatus");
            status.className = blocked
                ? "rounded-full border border-rose-400/20 bg-rose-400/10 px-3 py-1 text-[10px] font-bold text-rose-300"
                : "rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-[10px] font-bold text-emerald-300";
            status.textContent = blocked ? "Acesso bloqueado" : "Acesso ativo";
        }

        function updatePasswordLengthStatus() {
            const length = document.getElementById("passwordNewValue").value.length;
            const status = document.getElementById("passwordLengthStatus");
            status.textContent = `${length} / 12 caracteres mínimos`;
            status.className = length >= 12
                ? "mt-2 block text-[11px] text-emerald-300"
                : "mt-2 block text-[11px] text-slate-500";
        }

        function renderPasswordUserOptions() {
            const select = document.getElementById("passwordUserSelect");
            const companyId = document.getElementById("passwordCompanyId").value;
            select.innerHTML = '<option value="">Selecione um usuário</option>' + passwordUsers
                .slice()
                .sort((left, right) => String(left.nome_completo || "").localeCompare(String(right.nome_completo || ""), "pt-BR"))
                .map((user) => {
                    const status = String(user.status || "").toLowerCase() === "bloqueado" ? " · Bloqueado" : "";
                    return `<option value="${escapeHtml(user.id)}">${escapeHtml(user.nome_completo || "Usuário")} · ${escapeHtml(user.codigo_id || "sem código")}${status}</option>`;
                }).join("");
            select.disabled = !companyId || !passwordUsers.length;
            document.getElementById("passwordUserListStatus").textContent = passwordUsers.length
                ? `${passwordUsers.length} usuário(s) encontrado(s).`
                : "Esta unidade ainda não possui usuários.";
            if (!passwordUsers.length) {
                document.querySelector("#passwordUsersEmptyState h3").textContent = "Nenhum usuário nesta unidade";
                document.querySelector("#passwordUsersEmptyState p").textContent =
                    "Selecione outra unidade ou verifique se os usuários já foram cadastrados.";
            }
        }

        let passwordUsersRequest = 0;
        async function loadPasswordUsers(selectedUserId = "") {
            const companyId = document.getElementById("passwordCompanyId").value;
            const select = document.getElementById("passwordUserSelect");
            const requestId = ++passwordUsersRequest;
            passwordUsers = [];
            select.innerHTML = '<option value="">Carregando usuários...</option>';
            select.disabled = true;
            document.getElementById("passwordUserListStatus").textContent = companyId
                ? "Carregando usuários..."
                : "A lista de usuários será carregada após selecionar a unidade.";
            document.getElementById("passwordResetForm").reset();
            updatePasswordLengthStatus();
            renderPasswordSelectedUser();

            if (!companyId) {
                select.innerHTML = '<option value="">Selecione primeiro uma unidade</option>';
                document.getElementById("passwordUsersEmptyState").querySelector("h3").textContent =
                    "Selecione uma unidade e um usuário";
                document.getElementById("passwordUsersEmptyState").querySelector("p").textContent =
                    "A redefinição acontece somente depois que você escolher a conta correta.";
                return;
            }

            try {
                const result = await fetchAdminCompanyData(companyId, "users");
                if (requestId !== passwordUsersRequest
                    || document.getElementById("passwordCompanyId").value !== companyId) return;
                passwordUsers = result.records;
                renderPasswordUserOptions();
                if (passwordUsers.some((user) => String(user.id) === String(selectedUserId))) {
                    select.value = String(selectedUserId);
                    renderPasswordSelectedUser();
                }
                document.getElementById("passwordUsersEmptyState").querySelector("h3").textContent =
                    passwordUsers.length ? "Selecione um usuário" : "Nenhum usuário nesta unidade";
                document.getElementById("passwordUsersEmptyState").querySelector("p").textContent =
                    passwordUsers.length
                        ? "A redefinição acontece somente depois que você escolher a conta correta."
                        : "Selecione outra unidade ou verifique se os usuários já foram cadastrados.";
            } catch (error) {
                if (requestId !== passwordUsersRequest) return;
                select.innerHTML = '<option value="">Falha ao carregar usuários</option>';
                document.getElementById("passwordUserListStatus").textContent =
                    "Não foi possível carregar a lista. Tente novamente.";
                throw error;
            }
        }

        function selectPasswordCompany(companyId) {
            const client = selectCompanyPickerItem(
                companyId,
                "passwordCompanySearch",
                "passwordCompanyId",
                "passwordCompanyOptions",
            );
            if (!client) return;
            loadPasswordUsers().catch((error) => {
                showStatus(error.message || "Não foi possível carregar os usuários desta unidade.", false);
            });
        }

        function openPasswordResetForManagedUser(userId) {
            const user = managedUsers.find((item) => String(item.id) === String(userId));
            const companyId = document.getElementById("managementCompanyId").value;
            if (!user || !companyId) {
                showStatus("Não foi possível identificar o usuário ou a unidade selecionada.", false);
                return;
            }

            const company = selectCompanyPickerItem(
                companyId,
                "passwordCompanySearch",
                "passwordCompanyId",
                "passwordCompanyOptions",
            );
            if (!company) {
                showStatus("A unidade selecionada não está mais disponível. Atualize os dados e tente novamente.", false);
                return;
            }
            showAdminView("passwords", user.id);
        }

        function renderCnpjNotFoundInCard(type) {
            const dataPanel = document.getElementById("companyDataPanel");
            const osDetailPanel = document.getElementById("osDetailPanel");
            const tableWrap = document.getElementById("companyDataTableWrap");
            const head = document.getElementById("companyDataTableHead");
            const body = document.getElementById("companyDataTableBody");

            companyDataRows = [];
            companyDataAllRows = [];
            dataPanel.classList.remove("hidden");
            osDetailPanel.classList.add("hidden");
            tableWrap.classList.remove("hidden");
            document.getElementById("companyDataTitle").textContent = companyDataTypeLabel(type) || "Consulta por CNPJ";
            document.getElementById("companyDataCount").textContent = "0 registro(s)";
            head.innerHTML = "";
            body.innerHTML = '<tr><td class="px-5 py-8 text-center text-slate-500">CNPJ não encontrado.</td></tr>';
        }

        async function loadSelectedCompanyData() {
            const typedSearch = document.getElementById("activityCompanySearch").value.trim();
            const companyId = document.getElementById("activityCompanyId").value;
            const type = document.getElementById("companyDataType").value;
            updateCompanyDataStatusOptions();
            const dataPanel = document.getElementById("companyDataPanel");
            const osDetailPanel = document.getElementById("osDetailPanel");
            const tableWrap = document.getElementById("companyDataTableWrap");

            if (!typedSearch || !type) {
                dataPanel.classList.add("hidden");
                return;
            }

            if (!companyId) {
                renderCnpjNotFoundInCard(type);
                return;
            }

            dataPanel.classList.remove("hidden");
            osDetailPanel.classList.add("hidden");
            tableWrap.classList.remove("hidden");
            const title = companyDataTypeLabel(type);
            document.getElementById("companyDataTitle").textContent = title;
            document.getElementById("companyDataCount").textContent = "Carregando...";
            document.getElementById("companyDataTableBody").innerHTML =
                '<tr><td class="px-5 py-8 text-center text-slate-500">Carregando dados...</td></tr>';

            const status = document.getElementById("companyDataStatus").value;
            try {
                const result = await fetchCompanyData(
                    type,
                    status && ["os", "remittances"].includes(type) ? { status } : {},
                );
                if (document.getElementById("activityCompanyId").value !== companyId
                    || document.getElementById("companyDataType").value !== type) return;
                renderCompanyData(result.records, type);
            } catch (error) {
                if (document.getElementById("activityCompanyId").value === companyId
                    && document.getElementById("companyDataType").value === type) {
                    document.getElementById("companyDataCount").textContent = "Falha ao carregar";
                    document.getElementById("companyDataTableBody").innerHTML = `
                        <tr><td class="px-5 py-8 text-center text-rose-300">
                            ${escapeHtml(error.message || "Não foi possível carregar os dados deste CNPJ.")}
                        </td></tr>`;
                }
                throw error;
            }
        }

        async function showOrderDetails(index) {
            const os = companyDataRows[Number(index)];
            if (!os) return;
            const panel = document.getElementById("osDetailPanel");
            const tableWrap = document.getElementById("companyDataTableWrap");
            const itemsHead = document.getElementById("osItemsTableHead");
            const itemsBody = document.getElementById("osItemsTableBody");
            const osNumber = String(os.numero_os || "");
            if (!osNumber) {
                showStatus("A OS selecionada não possui número para localizar os itens.", false);
                return;
            }

            panel.classList.remove("hidden");
            tableWrap.classList.add("hidden");
            document.getElementById("osDetailTitle").textContent = `OS #${osNumber}`;
            document.getElementById("companyDataCount").textContent = "Carregando itens...";
            document.getElementById("osHeaderDetails").innerHTML = renderOrderHeaderDetails(os);
            itemsBody.innerHTML = '<tr><td class="px-5 py-8 text-center text-slate-500">Carregando itens...</td></tr>';

            const companyId = document.getElementById("activityCompanyId").value;
            const type = document.getElementById("companyDataType").value;
            const result = await fetchCompanyData("os-items", { numeroOs: osNumber });
            if (document.getElementById("activityCompanyId").value !== companyId
                || document.getElementById("companyDataType").value !== type
                || type !== "os") return;
            document.getElementById("companyDataCount").textContent = `${result.records.length} item(ns) na OS`;
            renderOrderItemRows(result.records, itemsHead, itemsBody);
        }

        function openEditUser(userId) {
            const user = managedUsers.find((item) => String(item.id) === String(userId));
            if (!user) {
                showStatus("O usuário selecionado não está mais na lista. Atualize os dados.", false);
                return;
            }

            const permission = document.getElementById("editUserPermission");
            const currentPermission = String(user.nivel_permissao || "Operador");
            if (![...permission.options].some((option) => option.value === currentPermission)) {
                permission.add(new Option(currentPermission, currentPermission));
            }

            document.getElementById("editUserForm").reset();
            document.getElementById("editUserId").value = user.id;
            document.getElementById("editUserName").value = user.nome_completo || "";
            document.getElementById("editUserCode").value = user.codigo_id || "";
            permission.value = currentPermission;
            document.getElementById("editUserStatus").value =
                String(user.status || "").toLowerCase() === "bloqueado" ? "bloqueado" : "ativo";
            document.getElementById("editUserModal").classList.remove("hidden");
            document.getElementById("editUserModal").classList.add("flex");
            document.getElementById("editUserName").focus();
        }

        function closeEditUser() {
            document.getElementById("editUserModal").classList.add("hidden");
            document.getElementById("editUserModal").classList.remove("flex");
            document.getElementById("editUserForm").reset();
        }

        function openUserStatusModal(userId, userName, nextStatus) {
            statusTargetUserId = userId;
            statusTargetUserName = userName;
            statusTargetNextValue = nextStatus;
            const isBlocking = nextStatus === "bloqueado";
            const icon = document.getElementById("userStatusIcon");
            const confirmButton = document.getElementById("confirmUserStatusButton");
            document.getElementById("userStatusTitle").textContent =
                isBlocking ? "Bloquear acesso?" : "Reativar acesso?";
            document.getElementById("userStatusDescription").textContent = isBlocking
                ? `${userName} não poderá entrar no sistema. O perfil e o histórico serão mantidos e o acesso poderá ser reativado depois.`
                : `${userName} voltará a poder entrar no sistema com o código e a senha atuais.`;
            icon.className = isBlocking
                ? "flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-400/10 text-xl text-rose-300"
                : "flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-400/10 text-xl text-emerald-300";
            icon.innerHTML = `<i class="fa-solid ${isBlocking ? "fa-user-lock" : "fa-user-check"}"></i>`;
            confirmButton.className = isBlocking
                ? "rounded-xl bg-rose-500 px-5 py-3 text-xs font-black uppercase tracking-wide text-white transition hover:bg-rose-400 disabled:cursor-wait disabled:opacity-60"
                : "rounded-xl bg-emerald-500 px-5 py-3 text-xs font-black uppercase tracking-wide text-white transition hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-60";
            confirmButton.textContent = isBlocking ? "Bloquear acesso" : "Reativar acesso";
            document.getElementById("userStatusModal").classList.remove("hidden");
            document.getElementById("userStatusModal").classList.add("flex");
            confirmButton.focus();
        }

        function closeUserStatusModal() {
            statusTargetUserId = "";
            statusTargetUserName = "";
            statusTargetNextValue = "";
            document.getElementById("userStatusModal").classList.add("hidden");
            document.getElementById("userStatusModal").classList.remove("flex");
        }

        async function openCompanyData(companyId) {
            selectActivityCompany(companyId);
            document.getElementById("companyDataType").value = "";
            showAdminView("activity");
            try {
                await loadSelectedCompanyData();
            } catch (error) {
                showStatus(error.message || "Não foi possível carregar os dados deste cliente.", false);
            }
        }

        function safeAnnouncementUrl(value) {
            try {
                const url = new URL(String(value || ""));
                return url.protocol === "https:" ? url.href : "";
            } catch {
                return "";
            }
        }

        function renderAdminAnnouncements(announcements) {
            const list = document.getElementById("announcementList");
            const resultCount = document.getElementById("announcementResultCount");
            resultCount.textContent = `${announcements.length} aviso(s)`;
            if (!announcements.length) {
                list.innerHTML = '<p class="px-2 py-6 text-center text-sm text-slate-500">Nenhum aviso publicado.</p>';
                return;
            }

            list.innerHTML = announcements.map((announcement) => {
                const expiresAt = new Date(announcement.expira_em);
                const expired = !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now();
                const active = announcement.ativo && !expired;
                const category = String(announcement.categoria || "AVISO").toUpperCase();
                const link = safeAnnouncementUrl(announcement.link_url);
                return `
                    <article class="rounded-xl border border-white/10 bg-slate-950/40 p-4">
                        <div class="flex flex-wrap items-start justify-between gap-3">
                            <div class="min-w-0 flex-1">
                                <div class="mb-2 flex flex-wrap items-center gap-2">
                                    <span class="rounded-full border border-amber-400/20 bg-amber-400/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-amber-300">${escapeHtml(category)}</span>
                                    <span class="text-[10px] ${active ? "text-emerald-300" : "text-slate-500"}">${active ? "Ativo" : "Expirado"}</span>
                                </div>
                                <h3 class="font-bold text-white">${escapeHtml(announcement.titulo)}</h3>
                                <p class="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-400">${escapeHtml(announcement.descricao)}</p>
                                <p class="mt-2 text-[10px] text-slate-500">Até ${escapeHtml(formatAdminDate(announcement.expira_em, true))}</p>
                                ${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" class="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-sky-300 hover:text-sky-200"><i class="fa-solid fa-video"></i>${escapeHtml(announcement.link_label || "Acessar link")}</a>` : ""}
                            </div>
                            ${active ? `<button type="button" data-deactivate-announcement="${escapeHtml(announcement.id)}" class="rounded-lg border border-rose-400/20 px-3 py-2 text-[10px] font-bold text-rose-300 transition hover:bg-rose-400/10">Encerrar aviso</button>` : ""}
                        </div>
                    </article>
                `;
            }).join("");
        }

        async function getOwnerAccessToken() {
            const { data, error } = await supabaseClient.auth.getSession();
            if (error) throw error;
            if (!data.session) throw new Error("Sua sessão expirou. Entre novamente.");
            return data.session.access_token;
        }

        async function requestOwnerUserChange(payload) {
            const accessToken = await getOwnerAccessToken();
            const response = await fetch("/api/admin-manage-user", {
                method: "PATCH",
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
            });
            return readApiResponse(response, "/api/admin-manage-user");
        }

        async function loadAdminAnnouncements() {
            const list = document.getElementById("announcementList");
            list.innerHTML = '<p class="px-2 py-6 text-center text-sm text-slate-500">Carregando avisos...</p>';
            try {
                const accessToken = await getOwnerAccessToken();
                const response = await fetch("/api/admin-announcements", {
                    headers: { Authorization: `Bearer ${accessToken}` },
                });
                const result = await readApiResponse(response, "/api/admin-announcements");
                renderAdminAnnouncements(result.avisos);
            } catch (error) {
                list.innerHTML = `<p class="px-2 py-6 text-center text-sm text-rose-300">${escapeHtml(error.message || "Não foi possível carregar os avisos.")}</p>`;
                throw error;
            }
        }

        function setAnnouncementExpiryDefault() {
            const input = document.getElementById("announcementExpiresAt");
            const defaultDate = new Date(Date.now() + 60 * 60 * 1000);
            const localDate = new Date(defaultDate.getTime() - defaultDate.getTimezoneOffset() * 60000)
                .toISOString()
                .slice(0, 16);
            input.min = localDate;
            if (!input.value) input.value = localDate;
        }

        async function loadAdminOverview() {
            const { data, error } = await supabaseClient.auth.getSession();
            if (error) throw error;
            if (!data.session) throw new Error("Sua sessão expirou. Entre novamente.");

            const response = await fetch("/api/admin-overview", {
                headers: { Authorization: `Bearer ${data.session.access_token}` },
            });
            const result = await readApiResponse(response, "/api/admin-overview");
            const numberFormat = new Intl.NumberFormat("pt-BR");

            document.getElementById("statTotalClients").textContent = numberFormat.format(result.resumo.totalClientes);
            document.getElementById("statTotalUsers").textContent = numberFormat.format(result.resumo.totalUsuarios);
            document.getElementById("statActiveUsers").textContent = numberFormat.format(result.resumo.usuariosAtivos);
            document.getElementById("statBlockedUsers").textContent = numberFormat.format(result.resumo.usuariosBloqueados);
            adminClients = result.clientes;
            syncActivityCompanyByTypedValue();
            renderActivityCompanyOptions();
            renderAdminClients();
        }

        function showAdminView(viewName, passwordUserId = "") {
            const views = {
                overview: document.getElementById("overviewView"),
                clients: document.getElementById("clientsView"),
                activity: document.getElementById("activityView"),
                users: document.getElementById("usersView"),
                passwords: document.getElementById("passwordsView"),
                announcements: document.getElementById("announcementsView"),
                create: document.getElementById("createView"),
            };
            if (!views[viewName]) return;

            Object.entries(views).forEach(([name, element]) => {
                element.classList.toggle("hidden", name !== viewName);
            });
            document.querySelectorAll("[data-admin-view]").forEach((button) => {
                button.classList.toggle("active", button.dataset.adminView === viewName);
            });
            toggleAdminSidebar(false);
            if (viewName === "clients") renderAdminClients();
            if (viewName === "announcements") {
                loadAdminAnnouncements().catch((error) => {
                    showStatus(error.message || "Não foi possível carregar os avisos.", false);
                });
            }
            if (viewName === "users" && document.getElementById("managementCompanyId").value) {
                loadManagedUsers().catch((error) => {
                    showStatus(error.message || "Não foi possível carregar os usuários.", false);
                });
            }
            if (viewName === "passwords" && document.getElementById("passwordCompanyId").value) {
                loadPasswordUsers(passwordUserId).catch((error) => {
                    showStatus(error.message || "Não foi possível carregar os usuários.", false);
                });
            }
        }

        function toggleAdminSidebar(open) {
            const sidebar = document.getElementById("adminSidebar");
            const backdrop = document.getElementById("adminSidebarBackdrop");
            sidebar.classList.toggle("translate-x-0", open);
            sidebar.classList.toggle("-translate-x-full", !open);
            backdrop.classList.toggle("hidden", !open);
        }

        document.querySelectorAll("[data-admin-view]").forEach((button) => {
            button.addEventListener("click", () => showAdminView(button.dataset.adminView));
        });
        document.querySelectorAll("[data-sidebar-open]").forEach((button) => {
            button.addEventListener("click", () => toggleAdminSidebar(true));
        });
        document.querySelectorAll("[data-sidebar-close]").forEach((button) => {
            button.addEventListener("click", () => toggleAdminSidebar(false));
        });

        document.getElementById("loginForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            loginButton.disabled = true;
            loginButton.textContent = "VALIDANDO...";
            statusMessage.classList.add("hidden");

            let stage = "Autenticar no Supabase";
            let endpoint = `${SUPABASE_URL}/auth/v1/token?grant_type=password`;
            try {
                const { data, error } = await supabaseClient.auth.signInWithPassword({
                    email: document.getElementById("ownerEmail").value.trim(),
                    password: document.getElementById("ownerPassword").value,
                });
                if (error) throw error;
                stage = "Validar a autorização do proprietário";
                endpoint = "/api/provision-company";
                await showOwnerPanel(data.session);
            } catch (error) {
                if (error.status === 401 || error.status === 403) {
                    await supabaseClient.auth.signOut({ scope: "local" });
                }
                logAdminRequestFailure(stage, endpoint, error);
                showStatus(formatAdminRequestFailure(stage, endpoint, error), false);
            } finally {
                loginButton.disabled = false;
                loginButton.textContent = "Entrar";
            }
        });

        document.getElementById("companyCnpj").addEventListener("input", (event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, 14);
            event.target.value = digits
                .replace(/^(\d{2})(\d)/, "$1.$2")
                .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
                .replace(/\.(\d{3})(\d)/, ".$1/$2")
                .replace(/(\d{4})(\d)/, "$1-$2");
        });

        document.getElementById("clientSearch").addEventListener("input", renderAdminClients);
        document.getElementById("clientTableBody").addEventListener("click", (event) => {
            const button = event.target.closest("[data-activity-company]");
            if (button) openCompanyData(button.dataset.activityCompany);
        });
        document.getElementById("activityCompanySearch").addEventListener("input", () => {
            syncActivityCompanyByTypedValue();
            renderActivityCompanyOptions();
            loadSelectedCompanyData().catch((error) => {
                showStatus(error.message || "Não foi possível carregar os dados deste cliente.", false);
            });
        });
        document.getElementById("activityCompanyOptions").addEventListener("click", (event) => {
            const option = event.target.closest("[data-select-activity-company]");
            if (!option) return;
            selectActivityCompany(option.dataset.selectActivityCompany);
            loadSelectedCompanyData().catch((error) => {
                showStatus(error.message || "Não foi possível carregar os dados deste cliente.", false);
            });
        });
        document.getElementById("managementCompanySearch").addEventListener("input", () => {
            const previousCompanyId = document.getElementById("managementCompanyId").value;
            syncManagementCompanyByTypedValue();
            renderManagementCompanyOptions();
            const companyId = document.getElementById("managementCompanyId").value;
            if (previousCompanyId !== companyId) {
                loadManagedUsers().catch((error) => {
                    showStatus(error.message || "Não foi possível carregar os usuários desta unidade.", false);
                });
            }
        });
        document.getElementById("managementCompanyOptions").addEventListener("click", (event) => {
            const option = event.target.closest("[data-select-management-company]");
            if (option) selectManagementCompany(option.dataset.selectManagementCompany);
        });
        document.getElementById("passwordCompanySearch").addEventListener("input", () => {
            const previousCompanyId = document.getElementById("passwordCompanyId").value;
            syncCompanyPickerByTypedValue("passwordCompanySearch", "passwordCompanyId");
            renderCompanyPickerOptions(
                "passwordCompanySearch",
                "passwordCompanyId",
                "passwordCompanyOptions",
                "data-select-password-company",
            );
            const companyId = document.getElementById("passwordCompanyId").value;
            if (previousCompanyId !== companyId) {
                loadPasswordUsers().catch((error) => {
                    showStatus(error.message || "Não foi possível carregar os usuários desta unidade.", false);
                });
            }
        });
        document.getElementById("passwordCompanyOptions").addEventListener("click", (event) => {
            const option = event.target.closest("[data-select-password-company]");
            if (option) selectPasswordCompany(option.dataset.selectPasswordCompany);
        });
        document.addEventListener("click", (event) => {
            [
                ["activityCompanySearch", "activityCompanyOptions"],
                ["managementCompanySearch", "managementCompanyOptions"],
                ["passwordCompanySearch", "passwordCompanyOptions"],
            ].forEach(([searchId, optionsId]) => {
                const search = document.getElementById(searchId);
                const options = document.getElementById(optionsId);
                if (!search.contains(event.target) && !options.contains(event.target)) {
                    options.classList.add("hidden");
                    search.setAttribute("aria-expanded", "false");
                }
            });
        });
        document.getElementById("managedUserSearch").addEventListener("input", renderManagedUsers);
        document.getElementById("managedUserStatusFilter").addEventListener("change", renderManagedUsers);
        document.getElementById("managedUserRoleFilter").addEventListener("change", renderManagedUsers);
        document.getElementById("refreshManagedUsersButton").addEventListener("click", () => {
            loadManagedUsers().catch((error) => {
                showStatus(error.message || "Não foi possível atualizar a lista de usuários.", false);
            });
        });
        document.getElementById("companyDataType").addEventListener("change", () => {
            loadSelectedCompanyData().catch((error) => {
                showStatus(error.message || "Não foi possível carregar esta consulta.", false);
            });
        });
        document.getElementById("companyDataStatus").addEventListener("change", () => {
            loadSelectedCompanyData().catch((error) => {
                showStatus(error.message || "Não foi possível filtrar esta consulta.", false);
            });
        });
        document.getElementById("companyOsNumber").addEventListener("input", () => {
            if (document.getElementById("companyDataType").value === "os") {
                renderCompanyData(companyDataAllRows, "os");
            }
        });
        document.getElementById("refreshActivityButton").addEventListener("click", () => {
            loadSelectedCompanyData().catch((error) => {
                showStatus(error.message || "Não foi possível atualizar esta consulta.", false);
            });
        });
        document.getElementById("companyDataTableBody").addEventListener("click", (event) => {
            const osButton = event.target.closest("[data-os-index]");
            if (osButton) {
                showOrderDetails(osButton.dataset.osIndex).catch((error) => {
                    showStatus(error.message || "Não foi possível carregar os itens desta OS.", false);
                });
            }
        });
        document.getElementById("managedUsersTableBody").addEventListener("click", (event) => {
            const resetPasswordButton = event.target.closest("[data-reset-user-password]");
            if (resetPasswordButton) {
                openPasswordResetForManagedUser(resetPasswordButton.dataset.resetUserPassword);
                return;
            }
            const editButton = event.target.closest("[data-edit-user]");
            if (editButton) {
                openEditUser(editButton.dataset.editUser);
                return;
            }
            const statusButton = event.target.closest("[data-toggle-user-status]");
            if (statusButton) {
                openUserStatusModal(
                    statusButton.dataset.toggleUserStatus,
                    statusButton.dataset.userName,
                    statusButton.dataset.nextStatus,
                );
            }
        });
        document.getElementById("osDetailBackButton").addEventListener("click", () => {
            document.getElementById("osDetailPanel").classList.add("hidden");
            document.getElementById("companyDataTableWrap").classList.remove("hidden");
            document.getElementById("companyDataCount").textContent = `${companyDataRows.length} registro(s)`;
        });
        document.querySelectorAll("[data-toggle-password]").forEach((button) => {
            button.addEventListener("click", () => {
                const input = document.getElementById(button.dataset.togglePassword);
                const showing = input.type === "text";
                input.type = showing ? "password" : "text";
                button.setAttribute("aria-label", showing ? "Mostrar senha" : "Ocultar senha");
                button.innerHTML = `<i class="fa-solid ${showing ? "fa-eye" : "fa-eye-slash"}"></i>`;
            });
        });
        document.getElementById("passwordUserSelect").addEventListener("change", () => {
            document.getElementById("passwordResetForm").reset();
            updatePasswordLengthStatus();
            renderPasswordSelectedUser();
        });
        document.getElementById("passwordNewValue").addEventListener("input", updatePasswordLengthStatus);
        document.getElementById("passwordResetForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const userId = document.getElementById("passwordUserSelect").value;
            const user = passwordUsers.find((item) => String(item.id) === userId);
            const password = document.getElementById("passwordNewValue").value;
            if (!userId || !user) {
                showStatus("Selecione o usuário cuja senha será redefinida.", false);
                return;
            }
            if (password.length < 12 || password !== document.getElementById("passwordConfirmValue").value) {
                showStatus("Confira a confirmação e use uma senha com pelo menos 12 caracteres.", false);
                return;
            }

            const button = document.getElementById("savePasswordButton");
            button.disabled = true;
            button.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-2"></i>Salvando...';
            try {
                const response = await fetch("/api/admin-reset-user-password", {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${await getOwnerAccessToken()}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ userId, newPassword: password }),
                });
                const result = await readApiResponse(response, "/api/admin-reset-user-password");
                document.getElementById("passwordResetForm").reset();
                updatePasswordLengthStatus();
                showStatus(result.message || `Senha de ${user.nome_completo || "usuário"} redefinida com sucesso.`, true);
            } catch (error) {
                showStatus(error.message || "Não foi possível redefinir a senha.", false);
            } finally {
                button.disabled = false;
                button.innerHTML = '<i class="fa-solid fa-key mr-2"></i>Salvar nova senha';
            }
        });
        document.querySelectorAll("[data-close-edit-user]").forEach((button) => {
            button.addEventListener("click", closeEditUser);
        });
        document.getElementById("editUserModal").addEventListener("click", (event) => {
            if (event.target.id === "editUserModal") closeEditUser();
        });
        document.getElementById("editUserForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const button = document.getElementById("saveEditedUserButton");
            button.disabled = true;
            button.textContent = "SALVANDO...";
            try {
                const result = await requestOwnerUserChange({
                    action: "update",
                    userId: document.getElementById("editUserId").value,
                    companyId: document.getElementById("managementCompanyId").value,
                    nomeCompleto: document.getElementById("editUserName").value,
                    codigoId: document.getElementById("editUserCode").value,
                    nivelPermissao: document.getElementById("editUserPermission").value,
                    status: document.getElementById("editUserStatus").value,
                });
                closeEditUser();
                showStatus(
                    result.unchanged ? "Nenhuma alteração foi necessária." : "Dados do usuário atualizados.",
                    true,
                );
                try {
                    await loadAdminOverview();
                    await loadManagedUsers();
                } catch (refreshError) {
                    showStatus(`Alterações salvas, mas os dados não foram atualizados: ${refreshError.message}`, false);
                }
            } catch (error) {
                showStatus(error.message || "Não foi possível atualizar o usuário.", false);
            } finally {
                button.disabled = false;
                button.textContent = "Salvar alterações";
            }
        });
        document.getElementById("cancelUserStatusButton").addEventListener("click", closeUserStatusModal);
        document.getElementById("userStatusModal").addEventListener("click", (event) => {
            if (event.target.id === "userStatusModal") closeUserStatusModal();
        });
        document.getElementById("confirmUserStatusButton").addEventListener("click", async (event) => {
            const button = event.currentTarget;
            if (!statusTargetUserId || !statusTargetNextValue) return;
            const nextStatus = statusTargetNextValue;
            button.disabled = true;
            button.textContent = "PROCESSANDO...";
            try {
                const result = await requestOwnerUserChange({
                    action: "set_status",
                    userId: statusTargetUserId,
                    companyId: document.getElementById("managementCompanyId").value,
                    status: nextStatus,
                });
                closeUserStatusModal();
                showStatus(result.unchanged
                    ? "O usuário já estava com esse status."
                    : nextStatus === "bloqueado"
                        ? "Acesso bloqueado. O perfil e o histórico foram mantidos."
                        : "Acesso reativado com sucesso.", true);
                try {
                    await loadAdminOverview();
                    await loadManagedUsers();
                } catch (refreshError) {
                    showStatus(`Status atualizado, mas os dados não foram recarregados: ${refreshError.message}`, false);
                }
            } catch (error) {
                showStatus(error.message || "Não foi possível alterar o status do usuário.", false);
            } finally {
                button.disabled = false;
                button.textContent = nextStatus === "ativo" ? "Reativar acesso" : "Bloquear acesso";
            }
        });
        document.addEventListener("keydown", (event) => {
            if (event.key !== "Escape") return;
            closeEditUser();
            closeUserStatusModal();
        });
        document.getElementById("refreshOverviewButton").addEventListener("click", async () => {
            try {
                await loadAdminOverview();
                showStatus("Dados administrativos atualizados.", true);
            } catch (error) {
                showStatus(error.message || "Não foi possível atualizar os dados.", false);
            }
        });

        setAnnouncementExpiryDefault();
        document.getElementById("announcementForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const button = document.getElementById("publishAnnouncementButton");
            const expiryValue = document.getElementById("announcementExpiresAt").value;
            const expiryDate = new Date(expiryValue);
            if (!Number.isFinite(expiryDate.getTime()) || expiryDate.getTime() <= Date.now()) {
                showStatus("Defina uma data e hora futuras para o aviso.", false);
                return;
            }

            button.disabled = true;
            button.textContent = "PUBLICANDO...";
            try {
                const accessToken = await getOwnerAccessToken();
                const response = await fetch("/api/admin-announcements", {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${accessToken}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        categoria: document.getElementById("announcementCategory").value,
                        titulo: document.getElementById("announcementTitle").value,
                        descricao: document.getElementById("announcementDescription").value,
                        expiraEm: expiryDate.toISOString(),
                        linkUrl: document.getElementById("announcementLinkUrl").value,
                        linkLabel: document.getElementById("announcementLinkLabel").value,
                    }),
                });
                await readApiResponse(response, "/api/admin-announcements");
                document.getElementById("announcementForm").reset();
                setAnnouncementExpiryDefault();
                showStatus("Aviso publicado para todas as empresas.", true);
                try {
                    await loadAdminAnnouncements();
                } catch (refreshError) {
                    showStatus(`Aviso publicado, mas a lista não foi atualizada: ${refreshError.message}`, false);
                }
            } catch (error) {
                showStatus(error.message || "Não foi possível publicar o aviso.", false);
            } finally {
                button.disabled = false;
                button.innerHTML = '<i class="fa-solid fa-paper-plane mr-2"></i>Publicar aviso';
            }
        });
        document.getElementById("refreshAnnouncementsButton").addEventListener("click", () => {
            loadAdminAnnouncements().then(() => {
                showStatus("Avisos atualizados.", true);
            }).catch((error) => {
                showStatus(error.message || "Não foi possível carregar os avisos.", false);
            });
        });
        document.getElementById("announcementList").addEventListener("click", async (event) => {
            const button = event.target.closest("[data-deactivate-announcement]");
            if (!button) return;
            button.disabled = true;
            try {
                const accessToken = await getOwnerAccessToken();
                const response = await fetch("/api/admin-announcements", {
                    method: "PATCH",
                    headers: {
                        Authorization: `Bearer ${accessToken}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ id: button.dataset.deactivateAnnouncement }),
                });
                const result = await readApiResponse(response, "/api/admin-announcements");
                showStatus(result.message || "Aviso encerrado.", true);
                try {
                    await loadAdminAnnouncements();
                } catch (refreshError) {
                    showStatus(`Aviso encerrado, mas a lista não foi atualizada: ${refreshError.message}`, false);
                }
            } catch (error) {
                button.disabled = false;
                showStatus(error.message || "Não foi possível encerrar o aviso.", false);
            }
        });

        document.getElementById("companyForm").addEventListener("submit", async (event) => {
            event.preventDefault();
            const password = document.getElementById("managerPassword").value;
            if (password !== document.getElementById("managerPasswordConfirm").value) {
                showStatus("As senhas não conferem.", false);
                return;
            }

            const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
            if (sessionError || !sessionData.session) {
                showStatus("Sua sessão expirou. Entre novamente.", false);
                loginPanel.classList.remove("hidden");
                companyPanel.classList.add("hidden");
                return;
            }

            createButton.disabled = true;
            createButton.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-2"></i>CRIANDO...';
            statusMessage.classList.add("hidden");

            try {
                const response = await fetch("/api/provision-company", {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${sessionData.session.access_token}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        cnpj: document.getElementById("companyCnpj").value,
                        nomeFantasia: document.getElementById("companyName").value,
                        nomeGestor: document.getElementById("managerName").value,
                        codigoId: document.getElementById("managerCode").value,
                        senha: password,
                    }),
                });
                const result = await readApiResponse(response);

                document.getElementById("companyForm").reset();
                showStatus(`Unidade ${result.empresa.nomeFantasia} criada. O primeiro Gestor já pode entrar com o CNPJ, código e senha definidos.`, true);
                try {
                    await loadAdminOverview();
                } catch (refreshError) {
                    showStatus(`Unidade criada, mas a visão geral não foi atualizada: ${refreshError.message}`, false);
                }
            } catch (error) {
                showStatus(error.message || "Falha ao criar a unidade.", false);
            } finally {
                createButton.disabled = false;
                createButton.innerHTML = '<i class="fa-solid fa-plus mr-2"></i>Criar unidade';
            }
        });

        document.getElementById("logoutButton").addEventListener("click", async () => {
            const { error } = await supabaseClient.auth.signOut();
            if (error) showStatus("Não foi possível encerrar a sessão.", false);
            companyPanel.classList.add("hidden");
            loginPanel.classList.remove("hidden");
            if (!error) statusMessage.classList.add("hidden");
        });

        supabaseClient.auth.getSession().then(({ data, error }) => {
            if (error || !data.session) return;
            showOwnerPanel(data.session).catch(async (sessionError) => {
                await supabaseClient.auth.signOut();
                showStatus(sessionError.message, false);
            });
        });
