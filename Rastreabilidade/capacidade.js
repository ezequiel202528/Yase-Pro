/**
 * GERENCIAMENTO DE CAPACIDADES - YA SE PRO
 */

const getSupa = () => window._supabase || window.supabase;

let editandoCapacidadeId = null;
let capacidadesDisponiveis = [];

function normalizarTexto(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();
}

function tipoSelecionadoModoUnidade() {
  const tipo = normalizarTexto(document.getElementById("tipo_carga")?.value);
  if (!tipo) return null;

  const ehLiquido =
    tipo.includes("AGUA") ||
    tipo.includes("WATER") ||
    tipo.includes("H2O") ||
    tipo.includes("ESPUMA") ||
    tipo.includes("LGE") ||
    /(^|[^A-Z0-9])(AP|EP|EM)([^A-Z0-9]|$)/.test(tipo);

  return ehLiquido ? "LITROS" : "KG";
}

function capacidadeEstaEmLitros(nome) {
  const capacidade = normalizarTexto(nome).replace(/[.,]+$/, "");
  return /(?:^|[0-9])\s*(?:L|LT|LTS|LITRO|LITROS)$/.test(capacidade);
}

function capacidadeEstaEmKg(nome) {
  const capacidade = normalizarTexto(nome).replace(/[.,]+$/, "");
  return (
    /(?:^|[0-9])\s*(?:KG|KGS|QUILO|QUILOS|KILO|KILOS)$/.test(capacidade) &&
    !capacidadeEstaEmLitros(nome)
  );
}

function filtrarCapacidadesPorTipo(lista) {
  const capacidades = [...(lista || [])].sort((a, b) =>
    String(a?.nome || "").localeCompare(String(b?.nome || ""), "pt-BR", {
      numeric: true,
    }),
  );
  const modo = tipoSelecionadoModoUnidade();
  if (modo === "LITROS") {
    return capacidades.filter((item) => capacidadeEstaEmLitros(item.nome));
  }
  if (modo === "KG") {
    return capacidades.filter((item) => capacidadeEstaEmKg(item.nome));
  }
  return capacidades;
}

/**
 * Carrega as capacidades do banco de dados.
 */
async function carregarCapacidades() {
  try {
    const { data, error } = await getSupa()
      .from("capacidades")
      .select("*")
      .order("nome", { ascending: true });

    if (error) throw error;
    capacidadesDisponiveis = data || [];
    renderizarListaCapacidade(capacidadesDisponiveis);
    atualizarSelectCapacidade(capacidadesDisponiveis);
  } catch (err) {
    console.error("Erro ao carregar capacidades:", err);
  }
}

function renderizarListaCapacidade(lista) {
  const container = document.getElementById("listaCapacidades");
  if (!container) return;

  container.innerHTML = filtrarCapacidadesPorTipo(lista)
    .map(
      (item) => `
        <div class="flex items-center justify-between p-3 bg-slate-800/30 border border-slate-700/30 rounded-xl hover:border-amber-500 hover:bg-slate-800/60 transition-all group">
            <div onclick="selecionarCapacidade('${item.nome}')" class="flex-1 cursor-pointer">
                <span class="text-slate-200 text-xs font-bold uppercase">${item.nome}</span>
            </div>
            <div class="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onclick="prepararEdicaoCapacidade('${item.id}', '${item.nome}')" class="text-amber-500 hover:text-amber-400 p-1">
                    <i class="fa-solid fa-pen-to-square text-[10px]"></i>
                </button>
                <button onclick="deletarCapacidade('${item.id}')" class="text-red-500 hover:text-red-400 p-1">
                    <i class="fa-solid fa-trash text-[10px]"></i>
                </button>
            </div>
        </div>
    `,
    )
    .join("");
}

function atualizarSelectCapacidade(lista) {
  const select = document.getElementById("capacidade");
  if (!select) return;
  const valorAtual = select.value;
  const filtradas = filtrarCapacidadesPorTipo(lista);
  select.innerHTML =
    '<option value="">Capacidade</option>' +
    filtradas
      .map((n) => `<option value="${n.nome}">${n.nome}</option>`)
      .join("");
  const aindaValido = filtradas.some((item) => String(item.nome) === String(valorAtual));
  select.value = aindaValido ? valorAtual : "";
}

