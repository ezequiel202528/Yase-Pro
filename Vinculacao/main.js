import { supabaseClient } from "./bancoVincula.js";

const MESES_PT = [
  "JANEIRO",
  "FEVEREIRO",
  "MARÇO",
  "ABRIL",
  "MAIO",
  "JUNHO",
  "JULHO",
  "AGOSTO",
  "SETEMBRO",
  "OUTUBRO",
  "NOVEMBRO",
  "DEZEMBRO",
];

let empresaIdAtiva = null;
let todosExtintores = [];
let extintoresFiltrados = [];
let selecionadosIds = new Set();
let clientesCadastrados = [];
let ordensEmpresa = [];
let todosItensResumoEmpresa = [];

window._supabase = supabaseClient;

function escaparHtml(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function mostrarToast(mensagem, tipo = "sucesso") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  const cor =
    tipo === "sucesso"
      ? "bg-emerald-950/90 text-emerald-400 border-emerald-500/30"
      : "bg-red-950/90 text-red-400 border-red-500/30";
  toast.className = `pointer-events-auto flex items-center gap-3 px-5 py-3.5 rounded-2xl border shadow-2xl backdrop-blur-md text-xs font-black ${cor}`;
  toast.textContent = mensagem;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3800);
}

function alternarAside(abrir) {
  const aside = document.getElementById("menuAside");
  const backdrop = document.getElementById("backdropAside");
  if (!aside || !backdrop) return;
  aside.classList.toggle("-translate-x-full", !abrir);
  backdrop.classList.toggle("hidden", !abrir);
}

async function carregarUsuarioLogadoAside() {
  const nomeEl = document.getElementById("nomeUsuarioLogado");
  const cargoEl = document.getElementById("cargoUsuarioLogado");
  const avatarEl = document.getElementById("avatarUsuarioLogado");
  if (!nomeEl || !cargoEl || !avatarEl) return;

  const usuarioObj = window.YaseSession?.getUnitUser?.() || {};
  const nomeFinal = (
    usuarioObj.nome_completo ||
    usuarioObj.nome ||
    sessionStorage.getItem("nome_operador") ||
    "Usuário Logado"
  ).trim();
  const cargoFinal = (
    usuarioObj.cargo ||
    usuarioObj.nivel_permissao ||
    usuarioObj.perfil ||
    "Equipe Oficina"
  ).trim();

  const partes = nomeFinal.split(/\s+/).filter(Boolean);
  const iniciais =
    partes.length > 1
      ? (partes[0][0] + partes[partes.length - 1][0]).toUpperCase()
      : nomeFinal.slice(0, 2).toUpperCase();

  nomeEl.textContent = nomeFinal;
  cargoEl.textContent = cargoFinal;
  avatarEl.textContent = iniciais || "US";
}

function formatarDataSimplesBR(valor) {
  if (!valor) return "";
  const s = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [ano, mes, dia] = s.slice(0, 10).split("-");
    return `${dia}/${mes}/${ano}`;
  }
  return s;
}

function ehErroColunaAusente(error) {
  if (!error) return false;
  const code = String(error.code || "").toUpperCase();
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the")
  );
}

function sugerirProximoNumeroOS() {
  const nums = ordensEmpresa
    .map((o) => Number.parseInt(String(o.numero_os || "").replace(/\D/g, ""), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  return nums.length > 0 ? String(Math.max(...nums) + 1) : "1";
}

function preencherDefaultsNovaOsVinculo() {
  const inputOs = document.getElementById("inputNovaOsNumero");
  const selectMes = document.getElementById("selectMesNovaOs");
  if (inputOs && !inputOs.value.trim()) {
    inputOs.value = sugerirProximoNumeroOS();
  }
  if (selectMes && !selectMes.value) {
    selectMes.value = MESES_PT[new Date().getMonth()] || "JANEIRO";
  }
}

async function carregarClientesECargasBase() {
  if (!empresaIdAtiva) return;

  try {
    const [clientesRes, osRes] = await Promise.all([
      supabaseClient
        .from("clientes")
        .select("*")
        .eq("empresa_id", empresaIdAtiva)
        .neq("ativo", false)
        .order("razao_social", { ascending: true }),
      supabaseClient
        .from("ordens_servico")
        .select("*")
        .eq("empresa_id", empresaIdAtiva)
        .order("data_abertura", { ascending: false }),
    ]);

    clientesCadastrados = clientesRes.error ? [] : clientesRes.data || [];
    ordensEmpresa = osRes.error ? [] : osRes.data || [];
  } catch (err) {
    console.warn("Aviso ao carregar base de clientes/OS:", err);
  }

  preencherSelectClientesVinculo();
  preencherDefaultsNovaOsVinculo();
}

function preencherSelectClientesVinculo() {
  const select = document.getElementById("selectClienteVinculo");
  if (!select) return;

  const valorAtual = select.value;
  select.innerHTML = '<option value="">Selecione um cliente cadastrado...</option>';

  clientesCadastrados.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.id;
    const nome = c.nome_fantasia || c.razao_social || "";
    const cod = c.codigo_cliente ? `[${c.codigo_cliente}] ` : "";
    const doc = c.cpf_cnpj ? ` (${c.cpf_cnpj})` : "";
    opt.textContent = `${cod}${nome}${doc}`;
    select.appendChild(opt);
  });

  if (valorAtual && clientesCadastrados.some((c) => String(c.id) === String(valorAtual))) {
    select.value = valorAtual;
  }
  aoSelecionarClienteVinculo();
}

