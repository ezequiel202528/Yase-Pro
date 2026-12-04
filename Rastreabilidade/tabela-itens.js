// let selectedRowIndex = -1;

// async function carregarItens() {
//   try {
//     if (!window._supabase) {
//       let tentativas = 0;
//       while (!window._supabase && tentativas < 20) {
//         await new Promise((r) => setTimeout(r, 250));
//         tentativas++;
//       }
//     }
//     const _supabase = window._supabase;
//     const osAtiva = window.currentOS || sessionStorage.getItem("currentOS");
//     if (!osAtiva) return;

//     // Join explícito usando a coluna técnica fabricante_id para buscar o nome na tabela fabricantes
//     const query = _supabase
//       .from("itens_os")
//       .select("*, fabricantes:fabricante_id ( nome )")
//       .eq("os_number", osAtiva)
//       .order("created_at", { ascending: true });

//     // EXECUÇÃO DA QUERY
//     let { data, error } = await query;

//     // Se o Join falhar (por relacionamento ausente), tenta a busca simples e faz merge manual dos fabricantes
//     if (error) {
//       console.warn(
//         "⚠️ Falha na busca com relacionamento, usando busca simples:",
//         error.message,
//       );
//       const simples = await _supabase
//         .from("itens_os")
//         .select("*")
//         .eq("os_number", osAtiva)
//         .order("created_at", { ascending: true });

//       if (simples.error) throw simples.error;
//       data = simples.data;

//       const fabricanteIds = Array.from(
//         new Set(
//           data
//             .map((item) => item.fabricante_id)
//             .filter((id) => id !== null && id !== undefined && id !== ""),
//         ),
//       );

//       if (fabricanteIds.length > 0) {
//         const { data: fabricantes, error: fabricantesError } = await _supabase
//           .from("fabricantes")
//           .select("id, nome")
//           .in("id", fabricanteIds);

//         if (fabricantesError) {
//           console.warn(
//             "⚠️ Falha ao buscar nomes de fabricantes no fallback:",
//             fabricantesError.message,
//           );
//         } else {
//           const fabricantesMap = Object.fromEntries(
//             fabricantes.map((f) => [String(f.id), f.nome]),
//           );
//           data = data.map((item) => ({
//             ...item,
//             fabricantes: {
//               nome: fabricantesMap[String(item.fabricante_id)] || null,
//             },
//           }));
//         }
//       }
//     }

//     const contadorEl = document.getElementById("itemCounter");
//     if (contadorEl) contadorEl.innerText = data ? data.length : 0;

//     // Envia os dados para a função de desenho
//     renderItens(data || []);
//     configurarCliquesTabela();
//     destacarUltimaLinha();
//   } catch (err) {
//     console.error("Erro ao carregar tabela:", err);
//   }
// }

// function renderItens(itens) {
//   const list = document.getElementById("itensList");
//   if (!list) return;

//   if (!itens || itens.length === 0) {
//     list.innerHTML = `<tr><td colspan="40" class="p-10 text-center text-slate-500 italic">Nenhum registro encontrado.</td></tr>`;
//     return;
//   }

//   const formatarDataLocal = (dataStr) => {
//     if (!dataStr || dataStr === "" || dataStr === "-" || dataStr === "null")
//       return "-";
//     if (dataStr.length === 10) {
//       const [ano, mes, dia] = dataStr.split("-");
//       return `${dia}/${mes}/${ano}`;
//     }
//     const d = new Date(dataStr);
//     if (isNaN(d.getTime())) return dataStr;
//     return d.toLocaleString("pt-BR", {
//       day: "2-digit",
//       month: "2-digit",
//       year: "numeric",
//       hour: "2-digit",
//       minute: "2-digit",
//     });
//   };

//   const formatarPct = (val, fallback = "0%") => {
//     if (val === null || val === undefined || val === "") return fallback;
//     const str = String(val).trim();
//     return str.endsWith("%") ? str : `${str}%`;
//   };

