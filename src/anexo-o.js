/**
 * Módulo de geração e parâmetros do Anexo O (Relatório Ordem de Serviço - Inmetro)
 */

function parseNumeroInteiroOpcional(valor) {
  const limpo = String(valor ?? "").replace(/\D/g, "");
  if (!limpo) return null;
  const num = Number.parseInt(limpo, 10);
  return Number.isFinite(num) ? num : null;
}

export function coletarParametrosFormularioO() {
  const filtroPor =
    document.querySelector('input[name="filtroPorO"]:checked')?.value || "numero_selo";
  return {
    filtroPor,
    seloDe: document.getElementById("oSeloDe")?.value.trim() || "",
    seloAte: document.getElementById("oSeloAte")?.value.trim() || "",
    dataDe: document.getElementById("oDataDe")?.value || "",
    dataAte: document.getElementById("oDataAte")?.value || "",
    lote1Inicial: document.getElementById("oLote1Inicial")?.value.trim() || "",
    lote1Final: document.getElementById("oLote1Final")?.value.trim() || "",
    lote2Inicial: document.getElementById("oLote2Inicial")?.value.trim() || "",
    lote2Final: document.getElementById("oLote2Final")?.value.trim() || "",
    estoqueInicial: document.getElementById("oEstoqueInicial")?.value.trim() || "",
    estoqueFinal: document.getElementById("oEstoqueFinal")?.value.trim() || "",
    registroInmetro: document.getElementById("oRegistroInmetro")?.value.trim() || "",
  };
}

export function aplicarParametrosFormularioO(params) {
  if (!params) return;
  const radio = document.querySelector(`input[name="filtroPorO"][value="${params.filtroPor}"]`);
  if (radio) radio.checked = true;

  const mapIds = {
    oSeloDe: params.seloDe,
    oSeloAte: params.seloAte,
    oDataDe: params.dataDe,
    oDataAte: params.dataAte,
    oLote1Inicial: params.lote1Inicial,
    oLote1Final: params.lote1Final,
    oLote2Inicial: params.lote2Inicial,
    oLote2Final: params.lote2Final,
    oEstoqueInicial: params.estoqueInicial,
    oEstoqueFinal: params.estoqueFinal,
    oRegistroInmetro: params.registroInmetro,
  };

  Object.entries(mapIds).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el && val !== undefined) el.value = val;
  });
}

