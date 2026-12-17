const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ADMIN_VIEWS = [
    "overview",
    "clients",
    "activity",
    "announcements",
    "create",
];

const state = {
    supabase: null,
    session: null,
    overview: null,
    clients: [],
    activityRows: [],
};

const els = {
    loginPanel: document.getElementById("loginPanel"),
    loginForm: document.getElementById("loginForm"),
    ownerEmail: document.getElementById("ownerEmail"),
    ownerPassword: document.getElementById("ownerPassword"),
    loginButton: document.getElementById("loginButton"),
    companyPanel: document.getElementById("companyPanel"),
    adminSidebar: document.getElementById("adminSidebar"),
    adminSidebarBackdrop: document.getElementById("adminSidebarBackdrop"),
    logoutButton: document.getElementById("logoutButton"),
    refreshOverviewButton: document.getElementById("refreshOverviewButton"),
    statTotalClients: document.getElementById("statTotalClients"),
    statTotalUsers: document.getElementById("statTotalUsers"),
    statActiveUsers: document.getElementById("statActiveUsers"),
    statBlockedUsers: document.getElementById("statBlockedUsers"),
    clientSearch: document.getElementById("clientSearch"),
    clientResultCount: document.getElementById("clientResultCount"),
    clientTableBody: document.getElementById("clientTableBody"),
    activityCompanySearch: document.getElementById("activityCompanySearch"),
    activityCompanyId: document.getElementById("activityCompanyId"),
    activityCompanyOptions: document.getElementById("activityCompanyOptions"),
    companyDataType: document.getElementById("companyDataType"),
    companyDataStatusFilter: document.getElementById("companyDataStatusFilter"),
    companyDataStatus: document.getElementById("companyDataStatus"),
    companyOsNumberFilter: document.getElementById("companyOsNumberFilter"),
    companyOsNumber: document.getElementById("companyOsNumber"),
    companyDataPanel: document.getElementById("companyDataPanel"),
    companyDataTitle: document.getElementById("companyDataTitle"),
    companyDataCount: document.getElementById("companyDataCount"),
    companyDataTableWrap: document.getElementById("companyDataTableWrap"),
    companyDataTableHead: document.getElementById("companyDataTableHead"),
    companyDataTableBody: document.getElementById("companyDataTableBody"),
    osDetailPanel: document.getElementById("osDetailPanel"),
    osDetailTitle: document.getElementById("osDetailTitle"),
    osDetailBackButton: document.getElementById("osDetailBackButton"),
    osHeaderDetails: document.getElementById("osHeaderDetails"),
    osItemsTableHead: document.getElementById("osItemsTableHead"),
    osItemsTableBody: document.getElementById("osItemsTableBody"),
    refreshActivityButton: document.getElementById("refreshActivityButton"),
    statusMessage: document.getElementById("statusMessage"),
};

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function notify(msg, isError = false) {
    if (!els.statusMessage) return;
    els.statusMessage.className = `fixed bottom-5 right-5 z-[60] max-w-lg rounded-xl border px-4 py-3 text-sm shadow-xl ${
        isError
            ? "border-rose-500/40 bg-rose-950/95 text-rose-200"
            : "border-emerald-500/40 bg-emerald-950/95 text-emerald-200"
    }`;
    els.statusMessage.textContent = msg;
    els.statusMessage.classList.remove("hidden");
}

async function copyTextToClipboard(text) {
    const value = String(text || "").trim();
    if (!value || value === "—") return false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
            await navigator.clipboard.writeText(value);
            return true;
        } catch (_) {
            // Fallback abaixo para contextos restritos
        }
    }

    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();

    let copied = false;
    try {
        copied = document.execCommand("copy");
    } catch (_) {
        copied = false;
    } finally {
        document.body.removeChild(textarea);
    }
    return copied;
}

function setSidebarOpen(open) {
    if (!els.adminSidebar) return;
    if (open) {
        els.adminSidebar.classList.remove("-translate-x-full");
        els.adminSidebarBackdrop?.classList.remove("hidden");
    } else {
        els.adminSidebar.classList.add("-translate-x-full");
        els.adminSidebarBackdrop?.classList.add("hidden");
    }
}

function showAdminView(viewName) {
    const target = ADMIN_VIEWS.includes(viewName) ? viewName : "overview";

    ADMIN_VIEWS.forEach((name) => {
        const sec = document.getElementById(`${name}View`);
        if (sec) sec.classList.toggle("hidden", name !== target);
    });

    document.querySelectorAll("[data-admin-view]").forEach((btn) => {
        const active = btn.getAttribute("data-admin-view") === target;
        btn.classList.toggle("active", active);
    });

    if (target === "overview") {
        renderOverview(state.overview || {});
    } else if (target === "clients") {
        renderClientsTable();
    }

    setSidebarOpen(false);
}

function getSupabaseClient() {
    const cfg = window.__YASE_CONFIG__ || window.SUPABASE_CONFIG || {};
    const url = (cfg.supabaseUrl || cfg.SUPABASE_URL || document.querySelector('meta[name="supabase-url"]')?.content || "").trim();
    const key = (cfg.supabaseAnonKey || cfg.SUPABASE_ANON_KEY || document.querySelector('meta[name="supabase-anon-key"]')?.content || "").trim();
    if (!url || !key || !window.supabase?.createClient) return null;
    if (window.YaseSession?.createSupabaseClient) {
        return window.YaseSession.createSupabaseClient("owner", { url, anonKey: key });
    }
    return window.supabase.createClient(url, key, {
        auth: {
            storage: window.sessionStorage,
            storageKey: "yase-owner-auth-v1",
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false,
        },
    });
}

