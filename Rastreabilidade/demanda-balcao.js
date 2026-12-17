async function renderizarCardDemandaAtivaAside() {
  const activeCargaId = sessionStorage.getItem("active_carga_id");
  const container = document.getElementById("containerPedidoAtivo");
  const modoBalcaoAtivo = sessionStorage.getItem("modo_balcao_ativo") === "true";

  if (!container) return;

  // Se o Modo Balcão estiver ligado, mostra o aviso amigável, mas NÃO apaga o ID da carga do navegador!
  if (modoBalcaoAtivo) {
    container.innerHTML = `
            <div class="bg-amber-500/10 border border-amber-500/30 p-3 rounded-2xl text-center shadow-inner">
                <span class="text-[9px] text-amber-400 uppercase font-black tracking-widest block">🛒 MODO BALCÃO ATIVO</span>
                <span class="text-[10px] text-slate-300 font-medium block mt-1">Lançamento avulso (A demanda principal está pausada).</span>
            </div>
        `;
    return;
  }

  if (!activeCargaId) {
    container.innerHTML = `
            <div class="bg-slate-900 border border-slate-800 p-3 rounded-xl text-center">
                <span class="text-[9px] text-slate-500 uppercase font-bold">Nenhuma carga vinculada.</span>
            </div>
        `;
    return;
  }

  // Se o balcão estiver desligado, renderiza normalmente a demanda com o saldo restante!
  try {
    const _supabase = window._supabase;
    if (!_supabase) return;

    const empresaId =
      window.YaseSession?.getUnitEmpresaId?.() ||
      sessionStorage.getItem("empresa_id");
    if (!empresaId) return;

    const { data: carga, error } = await _supabase
      .from("cargas_demandas")
      .select("*")
      .eq("id", activeCargaId)
      .eq("empresa_id", empresaId)
      .maybeSingle();
    if (error || !carga) throw error;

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
      const demandaTipoNorma = (itemDemanda.tipo || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");

      const realizadosDesteTipo = (itensLancados || []).filter((lancado) => {
        const tipoReg = (lancado.tipo_carga || "").toUpperCase();
        const capReg = (lancado.capacidade || "").toUpperCase();
        const chaveLancada = `${tipoReg}${capReg}`.replace(/[^A-Z0-9]/g, "");
        return chaveLancada === demandaTipoNorma;
      }).length;

      const metaDesteTipo = itemDemanda.qtd || 0;
      totalGeralMeta += metaDesteTipo;
      totalGeralRealizado += realizadosDesteTipo;

      const restam = Math.max(0, metaDesteTipo - realizadosDesteTipo);
      const completo = realizadosDesteTipo >= metaDesteTipo;

      htmlItensUnificados += `
                <div class="flex items-center justify-between text-[11px] py-2 px-2.5 bg-slate-950/80 rounded-xl border ${completo ? "border-emerald-500/20 bg-emerald-950/10" : "border-white/5"} mb-1.5 last:mb-0">
                    <span class="text-white font-bold tracking-tight pr-2 flex-1 break-words">• ${itemDemanda.tipo}</span>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <span class="text-[10px] font-black ${completo ? "text-emerald-400 bg-emerald-500/10 border border-emerald-500/20" : "text-amber-400 bg-amber-500/10 border border-amber-500/20"} px-2 py-0.5 rounded-lg">
                            ${realizadosDesteTipo}/${metaDesteTipo}x
                        </span>
                        ${
                          !completo
                            ? `
                            <span class="text-[9px] font-bold text-red-400 bg-red-500/10 px-1.5 py-0.5 rounded border border-red-500/20">
                                Falta: ${restam}
                            </span>
                        `
                            : `
                            <span class="text-[9px] font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">✓</span>
                        `
                        }
                    </div>
                </div>
            `;
    });

    const progressoGeral =
      totalGeralMeta > 0
        ? Math.min(Math.round((totalGeralRealizado / totalGeralMeta) * 100), 100)
        : 0;
    const isCargaConcluida =
      totalGeralRealizado >= totalGeralMeta || carga.status === "concluido";

    container.innerHTML = `
    <div class="bg-slate-900 border ${isCargaConcluida ? "border-emerald-500/30" : "border-amber-500/30"} p-3.5 rounded-2xl shadow-inner space-y-2.5">
        <div class="flex justify-between items-center">
            <span class="text-[9px] font-black ${isCargaConcluida ? "text-emerald-400 bg-emerald-500/10" : "text-amber-400 bg-amber-500/10"} px-2 py-0.5 rounded uppercase tracking-wider">
                ${isCargaConcluida ? "CONCLUÍDO" : "EM ANDAMENTO"}
            </span>
            <span class="text-xs text-sky-400 font-mono font-black">${progressoGeral}%</span>
        </div>

        <div>
            <div class="text-xs font-black text-white tracking-tight">NF: ${carga.nota_fiscal}</div>
            <div class="text-[10px] text-amber-500 font-medium truncate">${carga.cliente}</div>
        </div>

        <div class="space-y-1 pt-1 border-t border-slate-800">
            ${htmlItensUnificados}
        </div>
    </div>
`;
  } catch (err) {
    console.error("Erro ao renderizar card lateral da carga:", err);
  }
}