export function montarLinhasAnexoO({
  itensValidados,
  ordensMap,
  filtroPor,
  extrairNumeroSelo,
  classificarTipoAnexoP,
  obterDataReferenciaItem,
  normalizarDataDia,
  formatarDataBR,
}) {
  const normalizados = itensValidados.map((item) => {
    const osNum = String(item.os_number ?? "").trim() || "—";
    const osHeader = ordensMap.get(osNum);
    const diaIso =
      obterDataReferenciaItem(item, osHeader, filtroPor) ||
      normalizarDataDia(item.created_at) ||
      "";
    const seloNum = extrairNumeroSelo(item);
    const tipoAnexo = classificarTipoAnexoP(item);
    const nf = String(
      item.nota_fiscal || osHeader?.nota_fiscal || osHeader?.numero_nf || "",
    ).trim();

    return {
      osNum,
      diaIso,
      diaBr: diaIso ? formatarDataBR(diaIso) : "—",
      seloNum,
      tipoAnexo,
      nf,
    };
  });

  const comSelo = normalizados
    .filter((i) => i.seloNum !== null)
    .sort((a, b) => {
      if (a.seloNum !== b.seloNum) return a.seloNum - b.seloNum;
      if (a.diaIso !== b.diaIso) return a.diaIso.localeCompare(b.diaIso);
      return a.osNum.localeCompare(b.osNum, "pt-BR", { numeric: true });
    });

  const semSelo = normalizados
    .filter((i) => i.seloNum === null)
    .sort((a, b) => {
      if (a.diaIso !== b.diaIso) return a.diaIso.localeCompare(b.diaIso);
      return a.osNum.localeCompare(b.osNum, "pt-BR", { numeric: true });
    });

  const criarLinha = (item, temSelo) => ({
    diaIso: item.diaIso,
    diaBr: item.diaBr,
    osNum: item.osNum,
    nfs: new Set(item.nf ? [item.nf] : []),
    bc: 0,
    abc: 0,
    co2: 0,
    ap: 0,
    em: 0,
    totalOs: 0,
    seloInicial: temSelo ? item.seloNum : null,
    seloFinal: temSelo ? item.seloNum : null,
    quebraSequencia: false,
  });

  const acumularTipo = (linha, tipoAnexo) => {
    if (tipoAnexo === "PQS_BC") linha.bc += 1;
    else if (tipoAnexo === "PQS_ABC") linha.abc += 1;
    else if (tipoAnexo === "CO2") linha.co2 += 1;
    else if (tipoAnexo === "AGUA") linha.ap += 1;
    else if (tipoAnexo === "ESPUMA") linha.em += 1;
    linha.totalOs += 1;
  };

  const linhasSeladas = [];
  let runAtual = null;

  comSelo.forEach((item) => {
    const mesmoBloco =
      runAtual &&
      runAtual.osNum === item.osNum &&
      runAtual.diaIso === item.diaIso &&
      (item.seloNum === runAtual.seloFinal || item.seloNum === runAtual.seloFinal + 1);

    if (!mesmoBloco) {
      runAtual = criarLinha(item, true);
      linhasSeladas.push(runAtual);
    } else if (item.seloNum > runAtual.seloFinal) {
      runAtual.seloFinal = item.seloNum;
    }

    if (item.nf) runAtual.nfs.add(item.nf);
    acumularTipo(runAtual, item.tipoAnexo);
  });

  for (let i = 1; i < linhasSeladas.length; i++) {
    const anterior = linhasSeladas[i - 1];
    const atual = linhasSeladas[i];
    if (
      anterior.seloFinal !== null &&
      atual.seloInicial !== null &&
      atual.seloInicial !== anterior.seloFinal + 1
    ) {
      atual.quebraSequencia = true;
    }
  }

  const mapaSemSelo = new Map();
  semSelo.forEach((item) => {
    const chave = `${item.diaIso}|${item.osNum}`;
    if (!mapaSemSelo.has(chave)) {
      mapaSemSelo.set(chave, criarLinha(item, false));
    }
    const linha = mapaSemSelo.get(chave);
    if (item.nf) linha.nfs.add(item.nf);
    acumularTipo(linha, item.tipoAnexo);
  });

  const linhas = [...linhasSeladas, ...Array.from(mapaSemSelo.values())];

  const totais = linhas.reduce(
    (acc, r) => {
      acc.bc += r.bc;
      acc.abc += r.abc;
      acc.co2 += r.co2;
      acc.ap += r.ap;
      acc.em += r.em;
      acc.geral += r.totalOs;
      return acc;
    },
    { bc: 0, abc: 0, co2: 0, ap: 0, em: 0, geral: 0 },
  );

  return { linhas, totais };
}

