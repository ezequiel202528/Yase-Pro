import { normalizarModeloDemanda } from "./modelo-demanda.js";
import { obterEmpresaIdAutenticada } from "./empresa-sessao.js";

async function registrarItem() {
  console.log("🚀 Iniciando processo de registro...");

  // 1. Validação de Campos Obrigatórios
  const camposObrigatorios = [
    { id: "X_input_id", label: "Fabricante" },
    { id: "nr_cilindro", label: "Número do Cilindro" },
    { id: "ano_fab", label: "Ano de Fabricação" },
    { id: "ult_reteste", label: "Último Reteste" },
    { id: "tipo_carga", label: "Tipo de Carga" },
    { id: "capacidade", label: "Capacidade" },
    { id: "nbr_select", label: "Norma NBR" },
  ];

  for (const campo of camposObrigatorios) {
    const el = document.getElementById(campo.id);
    if (!el || !el.value.trim()) {
      if (typeof window.exibirAlertaErro === "function") {
        window.exibirAlertaErro(`O campo "${campo.label}" é obrigatório.`);
      } else {
        alert(`⚠️ O campo "${campo.label}" não foi preenchido.`);
      }

      if (el) {
        el.focus();
        el.classList.add("input-error-shake");
        setTimeout(() => el.classList.remove("input-error-shake"), 2000);
      }
      return;
    }
  }

  if (window.fabricanteValido === false) {
    if (typeof window.exibirAlertaErro === "function") {
      window.exibirAlertaErro("ID do Fabricante não encontrado no banco de dados.");
    }
    const inputFab = document.getElementById("X_input_id");
    if (inputFab) {
      inputFab.focus();
      inputFab.classList.add("input-error-shake");
      setTimeout(() => inputFab.classList.remove("input-error-shake"), 2000);
    }
    return;
  }

  if (typeof window.validarAnoReteste === "function" && !window.validarAnoReteste()) return;

  const nomeOperadorLogado =
    window.YaseSession?.getUnitUser?.()?.nome_completo ||
    sessionStorage.getItem("nome_operador");
  const osAtiva = window.currentOS || sessionStorage.getItem("currentOS");

  if (!osAtiva) {
    if (typeof window.exibirAlertaErro === "function") {
      window.exibirAlertaErro("Número da OS não identificado. Recarregue a página.");
    } else {
      alert("⚠️ Erro: Número da OS não identificado.");
    }
    return;
  }

  try {
    const _supabase = window._supabase;
    if (!_supabase) throw new Error("Cliente Supabase não inicializado.");
    const empresaIdLogada = await obterEmpresaIdAutenticada(_supabase);

    // ==========================================
    // 🔒 CADEADO E CONTAGEM PRECISA POR MODELO
    // ==========================================
    const switchElement = document.getElementById("switchModoBalcao");
    const modoBalcaoAtivo = switchElement ? switchElement.checked : (sessionStorage.getItem("modo_balcao_ativo") === "true");
    const activeCargaId = sessionStorage.getItem("active_carga_id");

    if (modoBalcaoAtivo) {
        console.log("🛒 Modo Balcão ativado: Lançamento avulso (não afeta nenhuma carga).");
    } else if (activeCargaId && !window.editandoID) {
        const tipoSel = (document.getElementById("tipo_carga")?.value || "").toUpperCase().trim();
        const capSel = (document.getElementById("capacidade")?.value || "").toUpperCase().trim();
        
        const tentativaNormalizada = normalizarModeloDemanda(tipoSel, capSel);

        const { data: cargaAtiva, error: erroCargaAtiva } = await _supabase
            .from('cargas_demandas')
            .select('*')
            .eq('id', activeCargaId)
            .eq('empresa_id', empresaIdLogada)
            .maybeSingle();

        if (erroCargaAtiva) throw erroCargaAtiva;
        if (!cargaAtiva) {
            const mensagem = "A demanda ativa não pertence à unidade autenticada. Selecione uma demanda válida.";
            if (typeof window.exibirAlertaErro === "function") {
                window.exibirAlertaErro(mensagem);
            } else {
                alert(mensagem);
            }
            return;
        }
        if (!Array.isArray(cargaAtiva.itens)) {
            throw new Error("A demanda ativa não possui uma lista de itens válida.");
        }

        if (cargaAtiva) {
            const { data: jaLancados } = await _supabase
                .from('itens_os')
                .select('tipo_carga, capacidade')
                .eq('empresa_id', empresaIdLogada)
                .eq('carga_id', activeCargaId);

            const itensDemandaCompativeis = cargaAtiva.itens.filter(
                (item) => normalizarModeloDemanda(item.tipo) === tentativaNormalizada,
            );
            const itemPermitido = itensDemandaCompativeis.length > 0;
            const feitosDeste = (jaLancados || []).filter(
                (item) =>
                    normalizarModeloDemanda(item.tipo_carga, item.capacidade) ===
                    tentativaNormalizada,
            ).length;
            const quantidadePermitida = itensDemandaCompativeis.reduce(
                (total, item) => total + (Number(item.qtd) || 0),
                0,
            );
            const temSaldo = feitosDeste < quantidadePermitida;

            if (!itemPermitido) {
                if (typeof window.exibirAlertaErro === "function") {
                    window.exibirAlertaErro(`⚠️ BLOQUEADO: O item "${tipoSel} ${capSel}" não faz parte da demanda desta carga! (Ative o Modo Balcão se for avulso)`);
                } else {
                    alert(`⚠️ BLOQUEADO: Este item não faz parte da demanda desta carga.`);
                }
                return;
            }

            if (!temSaldo) {
                if (typeof window.exibirAlertaErro === "function") {
                    window.exibirAlertaErro(`⚠️ BLOQUEADO: A cota para o modelo "${tipoSel} ${capSel}" já foi totalmente atingida nesta carga!`);
                } else {
                    alert(`⚠️ BLOQUEADO: Cota esgotada para este modelo.`);
                }
                return;
            }
        }
    }
    // ==========================================

    if (typeof window.sincronizarPainelSelos === "function") {
      await window.sincronizarPainelSelos();
    }

    const limpar = (id, tipo = "text") => {
      const el = document.getElementById(id);
      if (!el) return null;
      const val = el.value.trim();
      if (val === "") return null;
      return tipo === "num" ? parseFloat(val.replace(",", ".")) : val;
    };

    const textoReteste = document.getElementById("display_prox_reteste")?.innerText;
    const textoRecarga = document.getElementById("display_prox_recarga")?.innerText;
    const activeNf = sessionStorage.getItem("active_nf");
    const dvhCubagem = limpar("dvm_et", "num");
    const dvpCubagem = limpar("dvp_ep", "num");
    const etEnsaio = limpar("et_ensaio", "num");
    const epEnsaio = limpar("ep_ensaio", "num");
    const volumeCubagem =
      dvhCubagem !== null && dvpCubagem !== null
        ? Number((dvpCubagem - dvhCubagem).toFixed(2))
        : limpar("vol_litros", "num");
    const eeCubagem =
      volumeCubagem !== null
        ? Number((volumeCubagem * 0.68).toFixed(2))
        : limpar("ee_resultado", "num");
    const eeCalculado =
      etEnsaio !== null && epEnsaio !== null
        ? Number((etEnsaio - epEnsaio).toFixed(2))
        : limpar("ee_calculado", "num");

    const dados = {
      os_number: osAtiva,
      empresa_id: empresaIdLogada,
      carga_id: modoBalcaoAtivo ? null : (activeCargaId || null),
      nota_fiscal: modoBalcaoAtivo ? null : (activeNf || null),           
      usuario_lancamento: window.editandoID ? undefined : nomeOperadorLogado || "Sistema",
      usuario_alteracao: nomeOperadorLogado || "Sistema",
      updated_at: new Date().toISOString(),
      nr_cilindro: limpar("nr_cilindro"),
      num_patrimonio: limpar("N-Patrimonio") || limpar("pallet"),
      fabricante_id: limpar("X_input_id", "num"),
      nbr: limpar("nbr_select"),
      tipo_carga: limpar("tipo_carga"),
      capacidade: limpar("capacidade"),
      ano_fab: limpar("ano_fab", "num"),
      ult_reteste: limpar("ult_reteste", "num"),
      prox_reteste: textoReteste && textoReteste !== "----" ? parseInt(textoReteste) : null,
      prox_recarga: typeof window.converterDataBRparaISO === "function" ? window.converterDataBRparaISO(textoRecarga) : null,
      p_vazio_valvula: limpar("p_vazio_valvula", "num"),
      p_cheio_valvula: limpar("p_cheio_valvula", "num"),
      p_atual: limpar("p_atual", "num"),
      tara_cilindro: limpar("tara_cilindro", "num"),
      p_cil_vazio_kg: limpar("p_cil_vazio_kg", "num"),
      vol_litros: volumeCubagem,
      dvm_et: limpar("dvm_et", "num"),
      dvp_ep: limpar("dvp_ep", "num"),
      dvh_cubagem: dvhCubagem,
      dvp_cubagem: dvpCubagem,
      ee_cubagem: eeCubagem,
      et_ensaio: etEnsaio,
      ep_ensaio: epEnsaio,
      ee_calculado: eeCalculado,
      ep_porcent_final: limpar("ep_porcent_final"),
      nivel_manutencao: window.selectedLevel || 2,
      status_servico: document.getElementById("resultado_valor")?.value || "APROVADO",
      lote_nitrogenio: limpar("lote_nitrogenio"),
      ampola_vinculada: limpar("ampola_vinculada"),
      deposito_galpao: limpar("deposito_galpao"),
      local_extintor: limpar("local_extintor"),
      obs_ensaio: limpar("obs_ensaio"),
    };

    if (!window.editandoID) {
      if (!window.proximoSeloCalculado) {
        if (typeof window.exibirAlertaErro === "function") {
          window.exibirAlertaErro("Lote de selos não carregado ou esgotado.");
        } else {
          alert("⚠️ Não há selos disponíveis.");
        }
        return;
      }

      dados.selo_inmetro = window.proximoSeloCalculado;
      dados.prefixo_selo = window.prefixoAtualSelo;

      const seloStr = String(window.proximoSeloCalculado).padStart(6, "0");
      dados.cod_barras = "21" + seloStr;
    }

    const listaComp = [
      "pistola", "valvula", "bucha", "sifao", "punho_pino", "quebra_jato",
      "manometro", "mangueira", "cord_plastico", "saia_plastica", "conj_apague",
      "difusor", "pera_ved", "mola_rosca", "conj_miolo", "conj_haste",
      "anel_oring", "sifao_aluminio", "conj_seguranca", "haste_valvula",
      "gancho_sup", "trava_corrente",
    ];

    listaComp.forEach((item) => {
      const el = document.getElementById(`comp_${item}`);
      dados[`comp_${item}`] = el ? el.checked : false;
    });

    console.log("📝 Dados preparados para envio:", dados);

    const ehEdicao = Boolean(window.editandoID);
    let resultado;
    if (ehEdicao) {
      resultado = await _supabase
        .from("itens_os")
        .update(dados)
        .eq("id", window.editandoID)
        .eq("empresa_id", empresaIdLogada)
        .select()
        .single();
    } else {
      resultado = await _supabase
        .from("itens_os")
        .insert([dados])
        .select()
        .single();
    }

    if (resultado.error) throw resultado.error;

    // ⚡ VERIFICA E CONCLUI A CARGA AUTOMATICAMENTE AO BATER 100%
    if (activeCargaId && !modoBalcaoAtivo && !window.editandoID) {
        const { data: cargaAtual, error: erroCargaAtual } = await _supabase
            .from('cargas_demandas')
            .select('*')
            .eq('id', activeCargaId)
            .eq('empresa_id', empresaIdLogada)
            .maybeSingle();
        if (erroCargaAtual) throw erroCargaAtual;
        if (cargaAtual && cargaAtual.status !== 'concluido' && cargaAtual.status !== 'concluído') {
            const { data: todosLancados } = await _supabase
                .from('itens_os')
                .select('tipo_carga, capacidade')
                .eq('empresa_id', empresaIdLogada)
                .eq('carga_id', activeCargaId);

            let totalMeta = 0;
            let totalRealizado = 0;

            (cargaAtual.itens || []).forEach(itemDemanda => {
                const demandaNorma = normalizarModeloDemanda(itemDemanda.tipo);
                const realizados = (todosLancados || []).filter(l => {
                    const reg = normalizarModeloDemanda(l.tipo_carga, l.capacidade);
                    return reg === demandaNorma;
                }).length;

                totalMeta += (itemDemanda.qtd || 0);
                totalRealizado += realizados;
            });

            if (totalMeta > 0 && totalRealizado >= totalMeta) {
                const { error: erroAtualizacaoCarga } = await _supabase
                    .from('cargas_demandas')
                    .update({
                        status: 'concluido',
                        data_conclusao_oficina: new Date().toISOString()
                    })
                    .eq('id', activeCargaId)
                    .eq('empresa_id', empresaIdLogada);
                if (erroAtualizacaoCarga) throw erroAtualizacaoCarga;

                // Notifica o painel de Cobertura de Vendas em tempo real que esta carga foi finalizada
                try {
                    const chCob = _supabase.channel(`cobertura:${empresaIdLogada}`, {
                        config: { broadcast: { self: true } },
                    });
                    chCob.subscribe((status) => {
                        if (status === "SUBSCRIBED") {
                            chCob.send({
                                type: "broadcast",
                                event: "carga_finalizada",
                                payload: {
                                    cargaId: activeCargaId,
                                    cliente: cargaAtual.cliente || "",
                                    cnpj: cargaAtual.cliente_cnpj || "",
                                    bairro: cargaAtual.bairro || "",
                                    cidade: cargaAtual.cidade || "",
                                    uf: cargaAtual.uf || "",
                                    latitude: cargaAtual.latitude ?? null,
                                    longitude: cargaAtual.longitude ?? null,
                                    timestamp: new Date().toISOString(),
                                },
                            }).finally(() => {
                                setTimeout(() => _supabase.removeChannel(chCob), 1500);
                            });
                        }
                    });
                } catch {
                    // broadcast é melhor esforço para não travar a finalização do item
                }

                console.log("🎉 Meta de 100% atingida! Carga marcada como concluída no banco.");
            }
        }
    }

    const itemSalvo = resultado.data || dados;

    if (typeof window.renderizarCardDemandaAtivaAside === "function") {
        window.renderizarCardDemandaAtivaAside();
    }

    await window.carregarItens();
    window.focarUltimoRegistro();
    window.limparCamposAposRegistro();

    if (typeof window.sincronizarPainelSelos === "function") {
      await window.sincronizarPainelSelos();
    }

    if (typeof window.resetarBotaoRegistro === "function") {
      window.resetarBotaoRegistro();
    }

    if (typeof window.aoRegistrarItemEtiqueta === "function") {
      await window.aoRegistrarItemEtiqueta(itemSalvo, ehEdicao);
    } else if (document.getElementById("switchEtiqueta")?.checked && typeof window.prepararModalEtiqueta === "function" && itemSalvo) {
      window.prepararModalEtiqueta(itemSalvo);
    }
  } catch (err) {
    console.error("Erro no salvamento:", err);
    if (typeof window.exibirAlertaErro === "function") {
      window.exibirAlertaErro("Erro ao salvar: " + (err.message || "Erro desconhecido."));
    } else {
      alert("Erro ao salvar: " + (err.message || "Erro desconhecido."));
    }
  }
}

window.registrarItem = registrarItem;