//   const formatarValor = (val, fallback = "-") => {
//     if (val === null || val === undefined || val === "") return fallback;
//     return val;
//   };

//   list.innerHTML = itens
//     .map((item, index) => {
//       const s = (
//         item.status_servico ||
//         item.status ||
//         "APROVADO"
//       ).toUpperCase();
//       const corDaLinha =
//         s === "INUTILIZADO" ? "text-red-500 font-bold" : "text-slate-300";

//       let classesStatus =
//         "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
//       if (s === "REPROVADO" || s === "REP" || s === "INUTILIZADO") {
//         classesStatus = "bg-red-500/10 text-red-400 border-red-500/20";
//       } else if (s === "NOVO") {
//         classesStatus = "bg-amber-500/10 text-amber-400 border-amber-500/20";
//       }

//       // LÓGICA DO NOME DO FABRICANTE
//       let nomeExibicao = item.fabricante_id || "-";
//       if (item.fabricantes) {
//         const fabricanteData = Array.isArray(item.fabricantes)
//           ? item.fabricantes[0]
//           : item.fabricantes;
//         if (fabricanteData && fabricanteData.nome) {
//           nomeExibicao = String(fabricanteData.nome).toUpperCase();
//         }
//       }

//       // Cubagem (com fallback caso alguma linha antiga tenha dvm_et / dvp_ep / ee_resultado)
//       const dvhValor = formatarValor(item.dvh_cubagem ?? item.dvm_et);
//       const dvpValor = formatarValor(item.dvp_cubagem ?? item.dvp_ep);
//       const eeValor = formatarValor(item.ee_cubagem ?? item.ee_resultado);

//       // Teste Hidrostático (DVM=ET e DVP=EP)
//       const dvmEtValor = formatarValor(item.et_ensaio ?? item.dvm_et);
//       const dvpEpValor = formatarValor(item.ep_ensaio ?? item.dvp_ep);
//       const eeCalcValor = formatarValor(item.ee_calculado);