async function getToken() {
    if (state.supabase) {
        const { data } = await state.supabase.auth.getSession();
        if (data?.session?.access_token) {
            state.session = data.session;
            return data.session.access_token;
        }
    }
    return state.session?.access_token || "";
}

async function apiGet(url) {
    const token = await getToken();
    const res = await fetch(url, {
        method: "GET",
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data?.error || `Erro HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    return data;
}

function pickField(obj, keys) {
    for (const k of keys) {
        if (obj && obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== "") {
            return obj[k];
        }
    }
    return null;
}

function getClientName(c) {
    return (
        c?.nomeFantasia ||
        c?.nome_fantasia ||
        c?.fantasia ||
        c?.razao_social ||
        c?.razaoSocial ||
        c?.nome ||
        "Unidade"
    );
}

function getClientCounts(c) {
    const active = Number(
        c?.usuariosAtivos ??
        c?.usuarios_ativos ??
        c?.ativos ??
        0
    );
    const blocked = Number(
        c?.usuariosBloqueados ??
        c?.usuarios_bloqueados ??
        c?.bloqueados ??
        0
    );
    const rawTotal =
        c?.totalUsuarios ??
        c?.usuarios_total ??
        c?.total_usuarios ??
        c?.usuariosCount ??
        null;

    const total = rawTotal !== null && rawTotal !== undefined
        ? Number(rawTotal)
        : active + blocked;

    return {
        total: Number.isFinite(total) ? total : 0,
        active: Number.isFinite(active) ? active : 0,
        blocked: Number.isFinite(blocked) ? blocked : 0,
    };
}

function renderOverview(ov = {}) {
    const clients = Array.isArray(ov?.clientes) ? ov.clientes : state.clients;

    const sums = clients.reduce(
        (acc, c) => {
            const counts = getClientCounts(c);
            acc.total += counts.total;
            acc.active += counts.active;
            acc.blocked += counts.blocked;
            return acc;
        },
        { total: 0, active: 0, blocked: 0 }
    );

    const totalClients =
        ov?.totalClientes ??
        ov?.total_clientes ??
        ov?.resumo?.totalClientes ??
        clients.length;

    const totalUsers =
        ov?.totalUsuarios ??
        ov?.total_usuarios ??
        ov?.resumo?.totalUsuarios ??
        sums.total;

    const activeUsers =
        ov?.usuariosAtivos ??
        ov?.usuarios_ativos ??
        ov?.resumo?.usuariosAtivos ??
        sums.active;

    const blockedUsers =
        ov?.usuariosBloqueados ??
        ov?.usuarios_bloqueados ??
        ov?.resumo?.usuariosBloqueados ??
        sums.blocked;

    if (els.statTotalClients) els.statTotalClients.textContent = String(totalClients);
    if (els.statTotalUsers) els.statTotalUsers.textContent = String(totalUsers);
    if (els.statActiveUsers) els.statActiveUsers.textContent = String(activeUsers);
    if (els.statBlockedUsers) els.statBlockedUsers.textContent = String(blockedUsers);
}

function renderClientsTable() {
    if (!els.clientTableBody) return;

    const term = String(els.clientSearch?.value || "").trim().toLowerCase();
    const digits = term.replace(/\D/g, "");

    const filtered = state.clients.filter((c) => {
        if (!term) return true;
        const name = String(getClientName(c)).toLowerCase();
        const cnpjRaw = String(c?.cnpj || "");
        const cnpjDigits = cnpjRaw.replace(/\D/g, "");
        const matchName = name.includes(term);
        const matchCnpj = digits ? cnpjDigits.includes(digits) : cnpjRaw.toLowerCase().includes(term);
        return matchName || matchCnpj;
    });

    if (els.clientResultCount) {
        els.clientResultCount.textContent = term
            ? `${filtered.length} de ${state.clients.length} unidade(s)`
            : `${filtered.length} unidade(s)`;
    }

    if (!filtered.length) {
        els.clientTableBody.innerHTML = `
            <tr>
                <td colspan="6" class="px-5 py-8 text-center text-slate-400">
                    ${term ? "Nenhuma unidade encontrada para o filtro informado." : "Nenhuma empresa cadastrada."}
                </td>
            </tr>
        `;
        return;
    }

    els.clientTableBody.innerHTML = filtered
        .map((c) => {
            const id = c?.id ?? "";
            const cnpj = c?.cnpj || "—";
            const name = getClientName(c);
            const counts = getClientCounts(c);
            const canCopy = cnpj !== "—";

            return `
                <tr class="hover:bg-white/[0.02]">
                    <td class="px-5 py-3 font-mono text-xs text-amber-300">
                        <div class="inline-flex items-center gap-2">
                            <span>${esc(cnpj)}</span>
                            ${canCopy ? `
                                <button
                                    type="button"
                                    data-copy-cnpj="${esc(cnpj)}"
                                    title="Copiar CNPJ"
                                    aria-label="Copiar CNPJ ${esc(cnpj)}"
                                    class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-slate-300 transition hover:border-amber-400/40 hover:bg-amber-400/10 hover:text-amber-300"
                                >
                                    <i class="fa-regular fa-copy text-[11px]"></i>
                                </button>
                            ` : ""}
                        </div>
                    </td>
                    <td class="px-5 py-3 font-semibold text-white">${esc(name)}</td>
                    <td class="px-5 py-3 text-right text-slate-200">${esc(counts.total)}</td>
                    <td class="px-5 py-3 text-right text-emerald-300">${esc(counts.active)}</td>
                    <td class="px-5 py-3 text-right text-rose-300">${esc(counts.blocked)}</td>
                    <td class="px-5 py-3 text-right">
                        <button
                            type="button"
                            data-select-activity-cid="${esc(id)}"
                            class="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/10"
                        >
                            Consultar
                        </button>
                    </td>
                </tr>
            `;
        })
        .join("");
}

async function loadOverviewData({ showToast = false } = {}) {
    if (els.clientResultCount) {
        els.clientResultCount.textContent = "Carregando...";
    }

    try {
        const ov = await apiGet("/api/admin-overview");
        state.overview = ov || {};
        state.clients = Array.isArray(ov?.clientes) ? ov.clientes : [];
        renderOverview(state.overview);
        renderClientsTable();
        if (showToast) {
            notify("Dados administrativos atualizados.");
        }
    } catch (err) {
        const msg = err.status === 403
            ? "Esta conta não tem permissão de proprietário para consultar /api/admin-overview."
            : (err.message || "Falha ao carregar visão geral e clientes.");

        if (els.statTotalClients) els.statTotalClients.textContent = "—";
        if (els.statTotalUsers) els.statTotalUsers.textContent = "—";
        if (els.statActiveUsers) els.statActiveUsers.textContent = "—";
        if (els.statBlockedUsers) els.statBlockedUsers.textContent = "—";
        if (els.clientResultCount) els.clientResultCount.textContent = "Erro ao carregar";
        if (els.clientTableBody) {
            els.clientTableBody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-rose-300">${esc(msg)}</td></tr>`;
        }
        notify(msg, true);
    }
}

