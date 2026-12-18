// ==========================================
// CONTROLE DE MODO (BALCÃO / DEMANDA) E MODAL
// ==========================================
import { normalizarModeloDemanda } from "./modelo-demanda.js";
import { obterEmpresaIdAutenticada } from "./empresa-sessao.js";

document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const cargaId = urlParams.get('cargaId');
    const notaFiscal = urlParams.get('nf');
    const modoUrl = urlParams.get('modo');
    if (modoUrl === 'avulso') {
        sessionStorage.setItem('modo_balcao_ativo', 'true');
        sessionStorage.removeItem('active_carga_id');
        sessionStorage.removeItem('active_nf');
    } else if (cargaId) {
        sessionStorage.setItem('active_carga_id', cargaId);
        sessionStorage.setItem('active_nf', notaFiscal || '');
        sessionStorage.removeItem('modo_balcao_ativo');
    }

    // 1. Controle de Abertura e Fechamento do Modal de Configurações
    const btnAbrir = document.getElementById('btnConfigRegistro');
    const modal = document.getElementById('modalConfiguracoes');
    const btnFechar = document.getElementById('fecharModalConfigBtn');
    const btnConcluir = document.getElementById('concluirModalConfigBtn');

    if (btnAbrir && modal) {
        btnAbrir.addEventListener('click', () => {
            console.log("Clique capturado com sucesso! Abrindo modal e sincronizando estados...");
            modal.classList.remove('hidden');
            modal.classList.add('flex');
            
            // Sincroniza o switch e os textos na hora exata que abre o modal
            atualizarIndicadorModo();
        });
    } else {
        console.error("Aviso: Botão #btnConfigRegistro ou Modal #modalConfiguracoes não encontrados neste DOM.");
    }

    const fecharModal = () => {
        if (modal) {
            modal.classList.remove('flex');
            modal.classList.add('hidden');
        }
    };

    if (btnFechar) btnFechar.addEventListener('click', fecharModal);
    if (btnConcluir) btnConcluir.addEventListener('click', fecharModal);

    // Fechar clicando fora do modal (no fundo escuro)
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) fecharModal();
        });
    }

    // 2. Inicialização dos estados ao carregar a página
    atualizarIndicadorModo();
    renderizarCardDemandaAtivaAside();
});


// 3. Função Inteligente de Atualização e Sincronização Estrita dos Modos
async function atualizarIndicadorModo() {
    const isBalcao = sessionStorage.getItem('modo_balcao_ativo') === 'true';
    const activeCargaId = sessionStorage.getItem('active_carga_id');
    const nfAtiva = sessionStorage.getItem('active_nf');

    // Elementos da UI
    const badgeDiv = document.getElementById('badgeModoAtivo');
    const textoModo = document.getElementById('textoModoAtivo');
    const modalInfoDemanda = document.getElementById('modalInfoDemanda');
    const switchBalcao = document.getElementById('switchModoBalcao');
    const switchDemanda = document.getElementById('switchModoDemanda');
    const cardBalcao = document.getElementById('cardBalcaoContainer');
    const cardDemanda = document.getElementById('cardDemandaContainer');

    // 🔒 GARANTE RIGOROSAMENTE A EXCLUSIVIDADE VISUAL DOS SWITCHES
    if (switchBalcao) switchBalcao.checked = isBalcao;
    if (switchDemanda) switchDemanda.checked = !isBalcao; // Se balcão é true, demanda é false (e vice-versa)

    // Estilização visual em tempo real dos cards no modal
    if (cardBalcao && cardDemanda) {
        if (isBalcao) {
            cardBalcao.className = "p-6 bg-amber-950/20 border-2 border-amber-500/60 rounded-3xl flex items-center justify-between shadow-lg transition-all";
            cardDemanda.className = "p-6 bg-slate-800/30 border-2 border-slate-800/50 opacity-60 rounded-3xl flex items-center justify-between shadow-md transition-all";
        } else {
            cardBalcao.className = "p-6 bg-slate-800/30 border-2 border-slate-800/50 opacity-60 rounded-3xl flex items-center justify-between shadow-md transition-all";
            cardDemanda.className = "p-6 bg-indigo-950/25 border-2 border-indigo-500/60 rounded-3xl flex items-center justify-between shadow-lg transition-all";
        }
    }

    // Atualiza o Card da Barra Lateral
    if (badgeDiv && textoModo) {
        if (isBalcao) {
            textoModo.innerText = "Modo Balcão";
            badgeDiv.className = "px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center gap-1.5 shadow-sm animate-pulse";
            if (badgeDiv.querySelector('i')) badgeDiv.querySelector('i').className = "fa-solid fa-store text-[9px]";
        } else if (activeCargaId) {
            textoModo.innerText = "Modo Demanda";
            badgeDiv.className = "px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-indigo-950/60 text-indigo-400 border border-indigo-500/30 flex items-center gap-1.5 shadow-sm";
            if (badgeDiv.querySelector('i')) badgeDiv.querySelector('i').className = "fa-solid fa-box text-[9px]";
        } else {
            textoModo.innerText = "Sem Vínculo";
            badgeDiv.className = "px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-slate-800 text-slate-400 border border-slate-700 flex items-center gap-1.5 shadow-sm";
            if (badgeDiv.querySelector('i')) badgeDiv.querySelector('i').className = "fa-solid fa-triangle-exclamation text-[9px]";
        }
    }

    // Atualiza o texto descritivo do Card de Demanda
    if (modalInfoDemanda) {
        if (activeCargaId) {
            modalInfoDemanda.innerHTML = `
                <div class="text-indigo-300 font-bold text-xs mb-1">📦 Carga Vinculada (NF: ${nfAtiva || '---'})</div>
                <div class="text-slate-300 text-xs">Os lançamentos abatem diretamente o espelho de produção da demanda ativa.</div>
            `;
        } else {
            modalInfoDemanda.innerHTML = `
                <div class="text-slate-300 font-bold text-xs mb-1">Nenhuma carga vinculada</div>
                <div class="text-slate-400 text-xs">Vincule uma carga pelo painel de ordens de serviço para operar neste modo.</div>
            `;
        }
    }
}