//       return `
//       <tr data-index="${index}" data-id="${item.id}" class="group text-[11px] border-b border-slate-800 hover:bg-slate-800/40 transition-colors whitespace-nowrap ${corDaLinha}">
//         <td class="p-3 sticky left-0 z-[40] bg-[#0f172a] border-r border-slate-700 font-bold group-hover:bg-[#1e293b] transition-colors">${index + 1}</td>
//         <td class="p-3 font-black text-amber-500 bg-amber-500/5">${item.prefixo_selo ? item.prefixo_selo + "-" : ""}${formatarValor(item.selo_inmetro)}</td>
//         <td class="p-3 font-bold text-slate-200">${item.nr_cilindro || "S/N"}</td>
//         <td class="p-3 font-bold text-slate-300 uppercase">${item.nbr || "-"}</td>
//         <td class="p-3 font-bold text-slate-300">${nomeExibicao}</td>
//         <td class="p-3">${formatarValor(item.ano_fab)}</td>
//         <td class="p-3">${formatarValor(item.ult_reteste)}</td>
//         <td class="px-4 py-3 text-xs font-bold text-orange-500">${formatarValor(item.prox_reteste)}</td>
//         <td class="p-3 text-amber-500 font-bold">${formatarValor(item.prox_recarga)}</td>
//         <td class="p-3 font-bold text-indigo-400">${item.tipo_carga || "-"} / ${item.capacidade || "-"}</td>
//         <td class="p-3">${item.usuario_lancamento || "-"}</td>
//         <td class="p-3 text-center">${formatarValor(item.nivel_manutencao, "2")}</td>
//         <td class="p-3"><span class="px-2 py-0.5 rounded border font-bold text-[9px] ${classesStatus}">${s}</span></td>
//         <td class="p-3 bg-orange-500/5 border-l border-slate-800">${formatarValor(item.p_vazio_valvula)}</td>
//         <td class="p-3 bg-orange-500/5">${formatarValor(item.p_cheio_valvula)}</td>
//         <td class="p-3 bg-orange-500/5 font-bold text-orange-300">${formatarValor(item.p_atual)}</td>
//         <td class="p-3 bg-orange-500/5">${formatarPct(item.porcent_dif)}</td>
//         <td class="p-3 bg-emerald-500/5 border-l border-slate-800">${formatarValor(item.tara_cilindro)}</td>
//         <td class="p-3 bg-emerald-500/5">${formatarValor(item.p_cil_vazio_kg)}</td>
//         <td class="p-3 bg-emerald-500/5 text-emerald-400">${formatarPct(item.perda_massa_porcent)}</td>
//         <td class="p-3 bg-blue-500/5 border-l border-slate-800">${formatarValor(item.vol_litros)}</td>
//         <td class="p-3 bg-blue-500/5">${dvhValor}</td>
//         <td class="p-3 bg-blue-500/5">${dvpValor}</td>
//         <td class="p-3 bg-blue-500/5">${eeValor}</td>
//         <td class="p-3 bg-red-500/5 border-l border-slate-800">${dvmEtValor}</td>
//         <td class="p-3 bg-red-500/5">${dvpEpValor}</td>
//         <td class="p-3 bg-red-500/5">${eeCalcValor}</td>
//         <td class="p-3 bg-red-500/5 font-bold text-red-400">${formatarPct(item.ep_porcent_final)}</td>
//         <td class="p-3 text-slate-400 text-[10px]">${formatarDataLocal(item.created_at)}</td>
//         <td class="p-3 text-[10px]">${formatarValor(item.cod_barras)}</td>
//         <td class="p-4">${formatarValor(item.lote_nitrogenio)}</td>
//         <td class="p-3">${formatarValor(item.ampola_vinculada)}</td>
//         <td class="p-3">${formatarValor(item.deposito_galpao)}</td>
//         <td class="p-3 font-bold text-indigo-400 bg-indigo-500/5 text-center border-x border-slate-800/20">${formatarValor(item.num_patrimonio)}</td>
//         <td class="p-3">${item.local_especifico || item.local_extintor || "-"}</td>
//         <td class="p-3 text-[9px] text-slate-500 italic">${item.updated_at ? formatarDataLocal(item.updated_at) : "Sem alterações"}</td>
//         <td class="p-3 text-[9px] font-bold text-amber-600/80">${item.usuario_alteracao || "-"}</td>
//         <td class="p-3 sticky right-0 z-20 bg-[#0f172a] border-l border-slate-700 text-right pr-4 shadow-[-5px_0_10px_rgba(0,0,0,0.3)] group-hover:bg-[#1e293b] transition-colors">
//             <div class="flex gap-2 justify-end">
//               <button onclick="prepararEdicao('${item.id}')" class="text-amber-500 hover:text-amber-400"><i class="fa-solid fa-pen-to-square"></i></button>
//               <button onclick="deletarItem('${item.id}')" class="text-red-400 hover:text-red-300"><i class="fa-solid fa-trash"></i></button>
//               <button onclick="abrirModalInutilizar('${item.id}')" class="text-gray-400 hover:text-gray-300">
//                 <i class="fa-solid fa-ban text-[10px]"></i>
//               </button>
//             </div>
//         </td>
//       </tr>`;
//     })
    
//     .join("");
// }

// function destacarLinha(index) {
//   const rows = document.querySelectorAll("#itensList tr");
//   if (rows.length === 0) return;

//   if (index < 0) index = 0;
//   if (index >= rows.length) index = rows.length - 1;

//   rows.forEach((row) => {
//     row.classList.remove(
//       "row-highlight-active",
//       "linha-recente",
//       "border-l-4",
//       "border-blue-500",
//     );
//     row
//       .querySelectorAll("td")
//       .forEach((td) =>
//         td.classList.remove("bg-blue-600/20", "border-y", "border-blue-500/50"),
//       );
//   });