function selectCompanyForActivity(companyId) {
    const company = state.clients.find((c) => String(c?.id) === String(companyId));
    if (!company) return;
    if (els.activityCompanyId) els.activityCompanyId.value = company.id;
    if (els.activityCompanySearch) {
        els.activityCompanySearch.value = `${getClientName(company)} (${company.cnpj || ""})`;
    }
    els.activityCompanyOptions?.classList.add("hidden");
    showAdminView("activity");
    if (els.companyDataType?.value) {
        runCompanyQuery();
    }
}

function syncStatusSelect(type) {
    if (type === "remittances") {
        els.companyDataStatusFilter.classList.remove("hidden");
        els.companyOsNumberFilter.classList.add("hidden");
        els.companyDataStatus.innerHTML = `
            <option value="">Todas as situações</option>
            <option value="ABERTO">ABERTO</option>
            <option value="FECHADO">FECHADO</option>
        `;
    } else if (type === "os") {
        els.companyDataStatusFilter.classList.remove("hidden");
        els.companyOsNumberFilter.classList.remove("hidden");
        els.companyDataStatus.innerHTML = `
            <option value="">Todos os status</option>
            <option value="ABERTA">ABERTA</option>
            <option value="ENCERRADA">ENCERRADA</option>
            <option value="CANCELADA">CANCELADA</option>
        `;
    } else {
        els.companyDataStatusFilter.classList.add("hidden");
        els.companyOsNumberFilter.classList.add("hidden");
        els.companyDataStatus.innerHTML = "";
    }
}

function normalizeRemittanceStatus(raw) {
    const val = String(raw || "").trim().toUpperCase();
    if (val === "ATIVAS" || val === "ATIVA") return "ABERTO";
    if (val === "FECHADAS" || val === "FECHADA") return "FECHADO";
    return val;
}

function formatRemittanceLabel(r) {
    const inicio = pickField(r, [
        "selo_inicial",
        "faixa_inicial",
        "numero_inicial",
        "inicio_faixa",
        "selo_inicio",
        "inicio",
    ]);
    const fim = pickField(r, [
        "selo_final",
        "faixa_final",
        "numero_final",
        "fim_faixa",
        "selo_fim",
        "fim",
    ]);
    const faixa = inicio && fim ? `${inicio} - ${fim}` : (inicio || fim || "");
    const lote = pickField(r, [
        "numero_lote",
        "lote",
        "faixa",
        "codigo_lote",
        "lote_codigo",
        "numero_remessa",
        "remessa",
        "numero",
    ]);

    if (lote && faixa && String(lote) !== String(faixa)) {
        return `${lote} (${faixa})`;
    }
    return lote || faixa || "—";
}

