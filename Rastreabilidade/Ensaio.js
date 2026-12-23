// window.avaliarConformidadeEnsaios = async function avaliarConformidadeEnsaios(opcoes = {}) {
//   const {
//     registroId = null,
//     tabela = "rastreios_itens",
//     persistir = false,
//   } = opcoes;

//   const num = (id) => {
//     const el = document.getElementById(id);
//     if (!el || el.value === "" || el.value === null || el.value === undefined) return null;
//     const v = parseFloat(String(el.value).replace(",", "."));
//     return Number.isFinite(v) ? v : null;
//   };

//   const tipoRaw = (document.getElementById("tipo_carga")?.value || "").toUpperCase();

//   let agente = "OUTRO";
//   let limitePerdaPct = 5;

//   if (
//     tipoRaw.includes("CO2") ||
//     tipoRaw.includes("CO₂") ||
//     tipoRaw.includes("DIOXIDO") ||
//     tipoRaw.includes("DIÓXIDO")
//   ) {
//     agente = "CO2";
//     limitePerdaPct = 10;
//   } else if (tipoRaw.includes("AP") || tipoRaw.includes("AGUA") || tipoRaw.includes("ÁGUA")) {
//     agente = "AGUA";
//     limitePerdaPct = 5;
//   } else if (
//     tipoRaw.includes("PQS") ||
//     tipoRaw.includes("PO") ||
//     tipoRaw.includes("PÓ") ||
//     tipoRaw.includes("ABC") ||
//     tipoRaw.includes("BC")
//   ) {
//     agente = "PO_QUIMICO";
//     limitePerdaPct = 5;
//   }

//   // --- 1. PESAGEM ---
//   const pVazio = num("p_vazio_valvula");
//   const pCheio = num("p_cheio_valvula");
//   const pAtual = num("p_atual");
//   const inputDif = document.getElementById("porcent_dif");

//   let difPct = null;
//   let reprovadoPesagem = false;

//   if (pAtual !== null && pCheio !== null && pCheio > 0) {
//     const cargaNominal = pVazio !== null && pCheio > pVazio ? pCheio - pVazio : pCheio;
//     const massaPerdida = Math.max(0, pCheio - pAtual);
//     difPct = cargaNominal > 0 ? (massaPerdida / cargaNominal) * 100 : 0;

//     if (inputDif) {
//       inputDif.value = `${difPct.toFixed(2)}%`;
//     }
//     if (difPct > limitePerdaPct) {
//       reprovadoPesagem = true;
//     }
//   } else if (inputDif) {
//     inputDif.value = "";
//   }

//   // --- 2. PERDA DE MASSA DO CILINDRO ---
//   const tara = num("tara_cilindro");
//   const pCilVazio = num("p_cil_vazio_kg");
//   const inputPerdaMassa = document.getElementById("perda_massa_porcent");

//   let perdaMassaPct = null;
//   let reprovadoMassa = false;

//   if (tara !== null && pCilVazio !== null && tara > 0) {
//     perdaMassaPct = (Math.abs(tara - pCilVazio) / tara) * 100;
//     if (inputPerdaMassa) {
//       inputPerdaMassa.value = `${perdaMassaPct.toFixed(2)}%`;
//     }
//     if (perdaMassaPct > limitePerdaPct) {
//       reprovadoMassa = true;
//     }
//   } else if (inputPerdaMassa) {
//     inputPerdaMassa.value = "";
//   }

//   // --- 3. TESTE HIDROSTÁTICO / PRESSÃO ---
//   const dvmEt = num("et_ensaio");
//   const dvpEp = num("ep_ensaio");
//   const inputEeCalc = document.getElementById("ee_calculado");
//   const inputEpPct = document.getElementById("ep_porcent_final");

//   let eeCalc = null;
//   let epPctFinal = null;
//   let reprovadoPressao = false;

//   if (dvmEt !== null && dvpEp !== null) {
//     eeCalc = Number((dvmEt - dvpEp).toFixed(2));
//     if (inputEeCalc) inputEeCalc.value = eeCalc;

