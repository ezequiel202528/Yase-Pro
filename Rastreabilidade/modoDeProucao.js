// ==========================================
// CONTROLE DE MODO (BALCÃO / DEMANDA) COM ISOLAMENTO MULTI-TENANT
// ==========================================
import { normalizarModeloDemanda } from "./modelo-demanda.js";
import { obterEmpresaIdAutenticada } from "./empresa-sessao.js";

const ESCOPO_EMPRESA_KEY = "yase_modo_empresa_escopo";

function escaparHtml(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function limparParametrosCargaUrl(cargaIdRemover = null) {
  const url = new URL(window.location.href);
  const cargaUrl = url.searchParams.get("cargaId");
  if (!cargaIdRemover || cargaUrl === String(cargaIdRemover)) {
    let mudou = false;
    if (url.searchParams.has("cargaId")) {
      url.searchParams.delete("cargaId");
      mudou = true;
    }
    if (url.searchParams.has("nf")) {
      url.searchParams.delete("nf");
      mudou = true;
    }
    if (mudou) window.history.replaceState(null, "", url.toString());
  }
}

function salvarEstadoPorTenant(empresaId) {
  if (!empresaId) return;
  const payload = {
    modoBalcao: sessionStorage.getItem("modo_balcao_ativo") === "true",
    activeCargaId: sessionStorage.getItem("active_carga_id") || "",
    activeNf: sessionStorage.getItem("active_nf") || "",
  };
  sessionStorage.setItem(`yase_modo_estado_${empresaId}`, JSON.stringify(payload));
}

async function garantirEscopoTenantModo() {
  const supabase = window._supabase;
  if (!supabase) return null;

  const empresaId = await obterEmpresaIdAutenticada(supabase);
  const escopoAnterior = sessionStorage.getItem(ESCOPO_EMPRESA_KEY);

  if (escopoAnterior && escopoAnterior !== empresaId) {
    // Troca de CNPJ/unidade: limpa qualquer resquício de carga ou modo do tenant anterior
    sessionStorage.removeItem("active_carga_id");
    sessionStorage.removeItem("active_nf");
    sessionStorage.removeItem("modo_balcao_ativo");
    limparParametrosCargaUrl();

    const salvoNovoTenant = sessionStorage.getItem(`yase_modo_estado_${empresaId}`);
    if (salvoNovoTenant) {
      try {
        const parsed = JSON.parse(salvoNovoTenant);
        if (parsed.modoBalcao) sessionStorage.setItem("modo_balcao_ativo", "true");
        if (parsed.activeCargaId) sessionStorage.setItem("active_carga_id", parsed.activeCargaId);
        if (parsed.activeNf) sessionStorage.setItem("active_nf", parsed.activeNf);
      } catch {
        // Ignora estado corrompido
      }
    }
  }

  sessionStorage.setItem(ESCOPO_EMPRESA_KEY, empresaId);
  return empresaId;
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const empresaId = await garantirEscopoTenantModo().catch(() => null);
    const urlParams = new URLSearchParams(window.location.search);
    const cargaId = urlParams.get("cargaId");
    const notaFiscal = urlParams.get("nf");
    const modoUrl = urlParams.get("modo");

    if (modoUrl === "avulso") {
      sessionStorage.setItem("modo_balcao_ativo", "true");
      sessionStorage.removeItem("active_carga_id");
      sessionStorage.removeItem("active_nf");
    } else if (cargaId) {
      sessionStorage.setItem("active_carga_id", cargaId);
      sessionStorage.setItem("active_nf", notaFiscal || "");
      sessionStorage.removeItem("modo_balcao_ativo");
    }

    if (empresaId) salvarEstadoPorTenant(empresaId);
  } catch (err) {
    console.warn("Aviso ao inicializar escopo de modo:", err);
  }

  atualizarIndicadorModo();
  renderizarCardDemandaAtivaAside();
});