// 4. Controle de Exclusividade Mútua em Tempo Real (Efeito Gangorra)
// function selecionarModoRegistro(modo, ativar) {
//     const switchBalcao = document.getElementById('switchModoBalcao');
//     const switchDemanda = document.getElementById('switchModoDemanda');

//     if (modo === 'balcao') {
//         if (ativar) {
//             // Ligou o Balcão -> Força a Demanda a desligar visualmente e no storage
//             localStorage.setItem('modo_balcao_ativo', 'true');
//             if (switchBalcao) switchBalcao.checked = true;
//             if (switchDemanda) switchDemanda.checked = false;
//             console.log("🛒 Modo Balcão ATIVADO. Modo Demanda puxado para desligado.");
//         } else {
//             // Se tentou desligar o balcão manualmente, força a demanda a ligar (nunca ficam os dois desligados)
//             localStorage.removeItem('modo_balcao_ativo');
//             if (switchBalcao) switchBalcao.checked = false;
//             if (switchDemanda) switchDemanda.checked = true;
//             console.log("🔒 Modo Balcão DESATIVADO. Retornando para Modo Demanda.");
//         }
//     } else if (modo === 'demanda') {
//         if (ativar) {
//             // Ligou a Demanda -> Força o Balcão a desligar visualmente e no storage
//             localStorage.removeItem('modo_balcao_ativo');
//             if (switchBalcao) switchBalcao.checked = false;
//             if (switchDemanda) switchDemanda.checked = true;
//             console.log("📦 Modo Demanda ATIVADO. Modo Balcão puxado para desligado.");
//         } else {
//             // Se tentou desligar a demanda manualmente, força o balcão a ligar
//             localStorage.setItem('modo_balcao_ativo', 'true');
//             if (switchBalcao) switchBalcao.checked = true;
//             if (switchDemanda) switchDemanda.checked = false;
//             console.log("🛒 Modo Demanda DESATIVADO. Alternado para Modo Balcão.");
//         }
//     }

//     if (typeof renderizarCardDemandaAtivaAside === "function") {
//         renderizarCardDemandaAtivaAside();
//     }
    
//     // Atualiza a tela, os textos e as cores dos cards em tempo real
//     atualizarIndicadorModo();
// }
// window.selecionarModoRegistro = selecionarModoRegistro;

