const MESES_EXTENSO = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const MESES_ABREV = [
  "JAN",
  "FEV",
  "MAR",
  "ABR",
  "MAI",
  "JUN",
  "JUL",
  "AGO",
  "SET",
  "OUT",
  "NOV",
  "DEZ",
];

function escaparHtml(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[caractere]));
}

function obterClienteSupabase() {
  if (window._supabase) return window._supabase;
  if (window.YaseSession?.createSupabaseClient) {
    return window.YaseSession.createSupabaseClient("unit");
  }
  return null;
}

function obterEmpresaIdAtiva() {
  if (window.YaseSession?.getUnitEmpresaId) {
    return window.YaseSession.getUnitEmpresaId();
  }
  return window.sessionStorage.getItem("empresa_id");
}

function obterUsuarioAtivoNome() {
  const user = window.YaseSession?.getUnitUser ? window.YaseSession.getUnitUser() : null;
  return (
    user?.nome_completo ||
    window.sessionStorage.getItem("usuario_nome") ||
    ""
  );
}

function formatarCnpj(valor) {
  const digitos = String(valor || "").replace(/\D/g, "");
  if (digitos.length !== 14) return String(valor || "").trim();
  return digitos.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    "$1.$2.$3/$4-$5",
  );
}

function formatarCidadeCabecalho(cidadeRaw) {
  const texto = String(cidadeRaw || "").trim();
  if (!texto) return "Brasil";

  // Converte "CASCAVEL - PR" ou "Cascavel/PR" -> "Cascavel (PR)"
  const matchUf = texto.match(/^(.+?)\s*[-/]\s*([A-Za-z]{2})(?:\s*-.*)?$/);
  if (matchUf) {
    const cidadeTitle = matchUf[1]
      .trim()
      .toLowerCase()
      .replace(/\b\w/g, (l) => l.toUpperCase());
    return `${cidadeTitle} (${matchUf[2].toUpperCase()})`;
  }
  return texto;
}

function formatarDataExtenso(data = new Date()) {
  const dt = data instanceof Date && !Number.isNaN(data.getTime()) ? data : new Date();
  const dia = dt.getDate();
  const mes = MESES_EXTENSO[dt.getMonth()] || "";
  const ano = dt.getFullYear();
  return `${dia} de ${mes} de ${ano}`;
}

function formatarMesAno(valor) {
  if (!valor) return "";
  const str = String(valor).trim();

  // Já no formato MMM-YYYY ou MMM/YYYY
  const matchAbrev = str.match(/^([A-Za-z]{3})[-/](\d{4})$/);
  if (matchAbrev) {
    return `${matchAbrev[1].toUpperCase()}-${matchAbrev[2]}`;
  }

  // Formato YYYY-MM ou YYYY-MM-DD...
  const matchIso = str.match(/^(\d{4})-(\d{2})(?:-\d{2})?/);
  if (matchIso) {
    const mesIdx = Number.parseInt(matchIso[2], 10) - 1;
    if (mesIdx >= 0 && mesIdx < 12) {
      return `${MESES_ABREV[mesIdx]}-${matchIso[1]}`;
    }
  }

  // Formato DD/MM/YYYY ou MM/YYYY
  const matchBrFull = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (matchBrFull) {
    const mesIdx = Number.parseInt(matchBrFull[2], 10) - 1;
    if (mesIdx >= 0 && mesIdx < 12) {
      return `${MESES_ABREV[mesIdx]}-${matchBrFull[3]}`;
    }
  }
  const matchBrMesAno = str.match(/^(\d{2})\/(\d{4})$/);
  if (matchBrMesAno) {
    const mesIdx = Number.parseInt(matchBrMesAno[1], 10) - 1;
    if (mesIdx >= 0 && mesIdx < 12) {
      return `${MESES_ABREV[mesIdx]}-${matchBrMesAno[2]}`;
    }
  }

  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime())) {
    return `${MESES_ABREV[dt.getMonth()]}-${dt.getFullYear()}`;
  }

  return str.toUpperCase();
}

