
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const state = {
    supabase: null,
    session: null,
    overview: null,
    clients: [],
    users: [],
    announcements: [],
    activityRows: [],
};

const els = {
    loginPanel: document.getElementById("loginPanel"),
    loginForm: document.getElementById("loginForm"),
    ownerEmail: document.getElementById("ownerEmail"),
    ownerPassword: document.getElementById("ownerPassword"),
    loginButton: document.getElementById("loginButton"),
    companyPanel: document.getElementById("companyPanel"),
    logoutButton: document.getElementById("logoutButton"),
    refreshButton: document.getElementById("refreshButton"),
    statusMessage: document.getElementById("statusMessage"),

    // Overview KPIs
    kpiEmpresas: document.getElementById("kpiEmpresas"),
    kpiUsuarios: document.getElementById("kpiUsuarios"),
    kpiAtivos: document.getElementById("kpiAtivos"),
    kpiBloqueados: document.getElementById("kpiBloqueados"),
    kpiAvisos: document.getElementById("kpiAvisos"),
    recentCompaniesBody: document.getElementById("recentCompaniesBody"),

    // Clientes / CNPJs
    clientSearchInput: document.getElementById("clientSearchInput"),
    clientsCount: document.getElementById("clientsCount"),
    clientsTableBody: document.getElementById("clientsTableBody"),

    // Consultas por cliente (Atividades)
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

    // Gestão de usuários
    userSearchInput: document.getElementById("userSearchInput"),
    usersCount: document.getElementById("usersCount"),
    usersTableBody: document.getElementById("usersTableBody"),

    // Redefinir senhas
    resetPasswordForm: document.getElementById("resetPasswordForm"),
    resetUserSelect: document.getElementById("resetUserSelect"),
    resetNewPassword: document.getElementById("resetNewPassword"),
    resetConfirmPassword: document.getElementById("resetConfirmPassword"),
    resetPasswordButton: document.getElementById("resetPasswordButton"),

    // Avisos do sino
    announcementForm: document.getElementById("announcementForm"),
    announcementCategory: document.getElementById("announcementCategory"),
    announcementTitle: document.getElementById("announcementTitle"),
    announcementDescription: document.getElementById("announcementDescription"),
    announcementExpiryDays: document.getElementById("announcementExpiryDays"),
    announcementLinkLabel: document.getElementById("announcementLinkLabel"),
    announcementLinkUrl: document.getElementById("announcementLinkUrl"),
    announcementSubmitButton: document.getElementById("announcementSubmitButton"),
    announcementsList: document.getElementById("announcementsList"),

    // Criar unidade
    provisionForm: document.getElementById("provisionForm"),
    cnpjInput: document.getElementById("cnpjInput"),
    nomeFantasiaInput: document.getElementById("nomeFantasiaInput"),
    nomeGestorInput: document.getElementById("nomeGestorInput"),
    codigoGestorInput: document.getElementById("codigoGestorInput"),
    senhaGestorInput: document.getElementById("senhaGestorInput"),
    submitButton: document.getElementById("submitButton"),
};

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
    if (!els.statusMessage) return;
    els.statusMessage.className = `fixed bottom-5 right-5 z-[80] max-w-lg rounded-xl border px-4 py-3 text-sm shadow-xl ${
        isError
            ? "border-rose-500/40 bg-rose-950/95 text-rose-200"
            : "border-emerald-500/40 bg-emerald-950/95 text-emerald-200"
    }`;
    els.statusMessage.textContent = msg;
    els.statusMessage.classList.remove("hidden");
    clearTimeout(notify._timer);
    notify._timer = setTimeout(() => {
        els.statusMessage?.classList.add("hidden");
    }, 5000);
}