function renderRecords(type, rows) {
    const labels = {
        users: "Usuários cadastrados",
        remittances: "Remessas de selos",
        os: "Ordens de serviço",
    };
    els.companyDataTitle.textContent = labels[type] || "Consulta";
    els.companyDataCount.textContent = `${rows.length} registro(s)`;

    if (!rows.length) {
        els.companyDataTableHead.innerHTML = "";
        els.companyDataTableBody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-slate-400">Nenhum registro encontrado.</td></tr>`;
        return;
    }

    if (type === "users") {
        els.companyDataTableHead.innerHTML = `
            <tr>
                <th class="px-5 py-3">Nome</th>
                <th class="px-5 py-3">Código</th>
                <th class="px-5 py-3">Permissão</th>
                <th class="px-5 py-3">Status</th>
            </tr>
        `;
        els.companyDataTableBody.innerHTML = rows.map((u) => `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-5 py-3 font-semibold text-white">${esc(u.nome_completo || "—")}</td>
                <td class="px-5 py-3 font-mono text-xs text-amber-300">${esc(u.codigo_id || "—")}</td>
                <td class="px-5 py-3 text-xs text-slate-200">${esc(u.nivel_permissao || "—")}</td>
                <td class="px-5 py-3 text-xs">${esc(u.status || "—")}</td>
            </tr>
        `).join("");
        return;
    }

    if (type === "remittances") {
        els.companyDataTableHead.innerHTML = `
            <tr>
                <th class="px-5 py-3">Lote / Faixa</th>
                <th class="px-5 py-3">Tipo selo</th>
                <th class="px-5 py-3">Situação</th>
                <th class="px-5 py-3">Data</th>
            </tr>
        `;
        els.companyDataTableBody.innerHTML = rows.map((r) => `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-5 py-3 font-semibold text-white">${esc(formatRemittanceLabel(r))}</td>
                <td class="px-5 py-3 text-xs text-slate-300">${esc(r.tipo_selo || "—")}</td>
                <td class="px-5 py-3 text-xs font-bold text-amber-300">${esc(r.status_lote || "—")}</td>
                <td class="px-5 py-3 text-xs text-slate-400">${esc(r.created_at ? new Date(r.created_at).toLocaleString("pt-BR") : "—")}</td>
            </tr>
        `).join("");
        return;
    }

    els.companyDataTableHead.innerHTML = `
        <tr>
            <th class="px-5 py-3">Nº OS</th>
            <th class="px-5 py-3">Cliente</th>
            <th class="px-5 py-3">Status</th>
            <th class="px-5 py-3 text-right">Itens</th>
        </tr>
    `;
    els.companyDataTableBody.innerHTML = rows.map((os, idx) => `
        <tr class="hover:bg-white/[0.02]">
            <td class="px-5 py-3 font-mono text-xs font-bold text-amber-300">${esc(os.numero_os ?? "—")}</td>
            <td class="px-5 py-3 text-white">${esc(os.cliente_nome || os.nome_cliente || os.razao_social || "—")}</td>
            <td class="px-5 py-3 text-xs">${esc(os.status || "—")}</td>
            <td class="px-5 py-3 text-right">
                <button type="button" data-os-idx="${idx}" class="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10">Ver itens</button>
            </td>
        </tr>
    `).join("");
}

async function runCompanyQuery() {
    const companyId = String(els.activityCompanyId.value || "").trim();
    const type = String(els.companyDataType.value || "").trim();
    if (!UUID_RE.test(companyId) || !type) return;

    els.osDetailPanel?.classList.add("hidden");
    els.companyDataTableWrap?.classList.remove("hidden");
    els.companyDataPanel?.classList.remove("hidden");
    els.companyDataCount.textContent = "Carregando...";

    const params = new URLSearchParams({ companyId, type });
    const rawStatus = String(els.companyDataStatus.value || "").trim();
    const status = type === "remittances" ? normalizeRemittanceStatus(rawStatus) : rawStatus;
    if (status) params.set("status", status);

    try {
        const res = await apiGet(`/api/admin-company-data?${params.toString()}`);
        let rows = Array.isArray(res?.records) ? res.records : [];
        if (type === "os") {
            const osNum = String(els.companyOsNumber.value || "").trim();
            if (osNum) rows = rows.filter((r) => String(r.numero_os || "").includes(osNum));
        }
        state.activityRows = rows;
        renderRecords(type, rows);
    } catch (err) {
        els.companyDataCount.textContent = "Falha ao carregar";
        const msg = err.status === 403
            ? "Esta conta não pode consultar os dados dos clientes. Verifique se você entrou com a conta do proprietário e se OWNER_AUTH_USER_ID está configurado no servidor."
            : err.message;
        els.companyDataTableHead.innerHTML = "";
        els.companyDataTableBody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-rose-300">${esc(msg)}</td></tr>`;
        notify(msg, true);
    }
}

function formatDateTimeBR(val) {
    if (!val) return "—";
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString("pt-BR");
}

function formatDateBR(val) {
    if (!val) return "—";
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        const [y, m, d] = str.split("-");
        return `${d}/${m}/${y}`;
    }
    const d = new Date(str);
    if (Number.isNaN(d.getTime())) return str;
    return d.toLocaleDateString("pt-BR");
}

function renderStatusBadge(statusRaw) {
    const st = String(statusRaw || "").trim().toUpperCase();
    if (!st) return "—";
    if (st === "APROVADO" || st === "APR") {
        return `<span class="inline-block rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-400">${esc(st)}</span>`;
    }
    if (st === "REPROVADO" || st === "REP") {
        return `<span class="inline-block rounded-md border border-red-500/30 bg-red-500/15 px-2 py-0.5 text-[10px] font-black text-red-400">${esc(st)}</span>`;
    }
    if (st === "NOVO") {
        return `<span class="inline-block rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black text-amber-400">${esc(st)}</span>`;
    }
    return `<span class="text-xs font-bold text-slate-200">${esc(st)}</span>`;
}

