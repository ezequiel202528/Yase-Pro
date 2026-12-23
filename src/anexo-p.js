import {
  aplicarParametrosFormularioO,
  coletarParametrosFormularioO,
  construirHtmlAnexoO,
} from "./anexo-o.js";

const sb = window.YaseSession?.createSupabaseClient
  ? window.YaseSession.createSupabaseClient("unit")
  : window.supabase.createClient(
      "https://gzojpxgpgjapsegerscb.supabase.co",
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd6b2pweGdwZ2phcHNlZ2Vyc2NiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk4Nzc2MzUsImV4cCI6MjA4NTQ1MzYzNX0.vSaIuKyEuzNEGxFsawugLwtUpwWqYpCMP_a3JfWrY5s",
      {
        auth: {
          storage: window.sessionStorage,
          storageKey: "yase-unit-auth-v1",
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      },
    );

window._supabase = sb;

let empresaIdAtiva = null;
let dadosEmpresaCache = null;

function escaparHtml(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[caractere]));
}

function mostrarToast(mensagem, tipo = "sucesso") {
  const container = document.getElementById("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  const corFundo =
    tipo === "sucesso"
      ? "bg-emerald-950/95 border-emerald-500/40 text-emerald-200"
      : tipo === "aviso"
        ? "bg-amber-950/95 border-amber-500/40 text-amber-200"
        : "bg-rose-950/95 border-rose-500/40 text-rose-200";
  const icone =
    tipo === "sucesso"
      ? "fa-circle-check text-emerald-400"
      : tipo === "aviso"
        ? "fa-triangle-exclamation text-amber-400"
        : "fa-circle-exclamation text-rose-400";

  toast.className = `pointer-events-auto flex items-center gap-3 px-5 py-3.5 rounded-2xl border shadow-2xl backdrop-blur-md transition-all duration-300 translate-x-6 opacity-0 ${corFundo}`;
  toast.innerHTML = `<i class="fa-solid ${icone}"></i><span class="text-xs font-bold tracking-wide">${escaparHtml(mensagem)}</span>`;

  container.appendChild(toast);
  setTimeout(() => toast.classList.remove("translate-x-6", "opacity-0"), 10);
  setTimeout(() => {
    toast.classList.add("translate-x-6", "opacity-0");
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

function formatarDataBR(valor) {
  if (!valor) return "—";
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const [ano, mes, dia] = str.slice(0, 10).split("-");
    return `${dia}/${mes}/${ano}`;
  }
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return str;
  return dt.toLocaleDateString("pt-BR");
}

function formatarDataHoraBR(data = new Date()) {
  const d = data.toLocaleDateString("pt-BR");
  const h = data.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return `${d} ${h}`;
}

function normalizarDataDia(valor) {
  if (!valor) return "";
  const str = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return "";
  const ano = dt.getFullYear();
  const mes = String(dt.getMonth() + 1).padStart(2, "0");
  const dia = String(dt.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

function formatarCnpj(valor) {
  const digits = String(valor || "").replace(/\D/g, "");
  if (digits.length !== 14) return String(valor || "—");
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function formatarNumeroPT(valor, decimais = 1) {
  return Number(valor || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: decimais,
    maximumFractionDigits: decimais,
  });
}

function formatarDecimalSimples(valor, decimais = 2) {
  return Number(valor || 0).toFixed(decimais).replace(".", ",");
}

function extrairNumeroSelo(item) {
  const bruto = item?.selo_inmetro ?? item?.num_selo ?? item?.selo ?? "";
  const limpo = String(bruto).replace(/\D/g, "");
  if (!limpo) return null;
  const num = Number.parseInt(limpo, 10);
  return Number.isFinite(num) ? num : null;
}

function formatarSeloExibicao(item, incluirPrefixo = true) {
  const num = item?.selo_inmetro ?? item?.num_selo ?? item?.selo ?? "";
  if (num === "" || num === null || num === undefined) return "";
  if (incluirPrefixo && item?.prefixo_selo && String(item.prefixo_selo) !== "999") {
    return `${item.prefixo_selo}-${num}`;
  }
  return String(num);
}

function extrairCapacidadeNumerica(capacidadeStr) {
  const str = String(capacidadeStr || "").toUpperCase().replace(",", ".");
  const match = str.match(/(\d+(?:\.\d+)?)/);
  return match ? Number.parseFloat(match[1]) : 0;
}

function classificarTipoAnexoP(item) {
  const tipo = String(item?.tipo_carga || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

  if (!tipo) return null;
  if (tipo.includes("AMPOLA") && (tipo.includes("CO2") || tipo.includes("DIOXIDO"))) {
    return "AMPOLAS_CO2";
  }
  if (tipo.includes("CO2") || tipo.includes("DIOXIDO")) {
    return "CO2";
  }
  if (tipo.includes("ABC")) {
    return "PQS_ABC";
  }
  if (tipo.includes("BC") || tipo.includes("PQS") || tipo.includes("PO QUIMICO")) {
    return "PQS_BC";
  }
  if (tipo.includes("ESPUMA") || tipo === "EP" || tipo === "EM" || tipo.includes("LGE")) {
    return "ESPUMA";
  }
  if (tipo.includes("AGUA") || tipo === "AP") {
    return "AGUA";
  }
  if (tipo.includes("NITROGENIO") || tipo === "N2" || tipo.includes("EXPELENTE")) {
    return "NITROGENIO";
  }
  return null;
}

function deveExcluirDoAnexoP(item, osHeader) {
  const statusItem = String(item?.status_servico || item?.status || "APROVADO")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

  const tipoServico = String(
    item?.tipo_servico || osHeader?.tipo_servico || osHeader?.servico || "",
  )
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

  if (["REPROVADO", "REP", "NOVO", "INUTILIZADO"].includes(statusItem)) {
    return true;
  }
  if (
    statusItem.includes("PESAGEM") ||
    statusItem.includes("INSPECAO") ||
    tipoServico.includes("PESAGEM") ||
    tipoServico.includes("INSPECAO")
  ) {
    return true;
  }
  return false;
}

function ehItemInutilizado(item) {
  const statusItem = String(item?.status_servico || item?.status || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();
  return statusItem === "INUTILIZADO";
}

function coletarParametrosFormulario() {
  const filtroPor =
    document.querySelector('input[name="filtroPor"]:checked')?.value || "numero_selo";
  return {
    filtroPor,
    seloDe: document.getElementById("seloDe")?.value.trim() || "",
    seloAte: document.getElementById("seloAte")?.value.trim() || "",
    dataDe: document.getElementById("dataDe")?.value || "",
    dataAte: document.getElementById("dataAte")?.value || "",
    mostrarEstoqueBcAbc: Boolean(document.getElementById("chkEstoqueBcAbc")?.checked),
    mostrarNumeroLote: Boolean(document.getElementById("chkNumeroLote")?.checked),
    somaNotasPeriodo: Boolean(document.getElementById("chkSomaNotas")?.checked),
    mostrarQtdSelosEstoque: Boolean(document.getElementById("chkQtdSelosEstoque")?.checked),
    registroInmetro: document.getElementById("paramRegistroInmetro")?.value.trim() || "",
  };
}

function aplicarParametrosFormulario(params) {
  if (!params) return;
  const radio = document.querySelector(`input[name="filtroPor"][value="${params.filtroPor}"]`);
  if (radio) radio.checked = true;

  if (params.seloDe !== undefined) document.getElementById("seloDe").value = params.seloDe;
  if (params.seloAte !== undefined) document.getElementById("seloAte").value = params.seloAte;
  if (params.dataDe) document.getElementById("dataDe").value = params.dataDe;
  if (params.dataAte) document.getElementById("dataAte").value = params.dataAte;

  document.getElementById("chkEstoqueBcAbc").checked = Boolean(params.mostrarEstoqueBcAbc);
  document.getElementById("chkNumeroLote").checked = Boolean(params.mostrarNumeroLote);
  document.getElementById("chkSomaNotas").checked = Boolean(params.somaNotasPeriodo);
  document.getElementById("chkQtdSelosEstoque").checked = Boolean(params.mostrarQtdSelosEstoque);
  if (params.registroInmetro !== undefined) {
    const regEl = document.getElementById("paramRegistroInmetro");
    if (regEl) regEl.value = params.registroInmetro;
  }
}

function salvarParametrosGravados(silent = false) {
  if (!empresaIdAtiva) return;
  const params = coletarParametrosFormulario();
  localStorage.setItem(`yase_anexo_p_params_${empresaIdAtiva}`, JSON.stringify(params));
  if (!silent) {
    mostrarToast("Parâmetros gravados para esta empresa.");
  }
}

function buscarParametrosGravados() {
  if (!empresaIdAtiva) return;
  const raw = localStorage.getItem(`yase_anexo_p_params_${empresaIdAtiva}`);
  if (!raw) {
    mostrarToast("Nenhum parâmetro gravado encontrado para este CNPJ.", "aviso");
    return;
  }
  try {
    const params = JSON.parse(raw);
    aplicarParametrosFormulario(params);
    mostrarToast("Parâmetros gravados carregados com sucesso!");
  } catch {
    mostrarToast("Não foi possível ler os parâmetros gravados.", "erro");
  }
}

async function buscarTodosItensEmpresa(empresaId) {
  const tamanhoPagina = 1000;
  const todos = [];
  let offset = 0;

  while (true) {
    const { data, error } = await sb
      .from("itens_os")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: true })
      .range(offset, offset + tamanhoPagina - 1);

    if (error) throw error;
    const lote = data || [];
    todos.push(...lote);
    if (lote.length < tamanhoPagina) break;
    offset += tamanhoPagina;
  }
  return todos;
}

function obterDataReferenciaItem(item, osHeader, filtroPor) {
  if (filtroPor === "data_encerramento") {
    return normalizarDataDia(
      osHeader?.data_encerramento || osHeader?.updated_at || item?.updated_at || item?.created_at,
    );
  }
  return normalizarDataDia(item?.data_selagem || item?.created_at);
}

function agruparCategoria(itens, tipoTabela) {
  const grupos = new Map();

  itens.forEach((item) => {
    const capNum = extrairCapacidadeNumerica(item.capacidade);
    const unidade = tipoTabela === "AGUA" || tipoTabela === "ESPUMA" ? "L" : "kg";
    const capFormatada =
      capNum > 0
        ? `${capNum < 10 ? "0" + capNum : String(capNum)} ${tipoTabela === "CO2" && capNum >= 20 ? "KG" : unidade}`
        : String(item.capacidade || "0").trim() || "0";

    const capTextUpper = String(item.capacidade || "").toUpperCase();
    const tipoTextUpper = String(item.tipo_carga || "").toUpperCase();
    const isSobreRodas =
      capNum >= 20 ||
      capTextUpper.includes("RODAS") ||
      capTextUpper.includes("CARRETA") ||
      tipoTextUpper.includes("RODAS") ||
      tipoTextUpper.includes("CARRETA");

    const modalidade =
      tipoTabela === "AMPOLAS_CO2"
        ? "portátil / sobre rodas"
        : isSobreRodas
          ? "Sobre Rodas"
          : "Portátil";

    const dirIndRaw = String(item.direto_indireto || item.pressurizacao || "").toUpperCase();
    const isInd = dirIndRaw.includes("IND");
    const isNivel3 = Number(item.nivel_manutencao) === 3;

    const chave = `${capNum}|${modalidade}`;
    if (!grupos.has(chave)) {
      grupos.set(chave, {
        capNum,
        capLabel: capFormatada,
        modalidade,
        dir: !isInd,
        ind: isInd,
        nivel2: 0,
        nivel3: 0,
        quant: 0,
        quantKg: 0,
      });
    }

    const row = grupos.get(chave);
    if (isInd) row.ind = true;
    else row.dir = true;

    if (isNivel3) row.nivel3 += 1;
    else row.nivel2 += 1;

    row.quant += 1;
    row.quantKg += capNum;
  });

  return Array.from(grupos.values()).sort((a, b) => a.capNum - b.capNum);
}

function renderLinhasGrupo(linhas, opcoes = {}) {
  const {
    incluirColunaKg = true,
    labelTotal = "Total",
    decimaisKg = 1,
    unidadeVazia = "kg",
    decimaisQuantTotal = 0,
    modoNitrogenio = false,
  } = opcoes;

  if (modoNitrogenio) {
    const lista =
      linhas.length > 0
        ? linhas
        : [
            { capLabel: "0", nivel2: 0, nivel3: 0, quant: 0 },
            { capLabel: "0", nivel2: 0, nivel3: 0, quant: 0 },
          ];
    const totN2 = lista.reduce((acc, r) => acc + r.nivel2, 0);
    const totN3 = lista.reduce((acc, r) => acc + r.nivel3, 0);
    const totQ = lista.reduce((acc, r) => acc + r.quant, 0);

    return `
      ${lista
        .map(
          (r) => `
          <tr>
            <td class="c-center">${escaparHtml(r.capLabel === "0" ? "0" : r.capLabel)}</td>
            <td></td>
            <td></td>
            <td></td>
            <td class="c-right">${formatarNumeroPT(r.nivel2, 3)}</td>
            <td class="c-right">${formatarNumeroPT(r.nivel3, 3)}</td>
            <td class="c-right">${formatarNumeroPT(r.quant, 3)}</td>
          </tr>
        `,
        )
        .join("")}
      <tr class="total-row">
        <td colspan="4" class="c-center"><strong>${escaparHtml(labelTotal)}</strong></td>
        <td class="c-right">${formatarNumeroPT(totN2, 3)}</td>
        <td class="c-right">${formatarNumeroPT(totN3, 3)}</td>
        <td class="c-right">${formatarNumeroPT(totQ, 3)}</td>
      </tr>
    `;
  }

  const linhasEfetivas =
    linhas.length > 0
      ? linhas
      : [
          {
            capNum: 0,
            capLabel: "0",
            modalidade: opcoes.modalidadeVazia || (unidadeVazia === "L" ? "Portátil" : "portátil / sobre rodas"),
            dir: false,
            ind: false,
            nivel2: 0,
            nivel3: 0,
            quant: 0,
            quantKg: 0,
          },
        ];

  const totN2 = linhasEfetivas.reduce((acc, r) => acc + r.nivel2, 0);
  const totN3 = linhasEfetivas.reduce((acc, r) => acc + r.nivel3, 0);
  const totQ = linhasEfetivas.reduce((acc, r) => acc + r.quant, 0);
  const totKg = linhasEfetivas.reduce((acc, r) => acc + r.quantKg, 0);

  const htmlLinhas = linhasEfetivas
    .map(
      (r) => `
      <tr>
        <td class="c-center">${escaparHtml(r.capLabel)}</td>
        <td class="c-center">${escaparHtml(r.modalidade)}</td>
        <td class="c-center">${r.dir && r.quant > 0 ? "X" : ""}</td>
        <td class="c-center">${r.ind && r.quant > 0 ? "X" : ""}</td>
        <td class="c-right">${r.quant > 0 || linhas.length === 0 ? (r.nivel2 || "") : ""}</td>
        <td class="c-right">${r.nivel3 > 0 ? r.nivel3 : ""}</td>
        <td class="c-right">${r.quant}</td>
        ${
          incluirColunaKg
            ? `<td class="c-right">${decimaisKg > 0 && r.quantKg > 0 ? formatarNumeroPT(r.quantKg, decimaisKg) : r.quantKg}</td>`
            : ""
        }
      </tr>
    `,
    )
    .join("");

  const htmlTotal =
    linhas.length === 0 && opcoes.totalEmBrancoQuandoVazio
      ? `
      <tr class="total-row">
        <td colspan="2" class="c-center"><strong>${escaparHtml(labelTotal)}</strong></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        ${incluirColunaKg ? `<td class="c-right">0</td>` : ""}
      </tr>
    `
      : `
      <tr class="total-row">
        <td colspan="2" class="c-center"><strong>${escaparHtml(labelTotal)}</strong></td>
        <td></td>
        <td></td>
        <td class="c-right">${totN2 || ""}</td>
        <td class="c-right">${totN3 || ""}</td>
        <td class="c-right">${decimaisQuantTotal > 0 ? formatarNumeroPT(totQ, decimaisQuantTotal) : totQ}</td>
        ${
          incluirColunaKg
            ? `<td class="c-right">${decimaisKg > 0 && totKg > 0 ? formatarNumeroPT(totKg, decimaisKg) : totKg}</td>`
            : ""
        }
      </tr>
    `;

  return {
    html: htmlLinhas + htmlTotal,
    totN2,
    totN3,
    totQ,
    totKg,
  };
}

function montarCabecalhoDocumentoHTML(
  empresa,
  {
    anexoTitulo = "ANEXO P",
    anexoSubtitulo = "REGULAMENTO DE<br>AVALIAÇÃO DA<br>CONFORMIDADE",
    tituloPrincipal = "RELATÓRIO MENSAL DE SERVIÇOS<br>REALIZADOS RESUMO",
  } = {},
) {
  const logoHtml = empresa?.logo
    ? `<img src="${escaparHtml(empresa.logo)}" alt="Logo da Empresa" class="header-logo" />`
    : `<div class="header-logo-fallback">${escaparHtml(empresa?.nome_fantasia || "EMPRESA")}</div>`;

  return `
    <table class="doc-header-table">
      <tr>
        <td class="hdr-logo-cell">${logoHtml}</td>
        <td class="hdr-anexo-cell">
          <div class="hdr-anexo-title">${anexoTitulo}</div>
          <div class="hdr-anexo-sub">${anexoSubtitulo}</div>
        </td>
        <td class="hdr-main-cell">
          <div class="hdr-main-title">${tituloPrincipal}</div>
        </td>
      </tr>
    </table>
  `;
}

function montarTabelaNfAgenteHTML() {
  return `
    <table class="nf-agente-table">
      <tr>
        <th>NF Agente Extint.</th>
        <th>Data Aquisição</th>
      </tr>
      <tr>
        <td>XXXX</td>
        <td>DD/MM/AAAA</td>
      </tr>
      <tr>
        <td>XXXX</td>
        <td>DD/MM/AAAA</td>
      </tr>
    </table>
  `;
}

function construirHtmlAnexoP({
  empresa,
  params,
  itensValidados,
  itensInutilizados,
  osLista,
  remessas,
  menorSeloPeriodo,
  maiorSeloPeriodo,
}) {
  const pqsBc = agruparCategoria(
    itensValidados.filter((i) => classificarTipoAnexoP(i) === "PQS_BC"),
    "PQS_BC",
  );
  const pqsAbc = agruparCategoria(
    itensValidados.filter((i) => classificarTipoAnexoP(i) === "PQS_ABC"),
    "PQS_ABC",
  );
  const co2 = agruparCategoria(
    itensValidados.filter((i) => classificarTipoAnexoP(i) === "CO2"),
    "CO2",
  );
  const ampolasCo2 = agruparCategoria(
    itensValidados.filter((i) => classificarTipoAnexoP(i) === "AMPOLAS_CO2"),
    "AMPOLAS_CO2",
  );
  const agua = agruparCategoria(
    itensValidados.filter((i) => classificarTipoAnexoP(i) === "AGUA"),
    "AGUA",
  );
  const espuma = agruparCategoria(
    itensValidados.filter((i) => classificarTipoAnexoP(i) === "ESPUMA"),
    "ESPUMA",
  );
  const nitrogenio = agruparCategoria(
    itensValidados.filter((i) => classificarTipoAnexoP(i) === "NITROGENIO"),
    "NITROGENIO",
  );

  const resBc = renderLinhasGrupo(pqsBc, {
    incluirColunaKg: true,
    labelTotal: "Total Pó Químico BC",
    decimaisKg: 1,
  });
  const resAbc = renderLinhasGrupo(pqsAbc, {
    incluirColunaKg: true,
    labelTotal: "Total Pó Químico ABC",
    decimaisKg: 1,
  });
  const resCo2 = renderLinhasGrupo(co2, {
    incluirColunaKg: true,
    labelTotal: "Total DIÓXIDO DE CARBONO (CO2)",
    decimaisKg: 0,
  });
  const resAmpolas = renderLinhasGrupo(ampolasCo2, {
    incluirColunaKg: true,
    labelTotal: "Total AMPOLAS CO2",
    decimaisKg: 0,
    totalEmBrancoQuandoVazio: true,
  });
  const resAgua = renderLinhasGrupo(agua, {
    incluirColunaKg: false,
    labelTotal: "Total ÁGUA",
    unidadeVazia: "L",
  });
  const resEspuma = renderLinhasGrupo(espuma, {
    incluirColunaKg: false,
    labelTotal: "Total ESPUMA MECÂNICA",
    unidadeVazia: "L",
    decimaisQuantTotal: 2,
  });
  const htmlNitro = renderLinhasGrupo(nitrogenio, {
    labelTotal: "Total Nitrogenio",
    modoNitrogenio: true,
  });

  const totalGeralExtintores =
    resBc.totQ + resAbc.totQ + resCo2.totQ + resAgua.totQ + resEspuma.totQ;

  const remessaAtiva =
    remessas.find((r) => String(r.status_lote || "").toUpperCase() === "ABERTO") ||
    remessas[0] ||
    null;

  const dataLote = remessaAtiva?.data_rec ? formatarDataBR(remessaAtiva.data_rec) : "—";
  const loteInicial = remessaAtiva?.selo_inicio ?? "—";
  const loteFinal = remessaAtiva?.selo_fim ?? "—";

  const selosInutilizadosStr = itensInutilizados
    .map((i) => formatarSeloExibicao(i, false))
    .filter(Boolean)
    .join(", ");

  const razaoSocial =
    empresa?.razao_social || empresa?.nome_fantasia || "EMPRESA NÃO IDENTIFICADA";
  const registro =
    params.registroInmetro || empresa?.registro_inmetro || empresa?.registro || "—";

  const osTexto = osLista.length > 0 ? osLista.join(", ") : "—";

  const extrasHtml = [];
  if (params.mostrarNumeroLote && remessaAtiva) {
    extrasHtml.push(
      `<span><strong>Lote/Solicitação:</strong> ${escaparHtml(remessaAtiva.documento || remessaAtiva.prefixo || "—")}</span>`,
    );
  }
  if (params.somaNotasPeriodo && remessas.length > 0) {
    const somaNotas = remessas
      .filter((r) => {
        const d = normalizarDataDia(r.data_rec);
        return (!params.dataDe || d >= params.dataDe) && (!params.dataAte || d <= params.dataAte);
      })
      .reduce((acc, r) => acc + (Number(r.qtd_selos) || 0), 0);
    extrasHtml.push(`<span><strong>Selos Comprados no Período:</strong> ${somaNotas}</span>`);
  }
  if (params.mostrarQtdSelosEstoque && remessas.length > 0) {
    const totalRecebido = remessas.reduce((acc, r) => acc + (Number(r.qtd_selos) || 0), 0);
    extrasHtml.push(
      `<span><strong>Qtd. Total Recebida (Remessas):</strong> ${totalRecebido}</span>`,
    );
  }
  if (params.mostrarEstoqueBcAbc) {
    extrasHtml.push(
      `<span><strong>Consumo BC:</strong> ${formatarDecimalSimples(resBc.totKg, 2)} kg | <strong>Consumo ABC:</strong> ${formatarDecimalSimples(resAbc.totKg, 2)} kg</span>`,
    );
  }

  const cabecalho = montarCabecalhoDocumentoHTML(empresa);

  return `<!DOCTYPE html>
<html lang="pt-br">
<head>
  <meta charset="UTF-8" />
  <title>Anexo P - ${escaparHtml(razaoSocial)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 7mm 8mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 9.5px;
      color: #000000;
      background: #e2e8f0;
    }
    .print-toolbar {
      position: fixed;
      top: 14px;
      right: 18px;
      z-index: 9999;
      display: flex;
      gap: 10px;
      background: rgba(15, 23, 42, 0.94);
      padding: 10px 14px;
      border-radius: 12px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.35);
      border: 1px solid rgba(251, 191, 36, 0.4);
    }
    .print-btn {
      border: none;
      border-radius: 8px;
      padding: 8px 14px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      cursor: pointer;
      letter-spacing: 0.04em;
    }
    .print-btn-primary {
      background: #fbbf24;
      color: #020617;
    }
    .print-btn-secondary {
      background: #1e293b;
      color: #f8fafc;
    }
    .sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 14px auto;
      background: #ffffff;
      padding: 7mm 8mm;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
    }
    .page-break {
      page-break-before: always;
      break-before: page;
    }
    .doc-header-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 6px;
    }
    .doc-header-table td {
      border: 1px solid #000;
      vertical-align: middle;
      padding: 4px 6px;
    }
    .hdr-logo-cell {
      width: 23%;
      height: 52px;
      text-align: center;
    }
    .header-logo {
      max-width: 100%;
      max-height: 44px;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }
    .header-logo-fallback {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
    }
    .hdr-anexo-cell {
      width: 19%;
      text-align: center;
      line-height: 1.2;
    }
    .hdr-anexo-title {
      font-size: 12px;
      font-weight: 400;
      margin-bottom: 3px;
    }
    .hdr-anexo-sub {
      font-size: 9px;
      font-weight: 400;
    }
    .hdr-main-cell {
      width: 58%;
      text-align: center;
    }
    .hdr-main-title {
      font-size: 13px;
      font-weight: 400;
      line-height: 1.25;
    }
    .meta-grid {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 5px;
      font-size: 9.5px;
    }
    .meta-grid td {
      padding: 1.5px 2px;
      vertical-align: top;
    }
    .section-inmetro-title {
      font-size: 11px;
      font-weight: 700;
      margin: 4px 0 3px;
    }
    .inmetro-grid {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 4px;
      font-size: 9.5px;
    }
    .inmetro-grid td {
      padding: 1.5px 2px;
    }
    .extras-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 9px;
      margin: 3px 0 5px;
      padding: 3px 6px;
      border: 1px dashed #666;
    }
    .os-intro {
      margin: 5px 0 3px;
      font-size: 9.5px;
      line-height: 1.25;
    }
    .os-number-line {
      margin: 2px 0 4px 48px;
      font-size: 9.5px;
    }
    .maint-title {
      text-align: center;
      font-size: 11px;
      font-weight: 700;
      margin: 2px 0 3px;
    }
    .carga-intro {
      font-size: 9.5px;
      margin-bottom: 5px;
    }
    .group-title {
      font-size: 10px;
      font-weight: 700;
      text-decoration: underline;
      margin: 7px 0 1px;
    }
    .group-sub {
      font-size: 9px;
      margin: 0 0 2px;
    }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 9.5px;
    }
    .data-table th,
    .data-table td {
      border: 1px solid #000;
      padding: 2px 4px;
      height: 15px;
    }
    .data-table th {
      font-weight: 400;
      text-align: center;
      font-size: 9px;
    }
    .c-center {
      text-align: center;
    }
    .c-right {
      text-align: right;
    }
    .total-row td {
      font-weight: 700;
    }
    .group-footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin: 3px 0 6px;
      font-size: 9.5px;
    }
    .group-footer-left {
      line-height: 1.45;
    }
    .nf-agente-table {
      border-collapse: collapse;
      font-size: 9px;
      min-width: 210px;
      margin-top: 2px;
    }
    .nf-agente-table th,
    .nf-agente-table td {
      border: 1px solid #000;
      padding: 2px 8px;
      text-align: center;
      font-weight: 400;
    }
    .nf-wrap-right {
      display: flex;
      justify-content: flex-end;
      margin: 4px 0 6px;
    }
    .total-geral-line {
      margin-top: 10px;
      font-size: 10px;
    }
    @media print {
      body {
        background: #ffffff;
      }
      .print-toolbar {
        display: none !important;
      }
      .sheet {
        width: 100%;
        min-height: auto;
        margin: 0;
        padding: 0;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <button type="button" class="print-btn print-btn-secondary" onclick="window.close()">Fechar</button>
    <button type="button" class="print-btn print-btn-primary" onclick="window.print()">Salvar / Imprimir PDF</button>
  </div>

  <!-- PÁGINA 1 -->
  <section class="sheet">
    ${cabecalho}

    <table class="meta-grid">
      <tr>
        <td style="width: 68%;"><strong>Razão Social:</strong> ${escaparHtml(razaoSocial)}</td>
        <td style="width: 32%;"><strong>Data:</strong> ${escaparHtml(formatarDataHoraBR())}</td>
      </tr>
      <tr>
        <td><strong>CNPJ:</strong> &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ${escaparHtml(formatarCnpj(empresa?.cnpj))} &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; <strong>Registro:</strong> ${escaparHtml(registro)}</td>
        <td></td>
      </tr>
      <tr>
        <td><strong>Período:</strong> &nbsp;&nbsp;&nbsp;&nbsp; ${escaparHtml(formatarDataBR(params.dataDe))} &nbsp;&nbsp;&nbsp; <strong>A</strong> &nbsp; ${escaparHtml(formatarDataBR(params.dataAte))}</td>
        <td></td>
      </tr>
    </table>

    <div class="section-inmetro-title">Selo de Identificação da Conformidade - Inmetro</div>
    <table class="inmetro-grid">
      <tr>
        <td style="width: 38%;"><strong>Data do recebimento do lote:</strong> ${escaparHtml(dataLote)}</td>
        <td style="width: 24%;"><strong>Nº Inicial / Final:</strong> ${escaparHtml(loteInicial)}</td>
        <td style="width: 38%;">${escaparHtml(loteFinal)}</td>
      </tr>
      <tr>
        <td><strong>Quant. utilizada no Período:</strong> ${itensValidados.length}</td>
        <td><strong>Nº Inicial / Final:</strong> ${menorSeloPeriodo !== null ? menorSeloPeriodo : "—"}</td>
        <td>${maiorSeloPeriodo !== null ? maiorSeloPeriodo : "—"}</td>
      </tr>
      <tr>
        <td colspan="3"><strong>Selos Cancelados/Inutilizados: Nº</strong> ${escaparHtml(selosInutilizadosStr)}</td>
      </tr>
    </table>

    ${extrasHtml.length ? `<div class="extras-bar">${extrasHtml.join("")}</div>` : ""}

    <div class="os-intro">
      Numeração de Ordem de Serviço ou documento com numeração seqüencial, compatível com os serviços abaixo relacionados / NF de prestação de serviço:
    </div>
    <div class="os-number-line">
      <strong>(OS) - nº</strong> ${escaparHtml(osTexto)}<br>:
    </div>

    <div class="maint-title">QUANTIDADE DE MANUTENÇÕES</div>
    <div class="carga-intro">EXTINTOR COM CARGA DE<br>:</div>

    <!-- PÓ QUÍMICO BC -->
    <div class="group-title">PÓ QUÍMICO BC</div>
    <div class="group-sub">Discriminar Individualmente a carga nominal - portátil (dir/ind) - sobre rodas (dir/ind)</div>
    <table class="data-table">
      <colgroup>
        <col style="width: 15%">
        <col style="width: 19%">
        <col style="width: 6%">
        <col style="width: 6%">
        <col style="width: 12%">
        <col style="width: 12%">
        <col style="width: 14%">
        <col style="width: 16%">
      </colgroup>
      <thead>
        <tr>
          <th>Carga Nominal (kg)</th>
          <th>portátil / sobre rodas</th>
          <th>Dir.</th>
          <th>Ind.</th>
          <th>II NÍVEL</th>
          <th>III NÍVEL</th>
          <th>Quant.</th>
          <th>Quant. (Kg)</th>
        </tr>
      </thead>
      <tbody>${resBc.html}</tbody>
    </table>
    <div class="group-footer">
      <div class="group-footer-left">
        <div>Agente Extintor:</div>
        <div>Quantidade Reutilizada (kg): &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ${formatarDecimalSimples(resBc.totKg, 2)}</div>
      </div>
    </div>

    <!-- PÓ QUÍMICO ABC -->
    <div class="group-title">PÓ QUÍMICO ABC</div>
    <div class="group-sub">Discriminar Individualmente a carga nominal - portátil (dir/ind) - sobre rodas (dir/ind)</div>
    <table class="data-table">
      <colgroup>
        <col style="width: 15%">
        <col style="width: 19%">
        <col style="width: 6%">
        <col style="width: 6%">
        <col style="width: 12%">
        <col style="width: 12%">
        <col style="width: 14%">
        <col style="width: 16%">
      </colgroup>
      <thead>
        <tr>
          <th>Carga Nominal (kg)</th>
          <th>portátil / sobre rodas</th>
          <th>Dir.</th>
          <th>Ind.</th>
          <th>II NÍVEL</th>
          <th>III NÍVEL</th>
          <th>Quant.</th>
          <th>Quant. (Kg)</th>
        </tr>
      </thead>
      <tbody>${resAbc.html}</tbody>
    </table>
    <div class="group-footer">
      <div class="group-footer-left">
        <div>Agente Extintor:</div>
        <div>Quantidade Reutilizada (kg): &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ${formatarDecimalSimples(resAbc.totKg, 2)}</div>
      </div>
    </div>

    <!-- DIÓXIDO DE CARBONO (CO2) -->
    <div class="group-title">DIÓXIDO DE CARBONO (CO2)</div>
    <div class="group-sub">Discriminar Individualmente a carga nominal - portátil / sobre rodas e AMPOLAS</div>
    <table class="data-table">
      <colgroup>
        <col style="width: 15%">
        <col style="width: 19%">
        <col style="width: 6%">
        <col style="width: 6%">
        <col style="width: 12%">
        <col style="width: 12%">
        <col style="width: 14%">
        <col style="width: 16%">
      </colgroup>
      <thead>
        <tr>
          <th>Carga Nominal (kg)</th>
          <th>portátil / sobre rodas</th>
          <th>Dir.</th>
          <th>Ind.</th>
          <th>II NÍVEL</th>
          <th>III NÍVEL</th>
          <th>Quant.</th>
          <th>Quant. (Kg)</th>
        </tr>
      </thead>
      <tbody>${resCo2.html}</tbody>
    </table>

    <!-- AMPOLAS DE DIÓXIDO DE CARBONO (CO2) -->
    <div class="group-title">AMPOLAS DE DIÓXIDO DE CARBONO (CO2)</div>
    <div class="group-sub">Discriminar Individualmente a carga nominal - portátil / sobre rodas e AMPOLAS</div>
    <table class="data-table">
      <colgroup>
        <col style="width: 15%">
        <col style="width: 19%">
        <col style="width: 6%">
        <col style="width: 6%">
        <col style="width: 12%">
        <col style="width: 12%">
        <col style="width: 14%">
        <col style="width: 16%">
      </colgroup>
      <thead>
        <tr>
          <th>Carga Nominal (kg)</th>
          <th>portátil / sobre rodas</th>
          <th>Dir.</th>
          <th>Ind.</th>
          <th>II NÍVEL</th>
          <th>III NÍVEL</th>
          <th>Quant.</th>
          <th>Quant. (Kg)</th>
        </tr>
      </thead>
      <tbody>${resAmpolas.html}</tbody>
    </table>
    <div class="group-footer">
      <div class="group-footer-left">
        <div>Agente Extintor:</div>
        <div>Quantidade Reutilizada (kg): &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ${formatarDecimalSimples(resCo2.totKg + resAmpolas.totKg, 2)}</div>
      </div>
      ${montarTabelaNfAgenteHTML()}
    </div>
  </section>

  <!-- PÁGINA 2 -->
  <section class="sheet page-break">
    ${cabecalho}

    <!-- ÁGUA -->
    <div class="group-title">ÁGUA</div>
    <div class="group-sub">Discriminar Individualmente a carga nominal - portátil (dir/ind) - sobre rodas (dir/ind)</div>
    <table class="data-table">
      <colgroup>
        <col style="width: 17%">
        <col style="width: 21%">
        <col style="width: 7%">
        <col style="width: 7%">
        <col style="width: 14%">
        <col style="width: 14%">
        <col style="width: 20%">
      </colgroup>
      <thead>
        <tr>
          <th>Carga Nominal (L)</th>
          <th>portátil / sobre rodas</th>
          <th>Dir.</th>
          <th>Ind.</th>
          <th>II NÍVEL</th>
          <th>III NÍVEL</th>
          <th>Quant.</th>
        </tr>
      </thead>
      <tbody>${resAgua.html}</tbody>
    </table>

    <!-- ESPUMA MECÂNICA -->
    <div class="group-title" style="margin-top: 12px;">ESPUMA MECÂNICA</div>
    <div class="group-sub">Discriminar Individualmente a carga nominal - portátil (dir/ind) - sobre rodas (dir/ind)</div>
    <table class="data-table">
      <colgroup>
        <col style="width: 17%">
        <col style="width: 21%">
        <col style="width: 7%">
        <col style="width: 7%">
        <col style="width: 14%">
        <col style="width: 14%">
        <col style="width: 20%">
      </colgroup>
      <thead>
        <tr>
          <th>Carga Nominal (L)</th>
          <th>portátil / sobre rodas</th>
          <th>Dir.</th>
          <th>Ind.</th>
          <th>II NÍVEL</th>
          <th>III NÍVEL</th>
          <th>Quant.</th>
        </tr>
      </thead>
      <tbody>${resEspuma.html}</tbody>
    </table>
    <div class="nf-wrap-right">
      ${montarTabelaNfAgenteHTML()}
    </div>

    <!-- NITROGÊNIO -->
    <div style="margin-top: 8px; margin-bottom: 2px; font-size: 9.5px;">
      <strong style="text-decoration: underline;">NITROGÊNIO</strong> Ampolas / Gás Expelente / Ensaio de Componentes
    </div>
    <table class="data-table">
      <colgroup>
        <col style="width: 17%">
        <col style="width: 21%">
        <col style="width: 7%">
        <col style="width: 7%">
        <col style="width: 14%">
        <col style="width: 14%">
        <col style="width: 20%">
      </colgroup>
      <thead>
        <tr>
          <th>Carga Nominal (kg)</th>
          <th></th>
          <th></th>
          <th></th>
          <th>II NÍVEL</th>
          <th>III NÍVEL</th>
          <th>Quant.</th>
        </tr>
      </thead>
      <tbody>${htmlNitro}</tbody>
    </table>
    <div class="nf-wrap-right">
      ${montarTabelaNfAgenteHTML()}
    </div>

    <div class="total-geral-line">
      Total Geral: Nivel II + Nivel III - somente extintores (Não considerar as ampolas): &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; <strong>${totalGeralExtintores}</strong>
    </div>
  </section>
</body>
</html>`;
}

async function carregarEscopoRelatorioAnexo(params) {
  const [empresaRes, osRes, remessasRes, todosItens] = await Promise.all([
    sb.from("empresas").select("*").eq("id", empresaIdAtiva).maybeSingle(),
    sb.from("ordens_servico").select("*").eq("empresa_id", empresaIdAtiva),
    sb
      .from("rem_essas")
      .select("*")
      .eq("empresa_id", empresaIdAtiva)
      .order("data_rec", { ascending: false }),
    buscarTodosItensEmpresa(empresaIdAtiva),
  ]);

  if (empresaRes.error) throw empresaRes.error;
  if (osRes.error) throw osRes.error;
  if (remessasRes.error) throw remessasRes.error;

  const empresa = empresaRes.data || dadosEmpresaCache || {};
  const ordensMap = new Map(
    (osRes.data || []).map((os) => [String(os.numero_os ?? "").trim(), os]),
  );
  const remessas = remessasRes.data || [];

  const seloDeNum = params.seloDe ? Number.parseInt(params.seloDe.replace(/\D/g, ""), 10) : null;
  const seloAteNum = params.seloAte ? Number.parseInt(params.seloAte.replace(/\D/g, ""), 10) : null;

  const filtrarPorEscopo = (item) => {
    const osHeader = ordensMap.get(String(item.os_number ?? "").trim());
    const dataItem = obterDataReferenciaItem(item, osHeader, params.filtroPor);

    if (params.filtroPor === "numero_selo" && (seloDeNum !== null || seloAteNum !== null)) {
      const numSelo = extrairNumeroSelo(item);
      if (numSelo === null) return false;
      if (seloDeNum !== null && numSelo < seloDeNum) return false;
      if (seloAteNum !== null && numSelo > seloAteNum) return false;
      return true;
    }

    if (params.dataDe && (!dataItem || dataItem < params.dataDe)) return false;
    if (params.dataAte && (!dataItem || dataItem > params.dataAte)) return false;
    return true;
  };

  const itensNoEscopo = todosItens.filter(filtrarPorEscopo);
  const itensInutilizados = todosItens.filter(
    (item) => ehItemInutilizado(item) && filtrarPorEscopo(item),
  );

  const itensValidados = itensNoEscopo.filter((item) => {
    const osHeader = ordensMap.get(String(item.os_number ?? "").trim());
    return !deveExcluirDoAnexoP(item, osHeader);
  });

  const osLista = Array.from(
    new Set(
      itensValidados
        .map((i) => String(i.os_number ?? "").trim())
        .filter(Boolean),
    ),
  ).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));

  const selosNumericos = itensValidados
    .map(extrairNumeroSelo)
    .filter((n) => n !== null)
    .sort((a, b) => a - b);

  const menorSeloPeriodo = selosNumericos.length ? selosNumericos[0] : null;
  const maiorSeloPeriodo = selosNumericos.length
    ? selosNumericos[selosNumericos.length - 1]
    : null;

  return {
    empresa,
    ordensMap,
    remessas,
    itensValidados,
    itensInutilizados,
    osLista,
    menorSeloPeriodo,
    maiorSeloPeriodo,
  };
}

async function gerarAnexoP() {
  const btn = document.getElementById("btnGerarAnexoP");
  if (!empresaIdAtiva) {
    mostrarToast("Empresa da sessão não identificada.", "erro");
    return;
  }

  const params = coletarParametrosFormulario();
  if (params.dataDe && params.dataAte && params.dataDe > params.dataAte) {
    mostrarToast("A data inicial não pode ser maior que a data final.", "erro");
    return;
  }

  const janelaPdf = window.open("", "_blank");
  if (!janelaPdf) {
    mostrarToast("Permita a abertura de pop-ups no navegador para visualizar/salvar o PDF.", "aviso");
    return;
  }

  janelaPdf.document.write(
    "<p style='font-family:sans-serif;padding:24px;'>Gerando Anexo P...</p>",
  );

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Gerando PDF...</span>';
  }

  try {
    salvarParametrosGravados(true);
    const escopo = await carregarEscopoRelatorioAnexo(params);

    const htmlRelatorio = construirHtmlAnexoP({
      empresa: escopo.empresa,
      params,
      itensValidados: escopo.itensValidados,
      itensInutilizados: escopo.itensInutilizados,
      osLista: escopo.osLista,
      remessas: escopo.remessas,
      menorSeloPeriodo: escopo.menorSeloPeriodo,
      maiorSeloPeriodo: escopo.maiorSeloPeriodo,
    });

    janelaPdf.document.open();
    janelaPdf.document.write(htmlRelatorio);
    janelaPdf.document.close();
  } catch (err) {
    janelaPdf.close();
    console.error("Erro ao gerar Anexo P:", err);
    mostrarToast(err?.message || "Erro ao gerar o Anexo P.", "erro");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-file-pdf"></i><span>Anexo P</span>';
    }
  }
}

function salvarParametrosGravadosO(silent = false) {
  if (!empresaIdAtiva) return;
  const params = coletarParametrosFormularioO();
  localStorage.setItem(`yase_anexo_o_params_${empresaIdAtiva}`, JSON.stringify(params));
  if (!silent) {
    mostrarToast("Parâmetros do Anexo O gravados para esta empresa.");
  }
}

function buscarParametrosGravadosO() {
  if (!empresaIdAtiva) return;
  const raw = localStorage.getItem(`yase_anexo_o_params_${empresaIdAtiva}`);
  if (!raw) {
    mostrarToast("Nenhum parâmetro gravado encontrado para o Anexo O.", "aviso");
    return;
  }
  try {
    const params = JSON.parse(raw);
    aplicarParametrosFormularioO(params);
    mostrarToast("Parâmetros do Anexo O carregados com sucesso!");
  } catch {
    mostrarToast("Não foi possível ler os parâmetros gravados.", "erro");
  }
}

async function gerarAnexoO() {
  const btn = document.getElementById("btnGerarAnexoO");
  if (!empresaIdAtiva) {
    mostrarToast("Empresa da sessão não identificada.", "erro");
    return;
  }

  const params = coletarParametrosFormularioO();
  if (params.dataDe && params.dataAte && params.dataDe > params.dataAte) {
    mostrarToast("A data inicial não pode ser maior que a data final.", "erro");
    return;
  }

  const janelaPdf = window.open("", "_blank");
  if (!janelaPdf) {
    mostrarToast("Permita a abertura de pop-ups no navegador para visualizar/salvar o PDF.", "aviso");
    return;
  }

  janelaPdf.document.write(
    "<p style='font-family:sans-serif;padding:24px;'>Gerando Anexo O...</p>",
  );

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i><span>Gerando PDF...</span>';
  }

  try {
    salvarParametrosGravadosO(true);
    const escopo = await carregarEscopoRelatorioAnexo(params);

    const htmlRelatorio = construirHtmlAnexoO({
      empresa: escopo.empresa,
      params,
      itensValidados: escopo.itensValidados,
      itensInutilizados: escopo.itensInutilizados,
      remessas: escopo.remessas,
      menorSeloPeriodo: escopo.menorSeloPeriodo,
      maiorSeloPeriodo: escopo.maiorSeloPeriodo,
      ordensMap: escopo.ordensMap,
      helpers: {
        escaparHtml,
        formatarDataBR,
        formatarCnpj,
        extrairNumeroSelo,
        classificarTipoAnexoP,
        obterDataReferenciaItem,
        normalizarDataDia,
        montarCabecalhoDocumentoHTML,
      },
    });

    janelaPdf.document.open();
    janelaPdf.document.write(htmlRelatorio);
    janelaPdf.document.close();
  } catch (err) {
    janelaPdf.close();
    console.error("Erro ao gerar Anexo O:", err);
    mostrarToast(err?.message || "Erro ao gerar o Anexo O.", "erro");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-file-pdf text-sm"></i><span>Anexo O</span>';
    }
  }
}