function getSupabaseClient() {
    const cfg = window.__YASE_CONFIG__ || window.SUPABASE_CONFIG || {};
    const url = (
        cfg.supabaseUrl ||
        cfg.SUPABASE_URL ||
        document.querySelector('meta[name="supabase-url"]')?.content ||
        ""
    ).trim();
    const key = (
        cfg.supabaseAnonKey ||
        cfg.SUPABASE_ANON_KEY ||
        document.querySelector('meta[name="supabase-anon-key"]')?.content ||
        ""
    ).trim();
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
    const headers = {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
    };
    const res = await fetch(url, {
        method: options.method || "GET",
        cache: "no-store",
        headers,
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
    const viewMap = {
        overview: document.getElementById("overviewView"),
        clients: document.getElementById("clientsView"),
        activity: document.getElementById("activityView"),
        users: document.getElementById("usersView"),
        passwords: document.getElementById("passwordsView"),
        announcements: document.getElementById("announcementsView"),
        create: document.getElementById("createView"),
    };

    if (!viewMap[viewName]) return;

    Object.entries(viewMap).forEach(([key, section]) => {
        if (section) section.classList.toggle("hidden", key !== viewName);
    });

    document.querySelectorAll("nav [data-admin-view]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.adminView === viewName);
    });

    document.getElementById("adminSidebar")?.classList.add("-translate-x-full");
    document.getElementById("adminSidebarBackdrop")?.classList.add("hidden");
}

function renderOverview() {
    const kpis = state.overview?.kpis || {};
    if (els.kpiEmpresas) els.kpiEmpresas.textContent = kpis.empresas ?? state.clients.length;
    if (els.kpiUsuarios) els.kpiUsuarios.textContent = kpis.usuarios ?? state.users.length;
    if (els.kpiAtivos) els.kpiAtivos.textContent = kpis.ativos ?? "0";
    if (els.kpiBloqueados) els.kpiBloqueados.textContent = kpis.bloqueados ?? "0";
    if (els.kpiAvisos) els.kpiAvisos.textContent = kpis.avisosAtivos ?? state.announcements.length;

    if (!els.recentCompaniesBody) return;
    const recent = state.clients.slice(0, 6);
    if (!recent.length) {
        els.recentCompaniesBody.innerHTML = `<tr><td colspan="4" class="px-5 py-6 text-center text-slate-400">Nenhuma unidade cadastrada.</td></tr>`;
        return;
    }
    els.recentCompaniesBody.innerHTML = recent.map((c) => `
        <tr class="hover:bg-white/[0.02]">
            <td class="px-5 py-3 font-mono text-xs text-amber-300">${esc(formatCnpjDisplay(c.cnpj))}</td>
            <td class="px-5 py-3 font-semibold text-white">${esc(c.nomeFantasia || "—")}</td>
            <td class="px-5 py-3 text-xs text-slate-300">${esc(c.totalUsuarios ?? 0)}</td>
            <td class="px-5 py-3 text-right">
                <button type="button" data-consult-company="${esc(c.id)}" class="rounded-lg border border-white/15 px-3 py-1 text-xs font-bold text-slate-200 hover:bg-white/10">Consultar</button>
            </td>
        </tr>
    `).join("");
}

function renderClientsTable() {
    if (!els.clientsTableBody) return;
    const term = String(els.clientSearchInput?.value || "").trim().toLowerCase();
    const digits = term.replace(/\D/g, "");

    const filtered = state.clients.filter((c) => {
        if (!term) return true;
        const nameMatch = String(c.nomeFantasia || "").toLowerCase().includes(term);
        const cnpjDigits = String(c.cnpj || "").replace(/\D/g, "");
        const cnpjMatch = digits ? cnpjDigits.includes(digits) : String(c.cnpj || "").toLowerCase().includes(term);
        return nameMatch || cnpjMatch;
    });

    if (els.clientsCount) {
        els.clientsCount.textContent = `${filtered.length} de ${state.clients.length}`;
    }

    if (!filtered.length) {
        els.clientsTableBody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">Nenhuma unidade encontrada.</td></tr>`;
        return;
    }

    els.clientsTableBody.innerHTML = filtered.map((c) => `
        <tr class="hover:bg-white/[0.02]">
            <td class="px-5 py-3.5 font-mono text-xs text-amber-300">
                <div class="flex items-center gap-2">
                    <span>${esc(formatCnpjDisplay(c.cnpj))}</span>
                    <button type="button" data-edit-cnpj="${esc(c.id)}" class="rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-bold text-amber-300 transition hover:bg-amber-400/20">Editar CNPJ</button>
                </div>
            </td>
            <td class="px-5 py-3.5 font-semibold text-white">${esc(c.nomeFantasia || "—")}</td>
            <td class="px-5 py-3.5 text-xs text-slate-300">${esc(c.totalUsuarios ?? 0)}</td>
            <td class="px-5 py-3.5 text-xs text-emerald-300">${esc(c.usuariosAtivos ?? 0)}</td>
            <td class="px-5 py-3.5 text-xs text-rose-300">${esc(c.usuariosBloqueados ?? 0)}</td>
            <td class="px-5 py-3.5 text-right">
                <button type="button" data-consult-company="${esc(c.id)}" class="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/10">Consultar dados</button>
            </td>
        </tr>
    `).join("");
}

function renderUsersTable() {
    if (!els.usersTableBody) return;
    const term = String(els.userSearchInput?.value || "").trim().toLowerCase();
    const filtered = state.users.filter((u) => {
        if (!term) return true;
        return (
            String(u.nomeCompleto || u.nome_completo || "").toLowerCase().includes(term) ||
            String(u.codigoId || u.codigo_id || "").toLowerCase().includes(term) ||
            String(u.empresaNome || "").toLowerCase().includes(term)
        );
    });

    if (els.usersCount) {
        els.usersCount.textContent = `${filtered.length} usuário(s)`;
    }

    if (!filtered.length) {
        els.usersTableBody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">Nenhum usuário encontrado.</td></tr>`;
        return;
    }

    els.usersTableBody.innerHTML = filtered.map((u) => {
        const status = String(u.status || "ativo").toLowerCase();
        const blocked = status === "bloqueado";
        return `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-5 py-3.5 font-semibold text-white">${esc(u.nomeCompleto || u.nome_completo || "—")}</td>
                <td class="px-5 py-3.5 font-mono text-xs text-amber-300">${esc(u.codigoId || u.codigo_id || "—")}</td>
                <td class="px-5 py-3.5 text-xs text-slate-300">${esc(u.empresaNome || "—")}</td>
                <td class="px-5 py-3.5 text-xs text-slate-300">${esc(u.nivelPermissao || u.nivel_permissao || "—")}</td>
                <td class="px-5 py-3.5 text-xs">
                    <span class="rounded-full px-2.5 py-0.5 font-bold ${blocked ? "bg-rose-500/20 text-rose-300" : "bg-emerald-500/20 text-emerald-300"}">
                        ${esc(u.status || "ativo")}
                    </span>
                </td>
                <td class="px-5 py-3.5 text-right">
                    <button type="button" data-toggle-user-status="${esc(u.id)}" data-next-status="${blocked ? "ativo" : "bloqueado"}" class="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10">
                        ${blocked ? "Ativar" : "Bloquear"}
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

function populateResetUserSelect() {
    if (!els.resetUserSelect) return;
    const current = els.resetUserSelect.value;
    els.resetUserSelect.innerHTML = `<option value="">Selecione um usuário...</option>` + state.users.map((u) => {
        const nome = u.nomeCompleto || u.nome_completo || "Usuário";
        const codigo = u.codigoId || u.codigo_id || "";
        const empresa = u.empresaNome || "";
        return `<option value="${esc(u.id)}">${esc(nome)} (${esc(codigo)}) — ${esc(empresa)}</option>`;
    }).join("");
    if (current) els.resetUserSelect.value = current;
}

function renderAnnouncements() {
    if (!els.announcementsList) return;
    if (!state.announcements.length) {
        els.announcementsList.innerHTML = `<p class="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-xs text-slate-400">Nenhum aviso ativo no momento.</p>`;
        return;
    }
    els.announcementsList.innerHTML = state.announcements.map((a) => `
        <div class="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
            <div class="flex items-start justify-between gap-3">
                <div>
                    <span class="rounded-md bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">${esc(a.categoria || "Aviso")}</span>
                    <h4 class="mt-1.5 text-sm font-bold text-white">${esc(a.titulo || "")}</h4>
                    <p class="mt-1 text-xs text-slate-300">${esc(a.descricao || "")}</p>
                </div>
                <button type="button" data-deactivate-announcement="${esc(a.id)}" class="shrink-0 rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] font-bold text-rose-300 hover:bg-rose-500/10">Encerrar</button>
            </div>
        </div>
    `).join("");
}

async function loadOverview() {
    const ov = await apiRequest("/api/admin-overview");
    state.overview = ov;
    state.clients = Array.isArray(ov?.clientes) ? ov.clientes : [];
    state.users = Array.isArray(ov?.usuarios) ? ov.usuarios : [];
    state.announcements = Array.isArray(ov?.avisos) ? ov.avisos : [];

    renderOverview();
    renderClientsTable();
    renderUsersTable();
    populateResetUserSelect();
    renderAnnouncements();
}

function syncStatusSelect(type) {
    if (!els.companyDataStatus) return;
    if (type === "remittances") {
        els.companyDataStatusFilter?.classList.remove("hidden");
        els.companyOsNumberFilter?.classList.add("hidden");
        els.companyDataStatus.innerHTML = `
            <option value="">Todas as situações</option>
            <option value="ABERTO">ABERTO</option>
            <option value="FECHADO">FECHADO</option>
        `;
    } else if (type === "os") {
        els.companyDataStatusFilter?.classList.remove("hidden");
        els.companyOsNumberFilter?.classList.remove("hidden");
        els.companyDataStatus.innerHTML = `
            <option value="">Todos os status</option>
            <option value="ABERTA">ABERTA</option>
            <option value="ENCERRADA">ENCERRADA</option>
            <option value="CANCELADA">CANCELADA</option>
        `;
    } else {
        els.companyDataStatusFilter?.classList.add("hidden");
        els.companyOsNumberFilter?.classList.add("hidden");
        els.companyDataStatus.innerHTML = "";
    }
}

function normalizeRemittanceStatus(raw) {
    const val = String(raw || "").trim().toUpperCase();
    if (val === "ATIVAS" || val === "ATIVA") return "ABERTO";
    if (val === "FECHADAS" || val === "FECHADA") return "FECHADO";
    return val;
}

function renderRecords(type, rows) {
    const labels = {
        users: "Usuários cadastrados",
        remittances: "Remessas de selos",
        os: "Ordens de serviço",
    };
    if (els.companyDataTitle) els.companyDataTitle.textContent = labels[type] || "Consulta";
    if (els.companyDataCount) els.companyDataCount.textContent = `${rows.length} registro(s)`;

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
                <td class="px-5 py-3 font-semibold text-white">${esc(r.numero_lote || r.lote || r.faixa || r.id || "—")}</td>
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
    const companyId = String(els.activityCompanyId?.value || "").trim();
    const type = String(els.companyDataType?.value || "").trim();
    if (!UUID_RE.test(companyId) || !type) return;

    els.osDetailPanel?.classList.add("hidden");
    els.companyDataTableWrap?.classList.remove("hidden");
    els.companyDataPanel?.classList.remove("hidden");
    if (els.companyDataCount) els.companyDataCount.textContent = "Carregando...";

    const params = new URLSearchParams({ companyId, type });
    const rawStatus = String(els.companyDataStatus?.value || "").trim();
    const status = type === "remittances" ? normalizeRemittanceStatus(rawStatus) : rawStatus;
    if (status) params.set("status", status);

    try {
        const res = await apiRequest(`/api/admin-company-data?${params.toString()}`);
        let rows = Array.isArray(res?.records) ? res.records : [];
        if (type === "os") {
            const osNum = String(els.companyOsNumber?.value || "").trim();
            if (osNum) rows = rows.filter((r) => String(r.numero_os || "").includes(osNum));
        }
        state.activityRows = rows;
        renderRecords(type, rows);
    } catch (err) {
        if (els.companyDataCount) els.companyDataCount.textContent = "Falha ao carregar";
        els.companyDataTableHead.innerHTML = "";
        els.companyDataTableBody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-rose-300">${esc(err.message)}</td></tr>`;
        notify(err.message, true);
    }
}

async function openOsItems(idx) {
    const os = state.activityRows[idx];
    const companyId = String(els.activityCompanyId?.value || "").trim();
    if (!os || !UUID_RE.test(companyId)) return;

    els.companyDataTableWrap?.classList.add("hidden");
    els.osDetailPanel?.classList.remove("hidden");
    if (els.osDetailTitle) els.osDetailTitle.textContent = `OS #${os.numero_os ?? ""}`;

    const meta = Object.entries(os).filter(([k, v]) => v !== null && v !== undefined && k !== "empresa_id").slice(0, 9);
    els.osHeaderDetails.innerHTML = meta.map(([k, v]) => `
        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <p class="text-[10px] font-bold uppercase text-slate-500">${esc(k)}</p>
            <p class="mt-1 break-all text-xs font-semibold text-white">${esc(typeof v === "object" ? JSON.stringify(v) : v)}</p>
        </div>
    `).join("");

    els.osItemsTableBody.innerHTML = `<tr><td class="px-4 py-4 text-slate-400">Carregando itens...</td></tr>`;
    const q = new URLSearchParams({ companyId, type: "os-items", numeroOs: String(os.numero_os || "") });
    const res = await apiRequest(`/api/admin-company-data?${q.toString()}`);
    const items = Array.isArray(res?.records) ? res.records : [];
    if (!items.length) {
        els.osItemsTableHead.innerHTML = "";
        els.osItemsTableBody.innerHTML = `<tr><td class="px-4 py-4 text-slate-400">Nenhum item encontrado para esta OS.</td></tr>`;
        return;
    }
    const cols = Object.keys(items[0]).filter((c) => c !== "empresa_id").slice(0, 7);
    els.osItemsTableHead.innerHTML = `<tr>${cols.map((c) => `<th class="px-4 py-2.5">${esc(c)}</th>`).join("")}</tr>`;
    els.osItemsTableBody.innerHTML = items.map((it) => `
        <tr>${cols.map((c) => `<td class="px-4 py-2.5 text-slate-200">${esc(it[c] ?? "—")}</td>`).join("")}</tr>
    `).join("");
}

function selectCompanyForConsultation(companyId) {
    const company = state.clients.find((c) => String(c.id) === String(companyId));
    if (!company) return;
    if (els.activityCompanyId) els.activityCompanyId.value = company.id;
    if (els.activityCompanySearch) {
        els.activityCompanySearch.value = `${company.nomeFantasia || "Unidade"} (${formatCnpjDisplay(company.cnpj)})`;
    }
    switchAdminView("activity");
    if (els.companyDataType && !els.companyDataType.value) {
        els.companyDataType.value = "users";
        syncStatusSelect("users");
    }
    runCompanyQuery();
}

function bindCombobox() {
    const renderList = () => {
        if (!els.activityCompanyOptions) return;
        const term = String(els.activityCompanySearch?.value || "").trim().toLowerCase();
        const digits = term.replace(/\D/g, "");
        const list = state.clients.filter((c) => {
            if (!term) return true;
            const byName = String(c.nomeFantasia || "").toLowerCase().includes(term);
            const cnpjDigits = String(c.cnpj || "").replace(/\D/g, "");
            const byCnpj = digits ? cnpjDigits.includes(digits) : String(c.cnpj || "").toLowerCase().includes(term);
            return byName || byCnpj;
        }).slice(0, 25);

        els.activityCompanyOptions.innerHTML = list.length
            ? list.map((c) => `
                <button type="button" data-cid="${esc(c.id)}" class="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-white/10">
                    <span class="truncate font-semibold text-white">${esc(c.nomeFantasia || "Unidade")}</span>
                    <span class="font-mono text-[11px] text-amber-300">${esc(formatCnpjDisplay(c.cnpj))}</span>
                </button>
            `).join("")
            : `<div class="px-3 py-2 text-xs text-slate-400">Nenhuma unidade encontrada.</div>`;
        els.activityCompanyOptions.classList.remove("hidden");
    };

    els.activityCompanySearch?.addEventListener("focus", renderList);
    els.activityCompanySearch?.addEventListener("input", () => {
        if (els.activityCompanyId) els.activityCompanyId.value = "";
        renderList();
    });
    els.activityCompanyOptions?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-cid]");
        if (!btn) return;
        els.activityCompanyOptions.classList.add("hidden");
        selectCompanyForConsultation(btn.dataset.cid);
    });
}