async function openOsItems(idx) {
    const os = state.activityRows[idx];
    const companyId = String(els.activityCompanyId.value || "").trim();
    if (!os || !UUID_RE.test(companyId)) return;

    els.companyDataTableWrap?.classList.add("hidden");
    els.osDetailPanel?.classList.remove("hidden");
    els.osDetailTitle.textContent = `OS #${os.numero_os ?? ""}`;

    const meta = Object.entries(os)
        .filter(([k, v]) => v !== null && v !== undefined && k !== "empresa_id" && k !== "id")
        .slice(0, 9);

    if (els.osHeaderDetails) {
        els.osHeaderDetails.setAttribute("translate", "no");
        els.osHeaderDetails.innerHTML = meta.map(([k, v]) => {
            let displayValue = typeof v === "object" ? JSON.stringify(v) : String(v);
            if (/_em$|^data_/i.test(k)) {
                displayValue = formatDateTimeBR(v);
            }
            return `
                <div translate="no" class="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                    <p class="text-[10px] font-bold uppercase text-slate-500">${esc(k)}</p>
                    <p class="mt-1 break-all text-xs font-semibold text-white">${esc(displayValue)}</p>
                </div>
            `;
        }).join("");
    }

    const tableEl = els.osItemsTableHead?.closest("table");
    if (tableEl) {
        tableEl.style.minWidth = "3400px";
        tableEl.className = "w-full text-left border-separate border-spacing-0";
    }

    els.osItemsTableHead.innerHTML = `
        <tr class="text-[10px] uppercase font-black text-slate-400 border-b border-slate-800">
            <th class="p-3 sticky left-0 top-0 z-20 bg-slate-900 border-r border-slate-800">ID</th>
            <th class="p-3.5 bg-slate-900 text-amber-500 font-black">Nº Selo</th>
            <th class="p-3.5 bg-slate-900">Nº Cilindro</th>
            <th class="p-3.5 bg-slate-900">NBR</th>
            <th class="p-3.5 bg-slate-900">Fabricante</th>
            <th class="p-3.5 bg-slate-900">Ano Fab.</th>
            <th class="p-3.5 bg-slate-900">Últ. Reteste</th>
            <th class="p-3.5 bg-slate-900 text-red-400 font-bold">Prox. Reteste</th>
            <th class="p-3.5 bg-slate-900 text-amber-500 font-bold">Prox. Recarga</th>
            <th class="p-3.5 bg-slate-900 border-r border-slate-700 text-indigo-400">Tipo / Capacidade</th>
            <th class="p-3.5 bg-slate-900">Operador</th>
            <th class="p-3.5 bg-slate-900 text-center">Nível</th>
            <th class="p-3.5 bg-slate-900">Status</th>

            <th class="p-3.5 bg-orange-500/10 text-orange-400 border-l border-slate-800">P. Vazio</th>
            <th class="p-3.5 bg-orange-500/10 text-orange-400">P. Cheio</th>
            <th class="p-3.5 bg-orange-500/10 text-orange-400">P. Atual</th>
            <th class="p-3.5 bg-orange-500/10 text-orange-400">% Dif</th>

            <th class="p-3.5 bg-emerald-500/10 text-emerald-400 border-l border-slate-800">Tara</th>
            <th class="p-3.5 bg-emerald-500/10 text-emerald-400">P. Cil Vazio</th>
            <th class="p-3.5 bg-emerald-500/10 text-emerald-400">% Perda</th>

            <th class="p-3.5 bg-blue-500/10 text-blue-400 border-l border-slate-800">Vol.</th>
            <th class="p-3.5 bg-blue-500/10 text-blue-400">DVH</th>
            <th class="p-3.5 bg-blue-500/10 text-blue-400">DVP</th>
            <th class="p-3.5 bg-blue-500/10 text-blue-400">EE</th>

            <th class="p-3.5 bg-red-500/10 text-red-400 border-l border-slate-800">DVM=ET</th>
            <th class="p-3.5 bg-red-500/10 text-red-400">DVP=EP</th>
            <th class="p-3.5 bg-red-500/10 text-red-400">EE Calc</th>
            <th class="p-3.5 bg-red-500/10 text-red-400">EP (%)</th>

            <th class="p-3.5 text-slate-400 bg-slate-900">Data Lanç. (+Hora)</th>
            <th class="p-3.5 bg-slate-900">Cód. Barras</th>
            <th class="p-3.5 bg-slate-900">Lote N2</th>
            <th class="p-3.5 bg-slate-900">Ampola</th>
            <th class="p-3.5 bg-slate-900">Depósito</th>
            <th class="p-3.5 text-indigo-400 font-bold bg-indigo-500/10">Nº Patrimônio</th>
            <th class="p-3.5 bg-slate-900">Local Espec.</th>
            <th class="p-3.5 text-slate-400 italic bg-slate-900">Data Alt. (+Hora)</th>
            <th class="p-3.5 text-amber-500 italic bg-slate-900">Usuário Alt.</th>
        </tr>
    `;

    els.osItemsTableBody.innerHTML = `<tr><td colspan="37" class="px-4 py-6 text-slate-400">Carregando itens da OS...</td></tr>`;

    try {
        const q = new URLSearchParams({ companyId, type: "os-items", numeroOs: String(os.numero_os || "") });
        const res = await apiGet(`/api/admin-company-data?${q.toString()}`);
        const items = Array.isArray(res?.records) ? res.records : [];

        if (!items.length) {
            els.osItemsTableBody.innerHTML = `<tr><td colspan="37" class="px-4 py-6 text-slate-400">Nenhum item encontrado para esta OS.</td></tr>`;
            return;
        }

        els.osItemsTableBody.innerHTML = items.map((it) => {
            const id = pickField(it, ["id"]) ?? "—";
            const selo = pickField(it, ["numero_selo", "selo_numero", "selo", "nr_selo"]) ?? "—";
            const cilindro = pickField(it, ["nr_cilindro", "numero_cilindro", "cilindro"]) ?? "—";
            const nbr = pickField(it, ["nbr", "norma_nbr", "nbr_select"]) ?? "—";
            const fabricante = pickField(it, ["fabricante_nome", "fabricante", "nome_fabricante", "fabricante_id"]) ?? "—";
            const anoFab = pickField(it, ["ano_fab", "ano_fabricacao"]) ?? "—";
            const ultReteste = pickField(it, ["ult_reteste", "ultimo_reteste"]) ?? "—";
            const proxReteste = pickField(it, ["prox_reteste", "proximo_reteste"]) ?? "—";
            const proxRecarga = formatDateBR(pickField(it, ["prox_recarga", "proxima_recarga"]));

            const tipo = pickField(it, ["tipo_carga", "tipo"]) || "";
            const cap = pickField(it, ["capacidade", "cap"]) || "";
            const tipoCap = [tipo, cap].filter(Boolean).join(" / ") || "—";

            const operador = pickField(it, ["operador_nome", "operador", "usuario_criacao"]) ?? "—";
            const nivel = pickField(it, ["nivel_manutencao", "nivel", "level"]) ?? "—";
            const status = pickField(it, ["status_item", "status", "resultado"]) ?? "";

            const pVazio = pickField(it, ["p_vazio_valvula", "p_vazio"]) ?? "—";
            const pCheio = pickField(it, ["p_cheio_valvula", "p_cheio"]) ?? "—";
            const pAtual = pickField(it, ["p_atual"]) ?? "—";
            const porcentDif = pickField(it, ["porcent_dif", "dif_porcent"]) ?? "—";

            const tara = pickField(it, ["tara_cilindro", "tara"]) ?? "—";
            const pCilVazio = pickField(it, ["p_cil_vazio_kg", "p_cil_vazio"]) ?? "—";
            const perdaMassa = pickField(it, ["perda_massa_porcent", "perda_massa"]) ?? "—";

            const vol = pickField(it, ["vol_litros", "vol"]) ?? "—";
            const dvh = pickField(it, ["dvm_et", "dvh"]) ?? "—";
            const dvp = pickField(it, ["dvp_ep", "dvp"]) ?? "—";
            const ee = pickField(it, ["ee_resultado", "ee"]) ?? "—";

            const etEnsaio = pickField(it, ["et_ensaio", "dvm_et_hidro"]) ?? "—";
            const epEnsaio = pickField(it, ["ep_ensaio", "dvp_ep_hidro"]) ?? "—";
            const eeCalc = pickField(it, ["ee_calculado", "ee_hidro"]) ?? "—";
            const epPorcent = pickField(it, ["ep_porcent_final", "ep_porcent"]) ?? "—";

            const dataLanc = formatDateTimeBR(pickField(it, ["created_at", "data_lancamento", "data_selagem"]));
            const codBarras = pickField(it, ["cod_barras", "codigo_barras"]) ?? "—";
            const loteN2 = pickField(it, ["lote_nitrogenio", "lote_n2"]) ?? "—";
            const ampola = pickField(it, ["ampola_vinculada", "ampola"]) ?? "—";
            const deposito = pickField(it, ["deposito_galpao", "deposito", "setor"]) ?? "—";
            const patrimonio = pickField(it, ["n_patrimonio", "numero_patrimonio", "patrimonio"]) ?? "—";
            const localEspec = pickField(it, ["local_extintor", "local_especifico", "local"]) ?? "—";
            const dataAlt = formatDateTimeBR(pickField(it, ["data_alteracao", "updated_at"]));
            const usuarioAlt = pickField(it, ["usuario_alteracao", "alterado_por"]) ?? "—";

            return `
                <tr class="hover:bg-white/[0.03] text-xs whitespace-nowrap">
                    <td class="p-3 sticky left-0 z-10 bg-slate-950 font-mono font-bold text-slate-300 border-r border-slate-800">${esc(id)}</td>
                    <td class="p-3.5 font-mono font-black text-amber-400">${esc(selo)}</td>
                    <td class="p-3.5 font-bold text-white">${esc(cilindro)}</td>
                    <td class="p-3.5 text-slate-300">${esc(nbr)}</td>
                    <td class="p-3.5 text-slate-200">${esc(fabricante)}</td>
                    <td class="p-3.5 text-slate-300">${esc(anoFab)}</td>
                    <td class="p-3.5 text-slate-300">${esc(ultReteste)}</td>
                    <td class="p-3.5 font-bold text-red-400">${esc(proxReteste)}</td>
                    <td class="p-3.5 font-bold text-amber-400">${esc(proxRecarga)}</td>
                    <td class="p-3.5 font-bold text-indigo-300 border-r border-slate-800">${esc(tipoCap)}</td>
                    <td class="p-3.5 text-slate-200">${esc(operador)}</td>
                    <td class="p-3.5 text-center font-black text-slate-200">${esc(nivel)}</td>
                    <td class="p-3.5">${renderStatusBadge(status)}</td>

                    <td class="p-3.5 bg-orange-500/[0.03] text-orange-200 border-l border-slate-800">${esc(pVazio)}</td>
                    <td class="p-3.5 bg-orange-500/[0.03] text-orange-200">${esc(pCheio)}</td>
                    <td class="p-3.5 bg-orange-500/[0.03] text-orange-200">${esc(pAtual)}</td>
                    <td class="p-3.5 bg-orange-500/[0.03] font-bold text-orange-400">${esc(porcentDif)}</td>

                    <td class="p-3.5 bg-emerald-500/[0.03] text-emerald-200 border-l border-slate-800">${esc(tara)}</td>
                    <td class="p-3.5 bg-emerald-500/[0.03] text-emerald-200">${esc(pCilVazio)}</td>
                    <td class="p-3.5 bg-emerald-500/[0.03] font-bold text-emerald-400">${esc(perdaMassa)}</td>

                    <td class="p-3.5 bg-blue-500/[0.03] text-blue-200 border-l border-slate-800">${esc(vol)}</td>
                    <td class="p-3.5 bg-blue-500/[0.03] text-blue-200">${esc(dvh)}</td>
                    <td class="p-3.5 bg-blue-500/[0.03] text-blue-200">${esc(dvp)}</td>
                    <td class="p-3.5 bg-blue-500/[0.03] font-bold text-blue-400">${esc(ee)}</td>

                    <td class="p-3.5 bg-red-500/[0.03] text-red-200 border-l border-slate-800">${esc(etEnsaio)}</td>
                    <td class="p-3.5 bg-red-500/[0.03] text-red-200">${esc(epEnsaio)}</td>
                    <td class="p-3.5 bg-red-500/[0.03] text-red-200">${esc(eeCalc)}</td>
                    <td class="p-3.5 bg-red-500/[0.03] font-bold text-red-400">${esc(epPorcent)}</td>

                    <td class="p-3.5 text-slate-400">${esc(dataLanc)}</td>
                    <td class="p-3.5 font-mono text-slate-300">${esc(codBarras)}</td>
                    <td class="p-3.5 text-slate-300">${esc(loteN2)}</td>
                    <td class="p-3.5 text-slate-300">${esc(ampola)}</td>
                    <td class="p-3.5 text-slate-300">${esc(deposito)}</td>
                    <td class="p-3.5 font-bold text-indigo-300 bg-indigo-500/[0.03]">${esc(patrimonio)}</td>
                    <td class="p-3.5 text-slate-300">${esc(localEspec)}</td>
                    <td class="p-3.5 italic text-slate-400">${esc(dataAlt)}</td>
                    <td class="p-3.5 italic font-semibold text-amber-400">${esc(usuarioAlt)}</td>
                </tr>
            `;
        }).join("");
    } catch (err) {
        els.osItemsTableBody.innerHTML = `<tr><td colspan="37" class="px-4 py-6 text-rose-300">${esc(err.message || "Falha ao carregar itens da OS.")}</td></tr>`;
        notify(err.message || "Falha ao carregar itens da OS.", true);
    }
}