function atualizarIndicadorModo() {
  const isBalcao = sessionStorage.getItem("modo_balcao_ativo") === "true";
  const btnBalcao = document.getElementById("btnSelecionarModoBalcao");
  const btnDemanda = document.getElementById("btnSelecionarModoDemanda");

  if (btnBalcao && btnDemanda) {
    if (isBalcao) {
      btnBalcao.className =
        "py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 bg-amber-500 text-slate-950 shadow cursor-pointer";
      btnDemanda.className =
        "py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 text-slate-400 hover:text-white cursor-pointer";
    } else {
      btnDemanda.className =
        "py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 bg-indigo-600 text-white shadow cursor-pointer";
      btnBalcao.className =
        "py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 text-slate-400 hover:text-white cursor-pointer";
    }
  }
}

async function selecionarModoRegistro(modo, ativar = true) {
  if (!ativar) {
    modo = modo === "balcao" ? "demanda" : "balcao";
  }

  if (modo === "balcao") {
    sessionStorage.setItem("modo_balcao_ativo", "true");
  } else {
    sessionStorage.removeItem("modo_balcao_ativo");
  }

  const empresaId = await garantirEscopoTenantModo().catch(() => null);
  if (empresaId) salvarEstadoPorTenant(empresaId);

  atualizarIndicadorModo();
  await renderizarCardDemandaAtivaAside();
}

function toggleModoBalcao(checkbox) {
  return selecionarModoRegistro(checkbox?.checked ? "balcao" : "demanda", true);
}

async function contarAvulsosSemVinculo() {
  try {
    const _supabase = window._supabase;
    if (!_supabase) return { naOs: 0, totalEmpresa: 0 };
    const empresaId = await garantirEscopoTenantModo();
    if (!empresaId) return { naOs: 0, totalEmpresa: 0 };

    const osAtual = String(window.currentOS || sessionStorage.getItem("currentOS") || "").trim();
    const { data, error } = await _supabase
      .from("itens_os")
      .select("id, os_number")
      .eq("empresa_id", empresaId)
      .is("carga_id", null);

    if (error) return { naOs: 0, totalEmpresa: 0 };
    const lista = data || [];
    const naOs = osAtual
      ? lista.filter((item) => String(item.os_number || "").trim() === osAtual).length
      : lista.length;
    return { naOs, totalEmpresa: lista.length };
  } catch {
    return { naOs: 0, totalEmpresa: 0 };
  }
}