function bindEditCnpjFlow() {
    const modal = document.getElementById("editCnpjModal");
    const form = document.getElementById("editCnpjForm");
    const companyIdEl = document.getElementById("editCnpjCompanyId");
    const companyNameEl = document.getElementById("editCnpjCompanyName");
    const inputEl = document.getElementById("editCnpjInput");
    const saveBtn = document.getElementById("saveEditCnpjButton");
    const closeBtn = document.getElementById("closeEditCnpjButton");
    const cancelBtn = document.getElementById("cancelEditCnpjButton");

    if (!modal || !form || !companyIdEl || !inputEl) return;

    const closeModal = () => {
        modal.classList.add("hidden");
        modal.classList.remove("flex");
        form.reset();
    };

    document.addEventListener("click", (event) => {
        const trigger = event.target.closest("[data-edit-cnpj]");
        if (!trigger) return;
        const id = String(trigger.dataset.editCnpj || "");
        const company = state.clients.find((c) => String(c.id) === id);
        if (!company) return;

        companyIdEl.value = company.id;
        if (companyNameEl) {
            companyNameEl.textContent = `${company.nomeFantasia || "Unidade"} — Atual: ${formatCnpjDisplay(company.cnpj)}`;
        }
        inputEl.value = formatCnpjDisplay(company.cnpj);
        modal.classList.remove("hidden");
        modal.classList.add("flex");
        inputEl.focus();
    });

    closeBtn?.addEventListener("click", closeModal);
    cancelBtn?.addEventListener("click", closeModal);

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const companyId = String(companyIdEl.value || "").trim();
        const newCnpj = String(inputEl.value || "").replace(/\D/g, "");

        if (newCnpj.length !== 14) {
            notify("Digite um CNPJ válido com 14 dígitos.", true);
            return;
        }

        if (saveBtn) saveBtn.disabled = true;
        try {
            await apiRequest("/api/admin-update-company-cnpj", {
                method: "PATCH",
                body: { companyId, newCnpj },
            });
            closeModal();
            notify("CNPJ atualizado com sucesso. O login da unidade já vale com o novo CNPJ.");
            await loadOverview();
        } catch (error) {
            notify(error.message || "Falha ao alterar o CNPJ.", true);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });
}