//     if (dvmEt > 0) {
//       epPctFinal = (dvpEp / dvmEt) * 100;
//       if (inputEpPct) inputEpPct.value = `${epPctFinal.toFixed(2)}%`;
//     }

//     if (eeCalc < 0 || dvpEp < 0) {
//       reprovadoPressao = true;
//     }
//   }

//   // --- 4. CONSOLIDAÇÃO E VÍNCULO VISUAL ---
//   const houveEnsaio = difPct !== null || perdaMassaPct !== null || eeCalc !== null;
//   const conforme = !reprovadoPesagem && !reprovadoMassa && !reprovadoPressao;

//   const setCampoDestaque = (el, invalido) => {
//     if (!el) return;
//     el.classList.toggle("border-red-500", Boolean(invalido));
//     el.classList.toggle("text-red-400", Boolean(invalido));
//   };

//   setCampoDestaque(inputDif, reprovadoPesagem);
//   setCampoDestaque(inputPerdaMassa, reprovadoMassa);
//   setCampoDestaque(inputEeCalc, reprovadoPressao);
//   setCampoDestaque(inputEpPct, reprovadoPressao);

//   const motivos = [];
//   if (reprovadoPesagem) motivos.push(`Pesagem ${difPct.toFixed(2)}% > ${limitePerdaPct}% (${agente})`);
//   if (reprovadoMassa) motivos.push(`Perda massa ${perdaMassaPct.toFixed(2)}% > ${limitePerdaPct}% (${agente})`);
//   if (reprovadoPressao) motivos.push("Ensaio pressão/hidrostático fora do padrão");

//   const obsEl = document.getElementById("obs_ensaio");
//   if (obsEl) {
//     const linhasLimpas = obsEl.value
//       .split("\n")
//       .filter((linha) => !linha.startsWith("[NC Ensaio]:"));

//     if (!conforme && motivos.length > 0) {
//       linhasLimpas.push(`[NC Ensaio]: ${motivos.join(" | ")}`);
//     }
//     obsEl.value = linhasLimpas.join("\n").trim();
//   }

//   let novoStatus = document.getElementById("resultado_valor")?.value || "APROVADO";

//   if (houveEnsaio) {
//     novoStatus = conforme ? "APROVADO" : "REPROVADO";
//     const statusInput = document.getElementById("resultado_valor");
//     if (statusInput) statusInput.value = novoStatus;

//     const botoesStatus = document.querySelectorAll('[onclick^="setStatus("]');
//     botoesStatus.forEach((btn) => {
//       const texto = btn.textContent.trim().toUpperCase();
//       const corresponde =
//         (novoStatus === "APROVADO" && texto === "APR") ||
//         (novoStatus === "REPROVADO" && texto === "REP") ||
//         (novoStatus === "NOVO" && texto === "NOVO");

//       btn.classList.toggle("opacity-100", corresponde);
//       btn.classList.toggle("border-2", corresponde);
//       btn.classList.toggle("opacity-40", !corresponde);
//     });
//   }

//   const payloadEnsaios = {
//     resultado_valor: novoStatus,
//     status: novoStatus,
//     obs_ensaio: obsEl ? obsEl.value : null,
//     p_vazio_valvula: pVazio,
//     p_cheio_valvula: pCheio,
//     p_atual: pAtual,
//     porcent_dif: inputDif ? inputDif.value : null,
//     tara_cilindro: tara,
//     p_cil_vazio_kg: pCilVazio,
//     perda_massa_porcent: inputPerdaMassa ? inputPerdaMassa.value : null,
//     vol_litros: volumeCubCalc ?? num("vol_litros"),
//     dvh_cubagem: num("dvm_et"),
//     dvp_cubagem: num("dvp_ep"),
//     ee_cubagem: document.getElementById("ee_resultado")?.value || null,
//     et_ensaio: dvmEt,
//     ep_ensaio: dvpEp,
//     ee_calculado: eeCalc,
//     ep_porcent_final: inputEpPct ? inputEpPct.value : null,
//   };