function renderizarCardsDuplosTotalmenteFlexivel(
  carga,
  itensRegistrados,
  container,
) {
  const dataFormatada = new Date(carga.data_criacao).toLocaleDateString(
    "pt-BR",
    { hour: "2-digit", minute: "2-digit" },
  );

  const contagemRegistrada = {};
  (carga.itens || []).forEach((item) => {
    contagemRegistrada[item.tipo] = 0;
  });

  // Mapeamento Totalmente Flexível: Cruza qualquer registo que tenha a capacidade numérica correspondente ou parte do texto
  itensRegistrados.forEach((reg) => {
    const tipoReg = (reg.tipo_carga || "").toLowerCase();
    const capReg = String(reg.capacidade || "")
      .toLowerCase()
      .replace(/[^0-9]/g, "");

    (carga.itens || []).forEach((item) => {
      const tipoItem = item.tipo.toLowerCase();
      const capItemMatch = tipoItem.match(/\d+/);
      const capItemNum = capItemMatch ? capItemMatch[0] : "";

      const palavrasChave = tipoItem.split(/[\s\-\(\)\/]+/);
      const matchTexto = palavrasChave.some(
        (palavra) => palavra.length > 2 && tipoReg.includes(palavra),
      );

      const matchCapacidade =
        capReg && capItemNum ? capReg === capItemNum : false;

      if (matchCapacidade || (matchTexto && capReg === capItemNum)) {
        contagemRegistrada[item.tipo]++;
      } else if (!matchCapacidade && carga.itens.length === 1) {
        contagemRegistrada[item.tipo]++;
      }
    });
  });

  let tudoConcluido = true;
  let itensEspelhoHtml = "";

  const itensDemandaHtml = (carga.itens || [])
    .map((i) => {
      let produzidoReal = contagemRegistrada[i.tipo] || 0;
      if (produzidoReal > i.qtd) produzidoReal = i.qtd;

      const falta = i.qtd - produzidoReal;
      const concluidoItem = falta <= 0;

      if (!concluidoItem) tudoConcluido = false;

      if (!concluidoItem) {
        itensEspelhoHtml += `
          <div class="flex items-center justify-between text-[10px] py-1 px-2 bg-red-950/30 border border-red-500/20 rounded-lg mb-1">
            <span class="text-slate-300 truncate">• ${i.tipo}</span>
            <span class="bg-red-500/20 text-red-400 font-black px-2 py-0.5 rounded text-[9px] animate-pulse">Faltam: ${falta}x</span>
          </div>
        `;
      }

      return `
        <div class="flex items-center justify-between text-[10px]">
          <span class="${concluidoItem ? "text-emerald-400 line-through font-bold" : "text-slate-300"} truncate">• ${i.tipo}</span>
          <span class="${concluidoItem ? "bg-emerald-500/20 text-emerald-400" : "bg-amber-500/10 text-amber-400"} font-bold px-1.5 py-0.5 rounded text-[9px]">
            ${produzidoReal}/${i.qtd}x
          </span>
        </div>
      `;
    })
    .join("");

  const bordaCardPrincipal = tudoConcluido
    ? "border-emerald-500/80 bg-emerald-950/20"
    : "border-amber-500/30 bg-slate-900/90";
  const badgeStatusPrincipal = tudoConcluido
    ? `<span class="text-[9px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-black px-2 py-0.5 rounded-full">CONCLUÍDO</span>`
    : `<span class="text-[9px] bg-amber-500/10 text-amber-400 border border-amber-500/20 font-black px-2 py-0.5 rounded-full">${carga.vendedor_nome || "Vendedor"}</span>`;

  container.innerHTML = `
      <!-- CARD 1: PEDIDO DA DEMANDA PRINCIPAL -->
      <div onclick="abrirModalDetalhesCarga()" 
           class="${bordaCardPrincipal} rounded-xl p-3 shadow-xl space-y-2 cursor-pointer transition-all mb-2">
        
        <div class="flex justify-between items-center">
          ${badgeStatusPrincipal}
          <span class="text-[9px] text-slate-400 font-mono">${dataFormatada}</span>
        </div>

        <div>
          <div class="text-xs font-black text-white">NF: ${carga.nota_fiscal}</div>
          <div class="text-[11px] font-bold text-amber-200/90 truncate">${carga.cliente}</div>
        </div>

        <div class="bg-slate-950/80 border border-white/5 p-2 rounded-lg space-y-1">
          <div class="text-[9px] font-black text-slate-400 uppercase flex justify-between">
            <span>Progresso Geral</span>
            <span class="${tudoConcluido ? "text-emerald-400" : "text-amber-400"}">${tudoConcluido ? "100%" : "Em Produção"}</span>
          </div>
          ${itensDemandaHtml}
        </div>
      </div>

      <!-- CARD 2: ESPELHO (SALDO RESTANTE EM TEMPO REAL) -->
      ${
        !tudoConcluido
          ? `
        <div class="bg-slate-900/90 border border-red-500/30 rounded-xl p-3 shadow-xl space-y-1.5 animate-fade-in">
          <div class="text-[9px] font-black text-red-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
            <i class="fa-solid fa-triangle-exclamation"></i> Saldo Pendente (Espelho)
          </div>
          ${itensEspelhoHtml}
        </div>
      `
          : `
        <div class="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-3 text-center text-emerald-400 text-[10px] font-bold">
          🎉 Todos os itens desta carga foram produzidos!
        </div>
      `
      }
    `;
}