async function renderizarCardDemandaAtivaAside() {
  const container = document.getElementById("containerPedidoAtivo");
  if (!container) return;

  const _supabase = window._supabase;
  if (!_supabase) {
    setTimeout(renderizarCardDemandaAtivaAside, 300);
    return;
  }

  const empresaId = await garantirEscopoTenantModo().catch(() => null);
  if (!empresaId) {
    container.innerHTML = `
      <div class="bg-slate-900 border border-slate-800 p-3 rounded-xl text-center">
        <span class="text-[9px] text-slate-500 uppercase font-bold">Sessão da unidade não identificada.</span>
      </div>
    `;
    return;
  }

  const activeCargaId = sessionStorage.getItem("active_carga_id");
  const modoBalcaoAtivo = sessionStorage.getItem("modo_balcao_ativo") === "true";
  const osAtual = String(window.currentOS || sessionStorage.getItem("currentOS") || "").trim();
  const urlEncaminharAvulsos = `ControleDeCargas.html?abrirAvulsos=1${osAtual ? `&os=${encodeURIComponent(osAtual)}` : ""}`;

  if (modoBalcaoAtivo) {
    const { naOs, totalEmpresa } = await contarAvulsosSemVinculo();
    container.innerHTML = `
      <div class="bg-amber-500/10 border border-amber-500/30 p-3 rounded-2xl text-center shadow-inner space-y-2">
        <div class="flex items-center justify-center gap-2 text-[10px] font-black text-amber-300 bg-slate-950/60 border border-amber-500/20 rounded-xl py-1.5 px-2">
          <i class="fa-solid fa-flag text-emerald-400"></i>
          <span>${naOs} nesta OS • ${totalEmpresa} p/ vincular</span>
        </div>
        <a href="${urlEncaminharAvulsos}" class="block w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-2 text-[9px] font-black uppercase tracking-wider transition-all shadow">
          <i class="fa-solid fa-share-from-square mr-1"></i> Encaminhar p/ Cargas
        </a>
      </div>
    `;
    return;
  }

  if (!activeCargaId) {
    const { totalEmpresa } = await contarAvulsosSemVinculo();
    container.innerHTML = `
      <div class="bg-slate-900 border border-slate-800 p-3 rounded-xl text-center space-y-2">
        <span class="text-[9px] text-slate-400 uppercase font-bold block">Nenhuma carga ativa.</span>
        <button type="button" onclick="abrirModalDemandasDisponiveis()" class="w-full rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[9px] font-black uppercase tracking-wider text-indigo-300 hover:bg-indigo-500/20 cursor-pointer">
          <i class="fa-solid fa-list-check mr-1"></i> Selecionar Demanda
        </button>
        ${totalEmpresa > 0 ? `
          <a href="${urlEncaminharAvulsos}" class="block w-full rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[9px] font-black uppercase tracking-wider text-amber-300 hover:bg-amber-500/20">
            <i class="fa-solid fa-flag mr-1"></i> Vincular Avulsos (${totalEmpresa})
          </a>
        ` : ""}
      </div>
    `;
    return;
  }

  try {
    const { data: carga, error } = await _supabase
      .from("cargas_demandas")
      .select("*")
      .eq("id", activeCargaId)
      .eq("empresa_id", empresaId)
      .maybeSingle();

    if (error) throw error;
    if (!carga) {
      console.warn("A carga ativa não pertence à unidade autenticada ou não existe.");
      sessionStorage.removeItem("active_carga_id");
      sessionStorage.removeItem("active_nf");
      salvarEstadoPorTenant(empresaId);
      limparParametrosCargaUrl(activeCargaId);
      atualizarIndicadorModo();
      await renderizarCardDemandaAtivaAside();
      return;
    }

    const { data: itensLancados, error: errItens } = await _supabase
      .from("itens_os")
      .select("tipo_carga, capacidade, carga_id")
      .eq("empresa_id", empresaId)
      .eq("carga_id", activeCargaId);

    if (errItens) throw errItens;

    let htmlItensUnificados = "";
    let totalGeralMeta = 0;
    let totalGeralRealizado = 0;

    (carga.itens || []).forEach((itemDemanda) => {
      const demandaTipoNorma = normalizarModeloDemanda(itemDemanda.tipo);

      const realizadosDesteTipo = (itensLancados || []).filter((lancado) => {
        const chaveLancada = normalizarModeloDemanda(
          lancado.tipo_carga,
          lancado.capacidade,
        );
        return chaveLancada === demandaTipoNorma;
      }).length;

      const metaDesteTipo = itemDemanda.qtd || 0;
      totalGeralMeta += metaDesteTipo;
      totalGeralRealizado += realizadosDesteTipo;

      const restam = Math.max(0, metaDesteTipo - realizadosDesteTipo);
      const completo = realizadosDesteTipo >= metaDesteTipo;

      htmlItensUnificados += `
        <div class="flex items-center justify-between text-[11px] py-1.5 px-2 bg-slate-950/80 rounded-lg border ${completo ? "border-emerald-500/20 bg-emerald-950/10" : "border-white/5"} mb-1 last:mb-0">
          <span class="text-white font-bold tracking-tight pr-2 flex-1 break-words">• ${escaparHtml(itemDemanda.tipo)}</span>
          <div class="flex items-center gap-1 shrink-0">
            <span class="text-[10px] font-black ${completo ? "text-emerald-400 bg-emerald-500/10 border border-emerald-500/20" : "text-amber-400 bg-amber-500/10 border border-amber-500/20"} px-1.5 py-0.5 rounded">
              ${realizadosDesteTipo}/${metaDesteTipo}x
            </span>
            ${!completo ? `
              <span class="text-[9px] font-bold text-red-400 bg-red-500/10 px-1 py-0.5 rounded border border-red-500/20">
                -${restam}
              </span>
            ` : `
              <span class="text-[9px] font-bold text-emerald-400 bg-emerald-500/10 px-1 py-0.5 rounded border border-emerald-500/20">✓</span>
            `}
          </div>
        </div>
      `;
    });

    const progressoGeral =
      totalGeralMeta > 0
        ? Math.min(Math.round((totalGeralRealizado / totalGeralMeta) * 100), 100)
        : 0;
    const statusCarga = (carga.status || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    const isCargaConcluida =
      statusCarga === "concluido" ||
      (totalGeralMeta > 0 && totalGeralRealizado >= totalGeralMeta);

    container.innerHTML = `
      <div class="bg-slate-900 border ${isCargaConcluida ? "border-emerald-500/30" : "border-amber-500/30"} p-3 rounded-2xl shadow-inner space-y-2">
        <div class="flex justify-between items-center">
          <span class="text-[9px] font-black ${isCargaConcluida ? "text-emerald-400 bg-emerald-500/10" : "text-amber-400 bg-amber-500/10"} px-2 py-0.5 rounded uppercase tracking-wider">
            ${isCargaConcluida ? "CONCLUÍDO" : "EM ANDAMENTO"}
          </span>
          <span class="text-[9px] text-slate-400 font-mono font-bold">${progressoGeral}%</span>
        </div>

        <div>
          <div class="text-xs font-black text-white tracking-tight">NF: ${escaparHtml(carga.nota_fiscal || "S/N")}</div>
          <div class="text-[10px] text-amber-500 font-medium truncate">${escaparHtml(carga.cliente || "Cliente não informado")}</div>
        </div>

        <div class="space-y-1 pt-1 border-t border-slate-800 max-h-36 overflow-y-auto">
          ${htmlItensUnificados}
        </div>

        <button type="button" onclick="abrirModalDemandasDisponiveis()" class="w-full rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-[9px] font-black uppercase tracking-wider text-indigo-300 transition hover:bg-indigo-500/20 cursor-pointer">
          <i class="fa-solid fa-repeat mr-1"></i> ${isCargaConcluida ? "Próxima Demanda" : "Trocar Demanda"}
        </button>
      </div>
    `;
  } catch (err) {
    console.error("Erro ao renderizar card lateral da carga:", err);
    container.innerHTML = `
      <div class="bg-slate-900 border border-red-500/30 p-3 rounded-xl text-center">
        <span class="text-[9px] text-red-400 uppercase font-bold">Erro ao carregar demanda. Tente novamente.</span>
      </div>
    `;
  }
}

function abrirModalDemandasDisponiveis() {
  const modal = document.getElementById("modalSelecaoDemandas");
  const lista = document.getElementById("listaDemandasDisponiveis");
  if (!modal || !lista) return;

  modal.classList.remove("hidden");
  modal.classList.add("flex");
  lista.innerHTML = '<p class="text-center text-xs text-slate-400">Carregando demandas...</p>';
  carregarDemandasDisponiveis(lista);
}

function fecharModalDemandasDisponiveis() {
  const modal = document.getElementById("modalSelecaoDemandas");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function carregarDemandasDisponiveis(lista) {
  try {
    const supabase = window._supabase;
    if (!supabase) {
      throw new Error("O serviço de demandas ainda está inicializando. Aguarde e tente novamente.");
    }

    const empresaId = await garantirEscopoTenantModo();

    const { data, error } = await supabase
      .from("cargas_demandas")
      .select("id, empresa_id, nota_fiscal, cliente, vendedor_nome, itens, status, data_criacao")
      .eq("empresa_id", empresaId)
      .order("data_criacao", { ascending: true });

    if (error) throw error;

    const activeCargaId = sessionStorage.getItem("active_carga_id");
    const agora = Date.now();
    const demandas = (data || [])
      .map((carga) => {
        const status = (carga.status || "pendente")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        const pendente = status === "pendente";
        const atrasadaPorStatus =
          status === "atrasada" ||
          status === "atrasado" ||
          status === "atraso";
        const horasEmAberto = carga.data_criacao
          ? (agora - new Date(carga.data_criacao).getTime()) / (1000 * 60 * 60)
          : 0;
        const atrasadaPorTempo = pendente && horasEmAberto > 24;
        if (
          String(carga.id) === String(activeCargaId) ||
          (!pendente && !atrasadaPorStatus)
        ) {
          return null;
        }

        return {
          ...carga,
          statusLista: atrasadaPorStatus || atrasadaPorTempo ? "Atrasada" : "Pendente",
          dataOrdenacao: Number.isFinite(Date.parse(carga.data_criacao))
            ? Date.parse(carga.data_criacao)
            : agora,
        };
      })
      .filter(Boolean)
      .sort((a, b) => {
        if (a.statusLista !== b.statusLista) return a.statusLista === "Atrasada" ? -1 : 1;
        return a.dataOrdenacao - b.dataOrdenacao;
      });

    lista.replaceChildren();
    if (demandas.length === 0) {
      const vazio = document.createElement("p");
      vazio.className = "py-8 text-center text-xs text-slate-400";
      vazio.textContent = "Não há outras demandas pendentes ou atrasadas para esta unidade.";
      lista.appendChild(vazio);
      return;
    }

    demandas.forEach((carga) => {
      const botao = document.createElement("button");
      botao.type = "button";
      botao.className =
        "w-full rounded-2xl border border-slate-700 bg-slate-950/60 p-4 text-left transition hover:border-indigo-400/60 hover:bg-indigo-950/30";
      botao.addEventListener("click", () => selecionarDemandaDisponivel(carga));

      const topo = document.createElement("div");
      topo.className = "flex items-start justify-between gap-3";

      const titulo = document.createElement("span");
      titulo.className = "text-xs font-black text-white";
      titulo.textContent = `NF: ${carga.nota_fiscal || "S/N"} — ${carga.cliente || "Cliente não informado"}`;

      const status = document.createElement("span");
      status.className =
        carga.statusLista === "Atrasada"
          ? "shrink-0 rounded-full border border-red-500/30 bg-red-500/10 px-2 py-1 text-[9px] font-black uppercase text-red-300"
          : "shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[9px] font-black uppercase text-amber-300";
      status.textContent = carga.statusLista;
      topo.append(titulo, status);

      const detalhes = document.createElement("p");
      detalhes.className = "mt-2 text-[10px] text-slate-400";
      detalhes.textContent = `${carga.vendedor_nome || "Oficina / Interno"} • ${(carga.itens || []).map((item) => `${item.qtd}x ${item.tipo}`).join(", ") || "Sem itens"}`;

      botao.append(topo, detalhes);
      lista.appendChild(botao);
    });
  } catch (error) {
    console.error("Erro ao carregar demandas pendentes e atrasadas:", error);
    lista.replaceChildren();
    const erro = document.createElement("p");
    erro.className = "py-8 text-center text-xs text-red-300";
    erro.textContent = error.message || "Não foi possível carregar as demandas.";
    lista.appendChild(erro);

    const tentarNovamente = document.createElement("button");
    tentarNovamente.type = "button";
    tentarNovamente.className =
      "mx-auto block rounded-lg border border-slate-700 px-4 py-2 text-[10px] font-bold uppercase text-slate-300 hover:border-indigo-400 hover:text-white";
    tentarNovamente.textContent = "Tentar novamente";
    tentarNovamente.addEventListener("click", () => carregarDemandasDisponiveis(lista));
    lista.appendChild(tentarNovamente);
  }
}

async function selecionarDemandaDisponivel(carga) {
  const empresaId = await garantirEscopoTenantModo().catch(() => null);
  if (!empresaId || (carga.empresa_id && String(carga.empresa_id) !== String(empresaId))) {
    console.warn("Bloqueado vínculo de demanda de outro tenant.");
    return;
  }

  sessionStorage.setItem("active_carga_id", carga.id);
  sessionStorage.setItem("active_nf", carga.nota_fiscal || "");
  sessionStorage.removeItem("modo_balcao_ativo");
  salvarEstadoPorTenant(empresaId);

  const url = new URL(window.location.href);
  url.searchParams.set("cargaId", carga.id);
  if (carga.nota_fiscal) url.searchParams.set("nf", carga.nota_fiscal);
  else url.searchParams.delete("nf");
  window.history.replaceState(null, "", url.toString());

  fecharModalDemandasDisponiveis();
  atualizarIndicadorModo();
  await renderizarCardDemandaAtivaAside();
}

window.selecionarModoRegistro = selecionarModoRegistro;
window.toggleModoBalcao = toggleModoBalcao;
window.atualizarIndicadorModo = atualizarIndicadorModo;
window.renderizarCardDemandaAtivaAside = renderizarCardDemandaAtivaAside;
window.abrirModalDemandasDisponiveis = abrirModalDemandasDisponiveis;
window.fecharModalDemandasDisponiveis = fecharModalDemandasDisponiveis;