function buscarOrdensDoCliente(cliente) {
  if (!cliente) return [];
  const nomeRazao = String(cliente.razao_social || "").trim().toUpperCase();
  const nomeFantasia = String(cliente.nome_fantasia || "").trim().toUpperCase();

  return ordensEmpresa.filter((os) => {
    if (os.cliente_id && String(os.cliente_id) === String(cliente.id)) return true;
    if (
      cliente.codigo_cliente &&
      os.cod_cliente &&
      Number(os.cod_cliente) === Number(cliente.codigo_cliente)
    ) {
      return true;
    }
    const osCli = String(os.cliente || "").trim().toUpperCase();
    return Boolean(osCli && (osCli === nomeRazao || osCli === nomeFantasia));
  });
}

function aoSelecionarClienteVinculo() {
  const clienteId = document.getElementById("selectClienteVinculo")?.value || "";
  const selectOs = document.getElementById("selectOsExistenteCliente");
  if (!selectOs) return;

  const cliente = clientesCadastrados.find((c) => String(c.id) === String(clienteId));
  if (!cliente) {
    selectOs.innerHTML = '<option value="">Selecione um cliente primeiro...</option>';
    return;
  }

  const ordensCli = buscarOrdensDoCliente(cliente);
  if (ordensCli.length === 0) {
    selectOs.innerHTML = '<option value="">Nenhuma OS vinculada a este cliente ainda</option>';
    return;
  }

  selectOs.innerHTML = '<option value="">Selecione a OS do cliente...</option>';
  ordensCli.forEach((os) => {
    const opt = document.createElement("option");
    opt.value = os.id;
    opt.textContent = `OS #${os.numero_os} — ${os.mes_referencia || ""} (${os.status || "ABERTA"})`;
    selectOs.appendChild(opt);
  });
}

function alternarModoOsVinculo() {
  const modo = document.getElementById("modoOsVinculo")?.value || "NOVA_OS";
  document.getElementById("boxNovaOsVinculo")?.classList.toggle("hidden", modo !== "NOVA_OS");
  document.getElementById("boxOsExistenteVinculo")?.classList.toggle("hidden", modo !== "OS_EXISTENTE");
}