// 4. Controle de Exclusividade Mútua em Tempo Real (Efeito Gangorra)
function selecionarModoRegistro(modo, ativar) {
    const switchBalcao = document.getElementById('switchModoBalcao');
    const switchDemanda = document.getElementById('switchModoDemanda');
    const containerPedido = document.getElementById('containerPedidoAtivo'); // <--- Linha mantida/adicionada

    if (modo === 'balcao') {
        if (ativar) {
            // Ligou o Balcão -> Força a Demanda a desligar visualmente e no storage
            sessionStorage.setItem('modo_balcao_ativo', 'true');
            if (switchBalcao) switchBalcao.checked = true;
            if (switchDemanda) switchDemanda.checked = false;
            console.log("🛒 Modo Balcão ATIVADO. Modo Demanda puxado para desligado.");
        } else {
            // Se tentou desligar o balcão manualmente, força a demanda a ligar (nunca ficam os dois desligados)
            sessionStorage.removeItem('modo_balcao_ativo');
            if (switchBalcao) switchBalcao.checked = false;
            if (switchDemanda) switchDemanda.checked = true;
            console.log("🔒 Modo Balcão DESATIVADO. Retornando para Modo Demanda.");
        }
    } else if (modo === 'demanda') {
        if (ativar) {
            // Ligou a Demanda -> Força o Balcão a desligar visualmente e no storage
            sessionStorage.removeItem('modo_balcao_ativo');
            if (switchBalcao) switchBalcao.checked = false;
            if (switchDemanda) switchDemanda.checked = true;
            console.log("📦 Modo Demanda ATIVADO. Modo Balcão puxado para desligado.");
        } else {
            // Se tentou desligar a demanda manualmente, força o balcão a ligar
            sessionStorage.setItem('modo_balcao_ativo', 'true');
            if (switchBalcao) switchBalcao.checked = true;
            if (switchDemanda) switchDemanda.checked = false;
            console.log("🛒 Modo Demanda DESATIVADO. Alternado para Modo Balcão.");
        }
    }

    // ⚡ ADIÇÃO CIRÚRGICA: Limpa o card do meio instantaneamente no clique
    if (containerPedido) {
        const isBalcaoAgora = sessionStorage.getItem('modo_balcao_ativo') === 'true';
        if (isBalcaoAgora) {
            containerPedido.innerHTML = `
                <div class="bg-amber-500/10 border border-amber-500/30 p-3 rounded-2xl text-center shadow-inner">
                    <span class="text-[9px] text-amber-400 uppercase font-black tracking-widest block">🛒 MODO BALCÃO ATIVO</span>
                    <span class="text-[10px] text-slate-300 font-medium block mt-1">Lançamento avulso (A demanda principal está pausada).</span>
                </div>
            `;
        } else {
            containerPedido.innerHTML = `
                <div class="bg-slate-900 border border-slate-800 p-3 rounded-xl text-center">
                    <span class="text-[9px] text-slate-500 uppercase font-bold">Carregando demanda...</span>
                </div>
            `;
        }
    }

    if (typeof renderizarCardDemandaAtivaAside === "function") {
        renderizarCardDemandaAtivaAside();
    }
    
    // Atualiza a tela, os textos e as cores dos cards em tempo real
    atualizarIndicadorModo();
}

window.selecionarModoRegistro = selecionarModoRegistro;





// 4. Controle Único do Switch de Modo Balcão (Persistente)
function toggleModoBalcao(checkbox) {
    if (checkbox.checked) {
        sessionStorage.setItem('modo_balcao_ativo', 'true');
        console.log("🛒 Modo Balcão ATIVADO.");
    } else {
        sessionStorage.removeItem('modo_balcao_ativo');
        console.log("🔒 Modo Balcão DESATIVADO.");
    }
    
    if (typeof renderizarCardDemandaAtivaAside === "function") {
        renderizarCardDemandaAtivaAside();
    }
    atualizarIndicadorModo();
}

async function contarAvulsosSemVinculo() {
    try {
        const _supabase = window._supabase;
        if (!_supabase) return { naOs: 0, totalEmpresa: 0 };
        const empresaId = await obterEmpresaIdAutenticada(_supabase);
        if (!empresaId) return { naOs: 0, totalEmpresa: 0 };

        const osAtual = String(window.currentOS || sessionStorage.getItem('currentOS') || '').trim();
        const { data, error } = await _supabase
            .from('itens_os')
            .select('id, os_number')
            .eq('empresa_id', empresaId)
            .is('carga_id', null);

        if (error) return { naOs: 0, totalEmpresa: 0 };
        const lista = data || [];
        const naOs = osAtual
            ? lista.filter((item) => String(item.os_number || '').trim() === osAtual).length
            : lista.length;
        return { naOs, totalEmpresa: lista.length };
    } catch {
        return { naOs: 0, totalEmpresa: 0 };
    }
}