//   if (persistir && registroId && window.sb) {
//     const { error } = await window.sb
//       .from(tabela)
//       .update(payloadEnsaios)
//       .eq("id", registroId);

//     if (error) {
//       console.error("Erro ao persistir avaliação de ensaios no Supabase:", error);
//       return { conforme, novoStatus, motivos, payloadEnsaios, erro: error };
//     }
//   }

//   return { conforme, novoStatus, motivos, payloadEnsaios };
// };

// [
//   "p_vazio_valvula",
//   "p_cheio_valvula",
//   "p_atual",
//   "tara_cilindro",
//   "p_cil_vazio_kg",
//   "et_ensaio",
//   "ep_ensaio",
//   "tipo_carga",
// ].forEach((id) => {
//   const el = document.getElementById(id);
//   if (el) {
//     el.addEventListener("input", () => window.avaliarConformidadeEnsaios({ persistir: false }));
//     el.addEventListener("change", () => window.avaliarConformidadeEnsaios({ persistir: false }));
//   }
// });


let _ultimoAlertaEnsaio = "";

function exibirAlertaConformidade(mensagem) {
  if (!mensagem) return;
  let container = document.getElementById("yase-ensaio-alerta-toast");
  if (!container) {
    container = document.createElement("div");
    container.id = "yase-ensaio-alerta-toast";
    container.className =
      "fixed bottom-5 right-5 z-[9999] max-w-sm bg-slate-900/95 border border-amber-500/60 text-white rounded-2xl p-4 shadow-2xl backdrop-blur-md flex items-start gap-3 transition-all";
    document.body.appendChild(container);
  }

  container.innerHTML = `
    <div class="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
      <i class="fa-solid fa-triangle-exclamation text-lg"></i>
    </div>
    <div class="text-xs leading-relaxed flex-1">
      <p class="font-black text-amber-400 uppercase tracking-wider text-[10px] mb-0.5">Reprovação Automática — Ensaio</p>
      <p class="font-bold text-slate-100">${mensagem}</p>
    </div>
    <button type="button" onclick="this.parentElement?.remove()" class="text-slate-400 hover:text-white text-xs p-1">
      <i class="fa-solid fa-xmark"></i>
    </button>
  `;

  clearTimeout(container._timerFechar);
  container._timerFechar = setTimeout(() => container.remove(), 6000);
}