async function carregarExtintores() {
  const overlay = document.getElementById("loadingOverlay");
  const tbody = document.getElementById("tableBody");
  if (overlay) overlay.classList.replace("hidden", "flex");

  try {
    if (!empresaIdAtiva) throw new Error("Empresa não identificada na sessão.");

    const escopo = document.getElementById("filtroVinculoEscopo")?.value || "SEM_VINCULO";

    await carregarClientesECargasBase();

    const tamanhoPagina = 1000;
    const listaBruta = [];
    let offset = 0;

    while (true) {
      let query = supabaseClient
        .from("itens_os")
        .select("*")
        .eq("empresa_id", empresaIdAtiva)
        .order("created_at", { ascending: false })
        .range(offset, offset + tamanhoPagina - 1);

      const { data, error } = await query;
      if (error) throw error;

      const lote = data || [];
      listaBruta.push(...lote);
      if (lote.length < tamanhoPagina || listaBruta.length >= 3000) break;
      offset += tamanhoPagina;
    }

    todosItensResumoEmpresa = listaBruta;

    // Busca fabricantes para exibição amigável
    const fabIds = Array.from(new Set(listaBruta.map((i) => i.fabricante_id).filter(Boolean)));
    const fabMap = new Map();
    if (fabIds.length > 0) {
      const { data: fabs } = await supabaseClient
        .from("fabricantes")
        .select("id, nome")
        .in("id", fabIds);
      (fabs || []).forEach((f) => fabMap.set(String(f.id), f.nome || ""));
    }

    const osPorNumero = new Map(
      ordensEmpresa.map((o) => [String(o.numero_os || "").trim(), o]),
    );
    const cliPorId = new Map(clientesCadastrados.map((c) => [String(c.id), c]));

    const itensMapeados = listaBruta.map((item, idx) => {
      const osObj = osPorNumero.get(String(item.os_number || "").trim());
      const cliDireto = item.cliente_id ? cliPorId.get(String(item.cliente_id)) : null;
      const cliDaOs = osObj?.cliente_id ? cliPorId.get(String(osObj.cliente_id)) : null;
      const clienteVinculadoNome =
        cliDireto?.nome_fantasia ||
        cliDireto?.razao_social ||
        cliDaOs?.nome_fantasia ||
        cliDaOs?.razao_social ||
        "";

      const temVinculoCliente = Boolean(
        item.cliente_id || osObj?.cliente_id || item.carga_id,
      );

      return {
        ...item,
        _seqVisual: idx + 1,
        _fabricanteNome: (
          fabMap.get(String(item.fabricante_id || "")) ||
          item.fabricante ||
          "-"
        ).toUpperCase(),
        _vinculoLabel:
          clienteVinculadoNome ||
          (item.carga_id ? `NF ${item.nota_fiscal || "Vinculada"}` : "Sem Vínculo"),
        _temVinculo: temVinculoCliente,
      };
    });

    todosExtintores =
      escopo === "SEM_VINCULO"
        ? itensMapeados.filter((i) => !i._temVinculo)
        : itensMapeados;

    const idsSet = new Set(todosExtintores.map((i) => String(i.id)));
    selecionadosIds.forEach((id) => {
      if (!idsSet.has(id)) selecionadosIds.delete(id);
    });

    popularSelectsFiltros();
    aplicarFiltros();
    renderizarOsPorCliente();
  } catch (err) {
    console.error("Erro ao carregar extintores:", err);
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="15" class="p-8 text-center text-red-400">Erro ao carregar: ${escaparHtml(err.message || "")}</td></tr>`;
    }
  } finally {
    if (overlay) overlay.classList.replace("flex", "hidden");
  }
}

function popularSelectsFiltros() {
  const selTipo = document.getElementById("filtroTipo");
  const selCap = document.getElementById("filtroCap");
  if (!selTipo || !selCap) return;

  const tipoAtual = selTipo.value;
  const capAtual = selCap.value;

  const tipos = Array.from(
    new Set(todosExtintores.map((i) => String(i.tipo_carga || "").trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  const caps = Array.from(
    new Set(todosExtintores.map((i) => String(i.capacidade || "").trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  selTipo.innerHTML = '<option value="">Todos</option>';
  tipos.forEach((t) => {
    const o = document.createElement("option");
    o.value = t;
    o.textContent = t;
    selTipo.appendChild(o);
  });
  selTipo.value = tipos.includes(tipoAtual) ? tipoAtual : "";

  selCap.innerHTML = '<option value="">Todas</option>';
  caps.forEach((c) => {
    const o = document.createElement("option");
    o.value = c;
    o.textContent = c;
    selCap.appendChild(o);
  });
  selCap.value = caps.includes(capAtual) ? capAtual : "";
}

function aplicarFiltros() {
  const seloDeStr = document.getElementById("filtroSeloDe")?.value.trim() || "";
  const seloAteStr = document.getElementById("filtroSeloAte")?.value.trim() || "";
  const seloDe = seloDeStr ? Number.parseInt(seloDeStr.replace(/\D/g, ""), 10) : null;
  const seloAte = seloAteStr ? Number.parseInt(seloAteStr.replace(/\D/g, ""), 10) : null;

  const codBarras = (document.getElementById("filtroCodBarras")?.value || "").trim().toLowerCase();
  const cilindro = (document.getElementById("filtroCilindro")?.value || "").trim().toLowerCase();
  const patrimonio = (document.getElementById("filtroPatrimonio")?.value || "").trim().toLowerCase();
  const osNum = (document.getElementById("filtroOS")?.value || "").trim().toLowerCase();
  const tipo = (document.getElementById("filtroTipo")?.value || "").trim();
  const cap = (document.getElementById("filtroCap")?.value || "").trim();
  const recDe = document.getElementById("filtroRecargaDe")?.value || "";
  const recAte = document.getElementById("filtroRecargaAte")?.value || "";
  const mostSemSelo = document.getElementById("filtroSemSelo")?.checked ?? true;

  extintoresFiltrados = todosExtintores.filter((item) => {
    const seloRaw = String(item.selo_inmetro ?? "").trim();
    const seloNum = seloRaw ? Number.parseInt(seloRaw.replace(/\D/g, ""), 10) : null;

    if (!mostSemSelo && !seloRaw) return false;
    if (seloDe !== null && (seloNum === null || seloNum < seloDe)) return false;
    if (seloAte !== null && (seloNum === null || seloNum > seloAte)) return false;

    if (codBarras && !String(item.cod_barras || "").toLowerCase().includes(codBarras)) return false;
    if (cilindro && !String(item.nr_cilindro || "").toLowerCase().includes(cilindro)) return false;
    if (patrimonio && !String(item.num_patrimonio || "").toLowerCase().includes(patrimonio)) return false;
    if (osNum && !String(item.os_number || "").toLowerCase().includes(osNum)) return false;
    if (tipo && String(item.tipo_carga || "").trim() !== tipo) return false;
    if (cap && String(item.capacidade || "").trim() !== cap) return false;

    if (recDe || recAte) {
      const recStr = String(item.prox_recarga || "").slice(0, 10);
      if (!recStr) return false;
      if (recDe && recStr < recDe) return false;
      if (recAte && recStr > recAte) return false;
    }
    return true;
  });

  renderizarTabela();
  renderizarResumo();
}

function limparFiltros() {
  [
    "filtroSeloDe",
    "filtroSeloAte",
    "filtroCodBarras",
    "filtroCilindro",
    "filtroPatrimonio",
    "filtroOS",
    "filtroTipo",
    "filtroCap",
    "filtroRecargaDe",
    "filtroRecargaAte",
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const chk = document.getElementById("filtroSemSelo");
  if (chk) chk.checked = true;
  aplicarFiltros();
}

function toggleSelecao(id) {
  const idStr = String(id);
  if (selecionadosIds.has(idStr)) selecionadosIds.delete(idStr);
  else selecionadosIds.add(idStr);
  renderizarTabela();
  renderizarResumo();
}

function marcarTodos(selecionar) {
  if (selecionar) {
    extintoresFiltrados.forEach((i) => selecionadosIds.add(String(i.id)));
  } else {
    extintoresFiltrados.forEach((i) => selecionadosIds.delete(String(i.id)));
  }
  renderizarTabela();
  renderizarResumo();
}

function renderizarTabela() {
  const tbody = document.getElementById("tableBody");
  if (!tbody) return;

  const selEl = document.getElementById("selectedCount");
  const totEl = document.getElementById("totalCount");
  if (selEl) selEl.textContent = String(selecionadosIds.size);
  if (totEl) totEl.textContent = String(extintoresFiltrados.length);

  if (extintoresFiltrados.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="15" class="p-8 text-center text-slate-400">Nenhum extintor encontrado para este filtro.</td></tr>';
    return;
  }

  tbody.innerHTML = extintoresFiltrados
    .map((item, idx) => {
      const idStr = String(item.id);
      const marcado = selecionadosIds.has(idStr);
      const statusUpper = String(item.status_servico || item.status || "APROVADO").toUpperCase();
      const seloExibir =
        item.selo_inmetro !== null && item.selo_inmetro !== undefined && item.selo_inmetro !== ""
          ? `${item.prefixo_selo ? item.prefixo_selo + "-" : ""}${item.selo_inmetro}`
          : "";

      const badgeStatus =
        statusUpper === "NOVO"
          ? '<span class="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[9px] font-black">NOVO</span>'
          : statusUpper.includes("REPROV") || statusUpper === "INUTILIZADO"
            ? '<span class="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30 text-[9px] font-black">REPROV</span>'
            : '<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-black">APROV</span>';

      const rowClasses = marcado
        ? "bg-emerald-500/15 hover:bg-emerald-500/20 text-white"
        : idx % 2 === 0
          ? "bg-slate-950/30 hover:bg-slate-800/60"
          : "bg-slate-900/40 hover:bg-slate-800/60";

      const flagHtml = marcado
        ? '<i class="fa-solid fa-flag text-emerald-400 text-sm"></i>'
        : '<i class="fa-regular fa-flag text-slate-600 group-hover:text-slate-400 text-xs"></i>';

      const badgeVinculo = item._temVinculo
        ? `<span class="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold">${escaparHtml(item._vinculoLabel)}</span>`
        : `<span class="text-slate-500 italic text-[10px]">Sem vínculo</span>`;

      return `
        <tr onclick="toggleSelecao('${escaparHtml(idStr)}')" class="group cursor-pointer transition-colors ${rowClasses}">
          <td class="p-2 text-center border-r border-slate-800/70">${flagHtml}</td>
          <td class="p-2 font-bold text-indigo-300">${escaparHtml(item.os_number || "-")}</td>
          <td class="p-2 text-slate-400">${item._seqVisual}</td>
          <td class="p-2 font-bold text-white">${escaparHtml(item.nr_cilindro || "-")}</td>
          <td class="p-2 text-slate-300">${escaparHtml(item.ano_fab || "-")}</td>
          <td class="p-2 text-slate-300">${escaparHtml(item._fabricanteNome)}</td>
          <td class="p-2 font-semibold text-amber-300">${escaparHtml(item.tipo_carga || "-")}</td>
          <td class="p-2 text-slate-200">${escaparHtml(item.capacidade || "-")}</td>
          <td class="p-2 text-slate-400 font-mono text-[11px]">${escaparHtml(item.cod_barras || "-")}</td>
          <td class="p-2 text-slate-300">${escaparHtml(item.num_patrimonio || "")}</td>
          <td class="p-2 text-slate-300">${escaparHtml(formatarDataSimplesBR(item.prox_recarga))}</td>
          <td class="p-2 text-slate-300">${escaparHtml(item.prox_reteste || "")}</td>
          <td class="p-2 text-right font-black text-amber-400">${escaparHtml(seloExibir)}</td>
          <td class="p-2">${badgeVinculo}</td>
          <td class="p-2 text-center">${badgeStatus}</td>
        </tr>
      `;
    })
    .join("");
}

function renderizarResumo() {
  const tbody = document.getElementById("tabelaResumoBody");
  if (!tbody) return;

  const base =
    selecionadosIds.size > 0
      ? todosExtintores.filter((i) => selecionadosIds.has(String(i.id)))
      : extintoresFiltrados;

  if (base.length === 0) {
    tbody.innerHTML = '<tr><td colspan="3" class="px-2.5 py-3 text-center text-slate-500">Sem itens</td></tr>';
    return;
  }

  const grupos = new Map();
  base.forEach((it) => {
    const chave = `${String(it.tipo_carga || "-").trim()}|||${String(it.capacidade || "-").trim()}`;
    grupos.set(chave, (grupos.get(chave) || 0) + 1);
  });

  tbody.innerHTML = Array.from(grupos.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([chave, qtd]) => {
      const [tipo, cap] = chave.split("|||");
      return `
        <tr>
          <td class="px-2.5 py-1 text-center font-black text-amber-400">${qtd}</td>
          <td class="px-2.5 py-1 font-bold text-white">${escaparHtml(tipo)}</td>
          <td class="px-2.5 py-1 text-slate-300">${escaparHtml(cap)}</td>
        </tr>
      `;
    })
    .join("");
}

async function vincularSelecionadosAoCliente() {
  if (selecionadosIds.size === 0) {
    return mostrarToast("Marque os extintores com a bandeirinha antes de vincular.", "erro");
  }

  const clienteId = document.getElementById("selectClienteVinculo")?.value || "";
  const cliente = clientesCadastrados.find((c) => String(c.id) === String(clienteId));
  if (!cliente) {
    return mostrarToast("Selecione um cliente cadastrado na lista.", "erro");
  }

  const modoOs = document.getElementById("modoOsVinculo")?.value || "NOVA_OS";
  const selecionados = todosExtintores.filter((i) => selecionadosIds.has(String(i.id)));
  const idsItens = selecionados.map((i) => i.id);
  const nomeClienteExib = (cliente.nome_fantasia || cliente.razao_social || "").toUpperCase();
  const enderecoClienteFmt = [cliente.endereco, cliente.cidade_uf].filter(Boolean).join(" - ");

  const btn = document.getElementById("btnVincular");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch animate-spin"></i> Vinculando...';
  }

  try {
    let numeroOsDestino = "";
    let registrarCarga = true;

    if (modoOs === "OS_EXISTENTE") {
      const osId = document.getElementById("selectOsExistenteCliente")?.value || "";
      const osObj = ordensEmpresa.find((o) => String(o.id) === String(osId));
      if (!osObj) {
        return mostrarToast("Selecione uma OS existente deste cliente.", "erro");
      }
      numeroOsDestino = String(osObj.numero_os);
      registrarCarga = Boolean(document.getElementById("chkRegistrarCargaOsExistente")?.checked);

      // Garante vínculo da OS com cliente_id caso seja OS antiga sem cliente_id
      if (!osObj.cliente_id) {
        const { error: errUpdOs } = await supabaseClient
          .from("ordens_servico")
          .update({
            cliente_id: cliente.id,
            cod_cliente: cliente.codigo_cliente || osObj.cod_cliente || 0,
            cliente: nomeClienteExib,
            cliente_cnpj: cliente.cpf_cnpj || null,
            cliente_endereco: enderecoClienteFmt || null,
          })
          .eq("empresa_id", empresaIdAtiva)
          .eq("id", osObj.id);
        if (errUpdOs && !ehErroColunaAusente(errUpdOs)) {
          console.warn("Aviso ao atualizar cliente_id na OS:", errUpdOs.message);
        }
      }
    } else {
      numeroOsDestino = document.getElementById("inputNovaOsNumero")?.value.trim() || "";
      const mesRef = (document.getElementById("selectMesNovaOs")?.value || "").trim().toUpperCase();
      registrarCarga = Boolean(document.getElementById("chkRegistrarCargaVinculo")?.checked);

      if (!numeroOsDestino || !mesRef) {
        return mostrarToast("Informe o Nº da Nova OS e o Mês de Referência.", "erro");
      }

      const osJaExiste = ordensEmpresa.find(
        (o) => String(o.numero_os || "").trim() === numeroOsDestino,
      );
      if (!osJaExiste) {
        const payloadNovaOS = {
          empresa_id: empresaIdAtiva,
          numero_os: numeroOsDestino,
          cod_cliente: cliente.codigo_cliente || 0,
          cliente: nomeClienteExib,
          cliente_id: cliente.id,
          cliente_cnpj: cliente.cpf_cnpj || null,
          cliente_endereco: enderecoClienteFmt || null,
          mes_referencia: mesRef,
          status: "ABERTA",
          data_abertura: new Date().toISOString(),
        };

        let resOs = await supabaseClient.from("ordens_servico").insert([payloadNovaOS]);
        if (resOs.error && ehErroColunaAusente(resOs.error)) {
          resOs = await supabaseClient.from("ordens_servico").insert([
            {
              empresa_id: payloadNovaOS.empresa_id,
              numero_os: payloadNovaOS.numero_os,
              cod_cliente: payloadNovaOS.cod_cliente,
              cliente: payloadNovaOS.cliente,
              mes_referencia: payloadNovaOS.mes_referencia,
              status: "ABERTA",
              data_abertura: payloadNovaOS.data_abertura,
            },
          ]);
        }
        if (resOs.error) throw resOs.error;
      }
    }

    // Opcional: cria carga vinculada no Controle de Cargas para retirar da fila de avulsos
    let cargaIdCriada = null;
    const nfCarga = `OS-${numeroOsDestino}`;

    if (registrarCarga) {
      const resumoMap = new Map();
      selecionados.forEach((it) => {
        const mod = [it.tipo_carga, it.capacidade].filter(Boolean).join(" ").trim() || "Extintor";
        resumoMap.set(mod, (resumoMap.get(mod) || 0) + 1);
      });
      const itensResumo = Array.from(resumoMap.entries()).map(([tipo, qtd]) => ({ tipo, qtd }));

      const payloadCarga = {
        empresa_id: empresaIdAtiva,
        vendedor_id: null,
        vendedor_nome: "Vinculação de Clientes",
        nota_fiscal: nfCarga,
        cliente: nomeClienteExib,
        cliente_id: cliente.id,
        itens: itensResumo,
        status: "concluido",
        data_criacao: new Date().toISOString(),
        data_conclusao_oficina: new Date().toISOString(),
      };

      let resCarga = await supabaseClient
        .from("cargas_demandas")
        .insert([payloadCarga])
        .select()
        .single();

      if (resCarga.error && ehErroColunaAusente(resCarga.error)) {
        const { cliente_id: _omitted, ...semClienteId } = payloadCarga;
        resCarga = await supabaseClient
          .from("cargas_demandas")
          .insert([semClienteId])
          .select()
          .single();
      }
      if (!resCarga.error && resCarga.data) {
        cargaIdCriada = resCarga.data.id;
      }
    }

    // Atualiza os itens selecionados vinculando à OS do cliente (e cliente_id / carga_id)
    for (let i = 0; i < idsItens.length; i += 200) {
      const bloco = idsItens.slice(i, i + 200);
      const updatePayload = {
        os_number: numeroOsDestino,
        cliente_id: cliente.id,
      };
      if (cargaIdCriada) {
        updatePayload.carga_id = cargaIdCriada;
        updatePayload.nota_fiscal = nfCarga;
      }

      let resItens = await supabaseClient
        .from("itens_os")
        .update(updatePayload)
        .eq("empresa_id", empresaIdAtiva)
        .in("id", bloco);

      if (resItens.error && ehErroColunaAusente(resItens.error)) {
        const { cliente_id: _omitted, ...semCliId } = updatePayload;
        resItens = await supabaseClient
          .from("itens_os")
          .update(semCliId)
          .eq("empresa_id", empresaIdAtiva)
          .in("id", bloco);
      }

      if (resItens.error) throw resItens.error;
    }

    mostrarToast(`${idsItens.length} extintor(es) vinculados à OS #${numeroOsDestino} (${nomeClienteExib})!`);
    selecionadosIds.clear();
    document.getElementById("inputNovaOsNumero").value = "";
    await carregarExtintores();
  } catch (err) {
    console.error("Erro ao vincular extintores ao cliente:", err);
    mostrarToast("Erro ao vincular: " + (err.message || "Falha"), "erro");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-flag"></i> Vincular Selecionados ao Cliente &amp; OS';
    }
  }
}