function formatarCapacidadeNominal(capacidadeRaw, tipoCargaRaw) {
  const cap = String(capacidadeRaw || "").trim();
  if (!cap) return "";

  // Se já tem unidade explícita (kg, L, etc.), normaliza zero à esquerda e caixa
  const matchComUnidade = cap.match(/^(\d+(?:[.,]\d+)?)\s*(kg|l|lt|lts|litros?)$/i);
  if (matchComUnidade) {
    const numStr = matchComUnidade[1].replace(".", ",");
    const num = Number.parseFloat(matchComUnidade[1].replace(",", "."));
    const numFmt =
      Number.isInteger(num) && num > 0 && num < 10 ? `0${num}` : numStr;
    const unidadeRaw = matchComUnidade[2].toLowerCase();
    const unidadeFmt = unidadeRaw.startsWith("l") ? "L" : "kg";
    return `${numFmt} ${unidadeFmt}`;
  }

  // Se veio apenas número, deduz unidade pelo agente extintor
  if (/^\d+(?:[.,]\d+)?$/.test(cap)) {
    const num = Number.parseFloat(cap.replace(",", "."));
    const numFmt = Number.isInteger(num) && num > 0 && num < 10 ? `0${num}` : cap;
    const tipo = String(tipoCargaRaw || "").toUpperCase();
    const ehLiquido =
      tipo === "AP" ||
      tipo === "EP" ||
      tipo === "EM" ||
      tipo.includes("AGUA") ||
      tipo.includes("ÁGUA") ||
      tipo.includes("ESPUMA");
    return `${numFmt} ${ehLiquido ? "L" : "kg"}`;
  }

  return cap;
}

function mapearStatusSigla(item) {
  const bruto = String(item?.status_servico || item?.status || "APROVADO")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

  if (bruto === "R" || bruto.includes("REPROV") || bruto.includes("INUTIL")) {
    return "R";
  }
  if (bruto === "N" || bruto.includes("NOVO")) {
    return "N";
  }
  return "A";
}

function obterPintura(item) {
  if (
    Number(item?.nivel_manutencao) === 3 ||
    item?.pintura === true ||
    String(item?.pintura || "").trim().toUpperCase() === "X"
  ) {
    return "x";
  }
  return "";
}

async function buscarItensPaginados(sb, empresaId, osNumero) {
  const tamanhoPagina = 1000;
  const todos = [];
  let offset = 0;

  while (true) {
    let query = sb
      .from("itens_os")
      .select("*")
      .eq("os_number", osNumero)
      .order("created_at", { ascending: true })
      .range(offset, offset + tamanhoPagina - 1);

    if (empresaId) {
      query = query.eq("empresa_id", empresaId);
    }

    const { data, error } = await query;
    if (error) throw error;

    const lote = data || [];
    todos.push(...lote);
    if (lote.length < tamanhoPagina) break;
    offset += tamanhoPagina;
  }

  return todos;
}

