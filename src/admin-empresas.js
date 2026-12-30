const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ADMIN_VIEWS = [
    "overview",
    "clients",
    "activity",
    "audit",
    "announcements",
    "create",
];

const state = {
    supabase: null,
    session: null,
    overview: null,
    clients: [],
    activityRows: [],
    announcements: [],
    auditEntries: [],
    auditOffset: 0,
    auditHasMore: false,
    lastCreatedCredentials: null,
    lastLookupCnpj: "",
    ibgeMonitor: null,
    ibgeBusy: false,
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

    // Overview KPIs & widgets
    statTotalClients: document.getElementById("statTotalClients"),
    statClientsBreakdown: document.getElementById("statClientsBreakdown"),
    statTotalUsers: document.getElementById("statTotalUsers"),
    statActiveUsers: document.getElementById("statActiveUsers"),
    statBlockedUsers: document.getElementById("statBlockedUsers"),
    statTotalOrders: document.getElementById("statTotalOrders"),
    statOrdersBreakdown: document.getElementById("statOrdersBreakdown"),
    statTotalItems: document.getElementById("statTotalItems"),
    statItemsBreakdown: document.getElementById("statItemsBreakdown"),
    statAvailableSeals: document.getElementById("statAvailableSeals"),
    statSealsBreakdown: document.getElementById("statSealsBreakdown"),
    statAlertCount: document.getElementById("statAlertCount"),
    ibgeMonitorBadge: document.getElementById("ibgeMonitorBadge"),
    overviewAlertsList: document.getElementById("overviewAlertsList"),
    overviewRankingList: document.getElementById("overviewRankingList"),

    // Clients table
    clientStatusFilter: document.getElementById("clientStatusFilter"),
    clientSearch: document.getElementById("clientSearch"),
    clientResultCount: document.getElementById("clientResultCount"),
    clientTableBody: document.getElementById("clientTableBody"),

    // Consultas & Usuários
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

    // Auditoria global
    auditCompanySelect: document.getElementById("auditCompanySelect"),
    auditActionSelect: document.getElementById("auditActionSelect"),
    auditResultCount: document.getElementById("auditResultCount"),
    auditTableBody: document.getElementById("auditTableBody"),
    auditLoadMoreWrap: document.getElementById("auditLoadMoreWrap"),
    auditLoadMoreButton: document.getElementById("auditLoadMoreButton"),
    refreshAuditButton: document.getElementById("refreshAuditButton"),

    // Avisos do sino
    announcementForm: document.getElementById("announcementForm"),
    announcementCategory: document.getElementById("announcementCategory"),
    announcementExpiresAt: document.getElementById("announcementExpiresAt"),
    announcementTitle: document.getElementById("announcementTitle"),
    announcementDescription: document.getElementById("announcementDescription"),
    announcementLinkUrl: document.getElementById("announcementLinkUrl"),
    announcementLinkLabel: document.getElementById("announcementLinkLabel"),
    publishAnnouncementButton: document.getElementById("publishAnnouncementButton"),
    refreshAnnouncementsButton: document.getElementById("refreshAnnouncementsButton"),
    announcementResultCount: document.getElementById("announcementResultCount"),
    announcementList: document.getElementById("announcementList"),

    // Create company
    companyForm: document.getElementById("companyForm"),
    companyCnpj: document.getElementById("companyCnpj"),
    lookupCreateCnpjButton: document.getElementById("lookupCreateCnpjButton"),
    createCnpjFeedback: document.getElementById("createCnpjFeedback"),
    companyName: document.getElementById("companyName"),
    companyRazaoSocial: document.getElementById("companyRazaoSocial"),
    managerName: document.getElementById("managerName"),
    managerCode: document.getElementById("managerCode"),
    managerPassword: document.getElementById("managerPassword"),
    managerPasswordConfirm: document.getElementById("managerPasswordConfirm"),
    generatePasswordButton: document.getElementById("generatePasswordButton"),
    toggleCreatePasswordVisibility: document.getElementById("toggleCreatePasswordVisibility"),
    companyObservacoesAdmin: document.getElementById("companyObservacoesAdmin"),
    createButton: document.getElementById("createButton"),
    createdUnitSummaryCard: document.getElementById("createdUnitSummaryCard"),
    createdSummaryTitle: document.getElementById("createdSummaryTitle"),
    createdSummaryMeta: document.getElementById("createdSummaryMeta"),
    copyCredentialsWhatsappButton: document.getElementById("copyCredentialsWhatsappButton"),

    // Modals
    editCompanyModal: document.getElementById("editCompanyModal"),
    editCompanyForm: document.getElementById("editCompanyForm"),
    editCompanyId: document.getElementById("editCompanyId"),
    editCompanyCnpj: document.getElementById("editCompanyCnpj"),
    editCompanyStatus: document.getElementById("editCompanyStatus"),
    editCompanyNomeFantasia: document.getElementById("editCompanyNomeFantasia"),
    editCompanyRazaoSocial: document.getElementById("editCompanyRazaoSocial"),
    editCompanyMotivoWrap: document.getElementById("editCompanyMotivoWrap"),
    editCompanyMotivo: document.getElementById("editCompanyMotivo"),
    editCompanyObs: document.getElementById("editCompanyObs"),
    saveEditCompanyBtn: document.getElementById("saveEditCompanyBtn"),

    blockCompanyModal: document.getElementById("blockCompanyModal"),
    blockCompanyForm: document.getElementById("blockCompanyForm"),
    blockCompanyId: document.getElementById("blockCompanyId"),
    blockCompanyTargetStatus: document.getElementById("blockCompanyTargetStatus"),
    blockCompanyTitle: document.getElementById("blockCompanyTitle"),
    blockCompanyDescription: document.getElementById("blockCompanyDescription"),
    blockCompanyMotivoWrap: document.getElementById("blockCompanyMotivoWrap"),
    blockCompanyMotivo: document.getElementById("blockCompanyMotivo"),
    confirmBlockCompanyBtn: document.getElementById("confirmBlockCompanyBtn"),

    deleteCompanyModal: document.getElementById("deleteCompanyModal"),
    deleteCompanyForm: document.getElementById("deleteCompanyForm"),
    deleteCompanyId: document.getElementById("deleteCompanyId"),
    deleteCompanyWarning: document.getElementById("deleteCompanyWarning"),
    deleteCompanyConfirmCnpj: document.getElementById("deleteCompanyConfirmCnpj"),
    confirmDeleteCompanyBtn: document.getElementById("confirmDeleteCompanyBtn"),

    editUserModal: document.getElementById("editUserModal"),
    editUserForm: document.getElementById("editUserForm"),
    editUserId: document.getElementById("editUserId"),
    editUserCompanyId: document.getElementById("editUserCompanyId"),
    editUserName: document.getElementById("editUserName"),
    editUserCode: document.getElementById("editUserCode"),
    editUserStatus: document.getElementById("editUserStatus"),
    editUserLevel: document.getElementById("editUserLevel"),
    saveEditUserBtn: document.getElementById("saveEditUserBtn"),

    statusMessage: document.getElementById("statusMessage"),
};

let notifyTimer = null;

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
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
    if (notifyTimer) clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
        els.statusMessage?.classList.add("hidden");
    }, isError ? 7000 : 4500);
}

