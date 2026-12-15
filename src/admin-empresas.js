const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const state = {
    supabase: null,
    session: null,
    clients: [],
    activityRows: [],
    managedUsers: [],
    passwordUsers: [],
    announcements: [],
    pendingStatusChange: null,
};

const $ = (id) => document.getElementById(id);

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function formatCnpjDisplay(value) {
    const digits = String(value || "").replace(/\D/g, "");
    if (digits.length !== 14) return value || "—";
    return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function notify(msg, isError = false) {
    const el = $("statusMessage");
    if (!el) return;
    el.className = `fixed bottom-5 right-5 z-[80] max-w-lg rounded-xl border px-4 py-3 text-sm shadow-xl ${
        isError
            ? "border-rose-500/40 bg-rose-950/95 text-rose-200"
            : "border-emerald-500/40 bg-emerald-950/95 text-emerald-200"
    }`;
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(notify._timer);
    notify._timer = setTimeout(() => el.classList.add("hidden"), 5000);
}

function getSupabaseClient() {
    const cfg = window.__YASE_CONFIG__ || window.SUPABASE_CONFIG || {};
    const url = (cfg.supabaseUrl || document.querySelector('meta[name="supabase-url"]')?.content || "").trim();
    const key = (cfg.supabaseAnonKey || document.querySelector('meta[name="supabase-anon-key"]')?.content || "").trim();
    if (!url || !key || !window.supabase?.createClient) return null;
    return window.supabase.createClient(url, key, {
        auth: { persistSession: true, autoRefreshToken: true },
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

async function apiRequest(url, options = {}) {
    const token = await getToken();
    const res = await fetch(url, {
        method: options.method || "GET",
        cache: "no-store",
        headers: {
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(options.headers || {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data?.error || `Erro HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    return data;
}

function switchAdminView(viewName) {
    const views = ["overview", "clients", "activity", "users", "passwords", "announcements", "create"];
    if (!views.includes(viewName)) return;

    views.forEach((name) => {
        $(`${name}View`)?.classList.toggle("hidden", name !== viewName);
    });

    document.querySelectorAll("nav [data-admin-view]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.adminView === viewName);
    });

    $("adminSidebar")?.classList.add("-translate-x-full");
    $("adminSidebarBackdrop")?.classList.add("hidden");

    if (viewName === "announcements" && !state.announcements.length) {
        loadAnnouncements().catch(() => {});
    }
}

/* ==================== VISÃO GERAL & CLIENTES ==================== */

function renderOverview(kpis = {}) {
    if ($("statTotalClients")) $("statTotalClients").textContent = kpis.empresas ?? state.clients.length;
    if ($("statTotalUsers")) $("statTotalUsers").textContent = kpis.usuarios ?? "0";
    if ($("statActiveUsers")) $("statActiveUsers").textContent = kpis.ativos ?? "0";
    if ($("statBlockedUsers")) $("statBlockedUsers").textContent = kpis.bloqueados ?? "0";
}

function renderClientsTable() {
    const tbody = $("clientTableBody");
    if (!tbody) return;

    const term = String($("clientSearch")?.value || "").trim().toLowerCase();
    const digits = term.replace(/\D/g, "");

    const filtered = state.clients.filter((c) => {
        if (!term) return true;
        const nameMatch = String(c.nomeFantasia || "").toLowerCase().includes(term);
        const cnpjDigits = String(c.cnpj || "").replace(/\D/g, "");
        const cnpjMatch = digits ? cnpjDigits.includes(digits) : String(c.cnpj || "").toLowerCase().includes(term);
        return nameMatch || cnpjMatch;
    });

    if ($("clientResultCount")) {
        $("clientResultCount").textContent = `${filtered.length} de ${state.clients.length}`;
    }

    if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">Nenhuma unidade encontrada.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((c) => `
        <tr class="hover:bg-white/[0.02]">
            <td class="px-5 py-3.5 font-mono text-xs text-amber-300">
                <div class="flex items-center gap-2">
                    <span>${esc(formatCnpjDisplay(c.cnpj))}</span>
                    <button type="button" data-edit-cnpj="${esc(c.id)}" class="rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-bold text-amber-300 transition hover:bg-amber-400/20">Editar CNPJ</button>
                </div>
            </td>
            <td class="px-5 py-3.5 font-semibold text-white">${esc(c.nomeFantasia || "—")}</td>
            <td class="px-5 py-3.5 text-right text-xs text-slate-300">${esc(c.totalUsuarios ?? 0)}</td>
            <td class="px-5 py-3.5 text-right text-xs text-emerald-300">${esc(c.usuariosAtivos ?? 0)}</td>
            <td class="px-5 py-3.5 text-right text-xs text-rose-300">${esc(c.usuariosBloqueados ?? 0)}</td>
            <td class="px-5 py-3.5 text-right">
                <button type="button" data-consult-company="${esc(c.id)}" class="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/10">Consultar dados</button>
            </td>
        </tr>
    `).join("");
}

async function loadOverview() {
    const ov = await apiRequest("/api/admin-overview");
    state.clients = Array.isArray(ov?.clientes) ? ov.clientes : [];
    renderOverview(ov?.kpis || {});
    renderClientsTable();
}

/* ==================== COMBOBOX REUTILIZÁVEL ==================== */

function setupCompanyCombobox({ searchId, hiddenId, optionsId, onSelect }) {
    const searchEl = $(searchId);
    const hiddenEl = $(hiddenId);
    const optionsEl = $(optionsId);
    if (!searchEl || !hiddenEl || !optionsEl) return;

    const renderList = () => {
        const term = String(searchEl.value || "").trim().toLowerCase();
        const digits = term.replace(/\D/g, "");
        const list = state.clients.filter((c) => {
            if (!term) return true;
            const byName = String(c.nomeFantasia || "").toLowerCase().includes(term);
            const cnpjDigits = String(c.cnpj || "").replace(/\D/g, "");
            const byCnpj = digits ? cnpjDigits.includes(digits) : String(c.cnpj || "").toLowerCase().includes(term);
            return byName || byCnpj;
        }).slice(0, 25);

        optionsEl.innerHTML = list.length
            ? list.map((c) => `
                <button type="button" data-cid="${esc(c.id)}" class="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10">
                    <span class="truncate font-semibold text-white">${esc(c.nomeFantasia || "Unidade")}</span>
                    <span class="font-mono text-[11px] text-amber-300">${esc(formatCnpjDisplay(c.cnpj))}</span>
                </button>
            `).join("")
            : `<div class="px-3 py-2 text-xs text-slate-400">Nenhuma unidade encontrada.</div>`;
        optionsEl.classList.remove("hidden");
    };

    searchEl.addEventListener("focus", renderList);
    searchEl.addEventListener("input", () => {
        hiddenEl.value = "";
        renderList();
    });
    optionsEl.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-cid]");
        if (!btn) return;
        const company = state.clients.find((c) => String(c.id) === String(btn.dataset.cid));
        if (!company) return;
        hiddenEl.value = company.id;
        searchEl.value = `${company.nomeFantasia || "Unidade"} (${formatCnpjDisplay(company.cnpj)})`;
        optionsEl.classList.add("hidden");
        onSelect?.(company);
    });
}

/* ==================== CONSULTAS POR CLIENTE ==================== */

function syncStatusSelect(type) {
    const statusSelect = $("companyDataStatus");
    if (!statusSelect) return;
    if (type === "remittances") {
        $("companyDataStatusFilter")?.classList.remove("hidden");
        $("companyOsNumberFilter")?.classList.add("hidden");
        statusSelect.innerHTML = `
            <option value="">Todas as situações</option>
            <option value="ABERTO">ABERTO</option>
            <option value="FECHADO">FECHADO</option>
        `;
    } else if (type === "os") {
        $("companyDataStatusFilter")?.classList.remove("hidden");
        $("companyOsNumberFilter")?.classList.remove("hidden");
        statusSelect.innerHTML = `
            <option value="">Todos os status</option>
            <option value="ABERTA">ABERTA</option>
            <option value="ENCERRADA">ENCERRADA</option>
            <option value="CANCELADA">CANCELADA</option>
        `;
    } else {
        $("companyDataStatusFilter")?.classList.add("hidden");
        $("companyOsNumberFilter")?.classList.add("hidden");
        statusSelect.innerHTML = "";
    }
}

function renderActivityRecords(type, rows) {
    const labels = {
        users: "Usuários cadastrados",
        remittances: "Remessas de selos",
        os: "Ordens de serviço",
    };
    if ($("companyDataTitle")) $("companyDataTitle").textContent = labels[type] || "Consulta";
    if ($("companyDataCount")) $("companyDataCount").textContent = `${rows.length} registro(s)`;

    const thead = $("companyDataTableHead");
    const tbody = $("companyDataTableBody");
    if (!thead || !tbody) return;

    if (!rows.length) {
        thead.innerHTML = "";
        tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-slate-400">Nenhum registro encontrado.</td></tr>`;
        return;
    }

    if (type === "users") {
        thead.innerHTML = `<tr><th class="px-5 py-3">Nome</th><th class="px-5 py-3">Código</th><th class="px-5 py-3">Permissão</th><th class="px-5 py-3">Status</th></tr>`;
        tbody.innerHTML = rows.map((u) => `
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
        thead.innerHTML = `<tr><th class="px-5 py-3">Lote / Faixa</th><th class="px-5 py-3">Tipo selo</th><th class="px-5 py-3">Situação</th><th class="px-5 py-3">Data</th></tr>`;
        tbody.innerHTML = rows.map((r) => `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-5 py-3 font-semibold text-white">${esc(r.numero_lote || r.lote || r.faixa || r.id || "—")}</td>
                <td class="px-5 py-3 text-xs text-slate-300">${esc(r.tipo_selo || "—")}</td>
                <td class="px-5 py-3 text-xs font-bold text-amber-300">${esc(r.status_lote || "—")}</td>
                <td class="px-5 py-3 text-xs text-slate-400">${esc(r.created_at ? new Date(r.created_at).toLocaleString("pt-BR") : "—")}</td>
            </tr>
        `).join("");
        return;
    }

    thead.innerHTML = `<tr><th class="px-5 py-3">Nº OS</th><th class="px-5 py-3">Cliente</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Itens</th></tr>`;
    tbody.innerHTML = rows.map((os, idx) => `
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
    const companyId = String($("activityCompanyId")?.value || "").trim();
    const type = String($("companyDataType")?.value || "").trim();
    if (!UUID_RE.test(companyId) || !type) return;

    $("osDetailPanel")?.classList.add("hidden");
    $("companyDataTableWrap")?.classList.remove("hidden");
    $("companyDataPanel")?.classList.remove("hidden");
    if ($("companyDataCount")) $("companyDataCount").textContent = "Carregando...";

    const params = new URLSearchParams({ companyId, type });
    const status = String($("companyDataStatus")?.value || "").trim();
    if (status) params.set("status", status);

    try {
        const res = await apiRequest(`/api/admin-company-data?${params.toString()}`);
        let rows = Array.isArray(res?.records) ? res.records : [];
        if (type === "os") {
            const osNum = String($("companyOsNumber")?.value || "").trim();
            if (osNum) rows = rows.filter((r) => String(r.numero_os || "").includes(osNum));
        }
        state.activityRows = rows;
        renderActivityRecords(type, rows);
    } catch (err) {
        if ($("companyDataCount")) $("companyDataCount").textContent = "Falha ao carregar";
        $("companyDataTableHead").innerHTML = "";
        $("companyDataTableBody").innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-rose-300">${esc(err.message)}</td></tr>`;
        notify(err.message, true);
    }
}

function formatDateTimeBr(value) {
    if (!value) return "—";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString("pt-BR");
}

function formatNivelBadge(nivel) {
    const n = String(nivel ?? "").replace(/[^0-9]/g, "");
    if (!n) return "—";
    return `NV ${n}`;
}

function formatStatusBadge(status) {
    const st = String(status || "").toUpperCase();
    if (!st) return "—";
    const cls = st.includes("APROV")
        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
        : st.includes("REPROV") || st.includes("INUTIL")
            ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
            : "bg-amber-500/15 text-amber-300 border-amber-500/30";
    return `<span class="inline-block rounded-md border px-2 py-0.5 text-[10px] font-black uppercase ${cls}">${esc(st)}</span>`;
}

function pickField(item, keys, fallback = "—") {
    for (const k of keys) {
        if (item[k] !== undefined && item[k] !== null && String(item[k]).trim() !== "") {
            return item[k];
        }
    }
    return fallback;
}

async function openOsItems(idx) {
    const os = state.activityRows[idx];
    const companyId = String($("activityCompanyId")?.value || "").trim();
    if (!os || !UUID_RE.test(companyId)) return;

    $("companyDataTableWrap")?.classList.add("hidden");
    $("osDetailPanel")?.classList.remove("hidden");
    if ($("osDetailTitle")) {
        const clienteLabel = os.cliente_nome || os.nome_cliente || os.razao_social || "";
        $("osDetailTitle").textContent = `OS #${os.numero_os ?? ""}${clienteLabel ? ` — ${clienteLabel}` : ""}`;
    }

    const resumoCampos = [
        ["Nº OS", os.numero_os],
        ["Cliente", os.cliente_nome || os.nome_cliente || os.razao_social],
        ["Status", os.status],
        ["Mês Ref.", os.mes_referencia],
        ["Data Abertura", formatDateTimeBr(os.data_abertura || os.created_at)],
    ].filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "");

    $("osHeaderDetails").innerHTML = resumoCampos.map(([label, val]) => `
        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <p class="text-[10px] font-bold uppercase text-slate-500">${esc(label)}</p>
            <p class="mt-1 break-all text-xs font-semibold text-white">${esc(val)}</p>
        </div>
    `).join("");

    $("osItemsTableBody").innerHTML = `<tr><td colspan="36" class="px-4 py-4 text-slate-400">Carregando itens da OS...</td></tr>`;

    const q = new URLSearchParams({ companyId, type: "os-items", numeroOs: String(os.numero_os || "") });
    const res = await apiRequest(`/api/admin-company-data?${q.toString()}`);
    const items = Array.isArray(res?.records) ? res.records : [];

    if (!items.length) {
        $("osItemsTableHead").innerHTML = "";
        $("osItemsTableBody").innerHTML = `<tr><td colspan="36" class="px-4 py-4 text-slate-400">Nenhum item encontrado para esta OS.</td></tr>`;
        return;
    }

    $("osItemsTableHead").innerHTML = `
        <tr class="text-[10px] uppercase font-black text-slate-400 border-b border-slate-800 bg-slate-900">
            <th class="p-3 sticky left-0 z-10 bg-slate-900 border-r border-slate-800">ID</th>
            <th class="p-3 text-amber-500">Nº Selo</th>
            <th class="p-3">Nº Cilindro</th>
            <th class="p-3">NBR</th>
            <th class="p-3">Fabricante</th>
            <th class="p-3">Ano Fab.</th>
            <th class="p-3">Últ. Reteste</th>
            <th class="p-3 text-red-400">Prox. Reteste</th>
            <th class="p-3 text-amber-500">Prox. Recarga</th>
            <th class="p-3 border-r border-slate-700 text-indigo-400">Tipo / Capacidade</th>
            <th class="p-3">Operador</th>
            <th class="p-3 text-center">Nível</th>
            <th class="p-3">Status</th>
            <th class="p-3 bg-orange-500/10 text-orange-400 border-l border-slate-800">P. Vazio</th>
            <th class="p-3 bg-orange-500/10 text-orange-400">P. Cheio</th>
            <th class="p-3 bg-orange-500/10 text-orange-400">P. Atual</th>
            <th class="p-3 bg-orange-500/10 text-orange-400">% Dif</th>
            <th class="p-3 bg-emerald-500/10 text-emerald-400 border-l border-slate-800">Tara</th>
            <th class="p-3 bg-emerald-500/10 text-emerald-400">P. Cil Vazio</th>
            <th class="p-3 bg-emerald-500/10 text-emerald-400">% Perda</th>
            <th class="p-3 bg-blue-500/10 text-blue-400 border-l border-slate-800">Vol.</th>
            <th class="p-3 bg-blue-500/10 text-blue-400">DVH</th>
            <th class="p-3 bg-blue-500/10 text-blue-400">DVP</th>
            <th class="p-3 bg-blue-500/10 text-blue-400">EE</th>
            <th class="p-3 bg-red-500/10 text-red-400 border-l border-slate-800">DVM=ET</th>
            <th class="p-3 bg-red-500/10 text-red-400">DVP=EP</th>
            <th class="p-3 bg-red-500/10 text-red-400">EE Calc</th>
            <th class="p-3 bg-red-500/10 text-red-400">EP (%)</th>
            <th class="p-3 text-slate-400">Data Lanç. (+Hora)</th>
            <th class="p-3">Cód. Barras</th>
            <th class="p-3">Lote N2</th>
            <th class="p-3">Ampola</th>
            <th class="p-3">Depósito</th>
            <th class="p-3 text-indigo-400 bg-indigo-500/5">Nº Patrimônio</th>
            <th class="p-3">Local Espec.</th>
            <th class="p-3 text-slate-400 italic">Data Alt. (+Hora)</th>
            <th class="p-3 text-amber-500 italic">Usuário Alt.</th>
        </tr>
    `;

    $("osItemsTableBody").innerHTML = items.map((it) => {
        const tipo = pickField(it, ["tipo_carga", "tipo", "carga"], "");
        const cap = pickField(it, ["capacidade", "cap"], "");
        const tipoCap = [tipo, cap].filter(Boolean).join(" / ") || "—";

        return `
            <tr class="hover:bg-white/[0.02] text-xs whitespace-nowrap">
                <td class="p-3 sticky left-0 bg-slate-900/95 border-r border-slate-800 font-mono text-slate-300">${esc(pickField(it, ["id"]))}</td>
                <td class="p-3 font-mono font-bold text-amber-400">${esc(pickField(it, ["numero_selo", "selo", "num_selo"]))}</td>
                <td class="p-3 font-semibold text-white">${esc(pickField(it, ["nr_cilindro", "numero_cilindro", "cilindro"]))}</td>
                <td class="p-3 text-slate-300">${esc(pickField(it, ["nbr", "norma_nbr", "nbr_select"]))}</td>
                <td class="p-3 text-slate-200">${esc(pickField(it, ["fabricante", "fabricante_nome", "cod_fabricante"]))}</td>
                <td class="p-3 text-slate-300">${esc(pickField(it, ["ano_fab", "ano_fabricacao"]))}</td>
                <td class="p-3 text-slate-300">${esc(pickField(it, ["ult_reteste", "ultimo_reteste"]))}</td>
                <td class="p-3 font-bold text-red-400">${esc(pickField(it, ["prox_reteste", "proximo_reteste"]))}</td>
                <td class="p-3 font-bold text-amber-400">${esc(pickField(it, ["prox_recarga", "proxima_recarga"]))}</td>
                <td class="p-3 border-r border-slate-800 font-semibold text-indigo-300">${esc(tipoCap)}</td>
                <td class="p-3 text-slate-200">${esc(pickField(it, ["operador_nome", "operador", "usuario_nome"]))}</td>
                <td class="p-3 text-center font-bold text-slate-200">${esc(formatNivelBadge(pickField(it, ["nivel_manutencao", "nivel"], "")))}</td>
                <td class="p-3">${formatStatusBadge(pickField(it, ["status_item", "status", "resultado"], ""))}</td>
                <td class="p-3 bg-orange-500/5 border-l border-slate-800 text-slate-200">${esc(pickField(it, ["p_vazio_valvula", "p_vazio"]))}</td>
                <td class="p-3 bg-orange-500/5 text-slate-200">${esc(pickField(it, ["p_cheio_valvula", "p_cheio"]))}</td>
                <td class="p-3 bg-orange-500/5 text-slate-200">${esc(pickField(it, ["p_atual"]))}</td>
                <td class="p-3 bg-orange-500/5 font-bold text-orange-300">${esc(pickField(it, ["porcent_dif", "percentual_dif"]))}</td>
                <td class="p-3 bg-emerald-500/5 border-l border-slate-800 text-slate-200">${esc(pickField(it, ["tara_cilindro", "tara"]))}</td>
                <td class="p-3 bg-emerald-500/5 text-slate-200">${esc(pickField(it, ["p_cil_vazio_kg", "p_cil_vazio"]))}</td>
                <td class="p-3 bg-emerald-500/5 font-bold text-emerald-300">${esc(pickField(it, ["perda_massa_porcent", "perda_massa"]))}</td>
                <td class="p-3 bg-blue-500/5 border-l border-slate-800 text-slate-200">${esc(pickField(it, ["vol_litros", "volume"]))}</td>
                <td class="p-3 bg-blue-500/5 text-slate-200">${esc(pickField(it, ["dvm_et", "dvh"]))}</td>
                <td class="p-3 bg-blue-500/5 text-slate-200">${esc(pickField(it, ["dvp_ep", "dvp"]))}</td>
                <td class="p-3 bg-blue-500/5 font-bold text-blue-300">${esc(pickField(it, ["ee_resultado", "ee"]))}</td>
                <td class="p-3 bg-red-500/5 border-l border-slate-800 text-slate-200">${esc(pickField(it, ["et_ensaio", "dvm_et"]))}</td>
                <td class="p-3 bg-red-500/5 text-slate-200">${esc(pickField(it, ["ep_ensaio", "dvp_ep"]))}</td>
                <td class="p-3 bg-red-500/5 text-slate-200">${esc(pickField(it, ["ee_calculado"]))}</td>
                <td class="p-3 bg-red-500/5 font-bold text-red-300">${esc(pickField(it, ["ep_porcent_final", "ep_porcent"]))}</td>
                <td class="p-3 text-slate-400">${esc(formatDateTimeBr(pickField(it, ["created_at", "data_lancamento"], "")))}</td>
                <td class="p-3 font-mono text-slate-300">${esc(pickField(it, ["cod_barras", "codigo_barras"]))}</td>
                <td class="p-3 text-slate-300">${esc(pickField(it, ["lote_nitrogenio", "lote_n2"]))}</td>
                <td class="p-3 text-slate-300">${esc(pickField(it, ["ampola_vinculada", "ampola"]))}</td>
                <td class="p-3 text-slate-300">${esc(pickField(it, ["deposito_galpao", "deposito"]))}</td>
                <td class="p-3 bg-indigo-500/5 font-semibold text-indigo-300">${esc(pickField(it, ["n_patrimonio", "patrimonio", "numero_patrimonio"]))}</td>
                <td class="p-3 text-slate-300">${esc(pickField(it, ["local_extintor", "local_especifico", "local"]))}</td>
                <td class="p-3 italic text-slate-400">${esc(formatDateTimeBr(pickField(it, ["data_alteracao", "updated_at"], "")))}</td>
                <td class="p-3 italic text-amber-400">${esc(pickField(it, ["usuario_alteracao", "alterado_por"]))}</td>
            </tr>
        `;
    }).join("");
}

/* ==================== GESTÃO DE USUÁRIOS ==================== */

function renderManagedUsers() {
    const tbody = $("managedUsersTableBody");
    if (!tbody) return;

    const term = String($("managedUserSearch")?.value || "").trim().toLowerCase();
    const statusFilter = String($("managedUserStatusFilter")?.value || "").toLowerCase();
    const roleFilter = String($("managedUserRoleFilter")?.value || "").toLowerCase();

    const filtered = state.managedUsers.filter((u) => {
        const name = String(u.nome_completo || "").toLowerCase();
        const code = String(u.codigo_id || "").toLowerCase();
        const status = String(u.status || "ativo").toLowerCase();
        const role = String(u.nivel_permissao || "").toLowerCase();

        if (term && !name.includes(term) && !code.includes(term)) return false;
        if (statusFilter && status !== statusFilter) return false;
        if (roleFilter && !role.includes(roleFilter)) return false;
        return true;
    });

    const total = state.managedUsers.length;
    const blockedCount = state.managedUsers.filter((u) => String(u.status || "").toLowerCase() === "bloqueado").length;
    if ($("managedUsersTotal")) $("managedUsersTotal").textContent = total;
    if ($("managedUsersActive")) $("managedUsersActive").textContent = total - blockedCount;
    if ($("managedUsersBlocked")) $("managedUsersBlocked").textContent = blockedCount;
    if ($("managedUsersResultCount")) $("managedUsersResultCount").textContent = `${filtered.length} de ${total} usuário(s)`;

    if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-slate-400">Nenhum usuário encontrado com os filtros atuais.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((u) => {
        const blocked = String(u.status || "ativo").toLowerCase() === "bloqueado";
        return `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-5 py-3.5 font-semibold text-white">${esc(u.nome_completo || "—")}</td>
                <td class="px-5 py-3.5 font-mono text-xs text-amber-300">${esc(u.codigo_id || "—")}</td>
                <td class="px-5 py-3.5 text-xs text-slate-300">${esc(u.nivel_permissao || "—")}</td>
                <td class="px-5 py-3.5 text-xs">
                    <span class="rounded-full px-2.5 py-0.5 font-bold ${blocked ? "bg-rose-500/20 text-rose-300" : "bg-emerald-500/20 text-emerald-300"}">
                        ${esc(u.status || "ativo")}
                    </span>
                </td>
                <td class="px-5 py-3.5 text-right">
                    <div class="inline-flex flex-wrap justify-end gap-2">
                        <button type="button" data-open-edit-user="${esc(u.id)}" class="rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10">Editar</button>
                        <button type="button" data-open-reset-user="${esc(u.id)}" class="rounded-lg border border-amber-400/30 px-2.5 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-400/10">Redefinir senha</button>
                        <button type="button" data-open-status-user="${esc(u.id)}" class="rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-bold ${blocked ? "text-emerald-300" : "text-rose-300"} hover:bg-white/10">
                            ${blocked ? "Reativar" : "Bloquear"}
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");
}

async function loadManagedUsers(company) {
    if (!company?.id) return;
    $("managedUsersEmptyState")?.classList.add("hidden");
    $("managedUsersPanel")?.classList.remove("hidden");
    if ($("managedUsersCompanyTitle")) {
        $("managedUsersCompanyTitle").textContent = `Usuários — ${company.nomeFantasia || "Unidade"}`;
    }
    const res = await apiRequest(`/api/admin-company-data?companyId=${encodeURIComponent(company.id)}&type=users`);
    state.managedUsers = Array.isArray(res?.records) ? res.records : [];
    renderManagedUsers();
}

/* ==================== REDEFINIR SENHAS ==================== */

async function loadPasswordUsers(company, preselectUserId = "") {
    const select = $("passwordUserSelect");
    const statusEl = $("passwordUserListStatus");
    if (!select) return;

    select.disabled = true;
    select.innerHTML = `<option value="">Carregando usuários...</option>`;
    $("passwordSelectedUserCard")?.classList.add("hidden");
    $("passwordResetForm")?.classList.add("hidden");
    $("passwordUsersEmptyState")?.classList.remove("hidden");

    const res = await apiRequest(`/api/admin-company-data?companyId=${encodeURIComponent(company.id)}&type=users`);
    state.passwordUsers = Array.isArray(res?.records) ? res.records : [];

    if (!state.passwordUsers.length) {
        select.innerHTML = `<option value="">Nenhum usuário cadastrado nesta unidade</option>`;
        if (statusEl) statusEl.textContent = "Esta unidade não possui usuários cadastrados.";
        return;
    }

    select.innerHTML = `<option value="">Selecione o usuário...</option>` + state.passwordUsers.map((u) =>
        `<option value="${esc(u.id)}">${esc(u.nome_completo || "Usuário")} (${esc(u.codigo_id || "")}) — ${esc(u.nivel_permissao || "")}</option>`
    ).join("");
    select.disabled = false;
    if (statusEl) statusEl.textContent = `${state.passwordUsers.length} usuário(s) encontrado(s).`;

    if (preselectUserId) {
        select.value = preselectUserId;
        select.dispatchEvent(new Event("change"));
    }
}

/* ==================== AVISOS DO SINO ==================== */

async function loadAnnouncements() {
    const listEl = $("announcementList");
    const res = await apiRequest("/api/admin-announcements");
    state.announcements = Array.isArray(res?.announcements) ? res.announcements : [];
    if ($("announcementResultCount")) {
        $("announcementResultCount").textContent = `${state.announcements.length} aviso(s)`;
    }
    if (!listEl) return;

    if (!state.announcements.length) {
        listEl.innerHTML = `<p class="px-2 py-6 text-center text-sm text-slate-400">Nenhum aviso publicado.</p>`;
        return;
    }

    listEl.innerHTML = state.announcements.map((a) => `
        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <span class="rounded-md bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">${esc(a.categoria || "AVISO")}</span>
                    <span class="ml-2 text-[11px] ${a.ativo ? "text-emerald-300" : "text-slate-500"}">${a.ativo ? "Ativo" : "Encerrado"}</span>
                    <h4 class="mt-1.5 text-sm font-bold text-white">${esc(a.titulo || "")}</h4>
                    <p class="mt-1 text-xs text-slate-300">${esc(a.descricao || "")}</p>
                </div>
                ${a.ativo ? `<button type="button" data-close-announcement="${esc(a.id)}" class="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/10">Encerrar</button>` : ""}
            </div>
        </div>
    `).join("");
}

/* ==================== EDITAR CNPJ MODAL ==================== */

function bindEditCnpjFlow() {
    const modal = $("editCnpjModal");
    const form = $("editCnpjForm");
    if (!modal || !form) return;

    const closeModal = () => {
        modal.classList.add("hidden");
        modal.classList.remove("flex");
        form.reset();
    };

    $("closeEditCnpjButton")?.addEventListener("click", closeModal);
    $("cancelEditCnpjButton")?.addEventListener("click", closeModal);

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const companyId = String($("editCnpjCompanyId")?.value || "").trim();
        const newCnpj = String($("editCnpjInput")?.value || "").replace(/\D/g, "");
        if (newCnpj.length !== 14) return notify("Digite um CNPJ válido com 14 dígitos.", true);

        const saveBtn = $("saveEditCnpjButton");
        if (saveBtn) saveBtn.disabled = true;
        try {
            await apiRequest("/api/admin-update-company-cnpj", {
                method: "PATCH",
                body: { companyId, newCnpj },
            });
            closeModal();
            notify("CNPJ atualizado com sucesso. O login da unidade já vale com o novo CNPJ.");
            await loadOverview();
        } catch (err) {
            notify(err.message || "Falha ao alterar o CNPJ.", true);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });
}

/* ==================== INICIALIZAÇÃO ==================== */

async function init() {
    state.supabase = getSupabaseClient();
    bindEditCnpjFlow();

    setupCompanyCombobox({
        searchId: "activityCompanySearch",
        hiddenId: "activityCompanyId",
        optionsId: "activityCompanyOptions",
        onSelect: () => {
            if (!$("companyDataType")?.value) {
                $("companyDataType").value = "users";
                syncStatusSelect("users");
            }
            runCompanyQuery();
        },
    });

    setupCompanyCombobox({
        searchId: "managementCompanySearch",
        hiddenId: "managementCompanyId",
        optionsId: "managementCompanyOptions",
        onSelect: (company) => loadManagedUsers(company).catch((err) => notify(err.message, true)),
    });

    setupCompanyCombobox({
        searchId: "passwordCompanySearch",
        hiddenId: "passwordCompanyId",
        optionsId: "passwordCompanyOptions",
        onSelect: (company) => loadPasswordUsers(company).catch((err) => notify(err.message, true)),
    });

    document.addEventListener("click", (event) => {
        const viewBtn = event.target.closest("[data-admin-view]");
        if (viewBtn) {
            event.preventDefault();
            switchAdminView(viewBtn.dataset.adminView);
            return;
        }

        if (event.target.closest("[data-sidebar-open]")) {
            $("adminSidebar")?.classList.remove("-translate-x-full");
            $("adminSidebarBackdrop")?.classList.remove("hidden");
            return;
        }
        if (event.target.closest("[data-sidebar-close]")) {
            $("adminSidebar")?.classList.add("-translate-x-full");
            $("adminSidebarBackdrop")?.classList.add("hidden");
            return;
        }

        const editCnpjBtn = event.target.closest("[data-edit-cnpj]");
        if (editCnpjBtn) {
            const company = state.clients.find((c) => String(c.id) === String(editCnpjBtn.dataset.editCnpj));
            if (!company) return;
            $("editCnpjCompanyId").value = company.id;
            $("editCnpjCompanyName").textContent = `${company.nomeFantasia || "Unidade"} — Atual: ${formatCnpjDisplay(company.cnpj)}`;
            $("editCnpjInput").value = formatCnpjDisplay(company.cnpj);
            $("editCnpjModal")?.classList.remove("hidden");
            $("editCnpjModal")?.classList.add("flex");
            return;
        }

        const consultBtn = event.target.closest("[data-consult-company]");
        if (consultBtn) {
            const company = state.clients.find((c) => String(c.id) === String(consultBtn.dataset.consultCompany));
            if (!company) return;
            $("activityCompanyId").value = company.id;
            $("activityCompanySearch").value = `${company.nomeFantasia || "Unidade"} (${formatCnpjDisplay(company.cnpj)})`;
            switchAdminView("activity");
            if (!$("companyDataType")?.value) {
                $("companyDataType").value = "users";
                syncStatusSelect("users");
            }
            runCompanyQuery();
            return;
        }

        const osBtn = event.target.closest("[data-os-idx]");
        if (osBtn) {
            openOsItems(Number(osBtn.dataset.osIdx));
            return;
        }

        const editUserBtn = event.target.closest("[data-open-edit-user]");
        if (editUserBtn) {
            const u = state.managedUsers.find((item) => String(item.id) === String(editUserBtn.dataset.openEditUser));
            if (!u) return;
            $("editUserId").value = u.id;
            $("editUserName").value = u.nome_completo || "";
            $("editUserCode").value = u.codigo_id || "";
            $("editUserPermission").value = u.nivel_permissao || "Operador";
            $("editUserStatus").value = String(u.status || "ativo").toLowerCase();
            $("editUserModal")?.classList.remove("hidden");
            $("editUserModal")?.classList.add("flex");
            return;
        }

        if (event.target.closest("[data-close-edit-user]")) {
            $("editUserModal")?.classList.add("hidden");
            $("editUserModal")?.classList.remove("flex");
            return;
        }

        const resetUserBtn = event.target.closest("[data-open-reset-user]");
        if (resetUserBtn) {
            const companyId = $("managementCompanyId")?.value;
            const company = state.clients.find((c) => String(c.id) === String(companyId));
            if (!company) return;
            $("passwordCompanyId").value = company.id;
            $("passwordCompanySearch").value = `${company.nomeFantasia || "Unidade"} (${formatCnpjDisplay(company.cnpj)})`;
            switchAdminView("passwords");
            loadPasswordUsers(company, resetUserBtn.dataset.openResetUser).catch((err) => notify(err.message, true));
            return;
        }

        const statusUserBtn = event.target.closest("[data-open-status-user]");
        if (statusUserBtn) {
            const u = state.managedUsers.find((item) => String(item.id) === String(statusUserBtn.dataset.openStatusUser));
            if (!u) return;
            const blocking = String(u.status || "ativo").toLowerCase() !== "bloqueado";
            state.pendingStatusChange = { userId: u.id, status: blocking ? "bloqueado" : "ativo" };
            $("userStatusTitle").textContent = blocking ? "Bloquear acesso?" : "Reativar acesso?";
            $("userStatusDescription").textContent = blocking
                ? `O usuário ${u.nome_completo} (${u.codigo_id}) ficará sem acesso ao sistema até ser reativado.`
                : `O usuário ${u.nome_completo} (${u.codigo_id}) voltará a ter acesso ao sistema.`;
            $("confirmUserStatusButton").textContent = blocking ? "Bloquear acesso" : "Reativar acesso";
            $("userStatusModal")?.classList.remove("hidden");
            $("userStatusModal")?.classList.add("flex");
            return;
        }

        const togglePwdBtn = event.target.closest("[data-toggle-password]");
        if (togglePwdBtn) {
            const target = $(togglePwdBtn.dataset.togglePassword);
            if (target) target.type = target.type === "password" ? "text" : "password";
            return;
        }

        const closeAnnBtn = event.target.closest("[data-close-announcement]");
        if (closeAnnBtn) {
            apiRequest("/api/admin-announcements", {
                method: "PATCH",
                body: { id: Number(closeAnnBtn.dataset.closeAnnouncement), ativo: false },
            })
                .then(() => {
                    notify("Aviso encerrado.");
                    return loadAnnouncements();
                })
                .catch((err) => notify(err.message, true));
        }
    });

    $("cancelUserStatusButton")?.addEventListener("click", () => {
        state.pendingStatusChange = null;
        $("userStatusModal")?.classList.add("hidden");
        $("userStatusModal")?.classList.remove("flex");
    });

    $("confirmUserStatusButton")?.addEventListener("click", async () => {
        if (!state.pendingStatusChange) return;
        try {
            await apiRequest("/api/admin-manage-user", {
                method: "PATCH",
                body: state.pendingStatusChange,
            });
            $("userStatusModal")?.classList.add("hidden");
            $("userStatusModal")?.classList.remove("flex");
            notify("Status do usuário atualizado.");
            const company = state.clients.find((c) => String(c.id) === String($("managementCompanyId")?.value));
            if (company) await loadManagedUsers(company);
            await loadOverview();
        } catch (err) {
            notify(err.message, true);
        }
    });

    $("editUserForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const saveBtn = $("saveEditedUserButton");
        if (saveBtn) saveBtn.disabled = true;
        try {
            await apiRequest("/api/admin-manage-user", {
                method: "PATCH",
                body: {
                    userId: $("editUserId")?.value,
                    nomeCompleto: $("editUserName")?.value,
                    codigoId: $("editUserCode")?.value,
                    nivelPermissao: $("editUserPermission")?.value,
                    status: $("editUserStatus")?.value,
                },
            });
            $("editUserModal")?.classList.add("hidden");
            $("editUserModal")?.classList.remove("flex");
            notify("Usuário atualizado com sucesso.");
            const company = state.clients.find((c) => String(c.id) === String($("managementCompanyId")?.value));
            if (company) await loadManagedUsers(company);
            await loadOverview();
        } catch (err) {
            notify(err.message, true);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });

    $("passwordUserSelect")?.addEventListener("change", () => {
        const uid = $("passwordUserSelect")?.value;
        const user = state.passwordUsers.find((u) => String(u.id) === String(uid));
        if (!user) {
            $("passwordSelectedUserCard")?.classList.add("hidden");
            $("passwordResetForm")?.classList.add("hidden");
            $("passwordUsersEmptyState")?.classList.remove("hidden");
            return;
        }
        $("passwordSelectedUserName").textContent = user.nome_completo || "Usuário";
        $("passwordSelectedUserDetails").textContent = `Código: ${user.codigo_id || "—"} • Permissão: ${user.nivel_permissao || "—"}`;
        $("passwordSelectedUserStatus").textContent = user.status || "ativo";
        $("passwordSelectedUserCard")?.classList.remove("hidden");
        $("passwordResetForm")?.classList.remove("hidden");
        $("passwordUsersEmptyState")?.classList.add("hidden");
    });

    $("passwordNewValue")?.addEventListener("input", () => {
        const len = String($("passwordNewValue")?.value || "").length;
        if ($("passwordLengthStatus")) {
            $("passwordLengthStatus").textContent = `${len} / 12 caracteres mínimos`;
        }
    });

    $("passwordResetForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const userId = $("passwordUserSelect")?.value;
        const newPassword = String($("passwordNewValue")?.value || "");
        const confirm = String($("passwordConfirmValue")?.value || "");
        if (!userId) return notify("Selecione um usuário.", true);
        if (newPassword.length < 12) return notify("A senha deve ter no mínimo 12 caracteres.", true);
        if (newPassword !== confirm) return notify("A confirmação da senha não confere.", true);

        const btn = $("savePasswordButton");
        if (btn) btn.disabled = true;
        try {
            await apiRequest("/api/admin-reset-user-password", {
                method: "POST",
                body: { userId, newPassword },
            });
            $("passwordResetForm").reset();
            if ($("passwordLengthStatus")) $("passwordLengthStatus").textContent = "0 / 12 caracteres mínimos";
            notify("Senha redefinida com sucesso.");
        } catch (err) {
            notify(err.message, true);
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    $("announcementForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = $("publishAnnouncementButton");
        if (btn) btn.disabled = true;
        try {
            const rawExpiry = $("announcementExpiresAt")?.value;
            await apiRequest("/api/admin-announcements", {
                method: "POST",
                body: {
                    categoria: $("announcementCategory")?.value,
                    titulo: $("announcementTitle")?.value,
                    descricao: $("announcementDescription")?.value,
                    expiraEm: rawExpiry ? new Date(rawExpiry).toISOString() : undefined,
                    linkUrl: $("announcementLinkUrl")?.value,
                    linkLabel: $("announcementLinkLabel")?.value,
                },
            });
            $("announcementForm").reset();
            notify("Aviso publicado com sucesso.");
            await loadAnnouncements();
        } catch (err) {
            notify(err.message, true);
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    $("companyForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const pwd = String($("managerPassword")?.value || "");
        const confirm = String($("managerPasswordConfirm")?.value || "");
        if (pwd !== confirm) return notify("A confirmação da senha inicial não confere.", true);

        const btn = $("createButton");
        if (btn) btn.disabled = true;
        try {
            await apiRequest("/api/provision-company", {
                method: "POST",
                body: {
                    cnpj: $("companyCnpj")?.value,
                    nomeFantasia: $("companyName")?.value,
                    nomeGestor: $("managerName")?.value,
                    codigoGestor: $("managerCode")?.value,
                    senhaGestor: pwd,
                },
            });
            $("companyForm").reset();
            notify("Unidade e gestor criados com sucesso.");
            await loadOverview();
            switchAdminView("clients");
        } catch (err) {
            notify(err.message, true);
        } finally {
            if (btn) btn.disabled = false;
        }
    });

    $("clientSearch")?.addEventListener("input", renderClientsTable);
    $("managedUserSearch")?.addEventListener("input", renderManagedUsers);
    $("managedUserStatusFilter")?.addEventListener("change", renderManagedUsers);
    $("managedUserRoleFilter")?.addEventListener("change", renderManagedUsers);
    $("refreshManagedUsersButton")?.addEventListener("click", () => {
        const company = state.clients.find((c) => String(c.id) === String($("managementCompanyId")?.value));
        if (company) loadManagedUsers(company).catch((err) => notify(err.message, true));
    });

    $("companyDataType")?.addEventListener("change", () => {
        syncStatusSelect($("companyDataType").value);
        runCompanyQuery();
    });
    $("companyDataStatus")?.addEventListener("change", runCompanyQuery);
    $("companyOsNumber")?.addEventListener("input", runCompanyQuery);
    $("refreshActivityButton")?.addEventListener("click", runCompanyQuery);
    $("refreshOverviewButton")?.addEventListener("click", () => {
        loadOverview().then(() => notify("Dados atualizados.")).catch((err) => notify(err.message, true));
    });
    $("refreshAnnouncementsButton")?.addEventListener("click", () => {
        loadAnnouncements().then(() => notify("Avisos atualizados.")).catch((err) => notify(err.message, true));
    });
    $("osDetailBackButton")?.addEventListener("click", () => {
        $("osDetailPanel")?.classList.add("hidden");
        $("companyDataTableWrap")?.classList.remove("hidden");
    });

    $("logoutButton")?.addEventListener("click", async () => {
        await state.supabase?.auth.signOut();
        state.session = null;
        $("companyPanel")?.classList.add("hidden");
        $("loginPanel")?.classList.remove("hidden");
    });

    $("loginForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!state.supabase) return notify("Configure URL e Anon Key do Supabase na página.", true);
        $("loginButton").disabled = true;
        try {
            const { data, error } = await state.supabase.auth.signInWithPassword({
                email: String($("ownerEmail")?.value || "").trim(),
                password: String($("ownerPassword")?.value || ""),
            });
            if (error) throw error;
            state.session = data.session;
            $("loginPanel")?.classList.add("hidden");
            $("companyPanel")?.classList.remove("hidden");
            await loadOverview();
            switchAdminView("overview");
            notify("Sessão iniciada.");
        } catch (err) {
            notify(err.message || "Falha ao entrar.", true);
        } finally {
            $("loginButton").disabled = false;
        }
    });

    const token = await getToken();
    if (token) {
        try {
            await loadOverview();
            $("loginPanel")?.classList.add("hidden");
            $("companyPanel")?.classList.remove("hidden");
            switchAdminView("overview");
        } catch (_) {
            $("loginPanel")?.classList.remove("hidden");
        }
    }
}

init();