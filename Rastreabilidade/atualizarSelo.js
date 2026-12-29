/**
 * Sincronização do Contador de Selos em Tempo Real
 */
const getSupa = () => window._supabase || null;

const MAX_TENTATIVAS_SYNC = 10;
let _syncSelosInFlight = null;
let _empresaIdPreferida = "";

function normalizarEmpresaId(valor) {
  const texto = String(valor ?? "").trim();
  if (!texto || texto === "null" || texto === "undefined") return "";
  return texto;
}

function obterEmpresaRastreabilidade(empresaIdOverride = "") {
  const override = normalizarEmpresaId(empresaIdOverride);
  if (override) {
    _empresaIdPreferida = override;
    return override;
  }
  if (window.YaseSession?.getUnitEmpresaId) {
    const daSessao = normalizarEmpresaId(window.YaseSession.getUnitEmpresaId());
    if (daSessao) return daSessao;
  }
  const doStorage = normalizarEmpresaId(window.sessionStorage?.getItem("empresa_id"));
  if (doStorage) return doStorage;
  return normalizarEmpresaId(_empresaIdPreferida);
}

async function resolverEmpresaIdRastreabilidade(_supabase, empresaIdOverride = "") {
  const direta = obterEmpresaRastreabilidade(empresaIdOverride);
  if (direta) return direta;

  if (_supabase?.auth?.getSession) {
    try {
      const { data } = await _supabase.auth.getSession();
      const jwtEmpresaId = normalizarEmpresaId(
        data?.session?.user?.app_metadata?.empresa_id,
      );
      if (jwtEmpresaId) {
        _empresaIdPreferida = jwtEmpresaId;
        return jwtEmpresaId;
      }
    } catch (err) {
      console.warn("⚠️ Falha ao ler empresa_id da sessão Supabase:", err);
    }
  }

  return obterEmpresaRastreabilidade(empresaIdOverride);
}

function obterSupabase() {
  const supabase = getSupa();
  if (!supabase) {
    console.warn("⏳ Supabase ainda não disponível em sincronizarPainelSelos");
    return null;
  }
  return supabase;
}

/**
 * Busca o lote de selos aberto mais recente da empresa autenticada.
 */
async function obterLoteAbertoAtivo(_supabase, empresaId) {
  let { data, error } = await _supabase
    .from("rem_essas")
    .select("*")
    .ilike("status_lote", "aberto")
    .eq("empresa_id", empresaId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error || !Array.isArray(data) || data.length === 0) {
    const fallback = await _supabase
      .from("rem_essas")
      .select("*")
      .eq("empresa_id", empresaId)
      .limit(50);
    if (fallback.error && error) throw fallback.error;
    if (fallback.error && !error) return null;
    data = (fallback.data || [])
      .filter((r) => String(r?.status_lote || "").trim().toUpperCase() === "ABERTO")
      .sort((a, b) => {
        const ta = new Date(a?.created_at || 0).getTime() || Number(a?.id || 0);
        const tb = new Date(b?.created_at || 0).getTime() || Number(b?.id || 0);
        return tb - ta;
      });
  }

  return Array.isArray(data) && data.length > 0 ? data[0] : null;
}

/**
 * Busca todos os selos já usados no intervalo [seloInicio, seloFim] paginados (> 1.000 itens),
 * comparando numericamente em JS para evitar falhas quando selo_inmetro for text (ex.: "9000" vs "15000").
 */
async function buscarSelosUsadosDoLote(_supabase, empresaId, prefixo, seloInicio, seloFim) {
  const tamanhoPagina = 1000;
  const selosUsados = new Set();
  const prefixoLimpo = String(prefixo ?? "").replace(/[%_]/g, "").trim();
  let offset = 0;

  while (true) {
    let query = _supabase
      .from("itens_os")
      .select("selo_inmetro")
      .eq("empresa_id", empresaId)
      .order("id", { ascending: true })
      .range(offset, offset + tamanhoPagina - 1);

    if (prefixoLimpo) {
      query = query.ilike("prefixo_selo", prefixoLimpo);
    }

    const { data, error } = await query;
    if (error) throw error;

    const batch = data || [];
    for (const row of batch) {
      const n = parseInt(String(row?.selo_inmetro ?? "").replace(/\D/g, ""), 10);
      if (!Number.isNaN(n) && n >= seloInicio && n <= seloFim) {
        selosUsados.add(n);
      }
    }

    if (batch.length < tamanhoPagina || offset >= 100000) break;
    offset += tamanhoPagina;
  }

  return selosUsados;
}

/**
 * Consulta o banco de dados para encontrar o lote de selos aberto e o próximo número disponível.
 * Atualiza o painel visual de selos na interface.
 */
