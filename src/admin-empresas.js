const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const state = {
    supabase: null,
    session: null,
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

function getSupabaseClient() {
    const cfg = window.__YASE_CONFIG__ || window.SUPABASE_CONFIG || {};
    const url = (cfg.supabaseUrl || cfg.SUPABASE_URL || document.querySelector('meta[name="supabase-url"]')?.content || "").trim();
    const key = (cfg.supabaseAnonKey || cfg.SUPABASE_ANON_KEY || document.querySelector('meta[name="supabase-anon-key"]')?.content || "").trim();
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

async function openOsItems(idx) {
    const os = state.activityRows[idx];
    const companyId = String(els.activityCompanyId.value || "").trim();
    if (!os || !UUID_RE.test(companyId)) return;

    els.companyDataTableWrap?.classList.add("hidden");
    els.osDetailPanel?.classList.remove("hidden");
    els.osDetailTitle.textContent = `OS #${os.numero_os ?? ""}`;

    const meta = Object.entries(os).filter(([k, v]) => v !== null && v !== undefined && k !== "empresa_id").slice(0, 9);
    els.osHeaderDetails.innerHTML = meta.map(([k, v]) => `
        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <p class="text-[10px] font-bold uppercase text-slate-500">${esc(k)}</p>
            <p class="mt-1 break-all text-xs font-semibold text-white">${esc(typeof v === "object" ? JSON.stringify(v) : v)}</p>
        </div>
    `).join("");

    els.osItemsTableBody.innerHTML = `<tr><td class="px-4 py-4 text-slate-400">Carregando itens...</td></tr>`;
    const q = new URLSearchParams({ companyId, type: "os-items", numeroOs: String(os.numero_os || "") });
    const res = await apiGet(`/api/admin-company-data?${q.toString()}`);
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

function bindCombobox() {
    const renderList = () => {
        const term = String(els.activityCompanySearch.value || "").trim().toLowerCase();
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
        const company = state.clients.find((c) => String(c.id) === String(btn.dataset.cid));
        if (!company) return;
        els.activityCompanyId.value = company.id;
        els.activityCompanySearch.value = `${company.nomeFantasia || "Unidade"} (${company.cnpj || ""})`;
        els.activityCompanyOptions.classList.add("hidden");
        runCompanyQuery();
    });
}

async function init() {
    state.supabase = getSupabaseClient();
    bindCombobox();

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
            const ov = await apiGet("/api/admin-overview");
            state.clients = Array.isArray(ov?.clientes) ? ov.clientes : [];
            notify("Sessão iniciada. Selecione a unidade e o tipo de consulta.");
        } catch (err) {
            notify(err.message || "Falha ao entrar.", true);
        } finally {
            els.loginButton.disabled = false;
        }
    });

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

    const token = await getToken();
    if (token) {
        try {
            const ov = await apiGet("/api/admin-overview");
            state.clients = Array.isArray(ov?.clientes) ? ov.clientes : [];
            els.loginPanel?.classList.add("hidden");
            els.companyPanel?.classList.remove("hidden");
        } catch (_) {
            els.loginPanel?.classList.remove("hidden");
        }
    }
}

init();




function formatCnpjDisplay(value) {
    const digits = String(value || "").replace(/\D/g, "");
    if (digits.length !== 14) return value || "—";
    return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

// Exemplo de célula da coluna DADOS na tabela de clientes:
// <button type="button" data-edit-cnpj="${escapeHtml(item.id)}" class="mr-2 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10">Editar CNPJ</button>

function bindEditCnpjFlow({ clientsRef, getToken, onSaved, onNotify }) {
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
        const company = (clientsRef() || []).find((c) => String(c.id) === id);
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
            onNotify?.("Digite um CNPJ válido com 14 dígitos.", true);
            return;
        }

        if (saveBtn) saveBtn.disabled = true;
        try {
            const token = await getToken();
            const response = await fetch("/api/admin-update-company-cnpj", {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                },
                body: JSON.stringify({ companyId, newCnpj }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data?.error || "Não foi possível alterar o CNPJ.");
            }
            closeModal();
            onNotify?.("CNPJ atualizado com sucesso. O login da unidade já vale com o novo CNPJ.", false);
            await onSaved?.();
        } catch (error) {
            onNotify?.(error.message || "Falha ao alterar o CNPJ.", true);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    });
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

document.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-admin-view]");
    if (!trigger) return;
    event.preventDefault();
    switchAdminView(trigger.dataset.adminView);
});