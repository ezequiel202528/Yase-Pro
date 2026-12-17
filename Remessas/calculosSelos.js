import { _supabase } from "./main.js";

const TETO_MAXIMO = 500000;
let remessasCache = [];
let editorOriginal = null;

function obterEmpresaRemessas() {
  if (window.YaseSession?.getUnitEmpresaId) {
    return window.YaseSession.getUnitEmpresaId() || "";
  }
  return String(window.sessionStorage.getItem("empresa_id") || "").trim();
}

function dataHoje() {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function obterValoresEditor() {
  return {
    data_rec: document.getElementById("data_rec")?.value || "",
    tipo_selo: document.getElementById("tipo_selo")?.value || "",
    selo_inicio: document.getElementById("selo_inicio")?.value || "",
    selo_fim: document.getElementById("selo_fim")?.value || "",
    qtd_selos: document.getElementById("qtd_selos")?.value || "",
    prefixo: document.getElementById("prefixo")?.value || "",
    documento: document.getElementById("documento")?.value || "",
    status_lote: document.getElementById("status_lote")?.value || "",
  };
}

function editorFoiAlterado() {
  return editorOriginal !== null
    && JSON.stringify(obterValoresEditor()) !== JSON.stringify(editorOriginal);
}

function atualizarQuantidade() {
  const inicioInput = document.getElementById("selo_inicio");
  const fimInput = document.getElementById("selo_fim");
  const quantidadeInput = document.getElementById("qtd_selos");
  if (!inicioInput || !fimInput || !quantidadeInput) return;

  const inicio = Number.parseInt(inicioInput.value, 10) || 0;
  const fim = Number.parseInt(fimInput.value, 10) || 0;

  if (inicio > TETO_MAXIMO || fim > TETO_MAXIMO) {
    alert(`Atenção: a numeração deve ir até ${TETO_MAXIMO.toLocaleString("pt-BR")}.`);
    if (inicio > TETO_MAXIMO) inicioInput.value = String(TETO_MAXIMO);
    if (fim > TETO_MAXIMO) fimInput.value = String(TETO_MAXIMO);
  }

  const inicioValidado = Number.parseInt(inicioInput.value, 10) || 0;
  const fimValidado = Number.parseInt(fimInput.value, 10) || 0;
  quantidadeInput.value = fimValidado >= inicioValidado && inicioValidado > 0
    ? String(fimValidado - inicioValidado + 1)
    : "0";
}

function atualizarBotaoSalvar() {
  const botao = document.querySelector('button[onclick="salvarLote()"]');
  if (!botao) return;
  botao.innerHTML = window.editandoLoteId
    ? '<i class="fa-solid fa-arrows-rotate text-amber-400"></i><span>Atualizar</span>'
    : '<i class="fa-solid fa-floppy-disk text-emerald-400"></i><span>Salvar</span>';
}

function atualizarBotaoExcluir() {
  const botao = document.getElementById("btnExcluirLote");
  if (botao) botao.disabled = !window.editandoLoteId;
}

function formatarData(data) {
  const partes = String(data || "").slice(0, 10).split("-");
  return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : "—";
}

function adicionarCelula(linha, valor, classe = "") {
  const celula = document.createElement("td");
  if (classe) celula.className = classe;
  celula.textContent = String(valor ?? "—");
  linha.appendChild(celula);
  return celula;
}

function criarLinhaRemessa(lote) {
  const linha = document.createElement("tr");
  linha.className = "remittance-row";
  linha.dataset.loteId = String(lote.id);
  linha.dataset.searchText = [
    lote.documento,
    lote.prefixo,
    lote.selo_inicio,
    lote.selo_fim,
  ].join(" ").toLocaleLowerCase("pt-BR");
  linha.tabIndex = 0;
  linha.setAttribute("aria-label", `Selecionar remessa ${lote.documento || lote.selo_inicio}`);

  adicionarCelula(linha, formatarData(lote.data_rec));
  adicionarCelula(linha, lote.tipo_selo || "NUMÉRICO");
  adicionarCelula(linha, lote.selo_inicio, "text-amber-300 font-black");
  adicionarCelula(linha, lote.selo_fim);
  adicionarCelula(linha, lote.qtd_selos, "text-center font-black");
  adicionarCelula(linha, lote.prefixo || "—");
  adicionarCelula(linha, lote.documento || "—");

  const statusCell = document.createElement("td");
  statusCell.className = "text-center";
  const status = document.createElement("span");
  status.className = lote.status_lote === "ABERTO"
    ? "inline-flex rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[9px] font-black tracking-wide text-emerald-300"
    : "inline-flex rounded-full border border-slate-600/50 bg-slate-800/70 px-2.5 py-1 text-[9px] font-black tracking-wide text-slate-400";
  status.textContent = lote.status_lote || "—";
  statusCell.appendChild(status);
  linha.appendChild(statusCell);

  return linha;
}

function criarLinhaVazia(mensagem) {
  const linha = document.createElement("tr");
  linha.dataset.emptyState = "true";
  const celula = document.createElement("td");
  celula.colSpan = 8;
  celula.className = "px-4 py-8 text-center text-xs font-semibold text-slate-500";
  celula.textContent = mensagem;
  linha.appendChild(celula);
  return linha;
}

function filtrarHistorico() {
  const tabela = document.getElementById("lista-remessas");
  if (!tabela) return;

  const termo = (document.getElementById("busca_nfe")?.value || "")
    .trim()
    .toLocaleLowerCase("pt-BR");
  const linhas = [...tabela.querySelectorAll("tr[data-lote-id]")];
  let visiveis = 0;

  linhas.forEach((linha) => {
    const corresponde = !termo || linha.dataset.searchText.includes(termo);
    linha.hidden = !corresponde;
    if (corresponde) visiveis += 1;
  });

  const editorRow = document.getElementById("editor-row");
  const editorVisivel = editorRow && !editorRow.hidden;
  let estadoVazio = tabela.querySelector("[data-empty-state]");

  if (visiveis === 0 && !editorVisivel) {
    if (!estadoVazio) {
      estadoVazio = criarLinhaVazia(
        remessasCache.length ? "Nenhuma remessa corresponde à busca." : "Nenhuma remessa cadastrada.",
      );
      tabela.appendChild(estadoVazio);
    }
    estadoVazio.hidden = false;
  } else if (estadoVazio) {
    estadoVazio.remove();
  }
}

function renderizarHistorico(remessas = remessasCache) {
  const tabela = document.getElementById("lista-remessas");
  const editorRow = document.getElementById("editor-row");
  if (!tabela || !editorRow) return;

  editorRow.hidden = true;
  editorRow.classList.add("hidden");
  tabela.replaceChildren(editorRow);

  remessas.forEach((lote) => tabela.appendChild(criarLinhaRemessa(lote)));
  filtrarHistorico();
}

function mostrarEditor(linhaReferencia = null) {
  const tabela = document.getElementById("lista-remessas");
  const editorRow = document.getElementById("editor-row");
  if (!tabela || !editorRow) return;

  const estadoVazio = tabela.querySelector("[data-empty-state]");
  if (estadoVazio) estadoVazio.remove();

  if (linhaReferencia && linhaReferencia.parentElement === tabela) {
    linhaReferencia.replaceWith(editorRow);
  } else {
    tabela.prepend(editorRow);
  }

  editorRow.hidden = false;
  editorRow.classList.remove("hidden");
}

async function carregarHistorico() {
  try {
    const empresaId = obterEmpresaRemessas();
    if (!empresaId) throw new Error("Não foi possível identificar a empresa desta sessão.");

    const { data: todasRemessas, error } = await _supabase
      .from("rem_essas")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    remessasCache = todasRemessas || [];
    renderizarHistorico();
    await atualizarResumoLotes();
  } catch (error) {
    console.error("Erro ao carregar histórico:", error);
    const tabela = document.getElementById("lista-remessas");
    const editorRow = document.getElementById("editor-row");
    if (tabela && editorRow) {
      editorRow.hidden = true;
      editorRow.classList.add("hidden");
      tabela.replaceChildren(editorRow, criarLinhaVazia("Não foi possível carregar as remessas."));
    }
  }
}

function adicionarLote() {
  const editorRow = document.getElementById("editor-row");
  const editorVisivel = editorRow && !editorRow.hidden;
  if (editorVisivel && editorFoiAlterado()) {
    const continuar = confirm("Descartar as alterações não salvas e iniciar uma nova remessa?");
    if (!continuar) return;
  }

  renderizarHistorico();
  limparFormulario();
  mostrarEditor();
  atualizarBotaoExcluir();
  document.getElementById("data_rec")?.focus();
}

async function salvarLote() {
  const botao = document.querySelector('button[onclick="salvarLote()"]');
  const editorRow = document.getElementById("editor-row");
  if (!editorRow || editorRow.hidden) {
    alert("Clique em Adicionar ou selecione uma remessa para editar.");
    return;
  }

  const documento = document.getElementById("documento").value.trim();
  const prefixo = document.getElementById("prefixo").value.trim().toUpperCase();
  const inicio = Number.parseInt(document.getElementById("selo_inicio").value, 10);
  const fim = Number.parseInt(document.getElementById("selo_fim").value, 10);
  const quantidade = Number.parseInt(document.getElementById("qtd_selos").value, 10);

  if (!document.getElementById("data_rec").value || !documento || !prefixo) {
    alert("Preencha a data, as iniciais do selo e a solicitação/NF-e.");
    return;
  }
  if (!Number.isInteger(inicio) || !Number.isInteger(fim) || inicio < 1 || fim < inicio) {
    alert("Informe um intervalo de selos válido.");
    return;
  }

  try {
    const empresaId = obterEmpresaRemessas();
    if (!empresaId) throw new Error("Não foi possível identificar a empresa desta sessão.");
    botao.disabled = true;
    botao.innerHTML = '<i class="fa-solid fa-spinner animate-spin"></i><span>Salvando</span>';

    const dados = {
      data_rec: document.getElementById("data_rec").value,
      tipo_selo: document.getElementById("tipo_selo").value,
      selo_inicio: inicio,
      selo_fim: fim,
      qtd_selos: quantidade,
      prefixo,
      documento,
      status_lote: document.getElementById("status_lote").value,
      empresa_id: empresaId,
    };

    if (dados.status_lote === "ABERTO") {
      const { error: erroAoFechar } = await _supabase
        .from("rem_essas")
        .update({ status_lote: "FECHADO" })
        .eq("status_lote", "ABERTO")
        .eq("empresa_id", empresaId);
      if (erroAoFechar) throw erroAoFechar;
    }

    const query = window.editandoLoteId
      ? await _supabase
        .from("rem_essas")
        .update(dados)
        .eq("id", window.editandoLoteId)
        .eq("empresa_id", empresaId)
      : await _supabase.from("rem_essas").insert([dados]);

    if (query.error) throw query.error;

    alert("Lote processado com sucesso!");
    limparFormulario();
    await carregarHistorico();
  } catch (error) {
    console.error("Erro ao salvar a remessa:", error);
    const erro = error && typeof error === "object" ? error : {};
    const detalhes = [
      erro.message,
      erro.details,
      erro.hint,
      erro.code ? `Código: ${erro.code}` : "",
    ].filter(Boolean).join("\n");
    alert(`Erro ao salvar a remessa${detalhes ? `:\n${detalhes}` : "."}`);
  } finally {
    if (botao) {
      botao.disabled = false;
      atualizarBotaoSalvar();
    }
  }
}

async function atualizarResumoLotes() {
  try {
    const empresaId = obterEmpresaRemessas();
    if (!empresaId) throw new Error("Não foi possível identificar a empresa desta sessão.");

    const { data: loteAtivo, error: erroLote } = await _supabase
      .from("rem_essas")
      .select("*")
      .eq("status_lote", "ABERTO")
      .eq("empresa_id", empresaId)
      .maybeSingle();
    if (erroLote) throw erroLote;

    const totalInput = document.getElementById("resumo_total");
    const utilizadosInput = document.getElementById("resumo_utilizados");
    const estoqueInput = document.getElementById("resumo_estoque");

    if (!loteAtivo) {
      if (totalInput) totalInput.value = "0";
      if (utilizadosInput) utilizadosInput.value = "0";
      if (estoqueInput) estoqueInput.value = "0";
      return;
    }

    const { count: usados, error: erroItens } = await _supabase
      .from("itens_os")
      .select("*", { count: "exact", head: true })
      .eq("empresa_id", empresaId)
      .eq("prefixo_selo", loteAtivo.prefixo)
      .gte("selo_inmetro", loteAtivo.selo_inicio)
      .lte("selo_inmetro", loteAtivo.selo_fim);
    if (erroItens) throw erroItens;

    const total = Number.parseInt(loteAtivo.qtd_selos, 10) || 0;
    const utilizados = usados || 0;
    if (totalInput) totalInput.value = String(total);
    if (utilizadosInput) utilizadosInput.value = String(utilizados);
    if (estoqueInput) {
      const saldo = total - utilizados;
      estoqueInput.value = String(saldo);
      estoqueInput.style.backgroundColor = saldo <= 10 ? "#ef4444" : "#10b981";
      estoqueInput.style.color = "#fff";
    }
  } catch (error) {
    console.error("Erro ao atualizar resumo:", error);
  }
}

function limparFormulario() {
  window.editandoLoteId = null;
  document.getElementById("data_rec").value = dataHoje();
  document.getElementById("tipo_selo").value = "NUMÉRICO";
  document.getElementById("selo_inicio").value = "";
  document.getElementById("selo_fim").value = "";
  document.getElementById("qtd_selos").value = "0";
  document.getElementById("prefixo").value = "";
  document.getElementById("documento").value = "";
  document.getElementById("status_lote").value = "ABERTO";
  editorOriginal = obterValoresEditor();
  atualizarBotaoSalvar();
  atualizarBotaoExcluir();
}

function prepararEdicao(lote) {
  if (!lote) return;

  const id = String(lote.id);
  if (window.editandoLoteId && String(window.editandoLoteId) !== id && editorFoiAlterado()) {
    if (!confirm("Descartar as alterações não salvas desta remessa?")) return;
  } else if (!window.editandoLoteId && editorFoiAlterado()) {
    if (!confirm("Descartar a nova remessa não salva?")) return;
  }

  renderizarHistorico();
  const tabela = document.getElementById("lista-remessas");
  const linha = [...tabela.querySelectorAll("tr[data-lote-id]")]
    .find((item) => item.dataset.loteId === id);
  mostrarEditor(linha);

  window.editandoLoteId = lote.id;
  document.getElementById("data_rec").value = String(lote.data_rec || "").slice(0, 10);
  document.getElementById("tipo_selo").value = lote.tipo_selo || "NUMÉRICO";
  document.getElementById("selo_inicio").value = String(lote.selo_inicio ?? "");
  document.getElementById("selo_fim").value = String(lote.selo_fim ?? "");
  atualizarQuantidade();
  document.getElementById("qtd_selos").value = String(lote.qtd_selos ?? "0");
  document.getElementById("prefixo").value = lote.prefixo || "";
  document.getElementById("documento").value = lote.documento || "";
  document.getElementById("status_lote").value = lote.status_lote || "ABERTO";

  editorOriginal = obterValoresEditor();
  atualizarBotaoSalvar();
  atualizarBotaoExcluir();
  document.getElementById("data_rec").focus();
}

async function excluirLoteSelecionado() {
  if (!window.editandoLoteId) {
    alert("Selecione uma remessa na grade antes de excluir.");
    return;
  }
  await deletarLote(window.editandoLoteId);
}

function abrirSaibaMais() {
  const modal = document.getElementById("saibaMaisModal");
  if (!modal) return;
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  modal.querySelector("button")?.focus();
}

function fecharSaibaMais() {
  const modal = document.getElementById("saibaMaisModal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function deletarLote(id) {
  if (!confirm("Tem certeza que deseja excluir esta remessa?")) return;

  try {
    const empresaId = obterEmpresaRemessas();
    if (!empresaId) throw new Error("Não foi possível identificar a empresa desta sessão.");
    const { error } = await _supabase
      .from("rem_essas")
      .delete()
      .eq("id", id)
      .eq("empresa_id", empresaId);
    if (error) throw error;

    limparFormulario();
    await carregarHistorico();
  } catch (error) {
    console.error("Erro ao excluir remessa:", error);
    alert(`Não foi possível excluir a remessa: ${error.message || "erro desconhecido."}`);
  }
}

function vincularEventosGrade() {
  const tabela = document.getElementById("lista-remessas");
  tabela.addEventListener("click", (event) => {
    const linha = event.target.closest("tr[data-lote-id]");
    if (!linha) return;
    const lote = remessasCache.find((item) => String(item.id) === linha.dataset.loteId);
    if (lote) prepararEdicao(lote);
  });

  tabela.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const linha = event.target.closest("tr[data-lote-id]");
    if (!linha) return;
    event.preventDefault();
    const lote = remessasCache.find((item) => String(item.id) === linha.dataset.loteId);
    if (lote) prepararEdicao(lote);
  });

  document.getElementById("busca_nfe").addEventListener("input", filtrarHistorico);
  document.getElementById("selo_inicio").addEventListener("input", atualizarQuantidade);
  document.getElementById("selo_fim").addEventListener("input", atualizarQuantidade);
}

document.addEventListener("DOMContentLoaded", async () => {
  if (window.YaseSession?.requireTenantSession) {
    const auth = await window.YaseSession.requireTenantSession(_supabase, {
      portal: "unit",
      loginUrl: "login.html",
    });
    if (!auth) return;
  }
  vincularEventosGrade();
  document.getElementById("saibaMaisModal")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) fecharSaibaMais();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") fecharSaibaMais();
  });
  limparFormulario();
  carregarHistorico();
});

window.carregarHistorico = carregarHistorico;
window.salvarLote = salvarLote;
window.atualizarResumoLotes = atualizarResumoLotes;
window.limparCampos = limparFormulario;
window.limparFormulario = limparFormulario;
window.prepararEdicao = prepararEdicao;
window.deletarLote = deletarLote;
window.adicionarLote = adicionarLote;
window.excluirLoteSelecionado = excluirLoteSelecionado;
window.abrirSaibaMais = abrirSaibaMais;
window.fecharSaibaMais = fecharSaibaMais;