function resolverLotesEEstoque({
  params,
  remessas,
  menorSeloPeriodo,
  maiorSeloPeriodo,
}) {
  const lote1Ini =
    params.lote1Inicial || (menorSeloPeriodo !== null ? String(menorSeloPeriodo) : "");
  const lote1Fim =
    params.lote1Final || (maiorSeloPeriodo !== null ? String(maiorSeloPeriodo) : "");
  const lote2Ini = params.lote2Inicial || "";
  const lote2Fim = params.lote2Final || "";

  let estIni = params.estoqueInicial || "";
  let estFim = params.estoqueFinal || "";

  if (!estIni && !estFim && Array.isArray(remessas) && remessas.length > 0) {
    const remessaAtiva =
      remessas.find((r) => String(r.status_lote || "").toUpperCase() === "ABERTO") ||
      remessas[0];

    const rIni = parseNumeroInteiroOpcional(remessaAtiva?.selo_inicio);
    const rFim = parseNumeroInteiroOpcional(remessaAtiva?.selo_fim);
    if (rIni !== null && rFim !== null && rFim >= rIni) {
      if (maiorSeloPeriodo !== null && maiorSeloPeriodo >= rIni && maiorSeloPeriodo < rFim) {
        estIni = String(maiorSeloPeriodo + 1);
        estFim = String(rFim);
      } else if (maiorSeloPeriodo === null) {
        estIni = String(rIni);
        estFim = String(rFim);
      }
    }
  }

  const estIniNum = parseNumeroInteiroOpcional(estIni);
  const estFimNum = parseNumeroInteiroOpcional(estFim);
  const qtdEstoque =
    estIniNum !== null && estFimNum !== null && estFimNum >= estIniNum
      ? estFimNum - estIniNum + 1
      : 0;

  return {
    lote1Ini,
    lote1Fim,
    lote2Ini,
    lote2Fim,
    estIni,
    estFim,
    qtdEstoque,
  };
}