function bindCombobox() {
    const renderList = () => {
        const term = String(els.activityCompanySearch.value || "").trim().toLowerCase();
        const digits = term.replace(/\D/g, "");
        const list = state.clients.filter((c) => {
            if (!term) return true;
            const byName = String(getClientName(c)).toLowerCase().includes(term);
            const cnpjDigits = String(c?.cnpj || "").replace(/\D/g, "");
            const byCnpj = digits ? cnpjDigits.includes(digits) : String(c?.cnpj || "").toLowerCase().includes(term);
            return byName || byCnpj;
        }).slice(0, 25);

        els.activityCompanyOptions.innerHTML = list.length
            ? list.map((c) => `
                <button type="button" data-cid="${esc(c.id)}" class="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10">
                    <span class="truncate font-semibold text-white">${esc(getClientName(c))}</span>
                    <span class="font-mono text-[11px] text-amber-300">${esc(c.cnpj || "")}</span>
                </button>
            `).join("")
            : `<div class="px-3 py-2 text-xs text-slate-400">Nenhuma unidade encontrada.</div>`;
        els.activityCompanyOptions.classList.remove("hidden");
    };

    els.activityCompanySearch?.addEventListener("focus", renderList);
    els.activityCompanySearch?.addEventListener("input", () => {
        els.activityCompanyId.value = "";
        renderList();
    });
    els.activityCompanyOptions?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-cid]");
        if (!btn) return;
        selectCompanyForActivity(btn.dataset.cid);
    });
}

