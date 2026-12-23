/**
 * Gerenciamento da renderização e interação da tabela de itens.
 */
let selectedRowIndex = -1;

async function carregarItens() {
  try {
    if (!window._supabase) {
      let tentativas = 0;
      while (!window._supabase && tentativas < 20) {
        await new Promise((r) => setTimeout(r, 250));
        tentativas++;
      }
    }
    const _supabase = window._supabase;
    const osAtiva = window.currentOS || sessionStorage.getItem("currentOS");
    if (!osAtiva) return;
    const empresaId = window.YaseSession?.getUnitEmpresaId
      ? window.YaseSession.getUnitEmpresaId()
      : sessionStorage.getItem("empresa_id");

    // Join explícito usando a coluna técnica fabricante_id para buscar o nome na tabela fabricantes
    let query = _supabase
      .from("itens_os")
      .select("*, fabricantes:fabricante_id ( nome )")
      .eq("os_number", osAtiva)
      .order("created_at", { ascending: true });
    if (empresaId) query = query.eq("empresa_id", empresaId);

    // EXECUÇÃO DA QUERY
    let { data, error } = await query;

    // Se o Join falhar (por relacionamento ausente), tenta a busca simples e faz merge manual dos fabricantes
    if (error) {
      console.warn(
        "⚠️ Falha na busca com relacionamento, usando busca simples:",
        error.message,
      );
      let simplesQuery = _supabase
        .from("itens_os")
        .select("*")
        .eq("os_number", osAtiva)
        .order("created_at", { ascending: true });
      if (empresaId) simplesQuery = simplesQuery.eq("empresa_id", empresaId);
      const simples = await simplesQuery;

      if (simples.error) throw simples.error;
      data = simples.data;

      const fabricanteIds = Array.from(
        new Set(
          data
            .map((item) => item.fabricante_id)
            .filter((id) => id !== null && id !== undefined && id !== ""),
        ),
      );

      if (fabricanteIds.length > 0) {
        const { data: fabricantes, error: fabricantesError } = await _supabase
          .from("fabricantes")
          .select("id, nome")
          .in("id", fabricanteIds);

        if (fabricantesError) {
          console.warn(
            "⚠️ Falha ao buscar nomes de fabricantes no fallback:",
            fabricantesError.message,
          );
        } else {
          const fabricantesMap = Object.fromEntries(
            fabricantes.map((f) => [String(f.id), f.nome]),
          );
          data = data.map((item) => ({
            ...item,
            fabricantes: {
              nome: fabricantesMap[String(item.fabricante_id)] || null,
            },
          }));
        }
      }
    }

    window.itensOSAthuaisCache = data || [];

    const contadorEl = document.getElementById("itemCounter");
    if (contadorEl) contadorEl.innerText = data ? data.length : 0;

    // Envia os dados para a função de desenho
    renderItens(data || []);
    configurarCliquesTabela();
    destacarUltimaLinha();
  } catch (err) {
    console.error("Erro ao carregar tabela:", err);
  }
}

/**
 * Formata datas no padrão brasileiro para exibição na tabela.
 */
function fixData(v) {
  if (!v || v === "-" || v === "null") return "-";
  try {
    const d = new Date(v);
    return isNaN(d.getTime()) ? v : d.toLocaleDateString("pt-BR");
  } catch (e) {
    return v;
  }
}

/**
 * Move o foco da visualização para o último item registrado na tabela.
 */
function focarUltimoRegistro() {
  const tabelaBody = document.getElementById("itensList");
  if (!tabelaBody) return;

  const linhas = tabelaBody.querySelectorAll("tr");

  if (linhas.length > 0) {
    const ultimaLinha = linhas[linhas.length - 1];

    ultimaLinha.scrollIntoView({ behavior: "smooth", block: "center" });

    tabelaBody.querySelectorAll("td").forEach((td) => {
      td.classList.remove("bg-blue-600/20", "border-y", "border-blue-500/50");
    });

    ultimaLinha.querySelectorAll("td").forEach((td) => {
      td.classList.add("bg-blue-600/20", "border-y", "border-blue-500/50");
    });

    ultimaLinha.classList.add("border-l-4", "border-blue-500");
  }
}