//   const activeRow = rows[index];
//   activeRow.classList.add(
//     "row-highlight-active",
//     "border-l-4",
//     "border-blue-500",
//   );
//   activeRow
//     .querySelectorAll("td")
//     .forEach((td) =>
//       td.classList.add("bg-blue-600/20", "border-y", "border-blue-500/50"),
//     );

//   selectedRowIndex = index;
//   activeRow.scrollIntoView({ behavior: "smooth", block: "center" });
// }

// function configurarCliquesTabela() {
//   const tableBody = document.getElementById("itensList");
//   if (!tableBody) return;
//   tableBody.onclick = (e) => {
//     const row = e.target.closest("tr");
//     if (
//       row &&
//       row.dataset.index !== undefined &&
//       !e.target.closest("button") &&
//       !e.target.closest("i")
//     ) {
//       destacarLinha(parseInt(row.dataset.index));
//       window.idSelecionadoComponentes = row.dataset.id;
//     } else if (!row) {
//       window.idSelecionadoComponentes = null;
//     }
//   };
// }

// function destacarUltimaLinha() {
//   const rows = document.querySelectorAll("#itensList tr");
//   if (rows.length > 0) {
//     destacarLinha(rows.length - 1);
//   }
// }

// function focarUltimoRegistro() {
//   const tabelaBody = document.getElementById("itensList");
//   if (!tabelaBody) return;

//   const linhas = tabelaBody.querySelectorAll("tr");

//   if (linhas.length > 0) {
//     const ultimaLinha = linhas[linhas.length - 1];

//     ultimaLinha.scrollIntoView({ behavior: "smooth", block: "center" });

//     tabelaBody.querySelectorAll("td").forEach((td) => {
//       td.classList.remove("bg-blue-600/20", "border-y", "border-blue-500/50");
//     });

//     ultimaLinha.querySelectorAll("td").forEach((td) => {
//       td.classList.add("bg-blue-600/20", "border-y", "border-blue-500/50");
//     });

//     ultimaLinha.classList.add("border-l-4", "border-blue-500");
//   }
// }

// function fixData(v) {
//   if (!v || v === "-" || v === "null") return "-";
//   try {
//     const d = new Date(v);
//     return isNaN(d.getTime()) ? v : d.toLocaleDateString("pt-BR");
//   } catch (e) {
//     return v;
//   }
// }

// // Atalhos de teclado para navegação na tabela via setas para cima/baixo
// document.addEventListener("keydown", (e) => {
//   if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

//   if (e.key === "ArrowDown") {
//     e.preventDefault();
//     destacarLinha(selectedRowIndex + 1);
//   } else if (e.key === "ArrowUp") {
//     e.preventDefault();
//     destacarLinha(selectedRowIndex - 1);
//   }
// });

// window.fixData = fixData;
// window.carregarItens = carregarItens;
// window.focarUltimoRegistro = focarUltimoRegistro;
// window.renderItens = renderItens;
// window.renderizarLinhas = renderItens;
// window.destacarLinha = destacarLinha;
// window.configurarCliquesTabela = configurarCliquesTabela;
// window.destacarUltimaLinha = destacarUltimaLinha;


let selectedRowIndex = -1;

function obterEmpresaIdAtiva() {
  const empresaId =
    window.currentEmpresaId ||
    window.empresa_id ||
    localStorage.getItem("empresa_id") ||
    sessionStorage.getItem("empresa_id");

  if (!empresaId) return null;
  const limpo = String(empresaId).trim();
  return limpo !== "" && limpo !== "null" && limpo !== "undefined" ? limpo : null;
}