function toggleModoBalcao(checkbox) {
  if (checkbox.checked) {
    sessionStorage.setItem("modo_balcao_ativo", "true");
    console.log("🛒 Modo Balcão ATIVADO: Lançamento avulso permitido.");
  } else {
    sessionStorage.removeItem("modo_balcao_ativo");
    console.log("🔒 Modo Balcão DESATIVADO: Retornando à demanda original.");
  }

  // Atualiza o aside imediatamente
  if (typeof renderizarCardDemandaAtivaAside === "function") {
    renderizarCardDemandaAtivaAside();
  }
}

function abrirModalDetalhesCarga() {
  console.log("Abrir modal de detalhes da carga...");
}

// 1. Captura a carga e a NF vinda do Controle de Cargas + sincroniza switch
window.addEventListener("DOMContentLoaded", () => {
  const urlParams = new URLSearchParams(window.location.search);
  const cargaIdUrl = urlParams.get("cargaId");
  const nfUrl = urlParams.get("nf");

  if (cargaIdUrl) {
    sessionStorage.setItem("active_carga_id", cargaIdUrl);
    sessionStorage.setItem("active_nf", nfUrl || "");
  }

  const isBalcao = sessionStorage.getItem("modo_balcao_ativo") === "true";
  const switchEl = document.getElementById("switchModoBalcao");
  if (switchEl) switchEl.checked = isBalcao;

  renderizarCardDemandaAtivaAside();
});

// 2. Inicializa o espelho de produção mantendo a mesma lógica do arquivo original
window.addEventListener("DOMContentLoaded", async () => {
  const params = new URLSearchParams(window.location.search);
  const cargaId = params.get("cargaId") || sessionStorage.getItem("active_carga_id");
  const container = document.getElementById("containerPedidoAtivo");

  if (!container) return;

  if (!cargaId) {
    container.innerHTML = `
        <div class="p-3 bg-slate-900/40 border border-white/5 rounded-xl text-center text-[10px] text-slate-500">
          Nenhum pedido vinculado.
        </div>
      `;
    return;
  }

  try {
    const chaveAnon =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd6b2pweGdwZ2phcHNlZ2Vyc2NiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk4Nzc2MzUsImV4cCI6MjA4NTQ1MzYzNX0.vSaIuKyEuzNEGxFsawugLwtUpwWqYpCMP_a3JfWrY5s";

    const respCarga = await fetch(
      "https://gzojpxgpgjapsegerscb.supabase.co/rest/v1/cargas_demandas?id=eq." +
        cargaId,
      {
        headers: {
          apikey: chaveAnon,
          Authorization: "Bearer " + chaveAnon,
        },
      },
    );
    const cargas = await respCarga.json();
    if (!cargas || cargas.length === 0) throw new Error("Carga não encontrada.");
    const carga = cargas.shift();

    window.atualizarEspelhoProducao = async function () {
      const osAtual =
        window.currentOS || sessionStorage.getItem("currentOS") || "2";

      const respItens = await fetch(
        `https://gzojpxgpgjapsegerscb.supabase.co/rest/v1/itens_os?os_number=eq.${osAtual}&select=tipo_carga,capacidade`,
        {
          headers: {
            apikey: chaveAnon,
            Authorization: "Bearer " + chaveAnon,
          },
        },
      );
      const itensRegistrados = (await respItens.json()) || [];

      renderizarCardsDuplosTotalmenteFlexivel(
        carga,
        itensRegistrados,
        container,
      );
    };

    await window.atualizarEspelhoProducao();
  } catch (err) {
    console.error("Erro ao carregar espelho:", err);
    container.innerHTML = `
        <div class="p-3 bg-red-950/40 border border-red-500/20 rounded-xl text-center text-[10px] text-red-400">
          Erro ao carregar pedido.
        </div>
      `;
  }
});

window.renderizarCardDemandaAtivaAside = renderizarCardDemandaAtivaAside;
window.renderizarCardsDuplosTotalmenteFlexivel = renderizarCardsDuplosTotalmenteFlexivel;
window.toggleModoBalcao = toggleModoBalcao;
window.abrirModalDetalhesCarga = abrirModalDetalhesCarga;