async function gerarRelatorioSaida(
  osSolicitada = window.currentOS,
  itensPreCarregados = null,
  responsavel = null,
) {
  const usarItensPreCarregados = Array.isArray(itensPreCarregados);
  const _supabase = obterClienteSupabase();
  const empresaId = obterEmpresaIdAtiva();
  const currentOS = osSolicitada || window.currentOS;

  if (!currentOS) {
    alert("⚠️ Nenhuma OS selecionada para gerar o laudo.");
    return;
  }

  if (!usarItensPreCarregados && !_supabase) {
    alert("❌ Conexão com o banco não inicializada nesta aba.");
    return;
  }

  let itens = [];
  if (usarItensPreCarregados) {
    itens = itensPreCarregados;
  } else {
    try {
      itens = await buscarItensPaginados(_supabase, empresaId, currentOS);
    } catch (error) {
      console.error("Erro ao buscar itens da OS:", error);
      alert("❌ Erro ao buscar dados da OS para gerar o laudo.");
      return;
    }
  }

  if (!itens || itens.length === 0) {
    alert("⚠️ Nenhum item encontrado nesta OS para gerar o laudo.");
    return;
  }

  // Busca dados da empresa logada (incluindo logo dinâmica por CNPJ), OS e fabricantes
  let empresa = null;
  let osHeader = null;
  const mapaFabricantes = new Map();

  if (_supabase) {
    const promessas = [];

    if (empresaId) {
      promessas.push(
        _supabase
          .from("empresas")
          .select("*")
          .eq("id", empresaId)
          .maybeSingle()
          .then(({ data }) => {
            empresa = data || null;
          })
          .catch((err) => {
            console.warn("Aviso ao carregar dados da empresa para o laudo:", err);
          }),
      );

      promessas.push(
        _supabase
          .from("ordens_servico")
          .select("*")
          .eq("empresa_id", empresaId)
          .eq("numero_os", currentOS)
          .maybeSingle()
          .then(({ data }) => {
            osHeader = data || null;
          })
          .catch((err) => {
            console.warn("Aviso ao carregar cabeçalho da OS para o laudo:", err);
          }),
      );
    }

    const fabricanteIds = Array.from(
      new Set(
        itens
          .filter((it) => !it?.fabricantes?.nome && !it?.fabricante_nome && !it?.fabricante && it?.fabricante_id)
          .map((it) => it.fabricante_id),
      ),
    );

    if (fabricanteIds.length > 0) {
      promessas.push(
        _supabase
          .from("fabricantes")
          .select("id, nome")
          .in("id", fabricanteIds)
          .then(({ data }) => {
            (data || []).forEach((fab) => {
              mapaFabricantes.set(String(fab.id), fab.nome || "");
            });
          })
          .catch((err) => {
            console.warn("Aviso ao carregar fabricantes para o laudo:", err);
          }),
      );
    }

    await Promise.all(promessas);
  }

  let clienteCadastro = null;
  if (
    _supabase &&
    empresaId &&
    osHeader &&
    (!osHeader.cliente_cnpj && !osHeader.cnpj_cliente && !osHeader.cliente_endereco && !osHeader.endereco_cliente)
  ) {
    try {
      if (osHeader.cliente_id) {
        const { data: cliById } = await _supabase
          .from("clientes")
          .select("*")
          .eq("empresa_id", empresaId)
          .eq("id", osHeader.cliente_id)
          .maybeSingle();
        if (cliById) clienteCadastro = cliById;
      }
      if (!clienteCadastro && osHeader.cod_cliente) {
        const { data: cliByCod } = await _supabase
          .from("clientes")
          .select("*")
          .eq("empresa_id", empresaId)
          .eq("codigo_cliente", osHeader.cod_cliente)
          .maybeSingle();
        if (cliByCod) clienteCadastro = cliByCod;
      }
      if (!clienteCadastro && osHeader.cliente) {
        const nomeBusca = String(osHeader.cliente).trim();
        const { data: cliByRazao } = await _supabase
          .from("clientes")
          .select("*")
          .eq("empresa_id", empresaId)
          .ilike("razao_social", nomeBusca)
          .limit(1)
          .maybeSingle();
        if (cliByRazao) {
          clienteCadastro = cliByRazao;
        } else {
          const { data: cliByFantasia } = await _supabase
            .from("clientes")
            .select("*")
            .eq("empresa_id", empresaId)
            .ilike("nome_fantasia", nomeBusca)
            .limit(1)
            .maybeSingle();
          if (cliByFantasia) clienteCadastro = cliByFantasia;
        }
      }
    } catch (err) {
      console.warn("Aviso ao complementar dados do cliente para o laudo:", err);
    }
  }

  // Metadados da empresa (alteram dinamicamente conforme o CNPJ logado)
  const nomeEmpresa =
    empresa?.razao_social ||
    empresa?.nome_fantasia ||
    window.sessionStorage.getItem("empresa_nome") ||
    "EMPRESA PRESTADORA DE SERVIÇOS";
  const nomeFantasiaCurto = empresa?.nome_fantasia || nomeEmpresa;
  const cnpjEmpresaFmt = formatarCnpj(
    empresa?.cnpj || window.sessionStorage.getItem("empresa_cnpj") || "",
  );
  const ieEmpresa = empresa?.ie || empresa?.inscricao_estadual || "";
  const regInmetroEmpresa = empresa?.registro_inmetro || empresa?.registro || "";
  const enderecoEmpresa = String(empresa?.endereco || "").trim();
  const cidadeEmpresaRaw = String(empresa?.cidade || "").trim();
  const cepEmpresa = String(empresa?.cep || "").trim();
  const telefoneEmpresa = String(empresa?.telefone || "").trim();
  const logoEmpresa = String(empresa?.logo || "").trim();

  // Metadados do cliente e emissão
  const nomeCliente =
    osHeader?.cliente ||
    clienteCadastro?.razao_social ||
    clienteCadastro?.nome_fantasia ||
    window.sessionStorage.getItem("os_cliente") ||
    "CLIENTE NÃO INFORMADO";
  const cnpjClienteRaw =
    osHeader?.cnpj_cliente ||
    osHeader?.cliente_cnpj ||
    osHeader?.cnpj ||
    clienteCadastro?.cpf_cnpj ||
    "";
  const cnpjClienteFmt = formatarCnpj(cnpjClienteRaw);
  const enderecoCadastroFmt = [clienteCadastro?.endereco, clienteCadastro?.cidade_uf]
    .filter(Boolean)
    .join(" - ");
  const enderecoCliente = String(
    osHeader?.endereco_cliente || osHeader?.endereco || enderecoCadastroFmt || "",
  ).trim();

  const cidadeDataCabecalho = formatarCidadeCabecalho(cidadeEmpresaRaw);
  const dataEmissaoExtenso = formatarDataExtenso(new Date());

  // Responsável operacional
  const responsavelInformado = String(responsavel || "").trim();
  const responsavelNome =
    (responsavelInformado && responsavelInformado !== "RESPONSÁVEL TÉCNICO"
      ? responsavelInformado
      : "") ||
    empresa?.responsavel_operacional ||
    empresa?.responsavel_tecnico ||
    responsavelInformado ||
    obterUsuarioAtivoNome() ||
    "RESPONSÁVEL OPERACIONAL";

  // Linha de documentação da empresa no rodapé
  const partesDocEmpresa = [];
  if (cnpjEmpresaFmt) partesDocEmpresa.push(`CNPJ: ${cnpjEmpresaFmt}`);
  if (ieEmpresa) partesDocEmpresa.push(`IE: ${ieEmpresa}`);
  if (regInmetroEmpresa) partesDocEmpresa.push(`Reg. Inmetro: ${regInmetroEmpresa}`);
  const linhaDocEmpresa = partesDocEmpresa.join(" - ");

  const linhaCidadeCepEmpresa = [
    cidadeEmpresaRaw ? cidadeEmpresaRaw.toUpperCase() : "",
    cepEmpresa ? `CEP: ${cepEmpresa}` : "",
  ]
    .filter(Boolean)
    .join(" - ");

  // Paginação limpa por folha A4 retrato
  const LINHAS_PAGINA_1 = 22;
  const LINHAS_PROXIMAS_PAGINAS = 26;
  const paginas = [];

  if (itens.length <= LINHAS_PAGINA_1) {
    paginas.push({ itensPagina: itens, inicioIndice: 0, ehPrimeira: true });
  } else {
    paginas.push({
      itensPagina: itens.slice(0, LINHAS_PAGINA_1),
      inicioIndice: 0,
      ehPrimeira: true,
    });
    for (let i = LINHAS_PAGINA_1; i < itens.length; i += LINHAS_PROXIMAS_PAGINAS) {
      paginas.push({
        itensPagina: itens.slice(i, i + LINHAS_PROXIMAS_PAGINAS),
        inicioIndice: i,
        ehPrimeira: false,
      });
    }
  }

  const colgroupHtml = `
    <colgroup>
      <col style="width: 3.6%;" />
      <col style="width: 8.2%;" />
      <col style="width: 8.4%;" />
      <col style="width: 11.4%;" />
      <col style="width: 5.0%;" />
      <col style="width: 7.4%;" />
      <col style="width: 8.0%;" />
      <col style="width: 6.4%;" />
      <col style="width: 8.0%;" />
      <col style="width: 8.0%;" />
      <col style="width: 5.4%;" />
      <col style="width: 15.2%;" />
      <col style="width: 2.5%;" />
      <col style="width: 2.5%;" />
    </colgroup>
  `;

  const theadPagina1Html = `
    <thead>
      <tr class="thead-row">
        <th></th>
        <th>Patrimônio</th>
        <th>Extintor</th>
        <th>Fabricante</th>
        <th>Ano</th>
        <th>Tipo<br>Agente<br>Extintor</th>
        <th>Capac.<br>Nominal<br>Kg/Lt.</th>
        <th>Capac.<br>Extintora</th>
        <th>Data<br>Recarga</th>
        <th>Prox.<br>Recarga</th>
        <th>Prox.<br>Retes</th>
        <th>Selo</th>
        <th class="col-pintura-th"><span>Pintura</span></th>
        <th class="col-arn-th">A<br>/<br>R<br>/<br>N</th>
      </tr>
    </thead>
  `;

  const logoBlocoHtml = logoEmpresa
    ? `<img src="${escaparHtml(logoEmpresa)}" alt="Logo" class="header-logo" />`
    : `<div class="header-logo-fallback">${escaparHtml(nomeFantasiaCurto)}</div>`;

  const cabecalhoPadraoHtml = `
    <table class="header-box">
      <tr>
        <td class="header-logo-cell">${logoBlocoHtml}</td>
        <td class="header-title-cell">
          LAUDO DE INSPEÇÃO, MANUTENÇÃO E RECARGA EM<br />
          EXTINTORES DE INCÊNDIO CONFORME NBR 12962
        </td>
      </tr>
    </table>
  `;

  const blocoIntroPagina1Html = `
    <div class="meta-top-right">
      <div class="relatorio-num">RELATÓRIO Nº: ${escaparHtml(currentOS)}</div>
      <div class="relatorio-data">${escaparHtml(cidadeDataCabecalho)} , ${escaparHtml(dataEmissaoExtenso)}</div>
    </div>
    <div class="declaracao-bloco">
      <p class="prezado">Prezado Senhor,</p>
      <p class="declaracao-texto">
        Declaramos para os devidos fins, que o(s) extintor(es) abaixo relacionado(s) encontra(m)-se dentro das normas
        técnicas para inspeção, manutenção e recarga em extintores de incêndio conforme normas técnicas do corpo de
        bombeiros, INMETRO (portaria 58/2022) e ABNT NBR 12962.
      </p>
    </div>
    <div class="cliente-bloco">
      <div class="cliente-nome">
        ${escaparHtml(nomeCliente)}${cnpjClienteFmt ? ` - CNPJ:${escaparHtml(cnpjClienteFmt)}` : ""}
      </div>
      ${enderecoCliente ? `<div class="cliente-endereco">${escaparHtml(enderecoCliente.toUpperCase())}</div>` : ""}
    </div>
  `;

  const rodapePadraoHtml = `
    <table class="footer-box">
      <tr>
        <td colspan="2" class="footer-legenda">
          LEGENDA: A = APROVADO / R = REPROVADO / N = NOVO
        </td>
      </tr>
      <tr>
        <td class="footer-empresa-cell">
          <div class="footer-empresa-nome">${escaparHtml(nomeEmpresa.toUpperCase())}</div>
          ${linhaDocEmpresa ? `<div>${escaparHtml(linhaDocEmpresa)}</div>` : ""}
          ${enderecoEmpresa ? `<div>${escaparHtml(enderecoEmpresa.toUpperCase())}</div>` : ""}
          ${linhaCidadeCepEmpresa ? `<div>${escaparHtml(linhaCidadeCepEmpresa)}</div>` : ""}
          ${telefoneEmpresa ? `<div>${escaparHtml(telefoneEmpresa)}</div>` : ""}
        </td>
        <td class="footer-resp-cell">
          <div class="resp-titulo">RESPONSÁVEL OPERACIONAL</div>
          <div class="resp-linha-assinatura">${escaparHtml(responsavelNome)}</div>
        </td>
      </tr>
    </table>
  `;

  const paginasHtml = paginas
    .map(({ itensPagina, inicioIndice, ehPrimeira }, pageIdx) => {
      const linhasHtml = itensPagina
        .map((item, idx) => {
          const numeroSequencial = inicioIndice + idx + 1;
          const patrimonio = item?.num_patrimonio ?? "";
          const extintor = item?.nr_cilindro ?? "";
          const fabricante = (
            item?.fabricantes?.nome ||
            item?.fabricante_nome ||
            item?.fabricante ||
            mapaFabricantes.get(String(item?.fabricante_id || "")) ||
            ""
          )
            .toString()
            .toUpperCase();
          const ano = item?.ano_fab ?? "";
          const tipoAgente = String(item?.tipo_carga || "").trim().toUpperCase();
          const capacNominal = formatarCapacidadeNominal(item?.capacidade, tipoAgente);
          const capacExtintora = String(
            item?.capacidade_extintora || item?.cap_extintora || "",
          ).trim();
          const dataRecarga = formatarMesAno(
            item?.data_selagem || item?.data_recarga || item?.created_at,
          );
          const proxRecarga = formatarMesAno(item?.prox_recarga);
          const proxReteste = item?.prox_reteste ?? "";
          const selo = item?.selo_inmetro ?? item?.num_selo ?? item?.selo ?? "";
          const pintura = obterPintura(item);
          const arn = mapearStatusSigla(item);

          return `
            <tr class="data-row">
              <td class="td-seq">${numeroSequencial}</td>
              <td class="td-center">${escaparHtml(patrimonio)}</td>
              <td class="td-center">${escaparHtml(extintor)}</td>
              <td class="td-center td-fab">${escaparHtml(fabricante)}</td>
              <td class="td-center">${escaparHtml(ano)}</td>
              <td class="td-center td-agente">${escaparHtml(tipoAgente)}</td>
              <td class="td-center">${escaparHtml(capacNominal)}</td>
              <td class="td-center">${escaparHtml(capacExtintora)}</td>
              <td class="td-center">${escaparHtml(dataRecarga)}</td>
              <td class="td-center">${escaparHtml(proxRecarga)}</td>
              <td class="td-reteste">${escaparHtml(proxReteste)}</td>
              <td class="td-selo">${escaparHtml(selo)}</td>
              <td class="td-center td-pintura">${escaparHtml(pintura)}</td>
              <td class="td-center td-arn">${escaparHtml(arn)}</td>
            </tr>
          `;
        })
        .join("");

      const classeUltima = pageIdx === paginas.length - 1 ? " sheet-last" : "";

      return `
        <section class="sheet${classeUltima}">
          <div class="sheet-body">
            ${cabecalhoPadraoHtml}
            ${ehPrimeira ? blocoIntroPagina1Html : '<div class="spacer-next-page"></div>'}
            <table class="items-table">
              ${colgroupHtml}
              ${ehPrimeira ? theadPagina1Html : ""}
              <tbody>
                ${linhasHtml}
              </tbody>
            </table>
          </div>
          <div class="sheet-footer">
            ${rodapePadraoHtml}
          </div>
        </section>
      `;
    })
    .join("");

  const htmlFinal = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Laudo Técnico - OS ${escaparHtml(currentOS)}</title>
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

    html, body {
      margin: 0;
      padding: 0;
      font-family: Arial, Helvetica, sans-serif;
      color: #000;
      background: #e2e8f0;
    }

    .toolbar {
      position: sticky;
      top: 0;
      z-index: 50;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 18px;
      background: #0f172a;
      color: #f8fafc;
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
    }

    .toolbar-info {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }

    .toolbar-actions {
      display: flex;
      gap: 8px;
    }

    .btn-toolbar {
      border: 0;
      border-radius: 6px;
      padding: 7px 14px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }

    .btn-close {
      background: #334155;
      color: #f8fafc;
    }

    .btn-print {
      background: #059669;
      color: #ffffff;
    }

    .sheets-wrapper {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
      padding: 18px 12px 32px;
    }

    .sheet {
      width: 210mm;
      min-height: 297mm;
      padding: 7mm 8mm;
      background: #ffffff;
      box-shadow: 0 8px 28px rgba(15, 23, 42, 0.18);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }

    .sheet-body {
      width: 100%;
    }

    .sheet-footer {
      width: 100%;
      margin-top: auto;
      padding-top: 8mm;
    }

    .header-box {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #000;
      table-layout: fixed;
    }

    .header-logo-cell {
      width: 24%;
      height: 54px;
      border-right: 1px solid #000;
      text-align: center;
      vertical-align: middle;
      padding: 3px 5px;
    }

    .header-logo {
      max-width: 100%;
      max-height: 46px;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }

    .header-logo-fallback {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      line-height: 1.2;
      word-break: break-word;
    }

    .header-title-cell {
      width: 76%;
      text-align: center;
      vertical-align: middle;
      font-size: 12.5px;
      font-weight: 700;
      line-height: 1.3;
      padding: 6px 10px;
      text-transform: uppercase;
    }

    .meta-top-right {
      text-align: right;
      margin-top: 4px;
    }

    .relatorio-num {
      font-size: 11px;
      font-weight: 700;
      line-height: 1.25;
    }

    .relatorio-data {
      font-size: 11px;
      font-weight: 400;
      line-height: 1.25;
    }

    .declaracao-bloco {
      margin-top: 12px;
      font-size: 10.5px;
      line-height: 1.35;
    }

    .prezado {
      margin: 0 0 5px 0;
    }

    .declaracao-texto {
      margin: 0;
    }

    .cliente-bloco {
      margin-top: 3px;
      margin-bottom: 12px;
      font-size: 10.5px;
      line-height: 1.32;
    }

    .cliente-nome {
      font-weight: 700;
    }

    .cliente-endereco {
      font-weight: 400;
    }

    .spacer-next-page {
      height: 5mm;
    }

    .items-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 9.5px;
    }

    .items-table th,
    .items-table td {
      border: 1px solid #000;
      padding: 1.5px 2px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .thead-row th {
      height: 52px;
      vertical-align: bottom;
      text-align: center;
      font-weight: 400;
      font-size: 8.8px;
      line-height: 1.15;
      white-space: normal;
      padding-bottom: 3px;
    }

    .col-pintura-th {
      padding: 2px 0 !important;
      vertical-align: middle !important;
    }

    .col-pintura-th span {
      display: inline-block;
      writing-mode: vertical-rl;
      transform: rotate(180deg);
      font-size: 8.5px;
      line-height: 1;
    }

    .col-arn-th {
      font-size: 8px !important;
      line-height: 1.05 !important;
      padding-bottom: 2px !important;
    }

    .data-row td {
      height: 18px;
      vertical-align: middle;
      font-size: 9.5px;
    }

    .td-seq {
      text-align: left;
      padding-left: 3px !important;
    }

    .td-center {
      text-align: center;
    }

    .td-fab {
      font-size: 8.8px !important;
    }

    .td-agente {
      font-size: 7.4px !important;
    }

    .td-reteste {
      text-align: left;
      padding-left: 3px !important;
    }

    .td-selo {
      text-align: right;
      padding-right: 4px !important;
    }

    .td-pintura,
    .td-arn {
      font-size: 9px !important;
      padding: 1px !important;
    }

    .footer-box {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #000;
      table-layout: fixed;
    }

    .footer-legenda {
      border-bottom: 1px solid #000;
      padding: 2px 5px;
      font-size: 8.8px;
      text-align: left;
    }

    .footer-empresa-cell {
      width: 60%;
      border-right: 1px solid #000;
      padding: 4px 8px 6px;
      text-align: center;
      vertical-align: middle;
      font-size: 9.2px;
      line-height: 1.32;
    }

    .footer-empresa-nome {
      font-weight: 700;
    }

    .footer-resp-cell {
      width: 40%;
      padding: 12px 14px 8px;
      text-align: center;
      vertical-align: top;
      font-size: 9px;
    }

    .resp-titulo {
      text-decoration: underline;
      margin-bottom: 24px;
    }

    .resp-linha-assinatura {
      border-top: 1px solid #000;
      width: 92%;
      margin: 0 auto;
      padding-top: 3px;
    }

    @media print {
      body {
        background: #ffffff;
      }

      .no-print {
        display: none !important;
      }

      .sheets-wrapper {
        display: block;
        padding: 0;
        gap: 0;
      }

      .sheet {
        width: 100%;
        min-height: 279mm;
        height: 279mm;
        padding: 0;
        margin: 0;
        box-shadow: none;
        page-break-after: always;
        break-after: page;
      }

      .sheet.sheet-last {
        page-break-after: auto;
        break-after: auto;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <div class="toolbar-info">
      Laudo Técnico NBR 12962 — OS Nº ${escaparHtml(currentOS)} (${itens.length} ${itens.length === 1 ? "item" : "itens"} · ${paginas.length} ${paginas.length === 1 ? "página" : "páginas"})
    </div>
    <div class="toolbar-actions">
      <button type="button" class="btn-toolbar btn-close" onclick="window.close()">Fechar</button>
      <button type="button" class="btn-toolbar btn-print" onclick="window.print()">Imprimir / Salvar PDF</button>
    </div>
  </div>
  <div class="sheets-wrapper">
    ${paginasHtml}
  </div>
</body>
</html>`;

  const janelaImpressao = window.open("", "", "width=1100,height=900");
  if (!janelaImpressao) {
    alert("⚠️ O navegador bloqueou a janela do laudo. Libere pop-ups para este site.");
    return;
  }

  janelaImpressao.document.open();
  janelaImpressao.document.write(htmlFinal);
  janelaImpressao.document.close();
}

window.gerarRelatorioSaida = gerarRelatorioSaida;
