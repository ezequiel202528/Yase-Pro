function obterSupabaseInutilizar() {
  if (window._supabase) return window._supabase;
  if (window.YaseSession?.createSupabaseClient) {
    return window.YaseSession.createSupabaseClient("unit");
  }
  return null;
}

function obterEmpresaIdInutilizar() {
  if (window.YaseSession?.getUnitEmpresaId) {
    return window.YaseSession.getUnitEmpresaId();
  }
  return window.sessionStorage.getItem("empresa_id");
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

let idParaInutilizar = null;

function abrirModalInutilizar(id) {
  idParaInutilizar = id;
  const selectMotivo = document.getElementById("motivoReprovacao");
  if (selectMotivo) selectMotivo.value = "";

  const modal = document.getElementById("modalInutilizar");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

function fecharModalInutilizar() {
  const modal = document.getElementById("modalInutilizar");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
  const selectMotivo = document.getElementById("motivoReprovacao");
  if (selectMotivo) selectMotivo.value = "";
  idParaInutilizar = null;
}

async function confirmarInutilizacao() {
  const _supabase = obterSupabaseInutilizar();
  if (!_supabase) {
    alert("Sistema não conectado. Aguarde um momento e tente novamente.");
    return;
  }

  if (!idParaInutilizar) {
    alert("Nenhum extintor selecionado para inutilização.");
    return;
  }

  const motivo = document.getElementById("motivoReprovacao")?.value;
  if (!motivo) {
    alert("Por favor, selecione um motivo.");
    return;
  }

  const empresaId = obterEmpresaIdInutilizar();
  const operador =
    window.YaseSession?.getUnitUser?.()?.nome_completo ||
    window.sessionStorage.getItem("nome_operador") ||
    "Sistema";

  try {
    const montarQueryUpdate = (payload) => {
      let query = _supabase
        .from("itens_os")
        .update(payload)
        .eq("id", idParaInutilizar);
      if (empresaId) {
        query = query.eq("empresa_id", empresaId);
      }
      return query.select();
    };

    // Atualiza status_servico (coluna oficial usada pela tabela, Anexo P e Laudo)
    let { data, error } = await montarQueryUpdate({
      status_servico: "INUTILIZADO",
      status: "INUTILIZADO",
      motivo_inutilizacao: motivo,
      usuario_alteracao: operador,
      updated_at: new Date().toISOString(),
    });

    // Fallback seguro caso a tabela itens_os não tenha as colunas opcionais status/motivo_inutilizacao
    if (error && ehErroColunaAusente(error)) {
      const registroAtual = (window.itensOSAthuaisCache || []).find(
        (it) => String(it.id) === String(idParaInutilizar),
      );
      const obsAtual = String(registroAtual?.obs_ensaio || "").trim();
      const notaInutilizacao = `[INUTILIZADO: ${motivo}]`;
      const novaObs = obsAtual
        ? obsAtual.includes(notaInutilizacao)
          ? obsAtual
          : `${obsAtual} | ${notaInutilizacao}`
        : notaInutilizacao;

      const retry = await montarQueryUpdate({
        status_servico: "INUTILIZADO",
        obs_ensaio: novaObs,
        usuario_alteracao: operador,
        updated_at: new Date().toISOString(),
      });
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error("Erro técnico do Supabase ao inutilizar:", error);
      alert("Erro do Banco: " + error.message);
      return;
    }

    if (!data || data.length === 0) {
      alert("⚠️ Não foi possível atualizar este extintor (registro não encontrado ou sem permissão).");
      return;
    }

    alert("✅ Extintor inutilizado com sucesso! O selo permanecerá registrado apenas como inutilizado no Anexo P.");
    fecharModalInutilizar();

    if (typeof window.carregarItens === "function") {
      await window.carregarItens();
    }
    if (typeof window.sincronizarPainelSelos === "function") {
      await window.sincronizarPainelSelos();
    }
    if (typeof window.atualizarContadorEtiquetasPendentes === "function") {
      await window.atualizarContadorEtiquetasPendentes();
    }
  } catch (err) {
    console.error("Erro inesperado ao inutilizar:", err);
    alert("Erro de conexão ou permissão ao inutilizar o extintor.");
  }
}

window.abrirModalInutilizar = abrirModalInutilizar;
window.fecharModalInutilizar = fecharModalInutilizar;
window.confirmarInutilizacao = confirmarInutilizacao;