function bindNavigation() {
    document.addEventListener("click", async (e) => {
        const copyBtn = e.target.closest("[data-copy-cnpj]");
        if (copyBtn) {
            e.preventDefault();
            const cnpj = copyBtn.getAttribute("data-copy-cnpj") || "";
            const ok = await copyTextToClipboard(cnpj);
            if (ok) {
                const icon = copyBtn.querySelector("i");
                if (icon) {
                    icon.className = "fa-solid fa-check text-[11px] text-emerald-300";
                    setTimeout(() => {
                        icon.className = "fa-regular fa-copy text-[11px]";
                    }, 1500);
                }
                notify(`CNPJ ${cnpj} copiado para a área de transferência.`);
            } else {
                notify("Não foi possível copiar o CNPJ automaticamente.", true);
            }
            return;
        }

        const viewBtn = e.target.closest("[data-admin-view]");
        if (viewBtn) {
            e.preventDefault();
            showAdminView(viewBtn.getAttribute("data-admin-view"));
            return;
        }

        const selectActivityBtn = e.target.closest("[data-select-activity-cid]");
        if (selectActivityBtn) {
            e.preventDefault();
            selectCompanyForActivity(selectActivityBtn.getAttribute("data-select-activity-cid"));
            return;
        }

        if (e.target.closest("[data-sidebar-open]")) {
            e.preventDefault();
            setSidebarOpen(true);
            return;
        }

        if (e.target.closest("[data-sidebar-close]")) {
            e.preventDefault();
            setSidebarOpen(false);
        }
    });

    els.logoutButton?.addEventListener("click", async () => {
        if (state.supabase) {
            await state.supabase.auth.signOut().catch(() => {});
        }
        state.session = null;
        state.overview = null;
        state.clients = [];
        setSidebarOpen(false);
        els.companyPanel?.classList.add("hidden");
        els.loginPanel?.classList.remove("hidden");
    });

    window.adminEmpresas = {
        showView: showAdminView,
        setSidebarOpen,
        reload: () => loadOverviewData({ showToast: true }),
    };
}