async function carregarItens() {
  try {
    if (!window._supabase) {
      let tentativas = 0;
      while (!window._supabase && tentativas < 20) {
        await new Promise((r) => setTimeout(r, 250));
        tentativas++;
      }
    }

    let tentativasOs = 0;
    while (
      !(window.currentOS || sessionStorage.getItem("currentOS")) &&
      tentativasOs < 20
    ) {
      await new Promise((r) => setTimeout(r, 150));
      tentativasOs++;
    }

    const _supabase = window._supabase;
    const osAtiva = window.currentOS || sessionStorage.getItem("currentOS");
    if (!_supabase || !osAtiva) return;

    window.currentOS = osAtiva;
    sessionStorage.setItem("currentOS", osAtiva);

    const empresaId =
      window.currentEmpresaId ||
      window.empresa_id ||
      localStorage.getItem("empresa_id") ||
      sessionStorage.getItem("empresa_id");

    let query = _supabase
      .from("itens_os")
      .select("*, fabricantes:fabricante_id ( nome )")
      .eq("os_number", osAtiva);

    if (empresaId && String(empresaId).trim() !== "" && String(empresaId).trim() !== "null" && String(empresaId).trim() !== "undefined") {
      query = query.eq("empresa_id", String(empresaId).trim());
    }

    query = query.order("created_at", { ascending: true });

    let { data, error } = await query;

    if (error) {
      console.warn(
        "⚠️ Falha na busca com relacionamento, usando busca simples:",
        error.message,
      );
      let simplesQuery = _supabase
        .from("itens_os")
        .select("*")
        .eq("os_number", osAtiva);

      if (empresaId && String(empresaId).trim() !== "" && String(empresaId).trim() !== "null" && String(empresaId).trim() !== "undefined") {
        simplesQuery = simplesQuery.eq("empresa_id", String(empresaId).trim());
      }

      const simples = await simplesQuery.order("created_at", { ascending: true });

      if (simples.error) throw simples.error;
      data = simples.data || [];

      const fabricanteIds = Array.from(
        new Set(
          data
            .map((item) => item?.fabricante_id)
            .filter((id) => id !== null && id !== undefined && String(id).trim() !== ""),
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
        } else if (Array.isArray(fabricantes)) {
          const fabricantesMap = Object.fromEntries(
            fabricantes.map((f) => [String(f.id), f.nome]),
          );
          data = data.map((item) => ({
            ...item,
            fabricantes: {
              nome: fabricantesMap[String(item?.fabricante_id)] || null,
            },
          }));
        }
      }
    }

    const listaItens = Array.isArray(data) ? data : [];

    const contadorEl = document.getElementById("itemCounter");
    if (contadorEl) contadorEl.innerText = listaItens.length;

    renderItens(listaItens);
    configurarCliquesTabela();
    destacarUltimaLinha();
  } catch (err) {
    console.error("Erro ao carregar tabela:", err);
  }
}