async function executarSincronizacaoPainelSelos(empresaIdOverride = "", tentativa = 0) {
  const elLote = document.getElementById("lote_documento");
  const elSeloProx = document.getElementById("proximo_selo_num");
  const elQtd = document.getElementById("qtd_restante_texto");
  const barra = document.getElementById("barra_progresso_selo");

  const _supabase = obterSupabase();
  if (!_supabase) {
    if (tentativa < MAX_TENTATIVAS_SYNC) {
      setTimeout(() => sincronizarPainelSelos(empresaIdOverride, tentativa + 1), 500);
      return;
    }
    if (elLote && elLote.innerText.includes("---")) {
      elLote.innerText = "ERRO DE CONEXÃO";
    }
    if (elQtd && elQtd.innerText.trim() === "---") {
      elQtd.innerText = "!";
      elQtd.title = "Supabase não inicializado";
    }
    return;
  }

  try {
    const empresaId = await resolverEmpresaIdRastreabilidade(_supabase, empresaIdOverride);
    if (!empresaId) {
      if (tentativa < MAX_TENTATIVAS_SYNC) {
        // Aguarda requireTenantSession preencher empresa_id antes de acusar falta de sessão
        setTimeout(() => sincronizarPainelSelos(empresaIdOverride, tentativa + 1), 500);
        return;
      }
      throw new Error("Não foi possível identificar a empresa da sessão.");
    }

    const lote = await obterLoteAbertoAtivo(_supabase, empresaId);
    if (!lote) {
      if (elLote) elLote.innerText = "NENHUM LOTE ATIVO";
      if (elQtd) elQtd.innerText = "0";
      window.proximoSeloCalculado = null;
      window.prefixoAtualSelo = "";
      aplicarBloqueioSistema(0, 100);
      return;
    }

    const prefixoSeguro = String(lote.prefixo || "-").trim() || "-";
    if (elLote) {
      elLote.innerHTML = `LOTE PREFIXO: <span class="text-amber-500 font-black">${prefixoSeguro}</span>`;
    }

    const seloInicial = parseInt(lote.selo_inicio, 10) || 1;
    const qtdDeclarada = parseInt(lote.qtd_selos, 10) || 0;
    const seloFinal = parseInt(lote.selo_fim, 10) || (seloInicial + qtdDeclarada - 1);
    const totalDoLote = Math.max(qtdDeclarada, seloFinal - seloInicial + 1);

    const selosUsados = await buscarSelosUsadosDoLote(
      _supabase,
      empresaId,
      lote.prefixo,
      seloInicial,
      seloFinal,
    );

    let proximo = seloInicial;
    while (selosUsados.has(proximo) && proximo <= seloFinal) {
      proximo++;
    }

    const restante = Math.max(0, totalDoLote - selosUsados.size);
    if (elSeloProx) elSeloProx.innerText = proximo;
    if (elQtd) elQtd.innerText = restante;
    if (barra) {
      const porcentagem = totalDoLote > 0 ? (restante / totalDoLote) * 100 : 0;
      barra.style.width = `${Math.min(100, Math.max(0, porcentagem))}%`;
    }

    window.proximoSeloCalculado = restante > 0 ? proximo : null;
    window.prefixoAtualSelo = lote.prefixo;
    aplicarBloqueioSistema(restante, totalDoLote);
  } catch (err) {
    console.error("Erro na sincronização de selos:", err);
    if (elLote && elLote.innerText.includes("---")) {
      elLote.innerText = "ERRO AO LER LOTE";
    }
    if (elQtd && elQtd.innerText.trim() === "---") {
      elQtd.innerText = "!";
      elQtd.title = err?.message || "Erro ao consultar selos";
    }
  }
}

function sincronizarPainelSelos(empresaIdOverride = "", tentativa = 0) {
  if (normalizarEmpresaId(empresaIdOverride)) {
    _empresaIdPreferida = normalizarEmpresaId(empresaIdOverride);
  }
  if (_syncSelosInFlight) return _syncSelosInFlight;
  _syncSelosInFlight = Promise.resolve()
    .then(() => executarSincronizacaoPainelSelos(empresaIdOverride, tentativa))
    .finally(() => {
      _syncSelosInFlight = null;
    });
  return _syncSelosInFlight;
}

function exibirDadosVazios() {
  const elLote = document.getElementById("lote_documento");
  const elQtd = document.getElementById("qtd_restante_texto");
  if (elLote) elLote.innerText = "NENHUM LOTE ATIVO";
  if (elQtd) elQtd.innerText = "0";
}

/**
 * Bloqueia ou libera as funcionalidades do sistema caso não haja selos disponíveis.
 */