async function handleCreateCompanySubmit(e) {
    e.preventDefault();

    const form = e.currentTarget;
    const cnpjInput = document.getElementById("companyCnpj");
    const nameInput = document.getElementById("companyName");
    const managerNameInput = document.getElementById("managerName");
    const managerCodeInput = document.getElementById("managerCode");
    const passwordInput = document.getElementById("managerPassword");
    const confirmInput = document.getElementById("managerPasswordConfirm");
    const submitBtn = document.getElementById("createButton");

    const cnpj = String(cnpjInput?.value || "").replace(/\D/g, "");
    const nomeFantasia = String(nameInput?.value || "").trim();
    const nomeGestor = String(managerNameInput?.value || "").trim();
    const codigoId = String(managerCodeInput?.value || "").trim().toUpperCase();
    const senha = String(passwordInput?.value || "");
    const senhaConfirm = String(confirmInput?.value || "");

    if (cnpj.length !== 14) {
        notify("Informe um CNPJ válido com 14 dígitos.", true);
        return;
    }
    if (nomeFantasia.length < 2) {
        notify("Informe o nome fantasia da unidade.", true);
        return;
    }
    if (nomeGestor.length < 2) {
        notify("Informe o nome do primeiro gestor.", true);
        return;
    }
    if (!/^[A-Z0-9._-]{3,40}$/.test(codigoId)) {
        notify("O código de acesso deve ter de 3 a 40 caracteres (letras, números, ., _ ou -).", true);
        return;
    }
    if (senha.length < 12 || senha.length > 128) {
        notify("A senha inicial deve ter entre 12 e 128 caracteres.", true);
        return;
    }
    if (senha !== senhaConfirm) {
        notify("A confirmação da senha não confere.", true);
        return;
    }

    const token = await getToken();
    if (!token) {
        notify("Sessão não encontrada. Faça login novamente.", true);
        els.companyPanel?.classList.add("hidden");
        els.loginPanel?.classList.remove("hidden");
        return;
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
        const res = await fetch("/api/provision-company", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
                cnpj,
                nomeFantasia,
                nomeGestor,
                codigoId,
                senha,
            }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data?.error || `Erro HTTP ${res.status}`);
            err.status = res.status;
            throw err;
        }

        form?.reset();
        await loadOverviewData({ showToast: false });
        notify(`Unidade "${data?.empresa?.nomeFantasia || nomeFantasia}" criada com sucesso.`);
    } catch (err) {
        notify(err.message || "Não foi possível criar a unidade.", true);
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function applySessionState(session) {
    state.session = session || null;
    if (state.session?.access_token) {
        els.loginPanel?.classList.add("hidden");
        els.companyPanel?.classList.remove("hidden");
        showAdminView("overview");
        await loadOverviewData();
    } else {
        setSidebarOpen(false);
        els.companyPanel?.classList.add("hidden");
        els.loginPanel?.classList.remove("hidden");
    }
}

async function init() {
    state.supabase = getSupabaseClient();
    bindCombobox();
    bindNavigation();

    document.getElementById("companyForm")?.addEventListener("submit", handleCreateCompanySubmit);

    if (state.supabase) {
        const { data } = await state.supabase.auth.getSession().catch(() => ({ data: null }));
        await applySessionState(data?.session || null);

        state.supabase.auth.onAuthStateChange(async (_event, session) => {
            if (!session) {
                await applySessionState(null);
            } else {
                state.session = session;
            }
        });
    } else {
        await applySessionState(null);
    }

    els.loginForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!state.supabase) {
            notify("Configure URL e Anon Key do Supabase na página.", true);
            return;
        }
        els.loginButton.disabled = true;
        try {
            const { data, error } = await state.supabase.auth.signInWithPassword({
                email: String(els.ownerEmail.value || "").trim(),
                password: String(els.ownerPassword.value || ""),
            });
            if (error) throw error;
            await applySessionState(data.session);
            notify("Sessão iniciada e dados carregados.");
        } catch (err) {
            await applySessionState(null);
            notify(err.message || "Falha ao entrar.", true);
        } finally {
            els.loginButton.disabled = false;
        }
    });

    els.refreshOverviewButton?.addEventListener("click", () => {
        loadOverviewData({ showToast: true });
    });
    els.clientSearch?.addEventListener("input", renderClientsTable);

    els.companyDataType?.addEventListener("change", () => {
        syncStatusSelect(els.companyDataType.value);
        runCompanyQuery();
    });
    els.companyDataStatus?.addEventListener("change", runCompanyQuery);
    els.companyOsNumber?.addEventListener("input", runCompanyQuery);
    els.refreshActivityButton?.addEventListener("click", runCompanyQuery);
    els.osDetailBackButton?.addEventListener("click", () => {
        els.osDetailPanel?.classList.add("hidden");
        els.companyDataTableWrap?.classList.remove("hidden");
    });
    document.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-os-idx]");
        if (btn) openOsItems(Number(btn.dataset.osIdx));
    });
}

init();