// ==========================================
// ABA 2: OS POR CLIENTE
// ==========================================

function alternarAbaVinculacao(aba) {
  const painelVinculo = document.getElementById("painelVincularExtintores");
  const painelOsCli = document.getElementById("painelOsPorCliente");
  const btnVinculo = document.getElementById("btnAbaVincular");
  const btnOsCli = document.getElementById("btnAbaOsClientes");

  const ehOsClientes = aba === "os-clientes";
  painelVinculo?.classList.toggle("hidden", ehOsClientes);
  painelOsCli?.classList.toggle("hidden", !ehOsClientes);

  if (btnVinculo && btnOsCli) {
    btnVinculo.className = !ehOsClientes
      ? "px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-amber-500/20"
      : "px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-black text-xs uppercase tracking-wider flex items-center gap-2 border border-white/10";

    btnOsCli.className = ehOsClientes
      ? "px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-amber-500/20"
      : "px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-black text-xs uppercase tracking-wider flex items-center gap-2 border border-white/10";
  }

  if (ehOsClientes) {
    renderizarOsPorCliente();
  }
}

async function carregarDadosOsPorCliente() {
  await carregarExtintores();
  renderizarOsPorCliente();
}

function renderizarOsPorCliente() {
  const container = document.getElementById("listaOsPorClienteContainer");
  const badge = document.getElementById("badgeQtdClientesComOs");
  if (!container) return;

  const termo = (document.getElementById("buscaOsPorCliente")?.value || "").trim().toLowerCase();

  // Conta itens por OS
  const qtdPorOs = new Map();
  todosItensResumoEmpresa.forEach((it) => {
    const num = String(it.os_number || "").trim();
    if (num) qtdPorOs.set(num, (qtdPorOs.get(num) || 0) + 1);
  });

  const gruposClientes = clientesCadastrados
    .map((cli) => {
      const ordens = buscarOrdensDoCliente(cli);
      return { cliente: cli, ordens };
    })
    .filter(({ cliente, ordens }) => {
      if (!termo) return ordens.length > 0 || clientesCadastrados.length <= 30;
      const texto = [
        cliente.codigo_cliente,
        cliente.razao_social,
        cliente.nome_fantasia,
        cliente.cpf_cnpj,
        ...ordens.map((o) => o.numero_os),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return texto.includes(termo);
    })
    .sort((a, b) => b.ordens.length - a.ordens.length);

  if (badge) {
    const comOs = clientesCadastrados.filter((c) => buscarOrdensDoCliente(c).length > 0).length;
    badge.textContent = String(comOs);
  }

  if (gruposClientes.length === 0) {
    container.innerHTML =
      '<div class="col-span-full text-center py-10 text-slate-400 text-xs italic">Nenhum cliente/OS encontrado para este filtro.</div>';
    return;
  }

  container.innerHTML = gruposClientes
    .map(({ cliente, ordens }) => {
      const nomeExib = cliente.nome_fantasia || cliente.razao_social;
      const ordensHtml =
        ordens.length > 0
          ? ordens
              .map((os) => {
                const qtdItens = qtdPorOs.get(String(os.numero_os || "").trim()) || 0;
                const statusBadge =
                  os.status === "ABERTA"
                    ? '<span class="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[9px] font-black">ABERTA</span>'
                    : os.status === "ENCERRADA"
                      ? '<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-black">ENCERRADA</span>'
                      : '<span class="px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 text-[9px] font-black">CANCELADA</span>';

                return `
                  <div class="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-white/10 rounded-xl p-2.5 text-xs">
                    <div class="flex items-center gap-2.5">
                      <span class="font-black text-amber-400">OS #${escaparHtml(os.numero_os)}</span>
                      <span class="text-slate-400 text-[11px]">${escaparHtml(os.mes_referencia || "")}</span>
                      ${statusBadge}
                      <span class="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-bold text-[10px]">${qtdItens} ext.</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                      <button type="button" onclick="abrirModalItensOsCliente('${escaparHtml(os.numero_os)}', '${escaparHtml(nomeExib)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold">
                        Ver Itens
                      </button>
                      <a href="Rastreio_Full.html?os=${encodeURIComponent(os.numero_os)}" class="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white text-[10px] font-bold">
                        Rastreio
                      </a>
                      <button type="button" onclick="gerarLaudoOsCliente('${escaparHtml(os.numero_os)}')" class="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white text-[10px] font-bold">
                        Laudo PDF
                      </button>
                    </div>
                  </div>
                `;
              })
              .join("")
          : '<div class="text-[11px] text-slate-500 italic py-2">Nenhuma OS vinculada ainda.</div>';

      return `
        <div class="bg-slate-950/75 border border-white/10 rounded-2xl p-4 space-y-3">
          <div class="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
            <div>
              <div class="flex items-center gap-2">
                <span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 font-black text-[10px]">Cód. ${escaparHtml(cliente.codigo_cliente ?? "-")}</span>
                <h3 class="text-sm font-black text-white">${escaparHtml(nomeExib)}</h3>
              </div>
              <p class="text-[11px] text-slate-400 mt-0.5">
                ${escaparHtml(cliente.cpf_cnpj || "Sem CPF/CNPJ")} ${cliente.cidade_uf ? `• ${escaparHtml(cliente.cidade_uf)}` : ""}
              </p>
            </div>
            <button
              type="button"
              onclick="selecionarClienteParaVincular('${escaparHtml(cliente.id)}')"
              class="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-500/30 text-[10px] font-black uppercase shrink-0"
            >
              + Vincular Mais
            </button>
          </div>
          <div class="space-y-2">${ordensHtml}</div>
        </div>
      `;
    })
    .join("");
}

function selecionarClienteParaVincular(clienteId) {
  const select = document.getElementById("selectClienteVinculo");
  if (select) {
    select.value = clienteId;
    aoSelecionarClienteVinculo();
  }
  alternarAbaVinculacao("vincular");
}

function abrirModalItensOsCliente(numeroOs, nomeCliente) {
  const modal = document.getElementById("modalItensOsCliente");
  const titulo = document.getElementById("tituloModalItensOs");
  const sub = document.getElementById("subtituloModalItensOs");
  const tbody = document.getElementById("tabelaModalItensOsBody");
  if (!modal || !tbody) return;

  const itens = todosItensResumoEmpresa.filter(
    (it) => String(it.os_number || "").trim() === String(numeroOs).trim(),
  );

  if (titulo) titulo.textContent = `Extintores da OS #${numeroOs}`;
  if (sub) sub.textContent = `${nomeCliente} • ${itens.length} extintor(es)`;

  if (itens.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="p-6 text-center text-slate-400">Nenhum extintor lançado nesta OS.</td></tr>';
  } else {
    tbody.innerHTML = itens
      .map((it, idx) => {
        const selo = it.selo_inmetro ? `${it.prefixo_selo ? it.prefixo_selo + "-" : ""}${it.selo_inmetro}` : "-";
        return `
          <tr class="hover:bg-slate-800/40">
            <td class="p-2.5 text-slate-400">${idx + 1}</td>
            <td class="p-2.5 font-black text-amber-400">${escaparHtml(selo)}</td>
            <td class="p-2.5 font-bold text-white">${escaparHtml(it.nr_cilindro || "-")}</td>
            <td class="p-2.5 text-slate-300">${escaparHtml(`${it.tipo_carga || "-"} / ${it.capacidade || "-"}`)}</td>
            <td class="p-2.5 text-slate-300">${escaparHtml(it.ano_fab || "-")}</td>
            <td class="p-2.5 text-slate-300">${escaparHtml(it.prox_reteste || "-")}</td>
            <td class="p-2.5 text-center font-bold">${escaparHtml(it.status_servico || it.status || "APROVADO")}</td>
          </tr>
        `;
      })
      .join("");
  }

  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function fecharModalItensOsCliente() {
  const modal = document.getElementById("modalItensOsCliente");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function gerarLaudoOsCliente(numeroOs) {
  if (typeof window.gerarRelatorioSaida !== "function") {
    return mostrarToast("Módulo de laudos ainda carregando.", "erro");
  }
  window.gerarRelatorioSaida(numeroOs);
}

// Exportações globais para handlers inline
window.alternarAside = alternarAside;
window.alternarAbaVinculacao = alternarAbaVinculacao;
window.carregarExtintores = carregarExtintores;
window.aplicarFiltros = aplicarFiltros;
window.limparFiltros = limparFiltros;
window.toggleSelecao = toggleSelecao;
window.marcarTodos = marcarTodos;
window.aoSelecionarClienteVinculo = aoSelecionarClienteVinculo;
window.alternarModoOsVinculo = alternarModoOsVinculo;
window.carregarDadosOsPorCliente = carregarDadosOsPorCliente;
window.renderizarOsPorCliente = renderizarOsPorCliente;
window.selecionarClienteParaVincular = selecionarClienteParaVincular;
window.abrirModalItensOsCliente = abrirModalItensOsCliente;
window.fecharModalItensOsCliente = fecharModalItensOsCliente;
window.gerarLaudoOsCliente = gerarLaudoOsCliente;

document.addEventListener("DOMContentLoaded", async () => {
  if (window.YaseSession?.requireTenantSession) {
    const auth = await window.YaseSession.requireTenantSession(supabaseClient, {
      portal: "unit",
      loginUrl: "login.html",
    });
    if (!auth) return;
    empresaIdAtiva = auth.empresaId;
  } else {
    empresaIdAtiva = window.sessionStorage.getItem("empresa_id");
  }

  await carregarUsuarioLogadoAside();

  const btnVincular = document.getElementById("btnVincular");
  if (btnVincular) {
    btnVincular.addEventListener("click", vincularSelecionadosAoCliente);
  }

  await carregarExtintores();

  const params = new URLSearchParams(window.location.search);
  const clienteParam = params.get("clienteId");
  const abaParam = params.get("aba");
  if (clienteParam) {
    const selCli = document.getElementById("selectClienteVinculo");
    if (selCli) {
      selCli.value = clienteParam;
      aoSelecionarClienteVinculo();
    }
  }
  if (abaParam === "os-clientes") {
    alternarAbaVinculacao("os-clientes");
  }
});