function aplicarBloqueioSistema(quantidade, totalLoteBase = 100) {
  const isBloqueado = quantidade <= 0;
  const barra = document.getElementById("barra_progresso_selo");
  const totalLote = Math.max(1, Number(totalLoteBase) || 100);
  const porcentagem = Math.min((quantidade / totalLote) * 100, 100);

  if (barra) {
    barra.style.width = `${porcentagem}%`;
    if (porcentagem < 10) {
      barra.classList.replace("bg-amber-500", "bg-red-500");
      barra.classList.replace("bg-indigo-600", "bg-red-500");
    } else {
      barra.classList.replace("bg-red-500", "bg-amber-500");
    }
  }

  const btnRegistrar = document.querySelector(
    'button[onclick="registrarItem()"]',
  );
  const inputs = document.querySelectorAll("main input, main select");
  const badgeSelo = document.getElementById("qtd_restante_texto");

  if (isBloqueado) {
    if (btnRegistrar) {
      btnRegistrar.disabled = true;
      btnRegistrar.innerHTML =
        '<i class="fa-solid fa-lock mr-2"></i> SEM SELOS DISPONÍVEIS';
      btnRegistrar.className =
        "px-6 py-2 bg-slate-700 text-slate-400 rounded-lg text-[10px] font-black uppercase cursor-not-allowed transition-all opacity-80";
    }

    inputs.forEach((el) => {
      el.disabled = true;
      el.classList.add("opacity-50", "cursor-not-allowed");
    });

    if (badgeSelo) {
      badgeSelo.parentElement.classList.replace(
        "bg-amber-500/10",
        "bg-red-500/10",
      );
      badgeSelo.classList.replace("text-amber-500", "text-red-600");
    }
  } else {
    if (btnRegistrar) {
      btnRegistrar.disabled = false;
      btnRegistrar.innerHTML =
        '<i class="fa-solid fa-plus-circle mr-2"></i> REGISTRAR';
      btnRegistrar.className =
        "px-6 py-2 bg-indigo-600 text-white rounded-lg text-[10px] font-black uppercase shadow-lg shadow-indigo-500/30 hover:bg-indigo-700 transition-all active:scale-95";
    }

    inputs.forEach((el) => {
      el.disabled = false;
      el.classList.remove("opacity-50", "cursor-not-allowed");
    });

    if (badgeSelo) {
      badgeSelo.parentElement.classList.remove("bg-red-500/10");
      badgeSelo.classList.remove("text-red-600");
      badgeSelo.classList.add("text-amber-500");
    }
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    sincronizarPainelSelos();
  });
} else {
  sincronizarPainelSelos();
}

/**
 * Verifica a disponibilidade de selos em tempo real diretamente no banco.
 */
async function verificarDisponibilidadeSeloRealtime() {
  try {
    const _supabase = obterSupabase();
    if (!_supabase) return { podeGravar: false, motivo: "Supabase não inicializado." };

    const empresaId = await resolverEmpresaIdRastreabilidade(_supabase);
    if (!empresaId) throw new Error("Não foi possível identificar a empresa desta sessão.");

    const lote = await obterLoteAbertoAtivo(_supabase, empresaId);
    if (!lote) return { podeGravar: false, motivo: "Lote não encontrado." };

    const seloInicial = parseInt(lote.selo_inicio, 10) || 1;
    const qtdDeclarada = parseInt(lote.qtd_selos, 10) || 0;
    const seloFinal = parseInt(lote.selo_fim, 10) || (seloInicial + qtdDeclarada - 1);
    const totalDoLote = Math.max(qtdDeclarada, seloFinal - seloInicial + 1);

    const selosUsados = await buscarSelosUsadosDoLote(
      _supabase,
      empresaId,
      lote.prefixo,
      seloInicial,
      seloFinal,
    );

    let seloCerto = seloInicial;
    while (selosUsados.has(seloCerto) && seloCerto <= seloFinal) {
      seloCerto++;
    }

    const disponiveis = Math.max(0, totalDoLote - selosUsados.size);
    return {
      podeGravar: seloCerto <= seloFinal && disponiveis > 0,
      proximoSelo: seloCerto,
      prefixo: lote.prefixo,
      disponiveis,
      motivo: seloCerto > seloFinal || disponiveis <= 0 ? "Lote esgotado!" : "",
    };
  } catch (err) {
    console.error("Erro técnico:", err);
    return { podeGravar: false, motivo: err?.message || "Erro na sequência." };
  }
}

window.sincronizarPainelSelos = sincronizarPainelSelos;
window.exibirDadosVazios = exibirDadosVazios;
window.aplicarBloqueioSistema = aplicarBloqueioSistema;
window.verificarDisponibilidadeSeloRealtime =
  verificarDisponibilidadeSeloRealtime;