async function init() {
    state.supabase = getSupabaseClient();
    bindCombobox();
    bindEditCnpjFlow();

    document.addEventListener("click", (event) => {
        const viewBtn = event.target.closest("[data-admin-view]");
        if (viewBtn) {
            event.preventDefault();
            switchAdminView(viewBtn.dataset.adminView);
            return;
        }

        const consultBtn = event.target.closest("[data-consult-company]");
        if (consultBtn) {
            selectCompanyForConsultation(consultBtn.dataset.consultCompany);
            return;
        }

        const osBtn = event.target.closest("[data-os-idx]");
        if (osBtn) {
            openOsItems(Number(osBtn.dataset.osIdx));
            return;
        }

        const statusBtn = event.target.closest("[data-toggle-user-status]");
        if (statusBtn) {
            const userId = statusBtn.dataset.toggleUserStatus;
            const status = statusBtn.dataset.nextStatus;
            apiRequest("/api/admin-manage-user", {
                method: "PATCH",
                body: { userId, status },
            })
                .then(() => {
                    notify("Status do usuário atualizado.");
                    return loadOverview();
                })
                .catch((err) => notify(err.message, true));
            return;
        }

        const annBtn = event.target.closest("[data-deactivate-announcement]");
        if (annBtn) {
            const id = Number(annBtn.dataset.deactivateAnnouncement);
            apiRequest("/api/admin-announcements", {
                method: "PATCH",
                body: { id, ativo: false },
            })
                .then(() => {
                    notify("Aviso encerrado.");
                    return loadOverview();
                })
                .catch((err) => notify(err.message, true));
        }
    });

    els.clientSearchInput?.addEventListener("input", renderClientsTable);
    els.userSearchInput?.addEventListener("input", renderUsersTable);

    els.resetPasswordForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const userId = String(els.resetUserSelect?.value || "").trim();
        const newPassword = String(els.resetNewPassword?.value || "");
        const confirm = String(els.resetConfirmPassword?.value || "");
        if (!userId) return notify("Selecione um usuário.", true);
        if (newPassword.length < 12) return notify("A senha deve ter no mínimo 12 caracteres.", true);
        if (newPassword !== confirm) return notify("A confirmação da senha não confere.", true);

        if (els.resetPasswordButton) els.resetPasswordButton.disabled = true;
        try {
            await apiRequest("/api/admin-reset-user-password", {
                method: "POST",
                body: { userId, newPassword },
            });
            els.resetPasswordForm.reset();
            notify("Senha redefinida com sucesso.");
        } catch (err) {
            notify(err.message, true);
        } finally {
            if (els.resetPasswordButton) els.resetPasswordButton.disabled = false;
        }
    });

    els.announcementForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (els.announcementSubmitButton) els.announcementSubmitButton.disabled = true;
        try {
            await apiRequest("/api/admin-announcements", {
                method: "POST",
                body: {
                    categoria: els.announcementCategory?.value,
                    titulo: els.announcementTitle?.value,
                    descricao: els.announcementDescription?.value,
                    expiryDays: Number(els.announcementExpiryDays?.value || 30),
                    linkLabel: els.announcementLinkLabel?.value,
                    linkUrl: els.announcementLinkUrl?.value,
                },
            });
            els.announcementForm.reset();
            notify("Aviso publicado com sucesso.");
            await loadOverview();
        } catch (err) {
            notify(err.message, true);
        } finally {
            if (els.announcementSubmitButton) els.announcementSubmitButton.disabled = false;
        }
    });

    els.provisionForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (els.submitButton) els.submitButton.disabled = true;
        try {
            await apiRequest("/api/provision-company", {
                method: "POST",
                body: {
                    cnpj: els.cnpjInput?.value,
                    nomeFantasia: els.nomeFantasiaInput?.value,
                    nomeGestor: els.nomeGestorInput?.value,
                    codigoGestor: els.codigoGestorInput?.value,
                    senhaGestor: els.senhaGestorInput?.value,
                },
            });
            els.provisionForm.reset();
            notify("Unidade e gestor criados com sucesso.");
            await loadOverview();
            switchAdminView("clients");
        } catch (err) {
            notify(err.message, true);
        } finally {
            if (els.submitButton) els.submitButton.disabled = false;
        }
    });

    els.companyDataType?.addEventListener("change", () => {
        syncStatusSelect(els.companyDataType.value);
        runCompanyQuery();
    });
    els.companyDataStatus?.addEventListener("change", runCompanyQuery);
    els.companyOsNumber?.addEventListener("input", runCompanyQuery);
    els.refreshActivityButton?.addEventListener("click", runCompanyQuery);
    els.refreshButton?.addEventListener("click", () => {
        loadOverview().then(() => notify("Dados atualizados.")).catch((err) => notify(err.message, true));
    });
    els.osDetailBackButton?.addEventListener("click", () => {
        els.osDetailPanel?.classList.add("hidden");
        els.companyDataTableWrap?.classList.remove("hidden");
    });

    els.logoutButton?.addEventListener("click", async () => {
        await state.supabase?.auth.signOut();
        state.session = null;
        els.companyPanel?.classList.add("hidden");
        els.loginPanel?.classList.remove("hidden");
    });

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
            state.session = data.session;
            els.loginPanel?.classList.add("hidden");
            els.companyPanel?.classList.remove("hidden");
            await loadOverview();
            switchAdminView("overview");
            notify("Sessão iniciada.");
        } catch (err) {
            notify(err.message || "Falha ao entrar.", true);
        } finally {
            els.loginButton.disabled = false;
        }
    });

    const token = await getToken();
    if (token) {
        try {
            await loadOverview();
            els.loginPanel?.classList.add("hidden");
            els.companyPanel?.classList.remove("hidden");
            switchAdminView("overview");
        } catch (_) {
            els.loginPanel?.classList.remove("hidden");
        }
    }
}

init();