function renderItens(itens) {
  const list = document.getElementById("itensList");
  if (!list) return;

  if (!Array.isArray(itens) || itens.length === 0) {
    list.innerHTML = `<tr><td colspan="38" class="p-10 text-center text-slate-500 italic">Nenhum registro encontrado.</td></tr>`;
    return;
  }

  const formatarDataLocal = (dataStr) => {
    if (!dataStr || dataStr === "" || dataStr === "-" || dataStr === "null")
      return "-";
    const str = String(dataStr).trim();
    if (str.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const [ano, mes, dia] = str.split("-");
      return `${dia}/${mes}/${ano}`;
    }
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    return d.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const formatarPct = (val, fallback = "0%") => {
    if (val === null || val === undefined || String(val).trim() === "")
      return fallback;
    const str = String(val).trim();
    return str.endsWith("%") ? str : `${str}%`;
  };

  const formatarValor = (val, fallback = "-") => {
    if (val === null || val === undefined || String(val).trim() === "")
      return fallback;
    return val;
  };

  const obterNomeFabricante = (item) => {
    const fallbackId = formatarValor(item?.fabricante_id, "-");
    if (!item || !item.fabricantes) return fallbackId;

    const fabricanteData = Array.isArray(item.fabricantes)
      ? item.fabricantes[0]
      : item.fabricantes;

    if (fabricanteData && fabricanteData.nome) {
      return String(fabricanteData.nome).toUpperCase();
    }
    return fallbackId;
  };

  const linhasHtml = itens
    .map((item, index) => {
      try {
        const seguro = item && typeof item === "object" ? item : {};
        const s = String(
          seguro.status_servico || seguro.status || "APROVADO",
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

        const nomeExibicao = obterNomeFabricante(seguro);

        // Cubagem (com fallback seguro caso alguma coluna ou linha antiga não exista)
        const dvhValor = formatarValor(seguro.dvh_cubagem ?? seguro.dvm_et);
        const dvpValor = formatarValor(seguro.dvp_cubagem ?? seguro.dvp_ep);
        const eeValor = formatarValor(seguro.ee_cubagem ?? seguro.ee_resultado);

        // Teste Hidrostático (DVM=ET e DVP=EP com fallback seguro)
        const dvmEtValor = formatarValor(seguro.et_ensaio ?? seguro.dvm_et);
        const dvpEpValor = formatarValor(seguro.ep_ensaio ?? seguro.dvp_ep);
        const eeCalcValor = formatarValor(seguro.ee_calculado);

        const itemId = seguro.id ?? "";
        const prefixoSelo = seguro.prefixo_selo ? `${seguro.prefixo_selo}-` : "";
        const seloFormatado = `${prefixoSelo}${formatarValor(seguro.selo_inmetro)}`;
        const tipoCapFormatado = `${formatarValor(seguro.tipo_carga)} / ${formatarValor(seguro.capacidade)}`;
        const localFormatado = formatarValor(
          seguro.local_especifico ?? seguro.local_extintor,
        );

        return `
      <tr data-index="${index}" data-id="${itemId}" class="group text-[11px] border-b border-slate-800 hover:bg-slate-800/40 transition-colors whitespace-nowrap ${corDaLinha}">
        <td class="p-3 sticky left-0 z-[40] bg-[#0f172a] border-r border-slate-700 font-bold group-hover:bg-[#1e293b] transition-colors">${index + 1}</td>
        <td class="p-3 font-black text-amber-500 bg-amber-500/5">${seloFormatado}</td>
        <td class="p-3 font-bold text-slate-200">${formatarValor(seguro.nr_cilindro, "S/N")}</td>
        <td class="p-3 font-bold text-slate-300 uppercase">${formatarValor(seguro.nbr)}</td>
        <td class="p-3 font-bold text-slate-300">${nomeExibicao}</td>
        <td class="p-3">${formatarValor(seguro.ano_fab)}</td>
        <td class="p-3">${formatarValor(seguro.ult_reteste)}</td>
        <td class="px-4 py-3 text-xs font-bold text-orange-500">${formatarValor(seguro.prox_reteste)}</td>
        <td class="p-3 text-amber-500 font-bold">${formatarValor(seguro.prox_recarga)}</td>
        <td class="p-3 font-bold text-indigo-400">${tipoCapFormatado}</td>
        <td class="p-3">${formatarValor(seguro.usuario_lancamento)}</td>
        <td class="p-3 text-center">${formatarValor(seguro.nivel_manutencao, "2")}</td>
        <td class="p-3"><span class="px-2 py-0.5 rounded border font-bold text-[9px] ${classesStatus}">${s}</span></td>
        <td class="p-3 bg-orange-500/5 border-l border-slate-800">${formatarValor(seguro.p_vazio_valvula)}</td>
        <td class="p-3 bg-orange-500/5">${formatarValor(seguro.p_cheio_valvula)}</td>
        <td class="p-3 bg-orange-500/5 font-bold text-orange-300">${formatarValor(seguro.p_atual)}</td>
        <td class="p-3 bg-orange-500/5">${formatarPct(seguro.porcent_dif)}</td>
        <td class="p-3 bg-emerald-500/5 border-l border-slate-800">${formatarValor(seguro.tara_cilindro)}</td>
        <td class="p-3 bg-emerald-500/5">${formatarValor(seguro.p_cil_vazio_kg)}</td>
        <td class="p-3 bg-emerald-500/5 text-emerald-400">${formatarPct(seguro.perda_massa_porcent)}</td>
        <td class="p-3 bg-blue-500/5 border-l border-slate-800">${formatarValor(seguro.vol_litros)}</td>
        <td class="p-3 bg-blue-500/5">${dvhValor}</td>
        <td class="p-3 bg-blue-500/5">${dvpValor}</td>
        <td class="p-3 bg-blue-500/5">${eeValor}</td>
        <td class="p-3 bg-red-500/5 border-l border-slate-800">${dvmEtValor}</td>
        <td class="p-3 bg-red-500/5">${dvpEpValor}</td>
        <td class="p-3 bg-red-500/5">${eeCalcValor}</td>
        <td class="p-3 bg-red-500/5 font-bold text-red-400">${formatarPct(seguro.ep_porcent_final)}</td>
        <td class="p-3 text-slate-400 text-[10px]">${formatarDataLocal(seguro.created_at)}</td>
        <td class="p-3 text-[10px]">${formatarValor(seguro.cod_barras)}</td>
        <td class="p-4">${formatarValor(seguro.lote_nitrogenio)}</td>
        <td class="p-3">${formatarValor(seguro.ampola_vinculada)}</td>
        <td class="p-3">${formatarValor(seguro.deposito_galpao)}</td>
        <td class="p-3 font-bold text-indigo-400 bg-indigo-500/5 text-center border-x border-slate-800/20">${formatarValor(seguro.num_patrimonio)}</td>
        <td class="p-3">${localFormatado}</td>
        <td class="p-3 text-[9px] text-slate-500 italic">${seguro.updated_at ? formatarDataLocal(seguro.updated_at) : "Sem alterações"}</td>
        <td class="p-3 text-[9px] font-bold text-amber-600/80">${formatarValor(seguro.usuario_alteracao)}</td>
        <td class="p-3 sticky right-0 z-20 bg-[#0f172a] border-l border-slate-700 text-right pr-4 shadow-[-5px_0_10px_rgba(0,0,0,0.3)] group-hover:bg-[#1e293b] transition-colors">
            <div class="flex gap-2 justify-end">
              <button onclick="prepararEdicao('${itemId}')" class="text-amber-500 hover:text-amber-400"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deletarItem('${itemId}')" class="text-red-400 hover:text-red-300"><i class="fa-solid fa-trash"></i></button>
              <button onclick="abrirModalInutilizar('${itemId}')" class="text-gray-400 hover:text-gray-300">
                <i class="fa-solid fa-ban text-[10px]"></i>
              </button>
            </div>
        </td>
      </tr>`;
      } catch (rowErr) {
        console.warn("⚠️ Erro ao renderizar linha de item:", rowErr, item);
        return "";
      }
    })
    .filter(Boolean)
    .join("");

  list.innerHTML =
    linhasHtml ||
    `<tr><td colspan="38" class="p-10 text-center text-slate-500 italic">Nenhum registro encontrado.</td></tr>`;
}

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

function destacarUltimaLinha() {
  const rows = document.querySelectorAll("#itensList tr");
  if (rows.length > 0) {
    destacarLinha(rows.length - 1);
  }
}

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

function fixData(v) {
  if (!v || v === "-" || v === "null") return "-";
  try {
    const d = new Date(v);
    return isNaN(d.getTime()) ? v : d.toLocaleDateString("pt-BR");
  } catch (e) {
    return v;
  }
}

// Atalhos de teclado para navegação na tabela via setas para cima/baixo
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
window.renderizarLinhas = renderItens;
window.destacarLinha = destacarLinha;
window.configurarCliquesTabela = configurarCliquesTabela;
window.destacarUltimaLinha = destacarUltimaLinha;