function alternarAside(abrir) {
  const aside = document.getElementById("menuAside");
  const backdrop = document.getElementById("backdropAside");
  if (!aside || !backdrop) return;
  aside.classList.toggle("-translate-x-full", !abrir);
  backdrop.classList.toggle("hidden", !abrir);
}

function abrirSaibaMais(tipo = "P") {
  const modal = document.getElementById("saibaMaisModal");
  const titleEl = document.getElementById("saibaMaisTitle");
  const bodyEl = document.getElementById("saibaMaisBody");

  if (titleEl && bodyEl) {
    if (tipo === "O") {
      titleEl.textContent = "Relatório Anexo O - Inmetro";
      bodyEl.innerHTML = `
        <p>O <strong>Anexo O (Relatório Ordem de Serviço)</strong> consolida cada sequência contínua de selos utilizada por Ordem de Serviço no período, detalhando quantidades por tipo (<strong class="text-white">BC, ABC, CO2, AP e EM</strong>).</p>
        <p>Quando há salto/descontinuidade na numeração sequencial entre blocos (ex.: selo pulado ou inutilizado), o campo <strong class="text-rose-400">Inicial</strong> da faixa seguinte é destacado em vermelho automaticamente para conferência.</p>
        <p>Você pode digitar ou ajustar o <strong class="text-amber-400">Número da Nota Fiscal</strong> diretamente no relatório antes de imprimir/salvar em PDF.</p>
      `;
    } else {
      titleEl.textContent = "Relatório Anexo P - Inmetro";
      bodyEl.innerHTML = `
        <p>O relatório consolida automaticamente todas as manutenções de Nível II e Nível III registradas para o CNPJ autenticado, agrupando por agente extintor e capacidade nominal.</p>
        <p>A logomarca, razão social e CNPJ exibidos no cabeçalho do PDF são carregados diretamente do cadastro da sua unidade em <strong class="text-amber-400">Minha Empresa</strong>.</p>
        <p>Extintores marcados como <strong class="text-white">Reprovado</strong>, <strong class="text-white">Novo</strong>, <strong class="text-white">Pesagem CO2</strong> ou <strong class="text-white">Inspeção</strong> não entram nos totais de manutenção; os itens <strong class="text-rose-300">Inutilizados</strong> são listados no campo de selos cancelados/inutilizados.</p>
      `;
    }
  }

  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function fecharSaibaMais() {
  const modal = document.getElementById("saibaMaisModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function switchTab(tab) {
  const btnP = document.getElementById("btnTabP");
  const btnO = document.getElementById("btnTabO");
  const contentP = document.getElementById("contentP");
  const contentO = document.getElementById("contentO");
  const pageTitle = document.getElementById("headerTituloAnexo");
  if (!btnP || !btnO || !contentP || !contentO) return;

  if (tab === "P") {
    btnP.className = "px-5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20";
    btnO.className = "px-5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all text-slate-400 hover:text-white";
    contentP.classList.remove("hidden");
    contentO.classList.add("hidden");
    if (pageTitle) pageTitle.innerHTML = 'Anexo P <span class="accent-text">Inmetro</span>';
  } else {
    btnO.className = "px-5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20";
    btnP.className = "px-5 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all text-slate-400 hover:text-white";
    contentO.classList.remove("hidden");
    contentP.classList.add("hidden");
    if (pageTitle) pageTitle.innerHTML = 'Anexo O <span class="accent-text">Inmetro</span>';
  }
}

async function carregarUsuarioLogadoAside(usuarioObj) {
  const nomeEl = document.getElementById("nomeUsuarioLogado");
  const cargoEl = document.getElementById("cargoUsuarioLogado");
  const avatarEl = document.getElementById("avatarUsuarioLogado");
  if (!nomeEl || !cargoEl || !avatarEl) return;

  const nomeFinal = String(
    usuarioObj?.nome_completo ||
      usuarioObj?.nome ||
      sessionStorage.getItem("nome_operador") ||
      "Usuário Logado",
  ).trim();
  const cargoFinal = String(
    usuarioObj?.cargo ||
      usuarioObj?.nivel_permissao ||
      usuarioObj?.perfil ||
      "Operador",
  ).trim();

  const partes = nomeFinal.split(/\s+/).filter(Boolean);
  const iniciais =
    partes.length > 1
      ? (partes[0][0] + partes[partes.length - 1][0]).toUpperCase()
      : nomeFinal.slice(0, 2).toUpperCase();

  nomeEl.textContent = nomeFinal;
  nomeEl.title = nomeFinal;
  cargoEl.textContent = cargoFinal;
  avatarEl.textContent = iniciais || "US";
}

function preencherDatasPadrao() {
  const hoje = new Date();
  const primeiroDia = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  ["dataDe", "oDataDe"].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.value) el.value = fmt(primeiroDia);
  });
  ["dataAte", "oDataAte"].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.value) el.value = fmt(hoje);
  });
}