function formatCnpjDisplay(raw) {
    const d = String(raw || "").replace(/\D/g, "");
    if (d.length !== 14) return String(raw || "—");
    return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function applyCnpjMask(value) {
    const d = String(value || "").replace(/\D/g, "").slice(0, 14);
    if (d.length <= 2) return d;
    if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
    if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
    if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function isValidCnpjDigits(cnpj) {
    if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
    const calc = (base, weights) => {
        const sum = base.split("").reduce((acc, dig, idx) => acc + Number(dig) * weights[idx], 0);
        const rem = sum % 11;
        return rem < 2 ? 0 : 11 - rem;
    };
    const d1 = calc(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = calc(cnpj.slice(0, 12) + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return cnpj.endsWith(`${d1}${d2}`);
}

async function copyTextToClipboard(text) {
    const value = String(text || "").trim();
    if (!value || value === "—") return false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        try {
            await navigator.clipboard.writeText(value);
            return true;
        } catch (_) {
            // fallback abaixo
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

function setModalOpen(modalEl, open) {
    if (!modalEl) return;
    if (open) {
        modalEl.classList.remove("hidden");
        modalEl.classList.add("flex");
    } else {
        modalEl.classList.add("hidden");
        modalEl.classList.remove("flex");
    }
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
    } else if (target === "announcements") {
        ensureDefaultAnnouncementExpiry();
        loadAnnouncements({ silent: false });
    } else if (target === "audit") {
        populateAuditCompanyFilter();
        loadAuditLogs({ reset: true });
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

async function apiRequest(url, method = "GET", body = undefined) {
    const token = await getToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const options = { method, cache: "no-store", headers };
    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data?.error || `Erro HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }
    return data;
}

const apiGet = (url) => apiRequest(url, "GET");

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
        c?.razaoSocial ||
        c?.razao_social ||
        c?.nome ||
        "Unidade"
    );
}

function getClientStatus(c) {
    return String(c?.status || "ativo").trim().toLowerCase() === "bloqueado"
        ? "bloqueado"
        : "ativo";
}

function getClientCounts(c) {
    const active = Number(c?.usuariosAtivos ?? c?.usuarios_ativos ?? c?.ativos ?? 0);
    const blocked = Number(c?.usuariosBloqueados ?? c?.usuarios_bloqueados ?? c?.bloqueados ?? 0);
    const rawTotal = c?.totalUsuarios ?? c?.usuarios_total ?? c?.total_usuarios ?? c?.usuariosCount ?? null;
    const total = rawTotal !== null && rawTotal !== undefined ? Number(rawTotal) : active + blocked;
    return {
        total: Number.isFinite(total) ? total : 0,
        active: Number.isFinite(active) ? active : 0,
        blocked: Number.isFinite(blocked) ? blocked : 0,
    };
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

function formatNumberBR(num) {
    return Number(num || 0).toLocaleString("pt-BR");
}

function computeOperationalAlerts(clients, ibgeMonitor = state.ibgeMonitor) {
    const alerts = [];
    const now = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    if (ibgeMonitor?.migrationPending) {
        alerts.push({
            level: "amber",
            title: "IBGE — Tabela cobertura_malhas_ibge pendente no Supabase",
            detail: "Execute a migration 20261229213000_cobertura_malhas_ibge.sql para salvar atualizações de mapas no banco.",
            actionLabel: "Verificar",
            actionType: "ibge_check",
        });
    }

    for (const city of ibgeMonitor?.cities || []) {
        if (!city.needsUpdate) continue;
        alerts.push({
            level: "rose",
            title: `IBGE atualizado — ${city.municipio}/${city.uf}`,
            detail: city.reason || "Nova versão oficial do IBGE disponível para sincronização.",
            actionLabel: state.ibgeBusy ? "Atualizando..." : "Atualizar malha IBGE",
            actionType: "ibge_sync",
            munKey: city.munKey,
        });
    }

    for (const c of clients) {
        const name = getClientName(c);
        const status = getClientStatus(c);
        if (status === "bloqueado") {
            alerts.push({
                companyId: c.id,
                level: "rose",
                title: `${name} — Unidade bloqueada`,
                detail: c.motivoBloqueio ? `Motivo: ${c.motivoBloqueio}` : "Acesso suspenso pelo administrador.",
                actionLabel: "Gerenciar",
                actionType: "clients",
            });
            continue;
        }

        if (Number(c.lotesAbertos || 0) === 0) {
            alerts.push({
                companyId: c.id,
                level: "amber",
                title: `${name} — Sem lote de selos aberto`,
                detail: `${formatNumberBR(c.totalOs)} OS registradas, mas nenhum lote ABERTO encontrado.`,
                actionLabel: "Ver remessas",
                actionType: "remittances",
            });
        } else if (Number(c.selosDisponiveis || 0) <= 30) {
            alerts.push({
                companyId: c.id,
                level: "amber",
                title: `${name} — Estoque baixo de selos (${c.selosDisponiveis})`,
                detail: "Menos de 30 selos restantes nos lotes abertos.",
                actionLabel: "Ver remessas",
                actionType: "remittances",
            });
        }

        const lastTime = c.ultimaAtividade ? new Date(c.ultimaAtividade).getTime() : 0;
        if (!lastTime || now - lastTime > thirtyDaysMs) {
            alerts.push({
                companyId: c.id,
                level: "slate",
                title: `${name} — Sem atividade recente`,
                detail: lastTime
                    ? `Último registro em ${formatDateBR(c.ultimaAtividade)}.`
                    : "Nenhuma OS, item ou login registrado até o momento.",
                actionLabel: "Consultar",
                actionType: "users",
            });
        }
    }

    return alerts;
}

function renderOverview(ov = {}) {
    const clients = Array.isArray(ov?.clientes) ? ov.clientes : state.clients;
    const resumo = ov?.resumo || {};

    const activeCompanies = resumo.clientesAtivos ?? clients.filter((c) => getClientStatus(c) === "ativo").length;
    const blockedCompanies = resumo.clientesBloqueados ?? clients.filter((c) => getClientStatus(c) === "bloqueado").length;
    const totalClients = resumo.totalClientes ?? clients.length;

    const sums = clients.reduce(
        (acc, c) => {
            const counts = getClientCounts(c);
            acc.total += counts.total;
            acc.active += counts.active;
            acc.blocked += counts.blocked;
            return acc;
        },
        { total: 0, active: 0, blocked: 0 },
    );

    const totalUsers = resumo.totalUsuarios ?? sums.total;
    const activeUsers = resumo.usuariosAtivos ?? sums.active;
    const blockedUsers = resumo.usuariosBloqueados ?? sums.blocked;

    const totalOs = resumo.totalOs ?? clients.reduce((s, c) => s + Number(c.totalOs || 0), 0);
    const osMesAtual = resumo.osMesAtual ?? clients.reduce((s, c) => s + Number(c.osMesAtual || 0), 0);
    const osAbertas = resumo.osAbertas ?? clients.reduce((s, c) => s + Number(c.osAbertas || 0), 0);

    const totalItens = resumo.totalItens ?? clients.reduce((s, c) => s + Number(c.totalItens || 0), 0);
    const itensMesAtual = resumo.itensMesAtual ?? clients.reduce((s, c) => s + Number(c.itensMesAtual || 0), 0);

    const selosDisponiveis = resumo.selosDisponiveis ?? clients.reduce((s, c) => s + Number(c.selosDisponiveis || 0), 0);
    const totalRemessas = resumo.totalRemessas ?? clients.reduce((s, c) => s + Number(c.totalRemessas || 0), 0);

    const alerts = computeOperationalAlerts(clients);

    if (els.statTotalClients) els.statTotalClients.textContent = formatNumberBR(totalClients);
    if (els.statClientsBreakdown) {
        els.statClientsBreakdown.innerHTML = `<span class="font-bold text-emerald-300">${formatNumberBR(activeCompanies)}</span> ativas · <span class="font-bold text-rose-300">${formatNumberBR(blockedCompanies)}</span> bloqueadas`;
    }

    if (els.statTotalUsers) els.statTotalUsers.textContent = formatNumberBR(totalUsers);
    if (els.statActiveUsers) els.statActiveUsers.textContent = formatNumberBR(activeUsers);
    if (els.statBlockedUsers) els.statBlockedUsers.textContent = formatNumberBR(blockedUsers);

    if (els.statTotalOrders) els.statTotalOrders.textContent = formatNumberBR(totalOs);
    if (els.statOrdersBreakdown) {
        els.statOrdersBreakdown.textContent = `${formatNumberBR(osMesAtual)} neste mês · ${formatNumberBR(osAbertas)} abertas`;
    }

    if (els.statTotalItems) els.statTotalItems.textContent = formatNumberBR(totalItens);
    if (els.statItemsBreakdown) {
        els.statItemsBreakdown.textContent = `${formatNumberBR(itensMesAtual)} lançados neste mês`;
    }

    if (els.statAvailableSeals) els.statAvailableSeals.textContent = formatNumberBR(selosDisponiveis);
    if (els.statSealsBreakdown) {
        els.statSealsBreakdown.textContent = `${formatNumberBR(totalRemessas)} remessa(s) cadastrada(s)`;
    }

    if (els.statAlertCount) els.statAlertCount.textContent = formatNumberBR(alerts.length);

    if (els.overviewAlertsList) {
        if (!alerts.length) {
            els.overviewAlertsList.innerHTML = `<p class="p-4 text-emerald-300"><i class="fa-solid fa-circle-check mr-2"></i>Nenhum alerta operacional pendente.</p>`;
        } else {
            els.overviewAlertsList.innerHTML = alerts.slice(0, 8).map((al) => {
                const badgeClass = al.level === "rose"
                    ? "text-rose-300"
                    : al.level === "amber"
                        ? "text-amber-300"
                        : "text-slate-300";
                let btnAttr = `data-select-activity-cid="${esc(al.companyId)}" data-select-activity-type="${esc(al.actionType)}"`;
                if (al.actionType === "clients") {
                    btnAttr = `data-admin-view="clients"`;
                } else if (al.actionType === "ibge_sync") {
                    btnAttr = `data-sync-ibge-mun="${esc(al.munKey || "")}"`;
                } else if (al.actionType === "ibge_check") {
                    btnAttr = `data-check-ibge-now="1"`;
                }
                const btnStyle = al.actionType === "ibge_sync"
                    ? "border-amber-400/40 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
                    : "border-white/15 text-slate-200 hover:bg-white/10";
                return `
                    <div class="flex items-center justify-between gap-3 px-3 py-2.5">
                        <div class="min-w-0">
                            <p class="truncate font-bold ${badgeClass}">${esc(al.title)}</p>
                            <p class="truncate text-[11px] text-slate-400">${esc(al.detail)}</p>
                        </div>
                        <button type="button" ${btnAttr} class="shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${btnStyle}">
                            ${esc(al.actionLabel)}
                        </button>
                    </div>
                `;
            }).join("");
        }
    }

    if (els.overviewRankingList) {
        const ranked = [...clients]
            .sort((a, b) => (Number(b.totalItens || 0) - Number(a.totalItens || 0)) || (Number(b.totalOs || 0) - Number(a.totalOs || 0)))
            .slice(0, 8);

        if (!ranked.length) {
            els.overviewRankingList.innerHTML = `<p class="p-4 text-slate-400">Nenhuma unidade cadastrada.</p>`;
        } else {
            els.overviewRankingList.innerHTML = ranked.map((c, idx) => `
                <div class="flex items-center justify-between gap-3 px-3 py-2.5">
                    <div class="min-w-0">
                        <p class="truncate font-bold text-white">
                            <span class="mr-2 font-mono text-amber-400">#${idx + 1}</span>${esc(getClientName(c))}
                            ${getClientStatus(c) === "bloqueado" ? `<span class="ml-2 rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-black text-rose-300">BLOQUEADA</span>` : ""}
                        </p>
                        <p class="text-[11px] text-slate-400">
                            ${formatNumberBR(c.totalOs)} OS · ${formatNumberBR(c.totalItens)} extintores (${formatNumberBR(c.itensMesAtual)} no mês)
                        </p>
                    </div>
                    <button type="button" data-select-activity-cid="${esc(c.id)}" class="shrink-0 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-white/10">
                        Abrir
                    </button>
                </div>
            `).join("");
        }
    }
}

function renderClientsTable() {
    if (!els.clientTableBody) return;

    const term = String(els.clientSearch?.value || "").trim().toLowerCase();
    const statusFilter = String(els.clientStatusFilter?.value || "all").trim().toLowerCase();
    const digits = term.replace(/\D/g, "");

    const filtered = state.clients.filter((c) => {
        const status = getClientStatus(c);
        if (statusFilter !== "all" && status !== statusFilter) return false;
        if (!term) return true;
        const name = String(getClientName(c)).toLowerCase();
        const razao = String(c?.razaoSocial || "").toLowerCase();
        const cnpjRaw = String(c?.cnpj || "");
        const cnpjDigits = cnpjRaw.replace(/\D/g, "");
        const matchName = name.includes(term) || razao.includes(term);
        const matchCnpj = digits ? cnpjDigits.includes(digits) : cnpjRaw.toLowerCase().includes(term);
        return matchName || matchCnpj;
    });

    if (els.clientResultCount) {
        els.clientResultCount.textContent = (term || statusFilter !== "all")
            ? `${filtered.length} de ${state.clients.length} unidade(s)`
            : `${filtered.length} unidade(s)`;
    }

    if (!filtered.length) {
        els.clientTableBody.innerHTML = `
            <tr>
                <td colspan="8" class="px-5 py-8 text-center text-slate-400">
                    ${term || statusFilter !== "all" ? "Nenhuma unidade encontrada para o filtro informado." : "Nenhuma empresa cadastrada."}
                </td>
            </tr>
        `;
        return;
    }

    els.clientTableBody.innerHTML = filtered.map((c) => {
        const cid = String(c?.id || "");
        const cnpj = formatCnpjDisplay(c?.cnpj || "");
        const nome = getClientName(c);
        const razao = c?.razaoSocial || "";
        const obs = c?.observacoesAdmin || "";
        const status = getClientStatus(c);
        const counts = getClientCounts(c);

        const statusBadge = status === "bloqueado"
            ? `<span class="inline-flex items-center rounded-md border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[10px] font-black text-rose-300">BLOQUEADA</span>`
            : `<span class="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-300">ATIVA</span>`;

        const blockBtnLabel = status === "bloqueado" ? "Reativar" : "Bloquear";
        const blockBtnClass = status === "bloqueado"
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
            : "border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20";

        return `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-4 py-3 font-mono text-xs text-amber-300 whitespace-nowrap">
                    <div class="inline-flex items-center gap-2">
                        <span>${esc(cnpj)}</span>
                        ${cnpj !== "—" ? `<button type="button" data-copy-cnpj="${esc(cnpj)}" class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition hover:border-amber-400/40 hover:text-amber-300" title="Copiar CNPJ" aria-label="Copiar CNPJ ${esc(cnpj)}"><i class="fa-regular fa-copy text-[11px]"></i></button>` : ""}
                    </div>
                </td>
                <td class="px-4 py-3">
                    <p class="font-semibold text-white">${esc(nome)}</p>
                    ${razao && razao !== nome ? `<p class="text-[11px] text-slate-400">${esc(razao)}</p>` : ""}
                    ${obs ? `<p class="mt-0.5 max-w-xs truncate text-[10px] text-amber-300/80" title="${esc(obs)}"><i class="fa-regular fa-note-sticky mr-1"></i>${esc(obs)}</p>` : ""}
                </td>
                <td class="px-4 py-3">
                    ${statusBadge}
                    ${status === "bloqueado" && c.motivoBloqueio ? `<p class="mt-1 max-w-[180px] truncate text-[10px] text-rose-300/80" title="${esc(c.motivoBloqueio)}">${esc(c.motivoBloqueio)}</p>` : ""}
                </td>
                <td class="px-4 py-3 text-right text-xs">
                    <span class="font-bold text-white">${counts.total}</span>
                    <span class="block text-[10px] text-slate-400">${counts.active} atv · ${counts.blocked} blq</span>
                </td>
                <td class="px-4 py-3 text-right text-xs">
                    <span class="font-bold text-white">${formatNumberBR(c.totalOs)} OS</span>
                    <span class="block text-[10px] text-slate-400">${formatNumberBR(c.totalItens)} itens</span>
                </td>
                <td class="px-4 py-3 text-right font-mono text-xs ${Number(c.lotesAbertos || 0) === 0 ? "text-slate-500" : "text-amber-300"}">
                    ${Number(c.lotesAbertos || 0) === 0 ? "Sem lote" : formatNumberBR(c.selosDisponiveis)}
                </td>
                <td class="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">
                    ${formatDateTimeBR(c.ultimaAtividade)}
                </td>
                <td class="px-4 py-3 text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                        <button type="button" data-toggle-block-cid="${esc(cid)}" class="rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${blockBtnClass}">
                            ${blockBtnLabel}
                        </button>
                        <button type="button" data-edit-company-cid="${esc(cid)}" class="rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 transition hover:bg-white/10" title="Editar dados da empresa">
                            Editar
                        </button>
                        <button type="button" data-select-activity-cid="${esc(cid)}" class="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1.5 text-[11px] font-bold text-amber-300 transition hover:bg-amber-400/20">
                            Consultar
                        </button>
                        <button type="button" data-delete-company-cid="${esc(cid)}" class="rounded-lg border border-rose-500/20 px-2 py-1.5 text-[11px] font-bold text-rose-400 transition hover:bg-rose-500/15" title="Excluir empresa" aria-label="Excluir empresa">
                            <i class="fa-solid fa-trash-can"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");
}

async function loadOverviewData({ showToast = false } = {}) {
    if (els.refreshOverviewButton) els.refreshOverviewButton.disabled = true;

    try {
        const data = await apiGet("/api/admin-overview");
        const clients = Array.isArray(data?.clientes) ? data.clientes : [];

        state.overview = data || {};
        state.clients = clients;

        renderOverview(data);
        renderClientsTable();
        populateAuditCompanyFilter();

        if (showToast) {
            notify(`Painel atualizado: ${clients.length} unidade(s) carregada(s).`);
        }

        // Verifica em paralelo se o IBGE publicou nova malha oficial
        loadIbgeSyncStatus({ silent: true });
    } catch (err) {
        if (err.status === 403 || err.status === 401) {
            await state.supabase?.auth.signOut().catch(() => {});
            await applySessionState(null);
        }
        notify(err.message || "Falha ao carregar visão administrativa.", true);
    } finally {
        if (els.refreshOverviewButton) els.refreshOverviewButton.disabled = false;
    }
}

function renderIbgeMonitorBadge() {
    const el = els.ibgeMonitorBadge;
    if (!el) return;
    const m = state.ibgeMonitor;
    if (!m) {
        el.textContent = "IBGE: verificando...";
        el.className = "rounded-lg border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-bold text-sky-300 hover:bg-sky-500/20";
        return;
    }
    if (m.migrationPending) {
        el.textContent = "IBGE: migration pendente";
        el.className = "rounded-lg border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300 hover:bg-amber-500/25";
        return;
    }
    if (m.outdatedCount > 0) {
        el.textContent = `IBGE ${m.latestYear}: ${m.outdatedCount} atualização(ões)`;
        el.className = "rounded-lg border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-black text-rose-300 hover:bg-rose-500/25";
        return;
    }
    if (!m.ibgeReachable) {
        el.textContent = "IBGE: sem resposta agora";
        el.className = "rounded-lg border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-bold text-slate-400 hover:bg-white/10";
        return;
    }
    const storedCount = (m.cities || []).filter((c) => c.storedInSupabase).length;
    el.textContent = `IBGE ${m.latestYear} em dia${storedCount ? ` (${storedCount} no banco)` : ""}`;
    el.className = "rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25";
}

async function loadIbgeSyncStatus({ silent = false } = {}) {
    if (state.ibgeBusy) return;
    try {
        const report = await apiGet("/api/admin-overview?ibge=1");
        state.ibgeMonitor = report;
        renderIbgeMonitorBadge();
        renderOverview(state.overview || {});
        if (!silent) {
            if (report.outdatedCount > 0) {
                notify(`IBGE: ${report.outdatedCount} localidade(s) com atualização oficial disponível!`, true);
            } else if (report.ibgeReachable) {
                notify(`IBGE verificado: malha oficial ${report.latestYear} está em dia.`);
            } else {
                notify("Não foi possível consultar o GeoServer do IBGE neste momento.", true);
            }
        }
    } catch (err) {
        if (!silent) notify(err.message || "Falha ao verificar atualização do IBGE.", true);
    }
}

async function syncIbgeMeshNow(munKey = null) {
    if (state.ibgeBusy) return;
    state.ibgeBusy = true;
    renderOverview(state.overview || {});
    try {
        const payload = munKey ? { munKeys: [munKey] } : {};
        const res = await apiRequest("/api/admin-overview?ibge=1", "POST", payload);
        if (res?.report) {
            state.ibgeMonitor = res.report;
        }
        renderIbgeMonitorBadge();
        notify(res?.message || "Malha IBGE sincronizada no Supabase!");
    } catch (err) {
        notify(err.message || "Falha ao atualizar malha IBGE no Supabase.", true);
    } finally {
        state.ibgeBusy = false;
        renderOverview(state.overview || {});
    }
}

function selectCompanyForActivity(companyId, preferredType = null) {
    const comp = state.clients.find((c) => String(c.id) === String(companyId));
    if (!comp) return;

    if (els.activityCompanyId) els.activityCompanyId.value = comp.id;
    if (els.activityCompanySearch) els.activityCompanySearch.value = `${getClientName(comp)} (${formatCnpjDisplay(comp.cnpj)})`;
    els.activityCompanyOptions?.classList.add("hidden");

    if (els.companyDataType) {
        if (preferredType) {
            els.companyDataType.value = preferredType;
        } else if (!els.companyDataType.value) {
            els.companyDataType.value = "users";
        }
    }

    showAdminView("activity");
    syncStatusSelect(els.companyDataType?.value || "");
    runCompanyQuery();
}

function syncStatusSelect(type) {
    if (!els.companyDataStatusFilter || !els.companyDataStatus || !els.companyOsNumberFilter) return;

    if (type === "users") {
        els.companyDataStatusFilter.classList.remove("hidden");
        els.companyOsNumberFilter.classList.add("hidden");
        els.companyDataStatus.innerHTML = `
            <option value="">Todos</option>
            <option value="ATIVO">Ativos</option>
            <option value="BLOQUEADO">Bloqueados</option>
        `;
    } else if (type === "remittances") {
        els.companyDataStatusFilter.classList.remove("hidden");
        els.companyOsNumberFilter.classList.add("hidden");
        els.companyDataStatus.innerHTML = `
            <option value="">Todas</option>
            <option value="ABERTO">Abertas</option>
            <option value="FECHADO">Fechadas</option>
        `;
    } else if (type === "os") {
        els.companyDataStatusFilter.classList.remove("hidden");
        els.companyOsNumberFilter.classList.remove("hidden");
        els.companyDataStatus.innerHTML = `
            <option value="">Todas</option>
            <option value="ABERTA">Abertas</option>
            <option value="FINALIZADA">Finalizadas</option>
            <option value="ENCERRADA">Encerradas</option>
        `;
    } else {
        els.companyDataStatusFilter.classList.add("hidden");
        els.companyOsNumberFilter.classList.add("hidden");
        els.companyDataStatus.innerHTML = "";
    }
}

function normalizeRemittanceStatus(raw) {
    const val = String(raw || "").trim().toUpperCase();
    if (val === "ATIVAS" || val === "ATIVA" || val === "ABERTA") return "ABERTO";
    if (val === "FECHADAS" || val === "FECHADA") return "FECHADO";
    return val;
}

function formatRemittanceLabel(r) {
    const inicio = pickField(r, ["selo_inicio", "selo_inicial", "faixa_inicial", "numero_inicial", "inicio_faixa", "inicio"]);
    const fim = pickField(r, ["selo_final", "faixa_final", "numero_final", "fim_faixa", "selo_fim", "fim"]);
    const faixa = inicio && fim ? `${inicio} - ${fim}` : (inicio || fim || "");
    const lote = pickField(r, ["prefixo", "numero_lote", "lote", "faixa", "codigo_lote", "lote_codigo", "numero_remessa", "remessa", "numero"]);
    if (lote && faixa && String(lote) !== String(faixa)) return `${lote} (${faixa})`;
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
        els.companyDataTableBody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">Nenhum registro encontrado.</td></tr>`;
        return;
    }

    if (type === "users") {
        els.companyDataTableHead.innerHTML = `
            <tr>
                <th class="px-5 py-3">Nome</th>
                <th class="px-5 py-3">Código</th>
                <th class="px-5 py-3">Permissão</th>
                <th class="px-5 py-3">Status</th>
                <th class="px-5 py-3 text-right">Ações</th>
            </tr>
        `;
        els.companyDataTableBody.innerHTML = rows.map((u, idx) => {
            const blocked = String(u.status || "ativo").trim().toLowerCase() === "bloqueado";
            const statusHtml = blocked
                ? `<span class="rounded-md border border-rose-500/30 bg-rose-500/15 px-2 py-0.5 text-[10px] font-black text-rose-300">BLOQUEADO</span>`
                : `<span class="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-300">ATIVO</span>`;
            const toggleLabel = blocked ? "Reativar" : "Bloquear";
            const toggleCls = blocked
                ? "border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15"
                : "border-rose-500/30 text-rose-300 hover:bg-rose-500/15";

            return `
                <tr class="hover:bg-white/[0.02]">
                    <td class="px-5 py-3 font-semibold text-white">${esc(u.nome_completo || "—")}</td>
                    <td class="px-5 py-3 font-mono text-xs text-amber-300">${esc(u.codigo_id || "—")}</td>
                    <td class="px-5 py-3 text-xs text-slate-200">${esc(u.nivel_permissao || "—")}</td>
                    <td class="px-5 py-3 text-xs">${statusHtml}</td>
                    <td class="px-5 py-3 text-right whitespace-nowrap">
                        <div class="inline-flex items-center gap-1.5">
                            <button type="button" data-edit-user-idx="${idx}" class="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-white/10">Editar</button>
                            <button type="button" data-toggle-user-idx="${idx}" class="rounded-lg border px-2.5 py-1 text-[11px] font-bold ${toggleCls}">${toggleLabel}</button>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");
        return;
    }

    if (type === "remittances") {
        els.companyDataTableHead.innerHTML = `
            <tr>
                <th class="px-5 py-3">Lote / Faixa</th>
                <th class="px-5 py-3">Qtd. selos</th>
                <th class="px-5 py-3">Tipo selo</th>
                <th class="px-5 py-3">Situação</th>
                <th class="px-5 py-3">Data</th>
            </tr>
        `;
        els.companyDataTableBody.innerHTML = rows.map((r) => `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-5 py-3 font-semibold text-white">${esc(formatRemittanceLabel(r))}</td>
                <td class="px-5 py-3 font-mono text-xs text-slate-300">${esc(r.qtd_selos ?? "—")}</td>
                <td class="px-5 py-3 text-xs text-slate-300">${esc(r.tipo_selo || "—")}</td>
                <td class="px-5 py-3 text-xs font-bold text-amber-300">${esc(r.status_lote || "—")}</td>
                <td class="px-5 py-3 text-xs text-slate-400">${esc(r.created_at ? formatDateTimeBR(r.created_at) : "—")}</td>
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
    const statusFilter = String(els.companyDataStatus?.value || "").trim();
    const numeroOs = String(els.companyOsNumber?.value || "").trim();

    if (!UUID_RE.test(companyId) || !type) {
        els.companyDataPanel?.classList.add("hidden");
        return;
    }

    els.osDetailPanel?.classList.add("hidden");
    els.companyDataTableWrap?.classList.remove("hidden");
    els.companyDataPanel?.classList.remove("hidden");
    els.companyDataTableBody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-slate-400">Consultando dados da unidade...</td></tr>`;

    try {
        const params = new URLSearchParams({ companyId, type });
        if (type === "os" && statusFilter) params.set("status", statusFilter);
        if (type === "os" && numeroOs) params.set("numeroOs", numeroOs);

        const data = await apiGet(`/api/admin-company-data?${params.toString()}`);
        let rows = Array.isArray(data?.records) ? data.records : [];

        if (type === "users" && statusFilter) {
            rows = rows.filter((u) => String(u.status || "ATIVO").trim().toUpperCase() === statusFilter.toUpperCase());
        } else if (type === "remittances" && statusFilter) {
            rows = rows.filter((r) => normalizeRemittanceStatus(r.status_lote) === statusFilter.toUpperCase());
        }

        state.activityRows = rows;
        renderRecords(type, rows);
    } catch (err) {
        const msg = err.status === 503
            ? `${err.message} Verifique se todas as migrações foram executadas no SQL Editor do Supabase.`
            : err.message;
        els.companyDataTableHead.innerHTML = "";
        els.companyDataTableBody.innerHTML = `<tr><td colspan="6" class="px-5 py-8 text-center text-rose-300">${esc(msg)}</td></tr>`;
        notify(msg, true);
    }
}

function renderStatusBadge(statusRaw) {
    const st = String(statusRaw || "").trim().toUpperCase();
    if (!st) return "—";
    if (st === "APROVADO" || st === "APR") {
        return `<span class="inline-block rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-400">${esc(st)}</span>`;
    }
    if (st === "REPROVADO" || st === "REP" || st === "INUTILIZADO") {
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
            const seloBase = pickField(it, ["selo_inmetro", "numero_selo", "selo_numero", "selo", "nr_selo"]);
            const prefixoSelo = pickField(it, ["prefixo_selo"]);
            const selo = seloBase ? `${prefixoSelo ? `${prefixoSelo}-` : ""}${seloBase}` : "—";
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

            const operador = pickField(it, ["usuario_lancamento", "operador_nome", "operador", "usuario_criacao"]) ?? "—";
            const nivel = pickField(it, ["nivel_manutencao", "nivel", "level"]) ?? "—";
            const status = pickField(it, ["status_servico", "status_item", "status", "resultado"]) ?? "";

            const pVazio = pickField(it, ["p_vazio_valvula", "p_vazio"]) ?? "—";
            const pCheio = pickField(it, ["p_cheio_valvula", "p_cheio"]) ?? "—";
            const pAtual = pickField(it, ["p_atual"]) ?? "—";
            const porcentDif = pickField(it, ["porcent_dif", "dif_porcent"]) ?? "—";

            const tara = pickField(it, ["tara_cilindro", "tara"]) ?? "—";
            const pCilVazio = pickField(it, ["p_cil_vazio_kg", "p_cil_vazio"]) ?? "—";
            const perdaMassa = pickField(it, ["perda_massa_porcent", "perda_massa"]) ?? "—";

            const vol = pickField(it, ["vol_litros", "vol"]) ?? "—";
            const dvh = pickField(it, ["dvh_cubagem", "dvh", "dvm_et"]) ?? "—";
            const dvp = pickField(it, ["dvp_cubagem", "dvp", "dvp_ep"]) ?? "—";
            const ee = pickField(it, ["ee_cubagem", "ee_resultado", "ee"]) ?? "—";

            const etEnsaio = pickField(it, ["et_ensaio", "dvm_et", "dvm_et_hidro"]) ?? "—";
            const epEnsaio = pickField(it, ["ep_ensaio", "dvp_ep", "dvp_ep_hidro"]) ?? "—";
            const eeCalc = pickField(it, ["ee_calculado", "ee_hidro"]) ?? "—";
            const epPorcent = pickField(it, ["ep_porcent_final", "ep_porcent"]) ?? "—";

            const dataLanc = formatDateTimeBR(pickField(it, ["created_at", "data_lancamento", "data_selagem"]));
            const codBarras = pickField(it, ["cod_barras", "codigo_barras"]) ?? "—";
            const loteN2 = pickField(it, ["lote_nitrogenio", "lote_n2"]) ?? "—";
            const ampola = pickField(it, ["ampola_vinculada", "ampola"]) ?? "—";
            const deposito = pickField(it, ["deposito_galpao", "deposito", "setor"]) ?? "—";
            const patrimonio = pickField(it, ["num_patrimonio", "n_patrimonio", "numero_patrimonio", "patrimonio"]) ?? "—";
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

/* ============================================================================
 * AUDITORIA GLOBAL
 * ========================================================================== */

function populateAuditCompanyFilter() {
    if (!els.auditCompanySelect) return;
    const prev = els.auditCompanySelect.value;
    els.auditCompanySelect.innerHTML = `<option value="">Todas as empresas</option>` + state.clients
        .map((c) => `<option value="${esc(c.id)}">${esc(getClientName(c))} (${esc(formatCnpjDisplay(c.cnpj))})</option>`)
        .join("");
    if (prev && state.clients.some((c) => c.id === prev)) {
        els.auditCompanySelect.value = prev;
    }
}

function renderAuditTable() {
    if (!els.auditTableBody) return;
    if (els.auditResultCount) {
        els.auditResultCount.textContent = `${state.auditEntries.length} evento(s) exibido(s)`;
    }
    if (els.auditLoadMoreWrap) {
        els.auditLoadMoreWrap.classList.toggle("hidden", !state.auditHasMore);
    }

    if (!state.auditEntries.length) {
        els.auditTableBody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-slate-400">Nenhum evento encontrado para os filtros selecionados.</td></tr>`;
        return;
    }

    els.auditTableBody.innerHTML = state.auditEntries.map((ev) => {
        const action = String(ev.action || "");
        let badgeCls = "border-white/15 bg-white/5 text-slate-200";
        if (action.includes("FAILURE") || action.includes("BLOQUEADA")) {
            badgeCls = "border-rose-500/30 bg-rose-500/15 text-rose-300";
        } else if (action === "LOGIN_SUCCESS" || action.includes("REATIVADA")) {
            badgeCls = "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
        } else if (action.includes("ATUALIZADA")) {
            badgeCls = "border-amber-500/30 bg-amber-500/15 text-amber-300";
        }

        const companyLabel = ev.company_name
            ? `${ev.company_name} (${formatCnpjDisplay(ev.company_cnpj)})`
            : (ev.company_id || "—");

        return `
            <tr class="hover:bg-white/[0.02]">
                <td class="px-4 py-3 whitespace-nowrap text-slate-400">${esc(formatDateTimeBR(ev.created_at))}</td>
                <td class="px-4 py-3 text-slate-200">${esc(companyLabel)}</td>
                <td class="px-4 py-3"><span class="rounded-md border px-2 py-0.5 text-[10px] font-black ${badgeCls}">${esc(action)}</span></td>
                <td class="px-4 py-3 font-semibold text-white">${esc(ev.actor_name || "Sistema")}</td>
                <td class="px-4 py-3 text-slate-400">${esc([ev.source, ev.page, ev.entity_table].filter(Boolean).join(" · ") || "—")}</td>
            </tr>
        `;
    }).join("");
}

async function loadAuditLogs({ reset = true } = {}) {
    if (!els.auditTableBody) return;
    if (reset) {
        state.auditOffset = 0;
        state.auditEntries = [];
        els.auditTableBody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-slate-400">Carregando registros de auditoria...</td></tr>`;
    }

    try {
        const params = new URLSearchParams({ offset: String(state.auditOffset) });
        const companyId = String(els.auditCompanySelect?.value || "").trim();
        const action = String(els.auditActionSelect?.value || "").trim();
        if (companyId) params.set("companyId", companyId);
        if (action) params.set("action", action);

        const data = await apiGet(`/api/admin-activity?${params.toString()}`);
        const rows = Array.isArray(data?.atividades) ? data.atividades : [];

        state.auditEntries = reset ? rows : [...state.auditEntries, ...rows];
        state.auditOffset = state.auditEntries.length;
        state.auditHasMore = Boolean(data?.hasMore);
        renderAuditTable();
    } catch (err) {
        els.auditTableBody.innerHTML = `<tr><td colspan="5" class="px-5 py-8 text-center text-rose-300">${esc(err.message || "Falha ao consultar auditoria.")}</td></tr>`;
        notify(err.message || "Falha ao consultar auditoria.", true);
    }
}

/* ============================================================================
 * AVISOS DO SINO
 * ========================================================================== */

function ensureDefaultAnnouncementExpiry() {
    if (!els.announcementExpiresAt || els.announcementExpiresAt.value) return;
    const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    els.announcementExpiresAt.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderAnnouncementsList() {
    if (!els.announcementList) return;
    const rows = state.announcements || [];
    if (els.announcementResultCount) {
        els.announcementResultCount.textContent = `${rows.length} aviso(s)`;
    }

    if (!rows.length) {
        els.announcementList.innerHTML = `<p class="px-2 py-6 text-center text-sm text-slate-400">Nenhum aviso publicado até o momento.</p>`;
        return;
    }

    const nowMs = Date.now();
    els.announcementList.innerHTML = rows.map((av) => {
        const expMs = av.expira_em ? new Date(av.expira_em).getTime() : 0;
        const isActive = Boolean(av.ativo) && (!expMs || expMs > nowMs);
        const statusBadge = isActive
            ? `<span class="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-300">ATIVO NO SINO</span>`
            : `<span class="rounded-md border border-slate-600/40 bg-slate-800/60 px-2 py-0.5 text-[10px] font-black text-slate-400">${av.ativo ? "EXPIRADO" : "ENCERRADO"}</span>`;

        return `
            <article class="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div class="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="rounded bg-amber-400/15 px-2 py-0.5 text-[10px] font-black text-amber-300">${esc(av.categoria || "AVISO")}</span>
                            ${statusBadge}
                            <span class="text-[11px] text-slate-400">Expira em ${esc(formatDateTimeBR(av.expira_em))}</span>
                        </div>
                        <h4 class="mt-2 text-sm font-black text-white">${esc(av.titulo || "")}</h4>
                        <p class="mt-1 whitespace-pre-line text-xs text-slate-300">${esc(av.descricao || "")}</p>
                        ${av.link_url ? `<a href="${esc(av.link_url)}" target="_blank" rel="noopener noreferrer" class="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:underline"><i class="fa-solid fa-up-right-from-square text-[10px]"></i>${esc(av.link_label || "Abrir link")}</a>` : ""}
                    </div>
                    ${av.ativo ? `<button type="button" data-close-announcement-id="${esc(av.id)}" class="shrink-0 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/20">Encerrar aviso</button>` : ""}
                </div>
            </article>
        `;
    }).join("");
}

async function loadAnnouncements({ silent = false } = {}) {
    if (!els.announcementList) return;
    if (els.refreshAnnouncementsButton) els.refreshAnnouncementsButton.disabled = true;

    try {
        const data = await apiGet("/api/admin-announcements");
        state.announcements = Array.isArray(data?.avisos) ? data.avisos : [];
        renderAnnouncementsList();
        if (!silent && state.announcements.length === 0) {
            els.announcementResultCount.textContent = "0 avisos";
        }
    } catch (err) {
        els.announcementList.innerHTML = `<p class="px-2 py-6 text-center text-sm text-rose-300">${esc(err.message || "Falha ao carregar avisos.")}</p>`;
        notify(err.message || "Falha ao carregar avisos.", true);
    } finally {
        if (els.refreshAnnouncementsButton) els.refreshAnnouncementsButton.disabled = false;
    }
}

async function handlePublishAnnouncement(e) {
    e.preventDefault();
    const categoria = String(els.announcementCategory?.value || "AVISO");
    const expiresLocal = String(els.announcementExpiresAt?.value || "");
    const titulo = String(els.announcementTitle?.value || "").trim();
    const descricao = String(els.announcementDescription?.value || "").trim();
    const linkUrl = String(els.announcementLinkUrl?.value || "").trim();
    const linkLabel = String(els.announcementLinkLabel?.value || "").trim();

    if (!expiresLocal) {
        notify("Informe até quando o aviso ficará visível.", true);
        return;
    }
    const expiraDate = new Date(expiresLocal);
    if (Number.isNaN(expiraDate.getTime()) || expiraDate.getTime() <= Date.now()) {
        notify("A data de expiração deve estar no futuro.", true);
        return;
    }

    if (els.publishAnnouncementButton) els.publishAnnouncementButton.disabled = true;
    try {
        await apiRequest("/api/admin-announcements", "POST", {
            categoria,
            titulo,
            descricao,
            expiraEm: expiraDate.toISOString(),
            linkUrl,
            linkLabel,
        });
        els.announcementTitle.value = "";
        els.announcementDescription.value = "";
        els.announcementLinkUrl.value = "";
        els.announcementLinkLabel.value = "";
        await loadAnnouncements({ silent: true });
        notify("Aviso publicado para todos os clientes no sino!");
    } catch (err) {
        notify(err.message || "Não foi possível publicar o aviso.", true);
    } finally {
        if (els.publishAnnouncementButton) els.publishAnnouncementButton.disabled = false;
    }
}

async function closeAnnouncementById(id) {
    if (!UUID_RE.test(String(id || ""))) return;
    try {
        await apiRequest("/api/admin-announcements", "PATCH", { id });
        await loadAnnouncements({ silent: true });
        notify("Aviso encerrado.");
    } catch (err) {
        notify(err.message || "Não foi possível encerrar o aviso.", true);
    }
}

/* ============================================================================
 * MODAIS: EDITAR / BLOQUEAR / EXCLUIR EMPRESA & EDITAR USUÁRIO
 * ========================================================================== */

function openEditCompanyModal(companyId) {
    const c = state.clients.find((x) => x.id === companyId);
    if (!c || !els.editCompanyModal) return;

    els.editCompanyId.value = c.id;
    els.editCompanyCnpj.value = formatCnpjDisplay(c.cnpj || "");
    els.editCompanyStatus.value = getClientStatus(c);
    els.editCompanyNomeFantasia.value = c.nomeFantasia || "";
    els.editCompanyRazaoSocial.value = c.razaoSocial || "";
    els.editCompanyMotivo.value = c.motivoBloqueio || "";
    els.editCompanyObs.value = c.observacoesAdmin || "";
    els.editCompanyMotivoWrap?.classList.toggle("hidden", els.editCompanyStatus.value !== "bloqueado");
    setModalOpen(els.editCompanyModal, true);
}

async function handleSaveEditCompany(e) {
    e.preventDefault();
    const companyId = els.editCompanyId.value;
    const cnpj = els.editCompanyCnpj.value;
    const nomeFantasia = els.editCompanyNomeFantasia.value.trim();
    const razaoSocial = els.editCompanyRazaoSocial.value.trim();
    const status = els.editCompanyStatus.value;
    const motivoBloqueio = els.editCompanyMotivo.value.trim();
    const observacoesAdmin = els.editCompanyObs.value.trim();

    els.saveEditCompanyBtn.disabled = true;
    try {
        await apiRequest("/api/admin-manage-company", "PATCH", {
            action: "update",
            companyId,
            cnpj,
            nomeFantasia,
            razaoSocial,
            status,
            motivoBloqueio,
            observacoesAdmin,
        });
        setModalOpen(els.editCompanyModal, false);
        await loadOverviewData({ showToast: false });
        notify(`Empresa "${nomeFantasia}" atualizada com sucesso.`);
    } catch (err) {
        notify(err.message || "Falha ao salvar alterações da empresa.", true);
    } finally {
        els.saveEditCompanyBtn.disabled = false;
    }
}

function openBlockCompanyModal(companyId) {
    const c = state.clients.find((x) => x.id === companyId);
    if (!c || !els.blockCompanyModal) return;

    const currentStatus = getClientStatus(c);
    const targetStatus = currentStatus === "bloqueado" ? "ativo" : "bloqueado";

    els.blockCompanyId.value = c.id;
    els.blockCompanyTargetStatus.value = targetStatus;
    els.blockCompanyMotivo.value = c.motivoBloqueio || "";

    if (targetStatus === "bloqueado") {
        els.blockCompanyTitle.textContent = "Bloquear acesso da empresa";
        els.blockCompanyDescription.textContent = `Ao bloquear "${getClientName(c)}" (${formatCnpjDisplay(c.cnpj)}), todos os usuários desta unidade serão impedidos de entrar ou permanecer conectados até a reativação.`;
        els.blockCompanyMotivoWrap?.classList.remove("hidden");
        els.confirmBlockCompanyBtn.textContent = "Confirmar bloqueio";
        els.confirmBlockCompanyBtn.className = "rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-black text-white hover:bg-rose-500";
    } else {
        els.blockCompanyTitle.textContent = "Reativar empresa";
        els.blockCompanyDescription.textContent = `Deseja liberar novamente o acesso para "${getClientName(c)}" (${formatCnpjDisplay(c.cnpj)})?`;
        els.blockCompanyMotivoWrap?.classList.add("hidden");
        els.confirmBlockCompanyBtn.textContent = "Reativar acesso";
        els.confirmBlockCompanyBtn.className = "rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400";
    }

    setModalOpen(els.blockCompanyModal, true);
}

async function handleConfirmBlockCompany(e) {
    e.preventDefault();
    const companyId = els.blockCompanyId.value;
    const status = els.blockCompanyTargetStatus.value;
    const motivoBloqueio = els.blockCompanyMotivo.value.trim();

    els.confirmBlockCompanyBtn.disabled = true;
    try {
        await apiRequest("/api/admin-manage-company", "PATCH", {
            action: "set_status",
            companyId,
            status,
            motivoBloqueio,
        });
        setModalOpen(els.blockCompanyModal, false);
        await loadOverviewData({ showToast: false });
        notify(status === "bloqueado" ? "Empresa bloqueada com sucesso." : "Acesso da empresa reativado.");
    } catch (err) {
        notify(err.message || "Falha ao alterar status da empresa.", true);
    } finally {
        els.confirmBlockCompanyBtn.disabled = false;
    }
}

function openDeleteCompanyModal(companyId) {
    const c = state.clients.find((x) => x.id === companyId);
    if (!c || !els.deleteCompanyModal) return;

    els.deleteCompanyId.value = c.id;
    els.deleteCompanyConfirmCnpj.value = "";
    els.deleteCompanyWarning.innerHTML = `Você está prestes a excluir permanentemente a unidade <strong class="text-white">${esc(getClientName(c))}</strong> (<span class="font-mono text-amber-300">${esc(formatCnpjDisplay(c.cnpj))}</span>), juntamente com <strong class="text-rose-300">${c.totalUsuarios} usuário(s), ${c.totalOs} OS e ${c.totalItens} item(ns)</strong>. Essa ação não pode ser desfeita.`;
    setModalOpen(els.deleteCompanyModal, true);
}

async function handleConfirmDeleteCompany(e) {
    e.preventDefault();
    const companyId = els.deleteCompanyId.value;
    const confirmCnpj = els.deleteCompanyConfirmCnpj.value.replace(/\D/g, "");

    els.confirmDeleteCompanyBtn.disabled = true;
    try {
        const res = await apiRequest("/api/admin-manage-company", "DELETE", {
            companyId,
            confirmCnpj,
        });
        setModalOpen(els.deleteCompanyModal, false);
        if (els.activityCompanyId.value === companyId) {
            els.activityCompanyId.value = "";
            els.activityCompanySearch.value = "";
            els.companyDataPanel?.classList.add("hidden");
        }
        await loadOverviewData({ showToast: false });
        notify(`Unidade "${res?.nomeFantasia || ""}" excluída permanentemente.`);
    } catch (err) {
        notify(err.message || "Não foi possível excluir a empresa.", true);
    } finally {
        els.confirmDeleteCompanyBtn.disabled = false;
    }
}

function openEditUserModal(idx) {
    const user = state.activityRows[idx];
    const companyId = String(els.activityCompanyId.value || "").trim();
    if (!user || !UUID_RE.test(companyId) || !els.editUserModal) return;

    els.editUserId.value = user.id;
    els.editUserCompanyId.value = companyId;
    els.editUserName.value = user.nome_completo || "";
    els.editUserCode.value = user.codigo_id || "";
    els.editUserStatus.value = String(user.status || "ativo").toLowerCase() === "bloqueado" ? "bloqueado" : "ativo";

    const currentLevel = String(user.nivel_permissao || "Operador");
    if (!Array.from(els.editUserLevel.options).some((o) => o.value === currentLevel)) {
        const opt = document.createElement("option");
        opt.value = currentLevel;
        opt.textContent = currentLevel;
        els.editUserLevel.appendChild(opt);
    }
    els.editUserLevel.value = currentLevel;

    setModalOpen(els.editUserModal, true);
}

async function handleSaveEditUser(e) {
    e.preventDefault();
    const userId = els.editUserId.value;
    const companyId = els.editUserCompanyId.value;
    const nomeCompleto = els.editUserName.value.trim();
    const codigoId = els.editUserCode.value.trim().toUpperCase();
    const status = els.editUserStatus.value;
    const nivelPermissao = els.editUserLevel.value;

    els.saveEditUserBtn.disabled = true;
    try {
        await apiRequest("/api/admin-manage-user", "PATCH", {
            action: "update",
            userId,
            companyId,
            nomeCompleto,
            codigoId,
            status,
            nivelPermissao,
        });
        setModalOpen(els.editUserModal, false);
        await runCompanyQuery();
        await loadOverviewData({ showToast: false });
        notify(`Usuário "${nomeCompleto}" atualizado.`);
    } catch (err) {
        notify(err.message || "Falha ao atualizar usuário.", true);
    } finally {
        els.saveEditUserBtn.disabled = false;
    }
}

async function toggleUserStatusQuick(idx) {
    const user = state.activityRows[idx];
    const companyId = String(els.activityCompanyId.value || "").trim();
    if (!user || !UUID_RE.test(companyId)) return;

    const currentBlocked = String(user.status || "ativo").toLowerCase() === "bloqueado";
    const nextStatus = currentBlocked ? "ativo" : "bloqueado";

    try {
        await apiRequest("/api/admin-manage-user", "PATCH", {
            action: "set_status",
            userId: user.id,
            companyId,
            status: nextStatus,
        });
        await runCompanyQuery();
        await loadOverviewData({ showToast: false });
        notify(nextStatus === "bloqueado" ? `Usuário ${user.codigo_id} bloqueado.` : `Usuário ${user.codigo_id} reativado.`);
    } catch (err) {
        notify(err.message || "Não foi possível alterar o status do usuário.", true);
    }
}

/* ============================================================================
 * RECEITA FEDERAL + CRIAÇÃO DE UNIDADE
 * ========================================================================== */

function setCreateLookupFeedback(msg, isError = false, isSuccess = false) {
    if (!els.createCnpjFeedback) return;
    if (!msg) {
        els.createCnpjFeedback.classList.add("hidden");
        els.createCnpjFeedback.textContent = "";
        return;
    }
    els.createCnpjFeedback.classList.remove("hidden");
    els.createCnpjFeedback.className = `mt-1.5 text-[11px] font-semibold ${
        isError ? "text-rose-300" : isSuccess ? "text-emerald-300" : "text-amber-300"
    }`;
    els.createCnpjFeedback.textContent = msg;
}

async function lookupCnpjReceitaFederal(rawCnpj, { force = false } = {}) {
    const digits = String(rawCnpj || "").replace(/\D/g, "");
    if (digits.length !== 14) {
        if (force) setCreateLookupFeedback("Informe os 14 dígitos do CNPJ antes de consultar.", true);
        return;
    }
    if (!isValidCnpjDigits(digits)) {
        setCreateLookupFeedback("CNPJ inválido (dígitos verificadores não conferem).", true);
        return;
    }
    if (!force && state.lastLookupCnpj === digits) return;
    state.lastLookupCnpj = digits;

    if (els.lookupCreateCnpjButton) els.lookupCreateCnpjButton.disabled = true;
    setCreateLookupFeedback("Consultando dados na Receita Federal...");

    const providers = [
        async () => {
            const res = await fetch(`https://publica.cnpj.ws/cnpj/${digits}`);
            if (!res.ok) throw new Error(`cnpj.ws ${res.status}`);
            const data = await res.json();
            return {
                razaoSocial: data?.razao_social || "",
                nomeFantasia: data?.estabelecimento?.nome_fantasia || data?.razao_social || "",
                situacao: data?.estabelecimento?.situacao_cadastral || "",
            };
        },
        async () => {
            const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`);
            if (!res.ok) throw new Error(`brasilapi ${res.status}`);
            const data = await res.json();
            return {
                razaoSocial: data?.razao_social || "",
                nomeFantasia: data?.nome_fantasia || data?.razao_social || "",
                situacao: data?.descricao_situacao_cadastral || "",
            };
        },
        async () => {
            const res = await fetch(`https://minhareceita.org/${digits}`);
            if (!res.ok) throw new Error(`minhareceita ${res.status}`);
            const data = await res.json();
            return {
                razaoSocial: data?.razao_social || "",
                nomeFantasia: data?.nome_fantasia || data?.razao_social || "",
                situacao: data?.descricao_situacao_cadastral || "",
            };
        },
    ];

    try {
        let info = null;
        for (const fetchProvider of providers) {
            try {
                const candidate = await fetchProvider();
                if (candidate?.razaoSocial || candidate?.nomeFantasia) {
                    info = candidate;
                    break;
                }
            } catch (_) {
                // tenta próximo provedor público
            }
        }

        if (!info) {
            setCreateLookupFeedback("Não foi possível consultar este CNPJ automaticamente; preencha manualmente.", true);
            return;
        }

        if (els.companyRazaoSocial && info.razaoSocial) {
            els.companyRazaoSocial.value = String(info.razaoSocial).trim().slice(0, 160);
        }
        if (els.companyName && (info.nomeFantasia || info.razaoSocial)) {
            els.companyName.value = String(info.nomeFantasia || info.razaoSocial).trim().slice(0, 120);
        }
        const sitMsg = info.situacao ? ` · Situação: ${info.situacao}` : "";
        setCreateLookupFeedback(`Dados preenchidos pela Receita Federal${sitMsg}.`, false, true);
    } finally {
        if (els.lookupCreateCnpjButton) els.lookupCreateCnpjButton.disabled = false;
    }
}

function generateStrongPassword(length = 14) {
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lower = "abcdefghijkmnopqrstuvwxyz";
    const digits = "23456789";
    const symbols = "@#$%&*!";
    const all = upper + lower + digits + symbols;
    const arr = new Uint32Array(length);
    window.crypto.getRandomValues(arr);

    const chars = [
        upper[arr[0] % upper.length],
        lower[arr[1] % lower.length],
        digits[arr[2] % digits.length],
        symbols[arr[3] % symbols.length],
    ];
    for (let i = 4; i < length; i += 1) {
        chars.push(all[arr[i] % all.length]);
    }
    return chars.sort(() => 0.5 - Math.random()).join("");
}

async function handleCreateCompanySubmit(e) {
    e.preventDefault();

    const cnpj = String(els.companyCnpj?.value || "").replace(/\D/g, "");
    const nomeFantasia = String(els.companyName?.value || "").trim();
    const razaoSocial = String(els.companyRazaoSocial?.value || "").trim();
    const observacoesAdmin = String(els.companyObservacoesAdmin?.value || "").trim();
    const nomeGestor = String(els.managerName?.value || "").trim();
    const codigoId = String(els.managerCode?.value || "").trim().toUpperCase();
    const senha = String(els.managerPassword?.value || "");
    const senhaConfirm = String(els.managerPasswordConfirm?.value || "");

    if (!isValidCnpjDigits(cnpj)) {
        notify("Informe um CNPJ válido com 14 dígitos.", true);
        return;
    }
    if (senha.length < 12) {
        notify("A senha inicial deve ter no mínimo 12 caracteres.", true);
        return;
    }
    if (senha !== senhaConfirm) {
        notify("A confirmação de senha não confere.", true);
        return;
    }

    if (els.createButton) els.createButton.disabled = true;
    try {
        const data = await apiRequest("/api/provision-company", "POST", {
            cnpj,
            nomeFantasia,
            razaoSocial,
            observacoesAdmin,
            nomeGestor,
            codigoId,
            senha,
        });

        state.lastCreatedCredentials = {
            nomeFantasia: data?.empresa?.nomeFantasia || nomeFantasia,
            cnpjFormatted: formatCnpjDisplay(cnpj),
            codigoId: data?.gestor?.codigoId || codigoId,
            senha,
            loginUrl: `${window.location.origin}/login.html`,
        };

        if (els.createdUnitSummaryCard) {
            els.createdSummaryTitle.textContent = `${state.lastCreatedCredentials.nomeFantasia} (${state.lastCreatedCredentials.cnpjFormatted})`;
            els.createdSummaryMeta.textContent = `Gestor: ${nomeGestor} · Código: ${state.lastCreatedCredentials.codigoId} · Senha inicial pronta para copiar`;
            els.createdUnitSummaryCard.classList.remove("hidden");
        }

        els.companyForm?.reset();
        state.lastLookupCnpj = "";
        setCreateLookupFeedback("");
        await loadOverviewData({ showToast: false });
        notify(`Unidade "${state.lastCreatedCredentials.nomeFantasia}" criada com sucesso.`);
    } catch (err) {
        notify(err.message || "Não foi possível criar a unidade.", true);
    } finally {
        if (els.createButton) els.createButton.disabled = false;
    }
}

/* ============================================================================
 * COMBOBOX, NAVEGAÇÃO E INICIALIZAÇÃO
 * ========================================================================== */

function bindCombobox() {
    const renderList = () => {
        const term = String(els.activityCompanySearch.value || "").trim().toLowerCase();
        const digits = term.replace(/\D/g, "");
        const list = state.clients.filter((c) => {
            if (!term) return true;
            const nome = String(getClientName(c)).toLowerCase();
            const cnpjRaw = String(c.cnpj || "");
            const cnpjDigits = cnpjRaw.replace(/\D/g, "");
            return nome.includes(term) || (digits ? cnpjDigits.includes(digits) : cnpjRaw.toLowerCase().includes(term));
        });

        els.activityCompanyOptions.innerHTML = list.length
            ? list.slice(0, 40).map((c) => `
                <button type="button" data-cid="${esc(c.id)}" class="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-white/10">
                    <span class="truncate font-semibold">${esc(getClientName(c))}</span>
                    <span class="shrink-0 font-mono text-[11px] text-amber-300">${esc(formatCnpjDisplay(c.cnpj))}</span>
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
    document.addEventListener("click", (e) => {
        if (
            els.activityCompanyOptions &&
            !els.activityCompanyOptions.contains(e.target) &&
            e.target !== els.activityCompanySearch
        ) {
            els.activityCompanyOptions.classList.add("hidden");
        }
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

        const closeModalBtn = e.target.closest("[data-close-modal]");
        if (closeModalBtn) {
            const modalId = closeModalBtn.getAttribute("data-close-modal");
            setModalOpen(document.getElementById(modalId), false);
            return;
        }

        const toggleBlockBtn = e.target.closest("[data-toggle-block-cid]");
        if (toggleBlockBtn) {
            e.preventDefault();
            openBlockCompanyModal(toggleBlockBtn.getAttribute("data-toggle-block-cid"));
            return;
        }

        const editCompanyBtn = e.target.closest("[data-edit-company-cid]");
        if (editCompanyBtn) {
            e.preventDefault();
            openEditCompanyModal(editCompanyBtn.getAttribute("data-edit-company-cid"));
            return;
        }

        const deleteCompanyBtn = e.target.closest("[data-delete-company-cid]");
        if (deleteCompanyBtn) {
            e.preventDefault();
            openDeleteCompanyModal(deleteCompanyBtn.getAttribute("data-delete-company-cid"));
            return;
        }

        const editUserBtn = e.target.closest("[data-edit-user-idx]");
        if (editUserBtn) {
            e.preventDefault();
            openEditUserModal(Number(editUserBtn.getAttribute("data-edit-user-idx")));
            return;
        }

        const toggleUserBtn = e.target.closest("[data-toggle-user-idx]");
        if (toggleUserBtn) {
            e.preventDefault();
            await toggleUserStatusQuick(Number(toggleUserBtn.getAttribute("data-toggle-user-idx")));
            return;
        }

        const closeAnnBtn = e.target.closest("[data-close-announcement-id]");
        if (closeAnnBtn) {
            e.preventDefault();
            await closeAnnouncementById(closeAnnBtn.getAttribute("data-close-announcement-id"));
            return;
        }

        const viewBtn = e.target.closest("[data-admin-view]");
        if (viewBtn) {
            e.preventDefault();
            showAdminView(viewBtn.getAttribute("data-admin-view"));
            return;
        }

        const syncIbgeBtn = e.target.closest("[data-sync-ibge-mun]");
        if (syncIbgeBtn) {
            e.preventDefault();
            await syncIbgeMeshNow(syncIbgeBtn.getAttribute("data-sync-ibge-mun") || null);
            return;
        }

        if (e.target.closest("[data-check-ibge-now]")) {
            e.preventDefault();
            await loadIbgeSyncStatus({ silent: false });
            return;
        }

        const selectActivityBtn = e.target.closest("[data-select-activity-cid]");
        if (selectActivityBtn) {
            e.preventDefault();
            selectCompanyForActivity(
                selectActivityBtn.getAttribute("data-select-activity-cid"),
                selectActivityBtn.getAttribute("data-select-activity-type") || null,
            );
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

    // Form listeners
    els.companyForm?.addEventListener("submit", handleCreateCompanySubmit);
    els.announcementForm?.addEventListener("submit", handlePublishAnnouncement);
    els.editCompanyForm?.addEventListener("submit", handleSaveEditCompany);
    els.blockCompanyForm?.addEventListener("submit", handleConfirmBlockCompany);
    els.deleteCompanyForm?.addEventListener("submit", handleConfirmDeleteCompany);
    els.editUserForm?.addEventListener("submit", handleSaveEditUser);

    els.editCompanyStatus?.addEventListener("change", () => {
        els.editCompanyMotivoWrap?.classList.toggle("hidden", els.editCompanyStatus.value !== "bloqueado");
    });

    // CNPJ mask & Receita auto lookup
    els.companyCnpj?.addEventListener("input", () => {
        els.companyCnpj.value = applyCnpjMask(els.companyCnpj.value);
        const digits = els.companyCnpj.value.replace(/\D/g, "");
        if (digits.length === 14 && isValidCnpjDigits(digits)) {
            lookupCnpjReceitaFederal(digits);
        } else if (digits.length < 14) {
            state.lastLookupCnpj = "";
            setCreateLookupFeedback("");
        }
    });
    els.lookupCreateCnpjButton?.addEventListener("click", () => {
        lookupCnpjReceitaFederal(els.companyCnpj?.value || "", { force: true });
    });
    els.editCompanyCnpj?.addEventListener("input", () => {
        els.editCompanyCnpj.value = applyCnpjMask(els.editCompanyCnpj.value);
    });
    els.deleteCompanyConfirmCnpj?.addEventListener("input", () => {
        els.deleteCompanyConfirmCnpj.value = applyCnpjMask(els.deleteCompanyConfirmCnpj.value);
    });

    // Strong password generator & visibility toggle
    els.generatePasswordButton?.addEventListener("click", () => {
        const pwd = generateStrongPassword(14);
        if (els.managerPassword) {
            els.managerPassword.type = "text";
            els.managerPassword.value = pwd;
        }
        if (els.managerPasswordConfirm) {
            els.managerPasswordConfirm.type = "text";
            els.managerPasswordConfirm.value = pwd;
        }
        if (els.toggleCreatePasswordVisibility) {
            els.toggleCreatePasswordVisibility.innerHTML = `<i class="fa-regular fa-eye-slash"></i>`;
        }
        notify("Senha forte gerada e preenchida.");
    });

    els.toggleCreatePasswordVisibility?.addEventListener("click", () => {
        const show = els.managerPassword?.type === "password";
        if (els.managerPassword) els.managerPassword.type = show ? "text" : "password";
        if (els.managerPasswordConfirm) els.managerPasswordConfirm.type = show ? "text" : "password";
        els.toggleCreatePasswordVisibility.innerHTML = show
            ? `<i class="fa-regular fa-eye-slash"></i>`
            : `<i class="fa-regular fa-eye"></i>`;
    });

    els.copyCredentialsWhatsappButton?.addEventListener("click", async () => {
        const c = state.lastCreatedCredentials;
        if (!c) return;
        const msg = [
            `*Acesso liberado — YaSe PRO*`,
            `Unidade: ${c.nomeFantasia}`,
            `CNPJ: ${c.cnpjFormatted}`,
            `Código de acesso: ${c.codigoId}`,
            `Senha inicial: ${c.senha}`,
            `Acesse em: ${c.loginUrl}`,
        ].join("\n");
        const ok = await copyTextToClipboard(msg);
        notify(ok ? "Mensagem com credenciais copiada para enviar no WhatsApp!" : "Não foi possível copiar automaticamente.", !ok);
    });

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

    // Filters and refreshes
    els.refreshOverviewButton?.addEventListener("click", () => loadOverviewData({ showToast: true }));
    els.ibgeMonitorBadge?.addEventListener("click", async () => {
        if (state.ibgeMonitor?.outdatedCount > 0) {
            await syncIbgeMeshNow(null);
        } else {
            await loadIbgeSyncStatus({ silent: false });
        }
    });
    els.clientSearch?.addEventListener("input", renderClientsTable);
    els.clientStatusFilter?.addEventListener("change", renderClientsTable);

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

    els.refreshAnnouncementsButton?.addEventListener("click", () => loadAnnouncements({ silent: false }));
    els.auditCompanySelect?.addEventListener("change", () => loadAuditLogs({ reset: true }));
    els.auditActionSelect?.addEventListener("change", () => loadAuditLogs({ reset: true }));
    els.refreshAuditButton?.addEventListener("click", () => loadAuditLogs({ reset: true }));
    els.auditLoadMoreButton?.addEventListener("click", () => loadAuditLogs({ reset: false }));
}

init();