async function renderizarCardDemandaAtivaAside() {
    const activeCargaId = sessionStorage.getItem('active_carga_id');
    const container = document.getElementById('containerPedidoAtivo');
    const modoBalcaoAtivo = sessionStorage.getItem('modo_balcao_ativo') === 'true';
    const osAtual = String(window.currentOS || sessionStorage.getItem('currentOS') || '').trim();
    const urlEncaminharAvulsos = `ControleDeCargas.html?abrirAvulsos=1${osAtual ? `&os=${encodeURIComponent(osAtual)}` : ''}`;
    
    if (!container) return;

    // Se o Modo Balcão estiver ligado, exibe o aviso do balcão + contador de avulsos para encaminhar
    if (modoBalcaoAtivo) {
        const { naOs, totalEmpresa } = await contarAvulsosSemVinculo();
        container.innerHTML = `
            <div class="bg-amber-500/10 border border-amber-500/30 p-3 rounded-2xl text-center shadow-inner space-y-2">
                <span class="text-[9px] text-amber-400 uppercase font-black tracking-widest block">🛒 MODO BALCÃO / AVULSO</span>
                <span class="text-[10px] text-slate-300 font-medium block">Lançamentos sem cliente/carga vinculada vão para a fila de vinculação.</span>
                <div class="flex items-center justify-center gap-2 text-[10px] font-black text-amber-300 bg-slate-950/60 border border-amber-500/20 rounded-xl py-1.5 px-2">
                    <i class="fa-solid fa-flag text-emerald-400"></i>
                    <span>${naOs} nesta OS • ${totalEmpresa} total p/ vincular</span>
                </div>
                <a href="${urlEncaminharAvulsos}" class="block w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-2 text-[9px] font-black uppercase tracking-wider transition-all shadow">
                    <i class="fa-solid fa-share-from-square mr-1"></i> Encaminhar p/ Controle de Cargas
                </a>
            </div>
        `;
        return;
    }

    if (!activeCargaId) {
        const { totalEmpresa } = await contarAvulsosSemVinculo();
        container.innerHTML = `
            <div class="bg-slate-900 border border-slate-800 p-3 rounded-xl text-center space-y-2">
                <span class="text-[9px] text-slate-500 uppercase font-bold block">Nenhuma carga vinculada.</span>
                <button type="button" onclick="abrirModalDemandasDisponiveis()" class="w-full rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[9px] font-black uppercase tracking-wider text-indigo-300 hover:bg-indigo-500/20">
                    Listar demandas pendentes e atrasadas
                </button>
                ${totalEmpresa > 0 ? `
                    <a href="${urlEncaminharAvulsos}" class="block w-full rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[9px] font-black uppercase tracking-wider text-amber-300 hover:bg-amber-500/20">
                        <i class="fa-solid fa-flag mr-1"></i> Vincular Avulsos (${totalEmpresa})
                    </a>
                ` : ''}
            </div>
        `;
        return;
    }

    try {
        const _supabase = window._supabase;
        if (!_supabase) {
            // Se o Supabase ainda estiver carregando, tenta re-tentar em instantes
            setTimeout(renderizarCardDemandaAtivaAside, 300);
            return;
        }

        const empresaId = await obterEmpresaIdAutenticada(_supabase);
        const { data: carga, error } = await _supabase
            .from('cargas_demandas')
            .select('*')
            .eq('id', activeCargaId)
            .eq('empresa_id', empresaId)
            .maybeSingle();
        if (error) throw error;
        if (!carga) {
            console.warn("A carga ativa não pertence à unidade autenticada ou não existe.");
            sessionStorage.removeItem("active_carga_id");
            sessionStorage.removeItem("active_nf");
            const url = new URL(window.location.href);
            if (url.searchParams.get("cargaId") === String(activeCargaId)) {
                url.searchParams.delete("cargaId");
                url.searchParams.delete("nf");
                window.history.replaceState(null, "", url.toString());
            }
            container.innerHTML = `
                <div class="bg-slate-900 border border-slate-800 p-3 rounded-xl text-center">
                    <span class="text-[9px] text-slate-400 uppercase font-bold">Nenhuma carga vinculada.</span>
                    <button type="button" onclick="abrirModalDemandasDisponiveis()" class="mt-3 w-full rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-[9px] font-black uppercase tracking-wider text-indigo-300 hover:bg-indigo-500/20">
                        Listar demandas pendentes e atrasadas
                    </button>
                </div>
            `;
            atualizarIndicadorModo();
            return;
        }

        const { data: itensLancados, error: errItens } = await _supabase
            .from('itens_os')
            .select('tipo_carga, capacidade, carga_id')
            .eq('empresa_id', empresaId)
            .eq('carga_id', activeCargaId);

        if (errItens) throw errItens;

        let htmlItensUnificados = '';
        let totalGeralMeta = 0;
        let totalGeralRealizado = 0;

        (carga.itens || []).forEach(itemDemanda => {
            const demandaTipoNorma = normalizarModeloDemanda(itemDemanda.tipo);

            const realizadosDesteTipo = (itensLancados || []).filter(lancado => {
                const chaveLancada = normalizarModeloDemanda(
                    lancado.tipo_carga,
                    lancado.capacidade,
                );
                return chaveLancada === demandaTipoNorma;
            }).length;

            const metaDesteTipo = itemDemanda.qtd || 0;
            totalGeralMeta += metaDesteTipo;
            totalGeralRealizado += realizadosDesteTipo;

            const restam = Math.max(0, metaDesteTipo - realizadosDesteTipo);
            const completo = realizadosDesteTipo >= metaDesteTipo;

            htmlItensUnificados += `
                <div class="flex items-center justify-between text-[11px] py-2 px-2.5 bg-slate-950/80 rounded-xl border ${completo ? 'border-emerald-500/20 bg-emerald-950/10' : 'border-white/5'} mb-1.5 last:mb-0">
                    <span class="text-white font-bold tracking-tight pr-2 flex-1 break-words">• ${itemDemanda.tipo}</span>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <span class="text-[10px] font-black ${completo ? 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20' : 'text-amber-400 bg-amber-500/10 border border-amber-500/20'} px-2 py-0.5 rounded-lg">
                            ${realizadosDesteTipo}/${metaDesteTipo}x
                        </span>
                        ${!completo ? `
                            <span class="text-[9px] font-bold text-red-400 bg-red-500/10 px-1.5 py-0.5 rounded border border-red-500/20">
                                Falta: ${restam}
                            </span>
                        ` : `
                            <span class="text-[9px] font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">✓</span>
                        `}
                    </div>
                </div>
            `;
        });

        const progressoGeral = totalGeralMeta > 0 ? Math.min(Math.round((totalGeralRealizado / totalGeralMeta) * 100), 100) : 0;
        const statusCarga = (carga.status || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
        const isCargaConcluida = statusCarga === "concluido" ||
            (totalGeralMeta > 0 && totalGeralRealizado >= totalGeralMeta);
        const botaoProximaDemanda = isCargaConcluida ? `
            <button type="button" onclick="abrirModalDemandasDisponiveis()" class="w-full rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3 py-2.5 text-[9px] font-black uppercase tracking-wider text-indigo-300 transition hover:bg-indigo-500/20">
                <i class="fa-solid fa-list-check mr-1"></i> Listar demandas pendentes e atrasadas
            </button>
        ` : '';

        container.innerHTML = `
            <div class="bg-slate-900 border ${isCargaConcluida ? 'border-emerald-500/30' : 'border-amber-500/30'} p-3.5 rounded-2xl shadow-inner space-y-2.5">
                <div class="flex justify-between items-center">
                    <span class="text-[9px] font-black ${isCargaConcluida ? 'text-emerald-400 bg-emerald-500/10' : 'text-amber-400 bg-amber-500/10'} px-2 py-0.5 rounded uppercase tracking-wider">
                        ${isCargaConcluida ? 'CONCLUÍDO' : 'EM ANDAMENTO'}
                    </span>
                    <span class="text-[9px] text-slate-400 font-mono font-bold">${progressoGeral}%</span>
                </div>

                <div>
                    <div class="text-xs font-black text-white tracking-tight">NF: ${carga.nota_fiscal}</div>
                    <div class="text-[10px] text-amber-500 font-medium truncate">${carga.cliente}</div>
                </div>

                <div class="space-y-1 pt-1 border-t border-slate-800">
                    <div class="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Espelho de Produção (Andamento)</div>
                    ${htmlItensUnificados}
                </div>
                ${botaoProximaDemanda}
            </div>
        `;
    } catch (err) {
        console.error("Erro ao renderizar card lateral da carga:", err);
        // Fallback para evitar travamento visual caso ocorra erro na query
        container.innerHTML = `
            <div class="bg-slate-900 border border-red-500/30 p-3 rounded-xl text-center">
                <span class="text-[9px] text-red-400 uppercase font-bold">Erro ao carregar demanda. Tente novamente.</span>
            </div>
        `;
    }
}

function abrirModalDemandasDisponiveis() {
    const modal = document.getElementById("modalSelecaoDemandas");
    const lista = document.getElementById("listaDemandasDisponiveis");
    if (!modal || !lista) return;

    modal.classList.remove("hidden");
    modal.classList.add("flex");
    lista.innerHTML = '<p class="text-center text-xs text-slate-400">Carregando demandas...</p>';
    carregarDemandasDisponiveis(lista);
}

function fecharModalDemandasDisponiveis() {
    const modal = document.getElementById("modalSelecaoDemandas");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

async function carregarDemandasDisponiveis(lista) {
    try {
        const supabase = window._supabase;
        if (!supabase) throw new Error("O serviço de demandas ainda está inicializando. Aguarde e tente novamente.");

        const empresaId = await obterEmpresaIdAutenticada(supabase);

        const { data, error } = await supabase
            .from("cargas_demandas")
            .select("id, nota_fiscal, cliente, vendedor_nome, itens, status, data_criacao")
            .eq("empresa_id", empresaId)
            .order("data_criacao", { ascending: true });

        if (error) throw error;

        const activeCargaId = sessionStorage.getItem("active_carga_id");
        const agora = Date.now();
        const demandas = (data || [])
            .map((carga) => {
                const status = (carga.status || "pendente")
                    .normalize("NFD")
                    .replace(/[\u0300-\u036f]/g, "")
                    .toLowerCase();
                const pendente = status === "pendente";
                const atrasadaPorStatus =
                    status === "atrasada" ||
                    status === "atrasado" ||
                    status === "atraso";
                const horasEmAberto = carga.data_criacao
                    ? (agora - new Date(carga.data_criacao).getTime()) / (1000 * 60 * 60)
                    : 0;
                const atrasadaPorTempo = pendente && horasEmAberto > 24;
                if (
                    String(carga.id) === String(activeCargaId) ||
                    (!pendente && !atrasadaPorStatus)
                ) return null;

                return {
                    ...carga,
                    statusLista: atrasadaPorStatus || atrasadaPorTempo ? "Atrasada" : "Pendente",
                    dataOrdenacao: Number.isFinite(Date.parse(carga.data_criacao))
                        ? Date.parse(carga.data_criacao)
                        : agora,
                };
            })
            .filter(Boolean)
            .sort((a, b) => {
                if (a.statusLista !== b.statusLista) return a.statusLista === "Atrasada" ? -1 : 1;
                return a.dataOrdenacao - b.dataOrdenacao;
            });

        lista.replaceChildren();
        if (demandas.length === 0) {
            const vazio = document.createElement("p");
            vazio.className = "py-8 text-center text-xs text-slate-400";
            vazio.textContent = "Não há outras demandas pendentes ou atrasadas para esta unidade.";
            lista.appendChild(vazio);
            return;
        }

        demandas.forEach((carga) => {
            const botao = document.createElement("button");
            botao.type = "button";
            botao.className = "w-full rounded-2xl border border-slate-700 bg-slate-950/60 p-4 text-left transition hover:border-indigo-400/60 hover:bg-indigo-950/30";
            botao.addEventListener("click", () => selecionarDemandaDisponivel(carga));

            const topo = document.createElement("div");
            topo.className = "flex items-start justify-between gap-3";

            const titulo = document.createElement("span");
            titulo.className = "text-xs font-black text-white";
            titulo.textContent = `NF: ${carga.nota_fiscal || "S/N"} — ${carga.cliente || "Cliente não informado"}`;

            const status = document.createElement("span");
            status.className = carga.statusLista === "Atrasada"
                ? "shrink-0 rounded-full border border-red-500/30 bg-red-500/10 px-2 py-1 text-[9px] font-black uppercase text-red-300"
                : "shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[9px] font-black uppercase text-amber-300";
            status.textContent = carga.statusLista;
            topo.append(titulo, status);

            const detalhes = document.createElement("p");
            detalhes.className = "mt-2 text-[10px] text-slate-400";
            detalhes.textContent = `${carga.vendedor_nome || "Oficina / Interno"} • ${(carga.itens || []).map((item) => `${item.qtd}x ${item.tipo}`).join(", ") || "Sem itens"}`;

            botao.append(topo, detalhes);
            lista.appendChild(botao);
        });
    } catch (error) {
        console.error("Erro ao carregar demandas pendentes e atrasadas:", error);
        lista.replaceChildren();
        const erro = document.createElement("p");
        erro.className = "py-8 text-center text-xs text-red-300";
        erro.textContent = error.message || "Não foi possível carregar as demandas.";
        lista.appendChild(erro);

        const tentarNovamente = document.createElement("button");
        tentarNovamente.type = "button";
        tentarNovamente.className = "mx-auto block rounded-lg border border-slate-700 px-4 py-2 text-[10px] font-bold uppercase text-slate-300 hover:border-indigo-400 hover:text-white";
        tentarNovamente.textContent = "Tentar novamente";
        tentarNovamente.addEventListener("click", () => carregarDemandasDisponiveis(lista));
        lista.appendChild(tentarNovamente);
    }
}

function selecionarDemandaDisponivel(carga) {
    sessionStorage.setItem("active_carga_id", carga.id);
    sessionStorage.setItem("active_nf", carga.nota_fiscal || "");
    sessionStorage.removeItem("modo_balcao_ativo");

    const url = new URL(window.location.href);
    url.searchParams.set("cargaId", carga.id);
    if (carga.nota_fiscal) url.searchParams.set("nf", carga.nota_fiscal);
    else url.searchParams.delete("nf");
    window.history.replaceState(null, "", url.toString());

    fecharModalDemandasDisponiveis();
    atualizarIndicadorModo();
    renderizarCardDemandaAtivaAside();
}

// 5. EXPORTAÇÕES GLOBAIS
window.toggleModoBalcao = toggleModoBalcao;
window.atualizarIndicadorModo = atualizarIndicadorModo;
window.renderizarCardDemandaAtivaAside = renderizarCardDemandaAtivaAside;
window.abrirModalDemandasDisponiveis = abrirModalDemandasDisponiveis;
window.fecharModalDemandasDisponiveis = fecharModalDemandasDisponiveis;


// 6. Função para alternar entre as abas do modal de configurações
function mudarAbaModal(aba) {
    const abaModo = document.getElementById('abaConteudoModo');
    const abaGeral = document.getElementById('abaConteudoGeral');
    const btnModo = document.getElementById('tabBtnModo');
    const btnGeral = document.getElementById('tabBtnGeral');

    if (aba === 'modo') {
        abaModo.classList.remove('hidden');
        abaGeral.classList.add('hidden');

        btnModo.className = "px-5 py-2.5 text-xs font-black uppercase tracking-wider rounded-t-xl border-t border-x border-amber-500/40 bg-slate-900 text-amber-400 transition-all flex items-center gap-2";
        btnGeral.className = "px-5 py-2.5 text-xs font-black uppercase tracking-wider rounded-t-xl border-t border-x border-transparent text-slate-400 hover:text-white hover:bg-slate-800/40 transition-all flex items-center gap-2";
    } else if (aba === 'geral') {
        abaGeral.classList.remove('hidden');
        abaModo.classList.add('hidden');

        btnGeral.className = "px-5 py-2.5 text-xs font-black uppercase tracking-wider rounded-t-xl border-t border-x border-amber-500/40 bg-slate-900 text-amber-400 transition-all flex items-center gap-2";
        btnModo.className = "px-5 py-2.5 text-xs font-black uppercase tracking-wider rounded-t-xl border-t border-x border-transparent text-slate-400 hover:text-white hover:bg-slate-800/40 transition-all flex items-center gap-2";
    }
}

window.mudarAbaModal = mudarAbaModal;