async function carregarIdentidadeEmpresa(empresaId) {
  try {
    const { data, error } = await sb
      .from("empresas")
      .select("*")
      .eq("id", empresaId)
      .maybeSingle();
    if (error || !data) return;

    dadosEmpresaCache = data;
    const nomeEl = document.getElementById("unidadeHeaderNome");
    const cnpjEl = document.getElementById("unidadeHeaderCnpj");
    const logoPreview = document.getElementById("unidadeHeaderLogo");
    const logoFallback = document.getElementById("unidadeHeaderLogoFallback");
    if (nomeEl) nomeEl.textContent = data.razao_social || data.nome_fantasia || "Unidade";
    if (cnpjEl) cnpjEl.textContent = formatarCnpj(data.cnpj);
    if (logoPreview && data.logo) {
      logoPreview.src = data.logo;
      logoPreview.classList.remove("hidden");
      if (logoFallback) logoFallback.classList.add("hidden");
    }
  } catch (err) {
    console.warn("Não foi possível carregar identidade da empresa:", err);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  preencherDatasPadrao();

  if (window.YaseSession?.requireTenantSession) {
    const auth = await window.YaseSession.requireTenantSession(sb, {
      portal: "unit",
      loginUrl: "login.html",
    });
    if (!auth) return;
    empresaIdAtiva = auth.empresaId;
    await carregarUsuarioLogadoAside(auth.user);
  } else {
    empresaIdAtiva = sessionStorage.getItem("empresa_id");
    await carregarUsuarioLogadoAside(null);
  }

  if (empresaIdAtiva) {
    await carregarIdentidadeEmpresa(empresaIdAtiva);
  }

  document.getElementById("saibaMaisModal")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) fecharSaibaMais();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") fecharSaibaMais();
  });
});

window.alternarAside = alternarAside;
window.abrirSaibaMais = abrirSaibaMais;
window.fecharSaibaMais = fecharSaibaMais;
window.switchTab = switchTab;
window.gerarAnexoP = gerarAnexoP;
window.buscarParametrosGravados = buscarParametrosGravados;
window.salvarParametrosGravados = salvarParametrosGravados;
window.gerarAnexoO = gerarAnexoO;
window.buscarParametrosGravadosO = buscarParametrosGravadosO;
window.salvarParametrosGravadosO = salvarParametrosGravadosO;