function atualizarCapacidadesPorTipo() {
  atualizarSelectCapacidade(capacidadesDisponiveis);

  const modal = document.getElementById("modalCapacidade");
  if (modal && !modal.classList.contains("hidden")) {
    renderizarListaCapacidade(capacidadesDisponiveis);
    filtrarCapacidades();
  }
}

/**
 * Fecha o modal de gerenciamento de capacidades.
 */
function fecharModalCapacidade() {
  const modal = document.getElementById("modalCapacidade");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

/**
 * Seleciona uma capacidade da lista para o formulário principal.
 */
function selecionarCapacidade(nome) {
  const select = document.getElementById("capacidade");
  if (select) {
    select.value = nome;
    select.classList.remove("input-error-shake", "border-red-500");
    select.classList.add("border-emerald-500", "ring-2", "ring-emerald-500/20");
    select.dispatchEvent(new Event("change"));

    setTimeout(() => {
      select.classList.remove(
        "border-emerald-500",
        "ring-2",
        "ring-emerald-500/20",
      );
    }, 1000);
  }
  fecharModalCapacidade();
}

/**
 * Salva ou Atualiza uma capacidade no banco de dados.
 */
async function salvarCapacidade() {
  const input = document.getElementById("novoCapacidadeNome");
  if (!input) return;

  const nome = input.value.toUpperCase().trim();
  if (!nome) return;

  const modoUnidade = tipoSelecionadoModoUnidade();
  if (modoUnidade === "LITROS" && !capacidadeEstaEmLitros(nome)) {
    const mensagem = "Para este tipo de carga, informe a capacidade em litros (ex.: 10 L).";
    if (typeof window.exibirAlertaErro === "function") {
      window.exibirAlertaErro(mensagem);
    } else {
      alert(mensagem);
    }
    return;
  }
  if (modoUnidade === "KG" && !capacidadeEstaEmKg(nome)) {
    const mensagem = "Para este tipo de carga (CO2 / Pó Químico), informe a capacidade em KG (ex.: 6 KG).";
    if (typeof window.exibirAlertaErro === "function") {
      window.exibirAlertaErro(mensagem);
    } else {
      alert(mensagem);
    }
    return;
  }

  const supa = getSupa();
  if (editandoCapacidadeId) {
    const { error } = await supa
      .from("capacidades")
      .update({ nome })
      .eq("id", editandoCapacidadeId);
    if (!error) {
      editandoCapacidadeId = null;
      if (document.getElementById("btnSalvarCapacidade"))
        document.getElementById("btnSalvarCapacidade").innerText = "ADICIONAR";
      input.value = "";
      carregarCapacidades();
    }
  } else {
    const { error } = await supa.from("capacidades").insert([{ nome }]);
    if (!error) {
      input.value = "";
      carregarCapacidades();
    }
  }
}

function prepararEdicaoCapacidade(id, nome) {
  editandoCapacidadeId = id;
  const input = document.getElementById("novoCapacidadeNome");
  input.value = nome;
  input.focus();
  document.getElementById("btnSalvarCapacidade").innerText = "SALVAR";
}

async function deletarCapacidade(id) {
  if (confirm("Deseja realmente excluir esta capacidade?")) {
    const { error } = await getSupa().from("capacidades").delete().eq("id", id);
    if (!error) carregarCapacidades();
  }
}

function abrirModalCapacidade() {
  const modal = document.getElementById("modalCapacidade");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
  carregarCapacidades();
}

window.carregarCapacidades = carregarCapacidades;
window.salvarCapacidade = salvarCapacidade;
window.selecionarCapacidade = selecionarCapacidade;
window.prepararEdicaoCapacidade = prepararEdicaoCapacidade;
window.deletarCapacidade = deletarCapacidade;
window.abrirModalCapacidade = abrirModalCapacidade;
window.fecharModalCapacidade = fecharModalCapacidade;
window.atualizarCapacidadesPorTipo = atualizarCapacidadesPorTipo;

function filtrarCapacidades() {
  const filtro = document.getElementById("filtroCapacidade");
  const lista = document.getElementById("listaCapacidades");
  if (!filtro || !lista) return;
  const termo = filtro.value.toLowerCase();
  const itens = lista.children;
  for (let item of itens)
    item.style.display = item.innerText.toLowerCase().includes(termo)
      ? "flex"
      : "none";
}

window.filtrarCapacidades = filtrarCapacidades;

document
  .getElementById("tipo_carga")
  ?.addEventListener("change", atualizarCapacidadesPorTipo);