window.avaliarConformidadeEnsaios = async function avaliarConformidadeEnsaios(opcoes = {}) {
  const {
    registroId = null,
    tabela = "rastreios_itens",
    persistir = false,
    notificarAlerta = false,
  } = opcoes;

  const num = (id) => {
    const el = document.getElementById(id);
    if (!el || el.value === "" || el.value === null || el.value === undefined) return null;
    const v = parseFloat(String(el.value).replace(",", "."));
    return Number.isFinite(v) ? v : null;
  };

  const tipoRaw = (document.getElementById("tipo_carga")?.value || "").toUpperCase();

  let agente = "OUTRO";
  let limitePerdaPct = 5;

  if (
    tipoRaw.includes("CO2") ||
    tipoRaw.includes("CO₂") ||
    tipoRaw.includes("DIOXIDO") ||
    tipoRaw.includes("DIÓXIDO")
  ) {
    agente = "CO2";
    limitePerdaPct = 10;
  } else if (tipoRaw.includes("AP") || tipoRaw.includes("AGUA") || tipoRaw.includes("ÁGUA")) {
    agente = "AGUA";
    limitePerdaPct = 5;
  } else if (
    tipoRaw.includes("PQS") ||
    tipoRaw.includes("PO") ||
    tipoRaw.includes("PÓ") ||
    tipoRaw.includes("ABC") ||
    tipoRaw.includes("BC")
  ) {
    agente = "PO_QUIMICO";
    limitePerdaPct = 5;
  }

  // --- 1. PESAGEM ---
  const pVazio = num("p_vazio_valvula");
  const pCheio = num("p_cheio_valvula");
  const pAtual = num("p_atual");
  const inputDif = document.getElementById("porcent_dif");

  let difPct = null;
  let reprovadoPesagem = false;

  if (pAtual !== null && pCheio !== null && pCheio > 0) {
    const cargaNominal = pVazio !== null && pCheio > pVazio ? pCheio - pVazio : pCheio;
    const massaPerdida = Math.max(0, pCheio - pAtual);
    difPct = cargaNominal > 0 ? (massaPerdida / cargaNominal) * 100 : 0;

    if (inputDif) inputDif.value = `${difPct.toFixed(2)}%`;
    if (difPct > limitePerdaPct) reprovadoPesagem = true;
  } else if (inputDif) {
    inputDif.value = "";
  }

  // --- 2. PERDA DE MASSA DO CILINDRO (Padrão CADEX: limite 6%) ---
  const LIMITE_PERDA_MASSA_PCT = 6;
  const tara = num("tara_cilindro");
  const pCilVazio = num("p_cil_vazio_kg");
  const inputPerdaMassa = document.getElementById("perda_massa_porcent");

  let perdaMassaPct = null;
  let reprovadoMassa = false;

  if (tara !== null && pCilVazio !== null && tara > 0) {
    perdaMassaPct = ((pCilVazio - tara) / tara) * 100;
    if (inputPerdaMassa) inputPerdaMassa.value = `${perdaMassaPct.toFixed(2)}%`;
    if (Math.abs(perdaMassaPct) > LIMITE_PERDA_MASSA_PCT) reprovadoMassa = true;
  } else if (inputPerdaMassa) {
    inputPerdaMassa.value = "";
  }

  // --- 3. CUBAGEM (VOLUME INT.: P. Cil. Vazio PVC, P. Cheio Água PCA, Volume e Cub. CO2 VC) ---
  const dvhCub = num("dvm_et");
  const dvpCub = num("dvp_ep");
  const inputVolumeCub = document.getElementById("vol_litros");
  const inputEeCub = document.getElementById("ee_resultado");

  let volumeCubCalc = null;
  let eeCubCalc = null;
  let reprovadoCubagem = false;

  if (dvhCub !== null && dvpCub !== null) {
    volumeCubCalc = Number((dvpCub - dvhCub).toFixed(2));
    eeCubCalc = Number((volumeCubCalc * 0.68).toFixed(2));
    if (inputVolumeCub) inputVolumeCub.value = volumeCubCalc.toFixed(2).replace(".", ",");
    if (inputEeCub) inputEeCub.value = eeCubCalc.toFixed(2).replace(".", ",");
    if (volumeCubCalc < 0 || eeCubCalc < 0) {
      reprovadoCubagem = true;
    }
  } else {
    if (inputVolumeCub) inputVolumeCub.value = "";
    if (inputEeCub) inputEeCub.value = "";
  }

  // --- 4. TESTE HIDROSTÁTICO / PRESSÃO (Expansão permanente máxima: 10%) ---
  const LIMITE_EXPANSAO_PERMANENTE_PCT = 10;
  const dvmEt = num("et_ensaio");
  const dvpEp = num("ep_ensaio");
  const inputEeCalc = document.getElementById("ee_calculado");
  const inputEpPct = document.getElementById("ep_porcent_final");

  let eeCalc = null;
  let epPctFinal = null;
  let reprovadoPressao = false;

  if (dvmEt !== null && dvpEp !== null) {
    eeCalc = Number((dvmEt - dvpEp).toFixed(2));
    if (inputEeCalc) inputEeCalc.value = eeCalc;

    if (dvmEt > 0) {
      epPctFinal = (dvpEp / dvmEt) * 100;
      if (inputEpPct) inputEpPct.value = `${epPctFinal.toFixed(2)}%`;
    }

    if (
      eeCalc < 0 ||
      dvpEp < 0 ||
      (epPctFinal !== null && epPctFinal > LIMITE_EXPANSAO_PERMANENTE_PCT)
    ) {
      reprovadoPressao = true;
    }
  } else {
    if (inputEeCalc) inputEeCalc.value = "";
    if (inputEpPct) inputEpPct.value = "";
  }

  // --- 5. CONSOLIDAÇÃO E VÍNCULO VISUAL ---
  const houveEnsaio =
    difPct !== null ||
    perdaMassaPct !== null ||
    volumeCubCalc !== null ||
    eeCalc !== null;
  const conforme =
    !reprovadoPesagem &&
    !reprovadoMassa &&
    !reprovadoCubagem &&
    !reprovadoPressao;

  const setCampoDestaque = (el, invalido) => {
    if (!el) return;
    el.classList.toggle("border-red-500", Boolean(invalido));
    el.classList.toggle("text-red-400", Boolean(invalido));
  };

  setCampoDestaque(inputDif, reprovadoPesagem);
  setCampoDestaque(inputPerdaMassa, reprovadoMassa);
  setCampoDestaque(inputVolumeCub, reprovadoCubagem);
  setCampoDestaque(inputEeCub, reprovadoCubagem);
  setCampoDestaque(inputEeCalc, reprovadoPressao);
  setCampoDestaque(inputEpPct, reprovadoPressao);

  const motivos = [];
  if (reprovadoPesagem) motivos.push(`Pesagem ${difPct.toFixed(2)}% > ${limitePerdaPct}% (${agente})`);
  if (reprovadoMassa) motivos.push(`Perda de massa MAIOR do que ${LIMITE_PERDA_MASSA_PCT}% (${perdaMassaPct.toFixed(2)}%) — extintor reprovado`);
  if (reprovadoCubagem) motivos.push("Cubagem MENOR do que 0, este extintor deve ser reprovado");
  if (reprovadoPressao) {
    motivos.push(
      epPctFinal !== null && epPctFinal > LIMITE_EXPANSAO_PERMANENTE_PCT
        ? `Expansão permanente MAIOR do que ${LIMITE_EXPANSAO_PERMANENTE_PCT}% (${epPctFinal.toFixed(2)}%) — extintor reprovado`
        : `Teste hidrostático fora do padrão (EE=${eeCalc}, EP=${dvpEp})`,
    );
  }

  const chaveAlertaAtual = motivos.join(" | ");
  if (notificarAlerta) {
    if (!conforme && chaveAlertaAtual && chaveAlertaAtual !== _ultimoAlertaEnsaio) {
      const alertasAtivos = [];
      if (reprovadoPesagem) {
        alertasAtivos.push(
          `Pesagem MAIOR do que ${limitePerdaPct}% (${difPct.toFixed(2)}% para ${agente}), este extintor deve ser reprovado.`,
        );
      }
      if (reprovadoMassa) {
        alertasAtivos.push(
          `Perda de massa MAIOR do que ${LIMITE_PERDA_MASSA_PCT}% (${perdaMassaPct.toFixed(2)}%), este extintor deve ser reprovado.`,
        );
      }
      if (reprovadoCubagem) {
        alertasAtivos.push(
          "Cubagem MENOR do que 0, este extintor deve ser reprovado",
        );
      }
      if (reprovadoPressao) {
        alertasAtivos.push(
          epPctFinal !== null && epPctFinal > LIMITE_EXPANSAO_PERMANENTE_PCT
            ? `Expansão permanente EP(%) MAIOR do que ${LIMITE_EXPANSAO_PERMANENTE_PCT}% (${epPctFinal.toFixed(2)}%), este extintor deve ser reprovado.`
            : "Teste Hidrostático inválido (EE ou EP menor que 0), este extintor deve ser reprovado.",
        );
      }
      if (alertasAtivos.length > 0) {
        exibirAlertaConformidade(alertasAtivos.join("<br>"));
      }
    }
    _ultimoAlertaEnsaio = conforme ? "" : chaveAlertaAtual;
  }

  const obsEl = document.getElementById("obs_ensaio");
  if (obsEl) {
    const linhasLimpas = obsEl.value
      .split("\n")
      .filter((linha) => !linha.startsWith("[NC Ensaio]:"));

    if (!conforme && motivos.length > 0) {
      linhasLimpas.push(`[NC Ensaio]: ${motivos.join(" | ")}`);
    }
    obsEl.value = linhasLimpas.join("\n").trim();
  }

  let novoStatus = document.getElementById("resultado_valor")?.value || "APROVADO";

  if (houveEnsaio) {
    novoStatus = conforme ? "APROVADO" : "REPROVADO";
    const statusInput = document.getElementById("resultado_valor");
    if (statusInput) statusInput.value = novoStatus;

    const botoesStatus = document.querySelectorAll('[onclick^="setStatus("]');
    botoesStatus.forEach((btn) => {
      const texto = btn.textContent.trim().toUpperCase();
      const corresponde =
        (novoStatus === "APROVADO" && texto === "APR") ||
        (novoStatus === "REPROVADO" && texto === "REP") ||
        (novoStatus === "NOVO" && texto === "NOVO");

      btn.classList.toggle("opacity-100", corresponde);
      btn.classList.toggle("border-2", corresponde);
      btn.classList.toggle("opacity-40", !corresponde);
    });
  }

  const payloadEnsaios = {
    resultado_valor: novoStatus,
    status: novoStatus,
    obs_ensaio: obsEl ? obsEl.value : null,
    p_vazio_valvula: pVazio,
    p_cheio_valvula: pCheio,
    p_atual: pAtual,
    porcent_dif: inputDif ? inputDif.value : null,
    tara_cilindro: tara,
    p_cil_vazio_kg: pCilVazio,
    perda_massa_porcent: inputPerdaMassa ? inputPerdaMassa.value : null,
    vol_litros: volumeCubCalc ?? num("vol_litros"),
    dvh_cubagem: dvhCub,
    dvp_cubagem: dvpCub,
    ee_cubagem: eeCubCalc,
    et_ensaio: dvmEt,
    ep_ensaio: dvpEp,
    ee_calculado: eeCalc,
    ep_porcent_final: inputEpPct ? inputEpPct.value : null,
  };

  if (persistir && registroId && window.sb) {
    const { error } = await window.sb
      .from(tabela)
      .update(payloadEnsaios)
      .eq("id", registroId);

    if (error) {
      console.error("Erro ao persistir avaliação de ensaios no Supabase:", error);
      return { conforme, novoStatus, motivos, payloadEnsaios, erro: error };
    }
  }

  return { conforme, novoStatus, motivos, payloadEnsaios };
};