function renderItens(itens) {
  const list = document.getElementById("itensList");
  if (!list) return;

  if (!itens || itens.length === 0) {
    list.innerHTML = `<tr><td colspan="40" class="p-10 text-center text-slate-500 italic">Nenhum registro encontrado.</td></tr>`;
    return;
  }

  const formatarDataLocal = (dataStr) => {
    if (!dataStr || dataStr === "" || dataStr === "-" || dataStr === "null")
      return "-";
    if (dataStr.length === 10) {
      const [ano, mes, dia] = dataStr.split("-");
      const etiquetaImpressa =
        Boolean(item.etiqueta_impressa) ||
        Boolean(window.mapaStatusEtiquetasLocal?.[String(item.id)]?.impresso);
      const corBtnEtiqueta = etiquetaImpressa
        ? "text-emerald-400 hover:text-emerald-300"
        : "text-indigo-400 hover:text-indigo-300";
      const titleBtnEtiqueta = etiquetaImpressa
        ? "Etiqueta já impressa (clique para reimprimir avulso)"
        : "Etiqueta pendente (clique para imprimir avulso)";

      return `${dia}/${mes}/${ano}`;
    }
    const d = new Date(dataStr);
    if (isNaN(d.getTime())) return dataStr;
    return d.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  list.innerHTML = itens
    .map((item, index) => {
      const s = (
        item.status_servico ||
        item.status ||
        "APROVADO"
      ).toUpperCase();
      const corDaLinha =
        s === "INUTILIZADO" ? "text-red-500 font-bold" : "text-slate-300";

      let classesStatus =
        "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
      if (s === "REPROVADO" || s === "REP" || s === "INUTILIZADO") {
        classesStatus = "bg-red-500/10 text-red-400 border-red-500/20";
      } else if (s === "NOVO") {
        classesStatus = "bg-amber-500/10 text-amber-400 border-amber-500/20";
      }

      // LÓGICA DO NOME DO FABRICANTE
      let nomeExibicao = item.fabricante_id || "-";
      if (item.fabricantes) {
        const fabricanteData = Array.isArray(item.fabricantes)
          ? item.fabricantes[0]
          : item.fabricantes;
        if (fabricanteData && fabricanteData.nome) {
          nomeExibicao = String(fabricanteData.nome).toUpperCase();
        }
      }

      const dvh = item.dvh_cubagem ?? item.dvh ?? item.dvm_et;
      const dvp = item.dvp_cubagem ?? item.dvp ?? item.dvp_ep;
      const et = item.et_ensaio ?? item.dvm_et;
      const ep = item.ep_ensaio ?? item.dvp_ep;
      const calcularDiferenca = (a, b) => {
        if (a === null || a === undefined || a === "" || b === null || b === undefined || b === "") {
          return null;
        }
        const numeroA = Number(a);
        const numeroB = Number(b);
        return Number.isFinite(numeroA) && Number.isFinite(numeroB)
          ? Number((numeroA - numeroB).toFixed(2))
          : null;
      };
      const volumeCub =
        item.vol_litros ?? calcularDiferenca(dvp, dvh);
      const eeCubagem =
        item.ee_cubagem ??
        item.ee ??
        item.ee_resultado ??
        (volumeCub !== null && volumeCub !== undefined
          ? Number((Number(volumeCub) * 0.68).toFixed(2))
          : "-");
      const eeCalculado =
        item.ee_calculado ?? calcularDiferenca(et, ep) ?? "-";

      const etiquetaImpressa =
        Boolean(item.etiqueta_impressa) ||
        Boolean(window.mapaStatusEtiquetasLocal?.[String(item.id)]?.impresso);
      const corBtnEtiqueta = etiquetaImpressa
        ? "text-emerald-400 hover:text-emerald-300"
        : "text-indigo-400 hover:text-indigo-300";
      const titleBtnEtiqueta = etiquetaImpressa
        ? "Etiqueta já impressa (clique para reimprimir avulso)"
        : "Etiqueta pendente (clique para imprimir avulso)";

      const formatarPctColuna = (valor) => {
        if (valor === null || valor === undefined || valor === "") return "0%";
        const limpo = String(valor).replace(/%/g, "").trim();
        return limpo ? `${limpo}%` : "0%";
      };

      const difPctCalculada = (() => {
        if (item.porcent_dif !== null && item.porcent_dif !== undefined && item.porcent_dif !== "") {
          return formatarPctColuna(item.porcent_dif);
        }
        const pVaz = Number(item.p_vazio_valvula);
        const pChe = Number(item.p_cheio_valvula);
        const pAtu = Number(item.p_atual);
        if (
          item.p_cheio_valvula !== null &&
          item.p_cheio_valvula !== undefined &&
          item.p_atual !== null &&
          item.p_atual !== undefined &&
          Number.isFinite(pChe) &&
          Number.isFinite(pAtu) &&
          pChe > 0
        ) {
          const cargaNom = Number.isFinite(pVaz) && pChe > pVaz ? pChe - pVaz : pChe;
          const pct = cargaNom > 0 ? (Math.max(0, pChe - pAtu) / cargaNom) * 100 : 0;
          return `${pct.toFixed(2)}%`;
        }
        return "0%";
      })();

      const perdaMassaTabela = (() => {
        if (
          item.perda_massa_porcent !== null &&
          item.perda_massa_porcent !== undefined &&
          item.perda_massa_porcent !== ""
        ) {
          return formatarPctColuna(item.perda_massa_porcent);
        }
        const taraVal = Number(item.tara_cilindro);
        const pCilVal = Number(item.p_cil_vazio_kg);
        if (
          item.tara_cilindro !== null &&
          item.tara_cilindro !== undefined &&
          item.p_cil_vazio_kg !== null &&
          item.p_cil_vazio_kg !== undefined &&
          Number.isFinite(taraVal) &&
          Number.isFinite(pCilVal) &&
          taraVal > 0
        ) {
          return `${(((pCilVal - taraVal) / taraVal) * 100).toFixed(2)}%`;
        }
        return "0%";
      })();

      const epPctTabela = formatarPctColuna(item.ep_porcent_final);

      return `
      <tr data-index="${index}" data-id="${item.id}" class="group text-[11px] border-b border-slate-800 hover:bg-slate-800/40 transition-colors whitespace-nowrap ${corDaLinha}">
        <td class="p-3 sticky left-0 z-[40] bg-[#0f172a] border-r border-slate-700 font-bold group-hover:bg-[#1e293b] transition-colors">${index + 1}</td>
        <td class="p-3 font-black text-amber-500 bg-amber-500/5">${item.prefixo_selo ? item.prefixo_selo + "-" : ""}${item.selo_inmetro ?? "-"}</td>
        <td class="p-3 font-bold text-slate-200">${item.nr_cilindro || "S/N"}</td>
        <td class="p-3 font-bold text-slate-300 uppercase">${item.nbr || "-"}</td>
        <td class="p-3 font-bold text-slate-300">${nomeExibicao}</td>
        <td class="p-3">${item.ano_fab || "-"}</td>
        <td class="p-3">${item.ult_reteste || "-"}</td>
        <td class="px-4 py-3 text-xs font-bold text-orange-500">${item.prox_reteste || "-"}</td>
        <td class="p-3 text-amber-500 font-bold">${item.prox_recarga || "-"}</td>
        <td class="p-3 font-bold text-indigo-400">${item.tipo_carga || "-"} / ${item.capacidade || "-"}</td>
        <td class="p-3">${item.usuario_lancamento || "-"}</td>
        <td class="p-3 text-center">${item.nivel_manutencao || "2"}</td>
        <td class="p-3"><span class="px-2 py-0.5 rounded border font-bold text-[9px] ${classesStatus}">${s}</span></td>
        <td class="p-3 bg-orange-500/5 border-l border-slate-800">${item.p_vazio_valvula || "-"}</td>
        <td class="p-3 bg-orange-500/5">${item.p_cheio_valvula || "-"}</td>
        <td class="p-3 bg-orange-500/5 font-bold text-orange-300">${item.p_atual || "-"}</td>
        <td class="p-3 bg-orange-500/5">${difPctCalculada}</td>
        <td class="p-3 bg-emerald-500/5 border-l border-slate-800">${item.tara_cilindro || "-"}</td>
        <td class="p-3 bg-emerald-500/5">${item.p_cil_vazio_kg || "-"}</td>
        <td class="p-3 bg-emerald-500/5 text-emerald-400">${perdaMassaTabela}</td>
        <td class="p-3 bg-blue-500/5 border-l border-slate-800">${dvh ?? "-"}</td>
        <td class="p-3 bg-blue-500/5">${dvp ?? "-"}</td>
        <td class="p-3 bg-blue-500/5">${volumeCub ?? "-"}</td>
        <td class="p-3 bg-blue-500/5">${eeCubagem}</td>
        <td class="p-3 bg-red-500/5 border-l border-slate-800">${et ?? "-"}</td>
        <td class="p-3 bg-red-500/5">${ep ?? "-"}</td>
        <td class="p-3 bg-red-500/5">${eeCalculado}</td>
        <td class="p-3 bg-red-500/5 font-bold text-red-400">${epPctTabela}</td>
        <td class="p-3 text-slate-400 text-[10px]">${formatarDataLocal(item.created_at)}</td>
        <td class="p-3 text-[10px]">${item.cod_barras || "-"}</td>
        <td class="p-4">${item.lote_nitrogenio || "-"}</td>
        <td class="p-3">${item.ampola_vinculada || "-"}</td>
        <td class="p-3">${item.deposito_galpao || "-"}</td>
        <td class="p-3 font-bold text-indigo-400 bg-indigo-500/5 text-center border-x border-slate-800/20">${item.num_patrimonio || "-"}</td>
        <td class="p-3">${item.local_especifico || item.local_extintor || "-"}</td>
        <td class="p-3 text-[9px] text-slate-500 italic">${item.updated_at ? formatarDataLocal(item.updated_at) : "Sem alterações"}</td>
        <td class="p-3 text-[9px] font-bold text-amber-600/80">${item.usuario_alteracao || "-"}</td>
        <td class="p-3 sticky right-0 z-20 bg-[#0f172a] border-l border-slate-700 text-right pr-4 shadow-[-5px_0_10px_rgba(0,0,0,0.3)] group-hover:bg-[#1e293b] transition-colors">
            <div class="flex gap-2 justify-end items-center">
              <button onclick="imprimirEtiquetaAvulsaDaTabela('${item.id}')" class="${corBtnEtiqueta}" title="${titleBtnEtiqueta}"><i class="fa-solid fa-tag"></i></button>
              <button onclick="prepararEdicao('${item.id}')" class="text-amber-500 hover:text-amber-400" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deletarItem('${item.id}')" class="text-red-400 hover:text-red-300" title="Excluir"><i class="fa-solid fa-trash"></i></button>
              <button onclick="abrirModalInutilizar('${item.id}')" class="text-gray-400 hover:text-gray-300" title="Inutilizar">
                <i class="fa-solid fa-ban text-[10px]"></i>
              </button>
            </div>
        </td>
      </tr>`;
    })
    .join("");

  const gerenciadorColunas = window.ColunasTabelaManager;
  if (gerenciadorColunas && typeof gerenciadorColunas.aplicar === "function") {
    gerenciadorColunas.aplicar();
  }
}

/**
 * Destaca visualmente uma linha da tabela pelo seu índice.
 */
function destacarLinha(index) {
  const rows = document.querySelectorAll("#itensList tr");
  if (rows.length === 0) return;

  if (index < 0) index = 0;
  if (index >= rows.length) index = rows.length - 1;

  rows.forEach((row) => {
    row.classList.remove(
      "row-highlight-active",
      "linha-recente",
      "border-l-4",
      "border-blue-500",
    );
    row
      .querySelectorAll("td")
      .forEach((td) =>
        td.classList.remove("bg-blue-600/20", "border-y", "border-blue-500/50"),
      );
  });

  const activeRow = rows[index];
  activeRow.classList.add(
    "row-highlight-active",
    "border-l-4",
    "border-blue-500",
  );
  activeRow
    .querySelectorAll("td")
    .forEach((td) =>
      td.classList.add("bg-blue-600/20", "border-y", "border-blue-500/50"),
    );

  selectedRowIndex = index;
  activeRow.scrollIntoView({ behavior: "smooth", block: "center" });
}

/**
 * Configura o comportamento de clique nas linhas da tabela para ativação de destaque.
 */
function configurarCliquesTabela() {
  const tableBody = document.getElementById("itensList");
  if (!tableBody) return;
  tableBody.onclick = (e) => {
    const row = e.target.closest("tr");
    if (
      row &&
      row.dataset.index !== undefined &&
      !e.target.closest("button") &&
      !e.target.closest("i")
    ) {
      destacarLinha(parseInt(row.dataset.index));
      window.idSelecionadoComponentes = row.dataset.id;
    } else if (!row) {
      window.idSelecionadoComponentes = null;
    }
  };
}

/**
 * Destaca automaticamente a última linha da tabela.
 */
function destacarUltimaLinha() {
  const rows = document.querySelectorAll("#itensList tr");
  if (rows.length > 0) {
    destacarLinha(rows.length - 1);
  }
}

/**
 * Atalhos de teclado para navegação na tabela via setas para cima/baixo.
 */
document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

  if (e.key === "ArrowDown") {
    e.preventDefault();
    destacarLinha(selectedRowIndex + 1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    destacarLinha(selectedRowIndex - 1);
  }
});




window.fixData = fixData;
window.carregarItens = carregarItens;
window.focarUltimoRegistro = focarUltimoRegistro;
window.renderItens = renderItens;
window.renderizarLinhas = renderItens; // Compatibilidade com chamadas antigas
window.destacarLinha = destacarLinha;
window.configurarCliquesTabela = configurarCliquesTabela;
window.destacarUltimaLinha = destacarUltimaLinha;