export function construirHtmlAnexoO({
  empresa,
  params,
  itensValidados,
  itensInutilizados,
  remessas,
  menorSeloPeriodo,
  maiorSeloPeriodo,
  ordensMap,
  helpers,
}) {
  const {
    escaparHtml,
    formatarDataBR,
    formatarCnpj,
    extrairNumeroSelo,
    classificarTipoAnexoP,
    obterDataReferenciaItem,
    normalizarDataDia,
    montarCabecalhoDocumentoHTML,
  } = helpers;

  const razaoSocial =
    empresa?.razao_social || empresa?.nome_fantasia || "EMPRESA NÃO IDENTIFICADA";
  const registroDcf =
    params.registroInmetro || empresa?.registro_inmetro || empresa?.registro || "—";

  const lotesInfo = resolverLotesEEstoque({
    params,
    remessas,
    menorSeloPeriodo,
    maiorSeloPeriodo,
  });

  const { linhas, totais } = montarLinhasAnexoO({
    itensValidados,
    ordensMap,
    filtroPor: params.filtroPor,
    extrairNumeroSelo,
    classificarTipoAnexoP,
    obterDataReferenciaItem,
    normalizarDataDia,
    formatarDataBR,
  });

  const cabecalho = montarCabecalhoDocumentoHTML(empresa, {
    anexoTitulo: "ANEXO O Requisitos de",
    anexoSubtitulo: "Avaliação da Conformidade",
    tituloPrincipal: "RELATÓRIO ORDEM DE SERVIÇO",
  });

  const linhasHtml =
    linhas.length > 0
      ? linhas
          .map((row) => {
            const nfTexto = Array.from(row.nfs).join(", ");
            const totalSeq =
              row.seloInicial !== null &&
              row.seloFinal !== null &&
              row.seloFinal >= row.seloInicial
                ? row.seloFinal - row.seloInicial + 1
                : "";
            const clsInicial = row.quebraSequencia ? "seq-break" : "";

            return `
              <tr>
                <td class="c-center">${escaparHtml(row.diaBr)}</td>
                <td class="c-center">${escaparHtml(row.osNum)}</td>
                <td class="c-center nf-cell">
                  <input type="text" class="nf-input" value="${escaparHtml(nfTexto)}" aria-label="Número da Nota Fiscal OS ${escaparHtml(row.osNum)}" />
                </td>
                <td class="c-center">${row.bc}</td>
                <td class="c-center">${row.abc}</td>
                <td class="c-center">${row.co2}</td>
                <td class="c-center">${row.ap}</td>
                <td class="c-center">${row.em}</td>
                <td class="c-center">${row.totalOs}</td>
                <td class="c-center ${clsInicial}">${row.seloInicial !== null ? escaparHtml(row.seloInicial) : ""}</td>
                <td class="c-center">${row.seloFinal !== null ? escaparHtml(row.seloFinal) : ""}</td>
                <td class="c-center">${totalSeq !== "" ? escaparHtml(totalSeq) : ""}</td>
              </tr>
            `;
          })
          .join("")
      : `
        <tr>
          <td class="c-center" colspan="12" style="padding: 10px; color: #475569;">
            Nenhuma ordem de serviço com itens aprovados encontrada no período selecionado.
          </td>
        </tr>
      `;

  return `<!DOCTYPE html>
<html lang="pt-br">
<head>
  <meta charset="UTF-8" />
  <title>Anexo O - ${escaparHtml(razaoSocial)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm 8mm;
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
      align-items: center;
      gap: 10px;
      background: rgba(15, 23, 42, 0.94);
      padding: 10px 14px;
      border-radius: 12px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.35);
      border: 1px solid rgba(251, 191, 36, 0.4);
    }
    .print-hint {
      color: #cbd5e1;
      font-size: 11px;
      margin-right: 4px;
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
      padding: 8mm 8mm;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.18);
    }
    .doc-header-table {
      width: 100%;
      border-collapse: collapse;
    }
    .doc-header-table td {
      border: 1px solid #000;
      vertical-align: middle;
      padding: 4px 6px;
    }
    .hdr-logo-cell {
      width: 23%;
      height: 50px;
      text-align: center;
    }
    .header-logo {
      max-width: 100%;
      max-height: 42px;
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
      width: 27%;
      text-align: center;
      line-height: 1.25;
    }
    .hdr-anexo-title {
      font-size: 11px;
      font-weight: 400;
    }
    .hdr-anexo-sub {
      font-size: 10px;
      font-weight: 400;
    }
    .hdr-main-cell {
      width: 50%;
      text-align: center;
    }
    .hdr-main-title {
      font-size: 12.5px;
      font-weight: 400;
      line-height: 1.25;
    }
    .meta-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 10px;
    }
    .meta-table td {
      border: 1px solid #000;
      border-top: none;
      padding: 2.5px 6px;
      vertical-align: middle;
    }
    .meta-periodo {
      text-align: right;
      padding-right: 18px !important;
    }
    .italic-label {
      font-style: italic;
    }
    .os-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 9.5px;
    }
    .os-table th,
    .os-table td {
      border: 1px solid #000;
      padding: 2.5px 3px;
      height: 18px;
    }
    .os-table thead th {
      border-top: none;
      font-weight: 400;
      text-align: center;
      font-size: 9.2px;
      line-height: 1.15;
    }
    .c-center {
      text-align: center;
    }
    .nf-cell {
      padding: 0 2px !important;
    }
    .nf-input {
      width: 100%;
      height: 16px;
      border: none;
      background: rgba(254, 249, 195, 0.45);
      text-align: center;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 9.5px;
      color: #000;
      outline: none;
    }
    .nf-input:focus {
      background: #fef08a;
    }
    .seq-break {
      background-color: #ff0000 !important;
      color: #000000;
      font-weight: 400;
    }
    .summary-label {
      text-align: right;
      padding-right: 6px !important;
      font-weight: 400;
    }
    .no-border-cell {
      border: none !important;
      background: transparent !important;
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
      .nf-input {
        background: transparent !important;
      }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <span class="print-hint">Dica: digite o Nº da Nota Fiscal direto na coluna antes de imprimir</span>
    <button type="button" class="print-btn print-btn-secondary" onclick="window.close()">Fechar</button>
    <button type="button" class="print-btn print-btn-primary" onclick="window.print()">Salvar / Imprimir PDF</button>
  </div>

  <section class="sheet">
    ${cabecalho}

    <table class="meta-table">
      <colgroup>
        <col style="width: 17%">
        <col style="width: 24%">
        <col style="width: 14%">
        <col style="width: 19%">
        <col style="width: 26%">
      </colgroup>
      <tr>
        <td colspan="5" class="meta-periodo">
          Período: ${escaparHtml(formatarDataBR(params.dataDe))} &nbsp;&nbsp;&nbsp;&nbsp;&nbsp; a &nbsp;&nbsp; ${escaparHtml(formatarDataBR(params.dataAte))}
        </td>
      </tr>
      <tr>
        <td>Razão Social</td>
        <td colspan="4">${escaparHtml(razaoSocial.toUpperCase())}</td>
      </tr>
      <tr>
        <td>CNPJ</td>
        <td colspan="2">${escaparHtml(formatarCnpj(empresa?.cnpj))}</td>
        <td colspan="2">REGISTRO DCF Nº ${escaparHtml(registroDcf)}</td>
      </tr>
      <tr>
        <td colspan="2">Numeração sequencial 1º lote</td>
        <td colspan="2"><span class="italic-label">Inicial:</span> ${escaparHtml(lotesInfo.lote1Ini)}</td>
        <td><span class="italic-label">Final:</span> ${escaparHtml(lotesInfo.lote1Fim)}</td>
      </tr>
      <tr>
        <td colspan="2">Numeração sequencial 2º lote</td>
        <td colspan="2"><span class="italic-label">Inicial:</span> ${escaparHtml(lotesInfo.lote2Ini)}</td>
        <td><span class="italic-label">Final:</span> ${escaparHtml(lotesInfo.lote2Fim)}</td>
      </tr>
      <tr>
        <td colspan="2">Selos em Estoque ${escaparHtml(lotesInfo.qtdEstoque)} Número Sequencial</td>
        <td colspan="2"><span class="italic-label">Inicial:</span> ${escaparHtml(lotesInfo.estIni)}</td>
        <td><span class="italic-label">Final:</span> ${escaparHtml(lotesInfo.estFim)}</td>
      </tr>
      <tr>
        <td colspan="5">Quantidade de Selos Inutilizados: ${itensInutilizados.length}</td>
      </tr>
    </table>

    <table class="os-table">
      <colgroup>
        <col style="width: 10%">
        <col style="width: 10%">
        <col style="width: 17%">
        <col style="width: 5.5%">
        <col style="width: 5.5%">
        <col style="width: 5.5%">
        <col style="width: 5.5%">
        <col style="width: 5.5%">
        <col style="width: 7%">
        <col style="width: 10%">
        <col style="width: 10%">
        <col style="width: 8.5%">
      </colgroup>
      <thead>
        <tr>
          <th rowspan="2">Dia</th>
          <th rowspan="2">Ordem<br>Serviço OS</th>
          <th rowspan="2">Numero da Nota<br>Fiscal</th>
          <th colspan="5">Quantidade por Tipo</th>
          <th rowspan="2">Total<br>Selos<br>OS</th>
          <th colspan="2">Nº Sequencial do Selo</th>
          <th rowspan="2">Total<br>Por Nº<br>Seq.</th>
        </tr>
        <tr>
          <th>BC</th>
          <th>ABC</th>
          <th>CO2</th>
          <th>AP</th>
          <th>EM</th>
          <th>Inicial</th>
          <th>Final</th>
        </tr>
      </thead>
      <tbody>
        ${linhasHtml}
        <tr>
          <td colspan="3" class="summary-label">Total de Selos por Tipo de Extintor</td>
          <td class="c-center">${totais.bc}</td>
          <td class="c-center">${totais.abc}</td>
          <td class="c-center">${totais.co2}</td>
          <td class="c-center">${totais.ap}</td>
          <td class="c-center">${totais.em}</td>
          <td colspan="4" class="no-border-cell"></td>
        </tr>
        <tr>
          <td colspan="3" class="summary-label">Total Geral de Selos Utilizados</td>
          <td colspan="5" class="c-center">${totais.geral}</td>
          <td colspan="4" class="no-border-cell"></td>
        </tr>
      </tbody>
    </table>
  </section>
</body>
</html>`;
}