[
  "p_vazio_valvula",
  "p_cheio_valvula",
  "p_atual",
  "tara_cilindro",
  "p_cil_vazio_kg",
  "dvm_et",
  "dvp_ep",
  "ee_resultado",
  "et_ensaio",
  "ep_ensaio",
  "tipo_carga",
].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("input", () => window.avaliarConformidadeEnsaios({ persistir: false, notificarAlerta: false }));
    el.addEventListener("change", () => window.avaliarConformidadeEnsaios({ persistir: false, notificarAlerta: true }));
  }
});



// fazer algo exclusivo para este cmapo 

const ColunasTabelaManager = {
  STORAGE_KEY: "yase_rastreio_colunas_visiveis_v2",
  colunas: [],
  visiveis: new Set(),

  init() {
    const tabela = document.getElementById("itensList")?.closest("table");
    const linhaCabecalho = tabela?.tHead?.rows[0];
    const ths = linhaCabecalho ? Array.from(linhaCabecalho.cells) : [];
    if (!ths.length) return;

    this.colunas = ths.map((th, idx) => {
      let nome = (th.innerText || "").replace(/\s+/g, " ").trim();
      if (!nome) nome = `Coluna ${idx + 1}`;
      const fixa = idx === 0 || idx === ths.length - 1;
      return { index: idx, nome, fixa };
    });

    const salvo = localStorage.getItem(this.STORAGE_KEY);
    if (salvo) {
      try {
        const arr = JSON.parse(salvo);
        this.visiveis = new Set(
          arr.filter(
            (i) => Number.isInteger(i) && i >= 0 && i < this.colunas.length,
          ),
        );
      } catch (_) {
        this.visiveis = new Set(this.colunas.map((c) => c.index));
      }
    } else {
      this.visiveis = new Set(this.colunas.map((c) => c.index));
    }

    // Garante que primeira e última coluna fiquem sempre visíveis
    this.visiveis.add(0);
    this.visiveis.add(this.colunas.length - 1);

    this.renderLista();
    this.aplicar();
  },

  salvar() {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(Array.from(this.visiveis)));
  },

  aplicar() {
    if (!this.colunas.length) {
      this.init();
      return;
    }

    const total = this.colunas.length;
    const tabela = document.getElementById("itensList")?.closest("table");
    const theadRow = tabela?.tHead?.rows[0];
    if (theadRow) {
      Array.from(theadRow.children).forEach((th, idx) => {
        const mostrar = idx === 0 || idx === total - 1 || this.visiveis.has(idx);
        th.style.display = mostrar ? "" : "none";
      });
    }

    const tbodyRows = document.querySelectorAll("#itensList tr");
    tbodyRows.forEach((tr) => {
      // Ignora linha de "Nenhum registro encontrado" com colspan
      if (tr.children.length === 1 && tr.children[0].colSpan > 1) return;

      Array.from(tr.children).forEach((td, idx) => {
        const mostrar = idx === 0 || idx === total - 1 || this.visiveis.has(idx);
        td.style.display = mostrar ? "" : "none";
      });
    });

    this.atualizarContador();
  },

  toggleColuna(index, checked) {
    if (index === 0 || index === this.colunas.length - 1) return;
    if (checked) {
      this.visiveis.add(index);
    } else {
      this.visiveis.delete(index);
    }
    this.salvar();
    this.aplicar();
  },

  marcarTodas(estado) {
    this.colunas.forEach((c) => {
      if (c.fixa || estado) {
        this.visiveis.add(c.index);
      } else {
        this.visiveis.delete(c.index);
      }
    });
    this.salvar();
    this.renderLista(document.getElementById("filtroColunasTabela")?.value || "");
    this.aplicar();
  },

  restaurarPadrao() {
    this.marcarTodas(true);
  },

  filtrar(termo) {
    this.renderLista(termo);
  },

  atualizarContador() {
    const el = document.getElementById("contadorColunasVisiveis");
    if (!el || !this.colunas.length) return;
    el.innerText = `${this.visiveis.size} de ${this.colunas.length} colunas visíveis`;
  },

  renderLista(filtro = "") {
    const container = document.getElementById("listaCheckboxesColunas");
    if (!container) return;

    const termo = String(filtro || "").trim().toLowerCase();
    const filtradas = this.colunas.filter((c) => !termo || c.nome.toLowerCase().includes(termo));

    container.innerHTML = filtradas
      .map((c) => {
        const checked = this.visiveis.has(c.index) ? "checked" : "";
        const disabled = c.fixa ? "disabled" : "";
        const extraBadge = c.fixa
          ? `<span class="ml-auto text-[9px] uppercase text-slate-500 font-bold">Fixa</span>`
          : "";

        return `
          <label class="flex items-center gap-2 p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/70 hover:border-slate-600 cursor-pointer text-xs text-slate-200 ${c.fixa ? "opacity-75 cursor-not-allowed" : ""}">
            <input
              type="checkbox"
              ${checked}
              ${disabled}
              onchange="ColunasTabelaManager.toggleColuna(${c.index}, this.checked)"
              class="rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500"
            />
            <span class="truncate font-semibold">${c.nome}</span>
            ${extraBadge}
          </label>
        `;
      })
      .join("");
  },

  toggle(event) {
    if (event) event.stopPropagation();
    const modal = document.getElementById("modalConfigColunas");
    if (!modal) return;
    const estaOculto = modal.classList.contains("hidden");
    if (estaOculto) {
      this.renderLista(document.getElementById("filtroColunasTabela")?.value || "");
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    } else {
      this.fechar();
    }
  },

  fechar() {
    const modal = document.getElementById("modalConfigColunas");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
};

window.ColunasTabelaManager = ColunasTabelaManager;

window.addEventListener("DOMContentLoaded", () => {
  ColunasTabelaManager.init();
});