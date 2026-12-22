// ==========================================
// MÓDULO DE ETIQUETAS E GESTÃO DE LOTES (YaSe PRO)
// ==========================================

const MESES_ETIQUETA = [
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

let itemAtualModalEtiqueta = null;
let usarFallbackLocalEtiquetas = false;
let abaAtualCentralEtiquetas = "pendentes";
let loteDetalheAbertoId = null;
let cacheCentralItensPendentes = [];
let cacheCentralItensImpressos = [];
let cacheCentralLotes = [];
let cacheCentralLoteItens = [];

window.mapaStatusEtiquetasLocal = window.mapaStatusEtiquetasLocal || {};

function escaparHtml(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (caractere) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[caractere]));
}

function obterSupabaseEtiquetas() {
  if (window._supabase) return window._supabase;
  if (window.YaseSession?.createSupabaseClient) {
    return window.YaseSession.createSupabaseClient("unit");
  }
  return null;
}

function obterEmpresaIdEtiquetas() {
  if (window.YaseSession?.getUnitEmpresaId) {
    return window.YaseSession.getUnitEmpresaId();
  }
  return window.sessionStorage.getItem("empresa_id");
}

function obterOsAtualEtiquetas() {
  return String(window.currentOS || window.sessionStorage.getItem("currentOS") || "").trim();
}

function obterOperadorEtiquetas() {
  const user = window.YaseSession?.getUnitUser ? window.YaseSession.getUnitUser() : null;
  return (
    user?.nome_completo ||
    window.sessionStorage.getItem("nome_operador") ||
    "Operador"
  );
}

function gerarUuidLocal() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "local-" + Date.now() + "-" + Math.random().toString(16).slice(2, 10);
}

function ehErroSchemaEtiquetas(error) {
  if (!error) return false;
  const code = String(error.code || "").toUpperCase();
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the") ||
    msg.includes("schema cache")
  );
}

function chaveStoreLocal(empresaId) {
  return `yase_etiquetas_estado_v1_${empresaId || "sem_empresa"}`;
}

function lerStoreLocal(empresaId) {
  try {
    const bruto = window.localStorage.getItem(chaveStoreLocal(empresaId));
    if (!bruto) return { itensStatus: {}, lotes: [] };
    const parsed = JSON.parse(bruto);
    return {
      itensStatus: parsed?.itensStatus && typeof parsed.itensStatus === "object" ? parsed.itensStatus : {},
      lotes: Array.isArray(parsed?.lotes) ? parsed.lotes : [],
    };
  } catch {
    return { itensStatus: {}, lotes: [] };
  }
}

function gravarStoreLocal(empresaId, store) {
  try {
    window.localStorage.setItem(chaveStoreLocal(empresaId), JSON.stringify(store));
  } catch (err) {
    console.warn("Não foi possível gravar estado local de etiquetas:", err);
  }
}

function atualizarAvisoModoLocal(ativo) {
  usarFallbackLocalEtiquetas = Boolean(ativo);
  const banner = document.getElementById("avisoModoLocalEtiquetas");
  if (banner) {
    banner.classList.toggle("hidden", !usarFallbackLocalEtiquetas);
  }
}

function formatarValidadeManutencao(proxRecarga) {
  const bruto = String(proxRecarga || "").trim();
  if (!bruto) {
    const hoje = new Date();
    return `${MESES_ETIQUETA[hoje.getMonth()]} ${hoje.getFullYear()}`;
  }

  const isoMatch = bruto.match(/^(\d{4})-(\d{2})/);
  if (isoMatch) {
    const mesIdx = Number.parseInt(isoMatch[2], 10) - 1;
    if (mesIdx >= 0 && mesIdx < 12) {
      return `${MESES_ETIQUETA[mesIdx]} ${isoMatch[1]}`;
    }
  }

  const brMatch = bruto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    const mesIdx = Number.parseInt(brMatch[2], 10) - 1;
    if (mesIdx >= 0 && mesIdx < 12) {
      return `${MESES_ETIQUETA[mesIdx]} ${brMatch[3]}`;
    }
  }

  const dt = new Date(bruto);
  if (!Number.isNaN(dt.getTime())) {
    return `${MESES_ETIQUETA[dt.getMonth()]} ${dt.getFullYear()}`;
  }

  return bruto;
}

function formatarSeloEtiqueta(dados) {
  const prefixo = dados?.prefixo_selo ? `${dados.prefixo_selo}-` : "";
  const numeroSelo = dados?.selo_inmetro ?? dados?.n_selo ?? dados?.selo ?? "---";
  return `${prefixo}${numeroSelo}`;
}

function formatarCodigoBarras(dados) {
  return String(
    dados?.cod_barras ||
      dados?.codigo_barras ||
      dados?.nr_cilindro ||
      dados?.numero_cilindro ||
      dados?.cilindro ||
      "---",
  );
}

function formatarDataHoraCurta(isoStr) {
  if (!isoStr) return "---";
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return String(isoStr);
  return dt.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function gerarCodigoLote(prefixoTipo, osNumero) {
  const agora = new Date();
  const yyyy = agora.getFullYear();
  const mm = String(agora.getMonth() + 1).padStart(2, "0");
  const dd = String(agora.getDate()).padStart(2, "0");
  const hh = String(agora.getHours()).padStart(2, "0");
  const mi = String(agora.getMinutes()).padStart(2, "0");
  const ss = String(agora.getSeconds()).padStart(2, "0");
  const osTag = osNumero ? `OS${String(osNumero).replace(/\W+/g, "")}` : "EMP";
  return `${prefixoTipo}-${osTag}-${dd}${mm}${yyyy}-${hh}${mi}${ss}`;
}

function gerarCodigoLoteAvulsoDia(osNumero) {
  const agora = new Date();
  const yyyy = agora.getFullYear();
  const mm = String(agora.getMonth() + 1).padStart(2, "0");
  const dd = String(agora.getDate()).padStart(2, "0");
  const osTag = osNumero ? `OS${String(osNumero).replace(/\W+/g, "")}` : "EMP";
  return `AVULSO-${osTag}-${dd}${mm}${yyyy}`;
}

function montarSnapshotItemLote(item, empresaId, loteId, impresso, agoraIso) {
  return {
    empresa_id: empresaId,
    lote_id: loteId,
    extintor_id: item.id,
    os_number: item.os_number ? String(item.os_number) : obterOsAtualEtiquetas(),
    selo_inmetro: item.selo_inmetro !== undefined && item.selo_inmetro !== null ? String(item.selo_inmetro) : "",
    prefixo_selo: item.prefixo_selo ? String(item.prefixo_selo) : "",
    nr_cilindro: item.nr_cilindro || item.numero_cilindro || "",
    cod_barras: formatarCodigoBarras(item),
    tipo_carga: item.tipo_carga || "",
    capacidade: item.capacidade || "",
    nivel_manutencao: Number(item.nivel_manutencao || item.nivel || 2),
    prox_recarga: item.prox_recarga ? String(item.prox_recarga) : "",
    prox_reteste: item.prox_reteste !== undefined && item.prox_reteste !== null ? String(item.prox_reteste) : "",
    impresso: Boolean(impresso),
    impresso_em: impresso ? agoraIso : null,
  };
}

// ==========================================
// PREFERÊNCIAS DO USUÁRIO
// ==========================================

function carregarPreferenciasEtiqueta() {
  const empresaId = obterEmpresaIdEtiquetas() || "default";
  const prefConfirmar = window.localStorage.getItem(`yase_pref_etiqueta_ao_registrar_${empresaId}`);
  const prefQtd = window.localStorage.getItem(`yase_pref_qtd_lote_${empresaId}`);

  const switchEl = document.getElementById("switchEtiqueta");
  if (switchEl) {
    switchEl.checked = prefConfirmar === null ? true : prefConfirmar === "true";
  }

  const qtdNum = Number.parseInt(prefQtd || "10", 10);
  const qtdValida = Number.isFinite(qtdNum) && qtdNum > 0 ? qtdNum : 10;
  const inputQtdModal = document.getElementById("inputQtdLote");
  const inputQtdCentral = document.getElementById("inputQtdSelecionarLote");
  if (inputQtdModal) inputQtdModal.value = qtdValida;
  if (inputQtdCentral) inputQtdCentral.value = qtdValida;
}

window.salvarPreferenciaEtiquetaAoRegistrar = function (ativado) {
  const empresaId = obterEmpresaIdEtiquetas() || "default";
  window.localStorage.setItem(
    `yase_pref_etiqueta_ao_registrar_${empresaId}`,
    ativado ? "true" : "false",
  );
};

window.sincronizarQtdLote = function (valor) {
  const num = Number.parseInt(valor || "10", 10);
  const valido = Number.isFinite(num) && num > 0 ? num : 10;
  const empresaId = obterEmpresaIdEtiquetas() || "default";
  window.localStorage.setItem(`yase_pref_qtd_lote_${empresaId}`, String(valido));

  const inputQtdModal = document.getElementById("inputQtdLote");
  const inputQtdCentral = document.getElementById("inputQtdSelecionarLote");
  if (inputQtdModal && String(inputQtdModal.value) !== String(valido)) inputQtdModal.value = valido;
  if (inputQtdCentral && String(inputQtdCentral.value) !== String(valido)) inputQtdCentral.value = valido;
};

// ==========================================
// ==========================================
// BUSCA DE EMPRESA (LOGO & DADOS DINÂMICOS POR CNPJ)
// ==========================================

function formatarCnpjEtiqueta(valor) {
  const digits = String(valor || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length !== 14) return String(valor || "").trim();
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function formatarTelefoneEtiqueta(valor) {
  const digits = String(valor || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) {
    return digits.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  }
  if (digits.length === 11) {
    return digits.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
  }
  return String(valor || "").trim();
}

function montarEnderecoEmpresaEtiqueta(empData) {
  if (!empData) return "";
  const ruaNum = String(empData.endereco || "").trim();
  const bairro = String(empData.bairro || "").trim();
  let cidade = String(empData.cidade || empData.cidade_uf || "").trim();
  let uf = String(empData.uf || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);

  if (!uf && cidade) {
    const matchLegacy = cidade.match(/^(.*?)\s*(?:\/|-)\s*([A-Za-z]{2})$/);
    if (matchLegacy) {
      cidade = matchLegacy[1].trim();
      uf = matchLegacy[2].toUpperCase();
    }
  }

  let parteRuaBairro = ruaNum;
  if (ruaNum && bairro) {
    const jaTerminaComBairro = ruaNum.toLowerCase().endsWith(bairro.toLowerCase());
    parteRuaBairro = jaTerminaComBairro ? ruaNum : `${ruaNum}, ${bairro}`;
  } else if (!ruaNum && bairro) {
    parteRuaBairro = bairro;
  }

  const parteCidadeUf = [cidade, uf].filter(Boolean).join("/");
  return [parteRuaBairro, parteCidadeUf].filter(Boolean).join(" | ").toUpperCase();
}

async function buscarDadosEmpresaSupabase() {
  let nomeFantasia = "";
  let razaoSocial = "";
  let endereco = "";
  let cnpj = "";
  let fone = "";
  let logo = "";

  try {
    const sb = obterSupabaseEtiquetas();
    const empresaIdLocal = obterEmpresaIdEtiquetas();

    if (empresaIdLocal && sb) {
      const { data: empData, error } = await sb
        .from("empresas")
        .select("*")
        .eq("id", empresaIdLocal)
        .maybeSingle();

      if (!error && empData) {
        nomeFantasia = String(empData.nome_fantasia || "").trim();
        razaoSocial = String(empData.razao_social || empData.nome_fantasia || "").trim();
        endereco = montarEnderecoEmpresaEtiqueta(empData);
        cnpj = formatarCnpjEtiqueta(empData.cnpj || "");
        fone = formatarTelefoneEtiqueta(empData.telefone || "");
        logo = String(empData.logo || empData.logo_url || "").trim();
      }
    }
  } catch (err) {
    console.error("Erro ao buscar dados da empresa no Supabase:", err);
  }

  if (!razaoSocial && !nomeFantasia) {
    const nomeSessao = String(window.sessionStorage.getItem("nome_empresa") || "").trim();
    nomeFantasia = nomeSessao;
    razaoSocial = nomeSessao || "EMPRESA";
  }
  if (!cnpj) {
    cnpj = formatarCnpjEtiqueta(window.sessionStorage.getItem("user_cnpj") || "");
  }

  const linhaContato = [cnpj ? `CNPJ: ${cnpj}` : "", fone ? `Tel: ${fone}` : ""]
    .filter(Boolean)
    .join(" | ");

  return {
    nomeFantasia,
    razaoSocial: razaoSocial || nomeFantasia || "EMPRESA",
    endereco,
    cnpj,
    fone,
    linhaContato,
    logo,
  };
}

// ==========================================
// 1. MODAL DE ETIQUETA AVULSA (UNITÁRIA)
// ==========================================

async function prepararModalEtiqueta(dados) {
  if (!dados) {
    console.error("Nenhum dado foi passado para preparar a etiqueta.");
    return;
  }

  itemAtualModalEtiqueta = { ...dados };

  const setElementText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };

  const emp = await buscarDadosEmpresaSupabase();

  setElementText("etiqueta_empresa_nome", emp.razaoSocial);

  const enderecoEl = document.getElementById("etiqueta_empresa_endereco");
  if (enderecoEl) {
    if (emp.endereco) {
      enderecoEl.innerText = emp.endereco;
      enderecoEl.style.display = "block";
    } else {
      enderecoEl.innerText = "";
      enderecoEl.style.display = "none";
    }
  }

  const contatoEl = document.getElementById("etiqueta_empresa_contato");
  if (contatoEl) {
    if (emp.linhaContato) {
      contatoEl.innerText = emp.linhaContato;
      contatoEl.style.display = "block";
    } else {
      contatoEl.innerText = "";
      contatoEl.style.display = "none";
    }
  }

  const nivel = dados.nivel_manutencao ?? dados.nivel ?? 2;
  setElementText("etiqueta_val_manut", formatarValidadeManutencao(dados.prox_recarga));
  setElementText("etiqueta_val_reteste", dados.prox_reteste || "---");
  setElementText("etiqueta_nivel", `NÍVEL ${nivel}`);
  setElementText("etiqueta_tipo", dados.tipo_carga || "---");
  setElementText("etiqueta_cap", dados.capacidade || "---");
  setElementText(
    "etiqueta_cilindro",
    dados.nr_cilindro || dados.cilindro || dados.numero_cilindro || "---",
  );
  setElementText("etiqueta_selo", formatarSeloEtiqueta(dados));

  const codigoBarrasReal = formatarCodigoBarras(dados);
  if (typeof JsBarcode === "function") {
    try {
      JsBarcode("#barcode_preview", codigoBarrasReal, {
        format: "CODE128",
        width: 1.2,
        height: 22,
        displayValue: false,
        lineColor: "#000",
      });
    } catch (e) {
      console.error("Erro ao gerar código de barras no preview:", e);
    }
  }
  setElementText("barcode_text_manual", codigoBarrasReal);

  const brandBox = document.getElementById("etiqueta_brand_box");
  const imgLogoCentral = document.getElementById("logo_central_etiqueta");
  const fallbackLogo = document.getElementById("logo_fallback_etiqueta");

  if (emp.logo && imgLogoCentral) {
    imgLogoCentral.src = emp.logo;
    imgLogoCentral.alt = emp.nomeFantasia || emp.razaoSocial || "Logo";
    imgLogoCentral.style.display = "block";
    if (fallbackLogo) fallbackLogo.style.display = "none";
    if (brandBox) brandBox.style.display = "flex";
  } else if (emp.nomeFantasia && fallbackLogo) {
    if (imgLogoCentral) imgLogoCentral.style.display = "none";
    fallbackLogo.innerText = emp.nomeFantasia;
    fallbackLogo.style.display = "block";
    if (brandBox) brandBox.style.display = "flex";
  } else {
    if (imgLogoCentral) imgLogoCentral.style.display = "none";
    if (fallbackLogo) fallbackLogo.style.display = "none";
    if (brandBox) brandBox.style.display = "none";
  }

  const modalEtiqueta = document.getElementById("modalEtiqueta");
  if (modalEtiqueta) {
    modalEtiqueta.classList.remove("hidden");
    modalEtiqueta.classList.add("flex");
  }
}

function fecharModalEtiqueta() {
  const modal = document.getElementById("modalEtiqueta");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
}

function montarHtmlEtiqueta(dados, emp, svgId) {
  const nivel = dados.nivel_manutencao ?? dados.nivel ?? 2;
  const dataEtiqueta = formatarValidadeManutencao(dados.prox_recarga);
  const reteste = dados.prox_reteste || "---";
  const tipo = dados.tipo_carga || "---";
  const cap = dados.capacidade || "---";
  const cilindro = dados.nr_cilindro || dados.numero_cilindro || dados.cilindro || "---";
  const seloFmt = formatarSeloEtiqueta(dados);
  const codigoBarras = formatarCodigoBarras(dados);

  const blocoMarcaHtml = emp.logo
    ? `<div style="width: 20mm; height: 9mm; display: flex; align-items: center; justify-content: center; margin-right: 4px; flex-shrink: 0; overflow: hidden;">
        <img src="${escaparHtml(emp.logo)}" alt="${escaparHtml(emp.nomeFantasia || emp.razaoSocial || "Logo")}" style="max-width: 20mm; max-height: 9mm; object-fit: contain; display: block;" />
      </div>`
    : emp.nomeFantasia
      ? `<div style="width: 20mm; height: 9mm; display: flex; align-items: center; justify-content: center; margin-right: 4px; flex-shrink: 0; overflow: hidden;">
          <span style="font-size: 6.5px; font-weight: 900; line-height: 1.05; text-transform: uppercase; text-align: center; word-break: break-word; color: #000;">${escaparHtml(emp.nomeFantasia)}</span>
        </div>`
      : "";

  const enderecoHtml = emp.endereco
    ? `<div style="font-size: 5.5px; font-weight: 700; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escaparHtml(emp.endereco)}</div>`
    : "";

  const contatoHtml = emp.linhaContato
    ? `<div style="font-size: 5.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escaparHtml(emp.linhaContato)}</div>`
    : "";

  return `
    <div class="etiqueta-pagina" style="width: 100mm; height: 50mm; border: 1.5px solid #000; padding: 6px 8px; display: flex; flex-direction: column; justify-content: space-between; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; box-sizing: border-box; overflow: hidden;">
      <div style="display: flex; justify-content: space-between; align-items: stretch; flex: 1; overflow: hidden;">
        <div style="display: flex; flex-direction: column; justify-content: space-between; flex: 1; padding-right: 6px; box-sizing: border-box; min-width: 0;">
          <div style="display: flex; align-items: center; border-bottom: 1.5px solid #000; padding-bottom: 2px; margin-bottom: 2px;">
            ${blocoMarcaHtml}
            <div style="text-align: left; flex: 1; min-width: 0; overflow: hidden;">
              <div style="font-size: 8px; font-weight: 900; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escaparHtml(emp.razaoSocial)}</div>
              ${enderecoHtml}
              ${contatoHtml}
            </div>
          </div>

          <div style="font-size: 4.5px; text-align: center; font-weight: 700; text-transform: uppercase; line-height: 1.1; margin-bottom: 2px;">
            PARA CONCESSÃO DE GARANTIA ESTE EXTINTOR DEVE SER VERIFICADO MENSALMENTE, GARANTIA DE 1 ANO, CONTRA A DESPRESSURIZAÇÃO. A VIOLAÇÃO DO LACRE INTERROMPE A GARANTIA.
          </div>

          <div style="display: grid; grid-template-columns: repeat(3, 1fr); border: 1.5px solid #000; margin-bottom: 2px; background: #fff;">
            <div style="border-right: 1.5px solid #000; text-align: center; padding: 1px;">
              <div style="font-size: 4.8px; font-weight: 900; text-transform: uppercase;">Próx. Manut. 2º Nível</div>
              <div style="font-size: 8px; font-weight: 700;">${escaparHtml(dataEtiqueta)}</div>
            </div>
            <div style="border-right: 1.5px solid #000; text-align: center; padding: 1px;">
              <div style="font-size: 4.8px; font-weight: 900; text-transform: uppercase;">Próx. Manut. 3º Nível</div>
              <div style="font-size: 8px; font-weight: 700;">${escaparHtml(reteste)}</div>
            </div>
            <div style="text-align: center; padding: 1px; background: #000; color: #fff;">
              <div style="font-size: 4.8px; font-weight: 900; text-transform: uppercase; color: #fff;">Manut. Realizada</div>
              <div style="font-size: 8px; font-weight: 700; font-style: italic;">NÍVEL ${escaparHtml(nivel)}</div>
            </div>
          </div>
        </div>

        <div style="width: 26px; border-left: 2px dashed #000; display: flex; align-items: center; justify-content: center; background: #f8fafc; flex-shrink: 0;">
          <span style="font-weight: 900; font-size: 10px; letter-spacing: 1px; writing-mode: vertical-rl; transform: rotate(180deg); text-align: center;">
            ${escaparHtml(seloFmt)}
          </span>
        </div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: flex-end; border-top: 1px solid #ccc; padding-top: 2px; margin-top: 2px;">
        <div style="font-size: 6px; font-weight: 700; font-style: italic; line-height: 1.2;">
          Tipo: ${escaparHtml(tipo)} | Cap: ${escaparHtml(cap)}<br />
          Nº Cilindro: <span style="font-weight: 900;">${escaparHtml(cilindro)}</span>
        </div>
        <div style="display: flex; flex-direction: column; align-items: center;">
          <svg id="${escaparHtml(svgId)}" style="height: 18px; max-width: 45mm;"></svg>
          <span style="font-size: 7px; font-weight: 700; letter-spacing: 0.5px; margin-top: -2px;">${escaparHtml(codigoBarras)}</span>
        </div>
      </div>
    </div>
  `;
}

async function abrirJanelaImpressaoEtiquetas(itens) {
  if (!Array.isArray(itens) || itens.length === 0) return false;

  const janela = window.open("", "", "width=850,height=650");
  if (!janela) {
    alert("⚠️ O navegador bloqueou a janela de impressão. Libere pop-ups para este site.");
    return false;
  }

  const emp = await buscarDadosEmpresaSupabase();
  const etiquetasHtml = itens
    .map((item, idx) => montarHtmlEtiqueta(item, emp, `barcode_etq_${idx}`))
    .join("");

  const scriptsBarcode = itens
    .map((item, idx) => {
      const codigo = JSON.stringify(formatarCodigoBarras(item));
      return `try { JsBarcode("#barcode_etq_${idx}", ${codigo}, { format: "CODE128", width: 1.2, height: 18, displayValue: false, lineColor: "#000" }); } catch (e) { console.error(e); }`;
    })
    .join("\n");

  janela.document.open();
  janela.document.write(`<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Impressão de Etiquetas (${itens.length})</title>
  <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js"></script>
  <style>
    @page { size: 100mm 50mm; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .etiqueta-pagina { page-break-after: always; break-after: page; }
    .etiqueta-pagina:last-child { page-break-after: auto; break-after: auto; }
  </style>
</head>
<body>
  ${etiquetasHtml}
  <script>
    window.addEventListener("load", function() {
      setTimeout(function() {
        ${scriptsBarcode}
        window.print();
        setTimeout(function() { window.close(); }, 500);
      }, 300);
    });
  </script>
</body>
</html>`);
  janela.document.close();
  return true;
}

async function validarEImprimir() {
  if (!itemAtualModalEtiqueta) {
    alert("Dados da etiqueta não encontrados.");
    return;
  }

  const imprimiu = await abrirJanelaImpressaoEtiquetas([itemAtualModalEtiqueta]);
  if (!imprimiu) return;

  fecharModalEtiqueta();

  if (itemAtualModalEtiqueta.id) {
    try {
      await registrarImpressaoEmLote([itemAtualModalEtiqueta], "AVULSO", {
        imprimirAgora: true,
      });
      await atualizarIndicadoresTelaEtiquetas();
    } catch (err) {
      console.error("Erro ao registrar lote avulso da etiqueta:", err);
    }
  }
}

function verificarEImprimirUnitario(item) {
  const desativado = window.localStorage.getItem("desativar_funcoes_etiqueta") === "true";
  if (desativado) {
    alert("As funções de impressão de etiquetas estão desativadas no sistema.");
    return;
  }
  prepararModalEtiqueta(item);
}

// ==========================================
// 2. PERSISTÊNCIA DE LOTES & STATUS (MULTI-TENANT)
// ==========================================

async function salvarLoteLocal(itens, tipoOrigem, { imprimirAgora, loteExistenteId = null } = {}) {
  const empresaId = obterEmpresaIdEtiquetas() || "default";
  const store = lerStoreLocal(empresaId);
  const agoraIso = new Date().toISOString();
  const osRef = itens[0]?.os_number ? String(itens[0].os_number) : obterOsAtualEtiquetas();

  let loteAlvo = null;

  if (loteExistenteId) {
    loteAlvo = store.lotes.find((l) => String(l.id) === String(loteExistenteId)) || null;
  } else if (tipoOrigem === "AVULSO") {
    const codigoDia = gerarCodigoLoteAvulsoDia(osRef);
    loteAlvo = store.lotes.find(
      (l) => l.codigo_lote === codigoDia && String(l.os_number || "") === String(osRef || ""),
    );
  }

  if (!loteAlvo) {
    const prefixo = tipoOrigem === "AVULSO" ? "AVULSO" : tipoOrigem === "REIMPRESSAO" ? "REIMP" : "LOTE";
    loteAlvo = {
      id: gerarUuidLocal(),
      empresa_id: empresaId,
      os_number: osRef,
      codigo_lote: tipoOrigem === "AVULSO" ? gerarCodigoLoteAvulsoDia(osRef) : gerarCodigoLote(prefixo, osRef),
      tipo_origem: tipoOrigem,
      quantidade_extintores: 0,
      status: imprimirAgora ? "impresso" : "pendente",
      operador: obterOperadorEtiquetas(),
      created_at: agoraIso,
      impresso_em: imprimirAgora ? agoraIso : null,
      itens: [],
    };
    store.lotes.unshift(loteAlvo);
  }

  itens.forEach((item) => {
    const idStr = String(item.id);
    const existente = loteAlvo.itens.find((li) => String(li.extintor_id) === idStr);
    if (existente) {
      if (imprimirAgora) {
        existente.impresso = true;
        existente.impresso_em = agoraIso;
      }
    } else {
      loteAlvo.itens.push({
        id: gerarUuidLocal(),
        ...montarSnapshotItemLote(item, empresaId, loteAlvo.id, imprimirAgora, agoraIso),
      });
    }

    if (imprimirAgora || !store.itensStatus[idStr]?.impresso) {
      store.itensStatus[idStr] = {
        impresso: Boolean(imprimirAgora || store.itensStatus[idStr]?.impresso),
        impresso_em: imprimirAgora ? agoraIso : store.itensStatus[idStr]?.impresso_em || null,
        lote_id: loteAlvo.id,
        codigo_lote: loteAlvo.codigo_lote,
      };
      window.mapaStatusEtiquetasLocal[idStr] = store.itensStatus[idStr];
    }
  });

  loteAlvo.quantidade_extintores = loteAlvo.itens.length;
  const qtdImpressos = loteAlvo.itens.filter((li) => li.impresso).length;
  loteAlvo.status =
    qtdImpressos === 0
      ? "pendente"
      : qtdImpressos >= loteAlvo.itens.length
        ? "impresso"
        : "parcial";
  if (imprimirAgora) loteAlvo.impresso_em = agoraIso;

  gravarStoreLocal(empresaId, store);
  return loteAlvo;
}

async function registrarImpressaoEmLote(itens, tipoOrigem = "LOTE", opcoes = {}) {
  const { imprimirAgora = true, loteExistenteId = null } = opcoes;
  if (!Array.isArray(itens) || itens.length === 0) return null;

  const sb = obterSupabaseEtiquetas();
  const empresaId = obterEmpresaIdEtiquetas();

  if (!sb || !empresaId || usarFallbackLocalEtiquetas) {
    return salvarLoteLocal(itens, tipoOrigem, { imprimirAgora, loteExistenteId });
  }

  try {
    const agoraIso = new Date().toISOString();
    const osRef = itens[0]?.os_number ? String(itens[0].os_number) : obterOsAtualEtiquetas();
    let loteAtivo = null;

    if (loteExistenteId) {
      const { data: loteDb, error: errBuscaLote } = await sb
        .from("lotes_etiquetas")
        .select("*")
        .eq("empresa_id", empresaId)
        .eq("id", loteExistenteId)
        .maybeSingle();
      if (errBuscaLote) throw errBuscaLote;
      loteAtivo = loteDb;
    } else if (tipoOrigem === "AVULSO") {
      const codigoDia = gerarCodigoLoteAvulsoDia(osRef);
      const { data: loteAvulsoHoje, error: errBuscaAvulso } = await sb
        .from("lotes_etiquetas")
        .select("*")
        .eq("empresa_id", empresaId)
        .eq("codigo_lote", codigoDia)
        .maybeSingle();
      if (errBuscaAvulso) throw errBuscaAvulso;
      loteAtivo = loteAvulsoHoje;
    }

    if (!loteAtivo) {
      const prefixo = tipoOrigem === "AVULSO" ? "AVULSO" : tipoOrigem === "REIMPRESSAO" ? "REIMP" : "LOTE";
      const codigoLote =
        tipoOrigem === "AVULSO"
          ? gerarCodigoLoteAvulsoDia(osRef)
          : gerarCodigoLote(prefixo, osRef);

      const { data: novoLote, error: errCriarLote } = await sb
        .from("lotes_etiquetas")
        .insert([
          {
            empresa_id: empresaId,
            os_number: osRef || null,
            codigo_lote: codigoLote,
            tipo_origem: tipoOrigem,
            quantidade_extintores: itens.length,
            status: imprimirAgora ? "impresso" : "pendente",
            operador: obterOperadorEtiquetas(),
            impresso_em: imprimirAgora ? agoraIso : null,
          },
        ])
        .select()
        .single();

      if (errCriarLote) throw errCriarLote;
      loteAtivo = novoLote;
    }

    const { data: itensExistentesNoLote, error: errItensLote } = await sb
      .from("lotes_etiquetas_itens")
      .select("id, extintor_id, impresso")
      .eq("empresa_id", empresaId)
      .eq("lote_id", loteAtivo.id);

    if (errItensLote) throw errItensLote;

    const existentesMap = new Map(
      (itensExistentesNoLote || []).map((row) => [String(row.extintor_id), row]),
    );

    const paraInserir = [];
    const idsExistentesParaMarcar = [];

    itens.forEach((item) => {
      const idStr = String(item.id);
      const jaNoLote = existentesMap.get(idStr);
      if (jaNoLote) {
        if (imprimirAgora) idsExistentesParaMarcar.push(jaNoLote.id);
      } else {
        paraInserir.push(
          montarSnapshotItemLote(item, empresaId, loteAtivo.id, imprimirAgora, agoraIso),
        );
      }
    });

    if (paraInserir.length > 0) {
      const { error: errInsertItens } = await sb
        .from("lotes_etiquetas_itens")
        .insert(paraInserir);
      if (errInsertItens) throw errInsertItens;
    }

    if (idsExistentesParaMarcar.length > 0) {
      const { error: errUpdItens } = await sb
        .from("lotes_etiquetas_itens")
        .update({ impresso: true, impresso_em: agoraIso })
        .eq("empresa_id", empresaId)
        .in("id", idsExistentesParaMarcar);
      if (errUpdItens) throw errUpdItens;
    }

    const itemIds = itens.map((it) => it.id).filter(Boolean);
    if (itemIds.length > 0) {
      const updateItemOs = imprimirAgora
        ? {
            etiqueta_impressa: true,
            etiqueta_impressa_em: agoraIso,
            etiqueta_lote_id: loteAtivo.id,
          }
        : {
            etiqueta_lote_id: loteAtivo.id,
          };

      const { error: errUpdOs } = await sb
        .from("itens_os")
        .update(updateItemOs)
        .eq("empresa_id", empresaId)
        .in("id", itemIds);

      if (errUpdOs) throw errUpdOs;
    }

    // Recalcula status e contagem total do lote
    const { data: todosDoLote } = await sb
      .from("lotes_etiquetas_itens")
      .select("impresso")
      .eq("empresa_id", empresaId)
      .eq("lote_id", loteAtivo.id);

    const totalLote = (todosDoLote || []).length;
    const impressosLote = (todosDoLote || []).filter((x) => x.impresso).length;
    const novoStatus =
      impressosLote === 0
        ? "pendente"
        : impressosLote >= totalLote
          ? "impresso"
          : "parcial";

    await sb
      .from("lotes_etiquetas")
      .update({
        quantidade_extintores: totalLote,
        status: novoStatus,
        impresso_em: imprimirAgora ? agoraIso : loteAtivo.impresso_em,
      })
      .eq("empresa_id", empresaId)
      .eq("id", loteAtivo.id);

    atualizarAvisoModoLocal(false);
    return { ...loteAtivo, status: novoStatus, quantidade_extintores: totalLote };
  } catch (err) {
    if (ehErroSchemaEtiquetas(err)) {
      console.warn("Migration de lotes/etiquetas pendente no Supabase; usando armazenamento local:", err.message);
      atualizarAvisoModoLocal(true);
      return salvarLoteLocal(itens, tipoOrigem, { imprimirAgora, loteExistenteId });
    }
    throw err;
  }
}

async function buscarItensEmpresaEtiquetas(escopo = "OS_ATUAL") {
  const sb = obterSupabaseEtiquetas();
  const empresaId = obterEmpresaIdEtiquetas();
  const osAtual = obterOsAtualEtiquetas();
  if (!sb || !empresaId) return [];

  const tamanhoPagina = 1000;
  const todos = [];
  let offset = 0;

  while (true) {
    let query = sb
      .from("itens_os")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: false })
      .range(offset, offset + tamanhoPagina - 1);

    if (escopo === "OS_ATUAL" && osAtual) {
      query = query.eq("os_number", osAtual);
    }

    const { data, error } = await query;
    if (error) throw error;

    const lote = data || [];
    todos.push(...lote);
    if (lote.length < tamanhoPagina || todos.length >= 2000) break;
    offset += tamanhoPagina;
  }

  // Mescla com fallback local caso a coluna etiqueta_impressa ainda não exista no banco
  const storeLocal = lerStoreLocal(empresaId);
  window.mapaStatusEtiquetasLocal = { ...storeLocal.itensStatus };

  return todos.map((item) => {
    const idStr = String(item.id);
    const localInfo = storeLocal.itensStatus[idStr];
    const hasColunaDb = Object.prototype.hasOwnProperty.call(item, "etiqueta_impressa");
    if (!hasColunaDb && !usarFallbackLocalEtiquetas && storeLocal.lotes.length > 0) {
      atualizarAvisoModoLocal(true);
    }
    return {
      ...item,
      etiqueta_impressa: hasColunaDb
        ? Boolean(item.etiqueta_impressa)
        : Boolean(localInfo?.impresso),
      etiqueta_impressa_em: hasColunaDb
        ? item.etiqueta_impressa_em
        : localInfo?.impresso_em || null,
      etiqueta_lote_id: hasColunaDb
        ? item.etiqueta_lote_id
        : localInfo?.lote_id || null,
    };
  });
}

async function buscarLotesEmpresaEtiquetas(escopo = "OS_ATUAL") {
  const sb = obterSupabaseEtiquetas();
  const empresaId = obterEmpresaIdEtiquetas();
  const osAtual = obterOsAtualEtiquetas();
  if (!empresaId) return { lotes: [], itensLotes: [] };

  if (!sb || usarFallbackLocalEtiquetas) {
    const store = lerStoreLocal(empresaId);
    const lotes = store.lotes.filter(
      (l) => escopo !== "OS_ATUAL" || !osAtual || String(l.os_number || "") === osAtual,
    );
    const itensLotes = lotes.flatMap((l) => l.itens || []);
    return { lotes, itensLotes };
  }

  try {
    let queryLotes = sb
      .from("lotes_etiquetas")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (escopo === "OS_ATUAL" && osAtual) {
      queryLotes = queryLotes.eq("os_number", osAtual);
    }

    const { data: lotes, error: errLotes } = await queryLotes;
    if (errLotes) throw errLotes;

    const loteIds = (lotes || []).map((l) => l.id).filter(Boolean);
    let itensLotes = [];

    if (loteIds.length > 0) {
      const { data: itensData, error: errItens } = await sb
        .from("lotes_etiquetas_itens")
        .select("*")
        .eq("empresa_id", empresaId)
        .in("lote_id", loteIds);
      if (errItens) throw errItens;
      itensLotes = itensData || [];
    }

    atualizarAvisoModoLocal(false);
    return { lotes: lotes || [], itensLotes };
  } catch (err) {
    if (ehErroSchemaEtiquetas(err)) {
      atualizarAvisoModoLocal(true);
      const store = lerStoreLocal(empresaId);
      const lotes = store.lotes.filter(
        (l) => escopo !== "OS_ATUAL" || !osAtual || String(l.os_number || "") === osAtual,
      );
      const itensLotes = lotes.flatMap((l) => l.itens || []);
      return { lotes, itensLotes };
    }
    throw err;
  }
}

// ==========================================
// 3. INTEGRAÇÃO COM O BOTÃO REGISTRAR & TABELA
// ==========================================

async function atualizarContadorEtiquetasPendentes() {
  const badge = document.getElementById("badgePendentesEtiqueta");
  if (!badge) return;

  try {
    const itensOsAtual = await buscarItensEmpresaEtiquetas("OS_ATUAL");
    const qtdPendentes = itensOsAtual.filter((it) => !it.etiqueta_impressa).length;
    badge.innerText = String(qtdPendentes);
    badge.className =
      qtdPendentes > 0
        ? "px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black shadow"
        : "px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black";
  } catch (err) {
    console.warn("Não foi possível atualizar badge de etiquetas pendentes:", err);
  }
}

async function atualizarIndicadoresTelaEtiquetas() {
  await atualizarContadorEtiquetasPendentes();

  if (typeof window.carregarItens === "function") {
    await window.carregarItens();
  }

  const modal = document.getElementById("modalLotesEtiquetas");
  if (modal && !modal.classList.contains("hidden")) {
    await recarregarCentralEtiquetas();
  }
}

window.aoRegistrarItemEtiqueta = async function (itemSalvo, ehEdicao = false) {
  await atualizarContadorEtiquetasPendentes();
  if (!itemSalvo || ehEdicao) return;

  const switchAvulsaAtivo = document.getElementById("switchEtiqueta")?.checked;
  if (!switchAvulsaAtivo) {
    // Fica guardado automaticamente nos pendentes/lote sem interromper
    return;
  }

  const seloFmt = formatarSeloEtiqueta(itemSalvo);
  const cilindro = itemSalvo.nr_cilindro || "---";

  if (typeof window.solicitarConfirmacao === "function") {
    window.solicitarConfirmacao({
      titulo: "Extintor Registrado!",
      mensagem: `Cilindro <strong>${escaparHtml(cilindro)}</strong> (Selo <strong>${escaparHtml(seloFmt)}</strong>) salvo na OS.<br><br>Deseja <strong>imprimir a etiqueta avulsa agora</strong> ou <strong>guardar no lote de pendentes</strong>?`,
      icone: "fa-solid fa-print",
      corIcone: "bg-indigo-50 text-indigo-600",
      corBtn: "bg-indigo-600 hover:bg-indigo-500 shadow-indigo-500/30",
      textoBtn: "🖨️ Imprimir Agora",
      textoCancelar: "Guardar no Lote",
      callback: () => {
        prepararModalEtiqueta(itemSalvo);
      },
    });
  } else {
    prepararModalEtiqueta(itemSalvo);
  }
};

window.imprimirEtiquetaAvulsaDaTabela = async function (itemId) {
  const sb = obterSupabaseEtiquetas();
  const empresaId = obterEmpresaIdEtiquetas();
  if (!sb || !empresaId) return;

  let item = (window.itensOSAthuaisCache || []).find(
    (it) => String(it.id) === String(itemId),
  );

  if (!item) {
    const { data, error } = await sb
      .from("itens_os")
      .select("*")
      .eq("empresa_id", empresaId)
      .eq("id", itemId)
      .maybeSingle();
    if (error || !data) {
      alert("Não foi possível localizar os dados deste extintor.");
      return;
    }
    item = data;
  }

  prepararModalEtiqueta(item);
};

// ==========================================
// 4. CENTRAL DE ETIQUETAS & LOTES (MODAL)
// ==========================================

function atualizarBotoesRodapeCentral() {
  const btnGuardar = document.getElementById("btnGuardarSomenteLote");
  const btnImprimir = document.getElementById("btnImprimirSelecionadasLote");
  const controleRapido = document.getElementById("controleSelecaoRapidaLote");

  if (controleRapido) {
    controleRapido.classList.toggle("hidden", abaAtualCentralEtiquetas !== "pendentes");
  }

  if (btnGuardar) {
    btnGuardar.classList.toggle("hidden", abaAtualCentralEtiquetas !== "pendentes");
  }

  if (btnImprimir) {
    if (abaAtualCentralEtiquetas === "pendentes") {
      btnImprimir.innerHTML = '<i class="fa-solid fa-print"></i> Imprimir Selecionadas + Salvar Lote';
      btnImprimir.classList.remove("hidden");
    } else if (abaAtualCentralEtiquetas === "lotes") {
      btnImprimir.innerHTML = '<i class="fa-solid fa-print"></i> Imprimir Selecionadas do Lote';
      btnImprimir.classList.toggle("hidden", !loteDetalheAbertoId);
    } else {
      btnImprimir.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Reimprimir Selecionadas (Novo Lote)';
      btnImprimir.classList.remove("hidden");
    }
  }

  atualizarContadorSelecionadosCentral();
}

function atualizarContadorSelecionadosCentral() {
  const contadorEl = document.getElementById("contadorSelecionados");
  if (!contadorEl) return;

  const classeAtiva =
    abaAtualCentralEtiquetas === "pendentes"
      ? ".checkbox-etiqueta-pendente:checked"
      : abaAtualCentralEtiquetas === "lotes"
        ? ".checkbox-etiqueta-lote-detalhe:checked"
        : ".checkbox-etiqueta-impressa:checked";

  const qtd = document.querySelectorAll(classeAtiva).length;
  contadorEl.innerText = `${qtd} etiqueta(s) selecionada(s)`;
}

window.alternarAbaEtiquetas = function (aba) {
  abaAtualCentralEtiquetas = aba;

  const paineis = {
    pendentes: document.getElementById("painelEtiquetasPendentes"),
    lotes: document.getElementById("painelEtiquetasLotes"),
    impressas: document.getElementById("painelEtiquetasImpressas"),
  };
  const botoes = {
    pendentes: document.getElementById("tabEtiquetasPendentes"),
    lotes: document.getElementById("tabEtiquetasLotes"),
    impressas: document.getElementById("tabEtiquetasImpressas"),
  };

  Object.entries(paineis).forEach(([chave, el]) => {
    if (el) el.classList.toggle("hidden", chave !== aba);
  });

  Object.entries(botoes).forEach(([chave, btn]) => {
    if (!btn) return;
    btn.className =
      chave === aba
        ? "px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-indigo-600 text-white shadow flex items-center gap-2"
        : "px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-800 text-slate-300 hover:text-white flex items-center gap-2";
  });

  atualizarBotoesRodapeCentral();
};

function obterTermoBuscaCentral() {
  return String(document.getElementById("buscaEtiquetasLote")?.value || "")
    .trim()
    .toLowerCase();
}

function itemCorrespondeBusca(item, termo) {
  if (!termo) return true;
  const texto = [
    item.os_number,
    item.selo_inmetro,
    item.prefixo_selo,
    item.nr_cilindro,
    item.numero_cilindro,
    item.num_patrimonio,
    item.tipo_carga,
    item.capacidade,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return texto.includes(termo);
}

function renderizarTabelaPendentesCentral() {
  const tbody = document.getElementById("tabelaExtintoresPendentesBody");
  if (!tbody) return;

  const termo = obterTermoBuscaCentral();
  const filtrados = cacheCentralItensPendentes.filter((it) => itemCorrespondeBusca(it, termo));

  const master = document.getElementById("selecionarTodosPendentes");
  if (master) master.checked = false;

  if (filtrados.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="p-6 text-center text-slate-400">Nenhuma etiqueta pendente encontrada para este filtro.</td></tr>`;
    atualizarContadorSelecionadosCentral();
    return;
  }

  const lotesPorId = new Map(cacheCentralLotes.map((l) => [String(l.id), l]));

  tbody.innerHTML = filtrados
    .map((item) => {
      const idStr = String(item.id);
      const selo = formatarSeloEtiqueta(item);
      const cilindro = item.nr_cilindro || "---";
      const tipoCap = `${item.tipo_carga || "---"} / ${item.capacidade || "---"}`;
      const nivel = `NV ${item.nivel_manutencao || 2}`;
      const loteVinc = item.etiqueta_lote_id ? lotesPorId.get(String(item.etiqueta_lote_id)) : null;
      const badgeSituacao = loteVinc
        ? `<span class="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold">Em ${escaparHtml(loteVinc.codigo_lote)}</span>`
        : `<span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold">Não imprimida</span>`;

      return `
        <tr class="hover:bg-slate-800/50 transition-colors">
          <td class="p-3 text-center">
            <input type="checkbox" class="checkbox-etiqueta-pendente rounded bg-slate-700 border-slate-600 text-indigo-500" value="${escaparHtml(idStr)}" onchange="atualizarContadorSelecionadosCentral()">
          </td>
          <td class="p-3 font-bold text-indigo-300">${escaparHtml(item.os_number || "---")}</td>
          <td class="p-3 font-black text-amber-400">${escaparHtml(selo)}</td>
          <td class="p-3 font-bold text-white">${escaparHtml(cilindro)}</td>
          <td class="p-3 text-slate-300">${escaparHtml(tipoCap)}</td>
          <td class="p-3 text-center text-slate-300 font-bold">${escaparHtml(nivel)}</td>
          <td class="p-3 text-slate-400">${escaparHtml(formatarDataHoraCurta(item.created_at))}</td>
          <td class="p-3">${badgeSituacao}</td>
          <td class="p-3 text-right">
            <button type="button" onclick="imprimirAvulsaDaCentral('${escaparHtml(idStr)}')" class="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/30 text-[10px] font-black uppercase transition-colors">
              <i class="fa-solid fa-print mr-1"></i> Avulso
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  atualizarContadorSelecionadosCentral();
}

function renderizarTabelaImpressasCentral() {
  const tbody = document.getElementById("tabelaExtintoresImpressosBody");
  if (!tbody) return;

  const termo = obterTermoBuscaCentral();
  const filtrados = cacheCentralItensImpressos.filter((it) => itemCorrespondeBusca(it, termo));

  const master = document.getElementById("selecionarTodosImpressos");
  if (master) master.checked = false;

  if (filtrados.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="p-6 text-center text-slate-400">Nenhuma etiqueta já impressa encontrada para este filtro.</td></tr>`;
    atualizarContadorSelecionadosCentral();
    return;
  }

  tbody.innerHTML = filtrados
    .map((item) => {
      const idStr = String(item.id);
      const selo = formatarSeloEtiqueta(item);
      const cilindro = item.nr_cilindro || "---";
      const tipoCap = `${item.tipo_carga || "---"} / ${item.capacidade || "---"}`;
      const nivel = `NV ${item.nivel_manutencao || 2}`;

      return `
        <tr class="hover:bg-slate-800/50 transition-colors">
          <td class="p-3 text-center">
            <input type="checkbox" class="checkbox-etiqueta-impressa rounded bg-slate-700 border-slate-600 text-emerald-500" value="${escaparHtml(idStr)}" onchange="atualizarContadorSelecionadosCentral()">
          </td>
          <td class="p-3 font-bold text-indigo-300">${escaparHtml(item.os_number || "---")}</td>
          <td class="p-3 font-black text-emerald-400">${escaparHtml(selo)}</td>
          <td class="p-3 font-bold text-white">${escaparHtml(cilindro)}</td>
          <td class="p-3 text-slate-300">${escaparHtml(tipoCap)}</td>
          <td class="p-3 text-center text-slate-300 font-bold">${escaparHtml(nivel)}</td>
          <td class="p-3 text-slate-400">${escaparHtml(formatarDataHoraCurta(item.etiqueta_impressa_em || item.updated_at))}</td>
          <td class="p-3 text-right">
            <button type="button" onclick="imprimirAvulsaDaCentral('${escaparHtml(idStr)}')" class="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 text-[10px] font-black uppercase transition-colors">
              <i class="fa-solid fa-rotate-right mr-1"></i> Reimprimir
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  atualizarContadorSelecionadosCentral();
}

function renderizarTabelaLotesCentral() {
  const tbody = document.getElementById("tabelaLotesGuardadosBody");
  if (!tbody) return;

  const termo = obterTermoBuscaCentral();
  const lotesFiltrados = cacheCentralLotes.filter((lote) => {
    if (!termo) return true;
    const itensDoLote = cacheCentralLoteItens.filter(
      (li) => String(li.lote_id) === String(lote.id),
    );
    const textoLote = [lote.codigo_lote, lote.os_number, lote.operador, lote.tipo_origem]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return (
      textoLote.includes(termo) ||
      itensDoLote.some((li) => itemCorrespondeBusca(li, termo))
    );
  });

  if (lotesFiltrados.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="p-6 text-center text-slate-400">Nenhum lote encontrado.</td></tr>`;
    return;
  }

  tbody.innerHTML = lotesFiltrados
    .map((lote) => {
      const itensLote = cacheCentralLoteItens.filter(
        (li) => String(li.lote_id) === String(lote.id),
      );
      const total = itensLote.length || Number(lote.quantidade_extintores || 0);
      const impressos = itensLote.filter((li) => li.impresso).length;
      const pendentesNoLote = Math.max(0, total - impressos);

      const origemBadge =
        lote.tipo_origem === "AVULSO"
          ? `<span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-bold">AVULSO</span>`
          : lote.tipo_origem === "REIMPRESSAO"
            ? `<span class="px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 text-[10px] font-bold">REIMP.</span>`
            : `<span class="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-bold">LOTE</span>`;

      const statusNorm = String(lote.status || "").toLowerCase();
      const statusBadge =
        statusNorm === "impresso" || (total > 0 && pendentesNoLote === 0)
          ? `<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">IMPRESSO</span>`
          : statusNorm === "parcial" || (impressos > 0 && pendentesNoLote > 0)
            ? `<span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold">PARCIAL</span>`
            : `<span class="px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 text-[10px] font-bold">PENDENTE</span>`;

      return `
        <tr class="hover:bg-slate-800/50 transition-colors ${String(lote.id) === String(loteDetalheAbertoId) ? "bg-indigo-950/30" : ""}">
          <td class="p-3 font-black text-white">${escaparHtml(lote.codigo_lote)}</td>
          <td class="p-3">${origemBadge}</td>
          <td class="p-3 font-bold text-indigo-300">${escaparHtml(lote.os_number || "---")}</td>
          <td class="p-3 text-slate-400">${escaparHtml(formatarDataHoraCurta(lote.created_at))}</td>
          <td class="p-3 text-slate-300">${escaparHtml(lote.operador || "---")}</td>
          <td class="p-3 text-center font-bold text-slate-200">${impressos} / ${total}</td>
          <td class="p-3">${statusBadge}</td>
          <td class="p-3 text-right">
            <div class="flex justify-end gap-1.5">
              <button type="button" onclick="abrirDetalheLote('${escaparHtml(lote.id)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-bold uppercase">
                Ver / Selecionar
              </button>
              ${
                pendentesNoLote > 0
                  ? `<button type="button" onclick="imprimirPendentesDiretoDoLote('${escaparHtml(lote.id)}')" class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold uppercase">Imprimir (${pendentesNoLote})</button>`
                  : ""
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

window.abrirDetalheLote = function (loteId) {
  loteDetalheAbertoId = loteId;
  const container = document.getElementById("detalheLoteContainer");
  const titulo = document.getElementById("tituloDetalheLote");
  const tbody = document.getElementById("tabelaItensLoteDetalheBody");
  if (!container || !tbody) return;

  const lote = cacheCentralLotes.find((l) => String(l.id) === String(loteId));
  const itensDoLote = cacheCentralLoteItens.filter(
    (li) => String(li.lote_id) === String(loteId),
  );

  if (titulo) {
    titulo.innerText = `Etiquetas do ${lote?.codigo_lote || "Lote"} (${itensDoLote.length} itens)`;
  }

  const master = document.getElementById("selecionarTodosLoteDetalhe");
  if (master) master.checked = false;

  if (itensDoLote.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-4 text-center text-slate-400">Nenhuma etiqueta encontrada neste lote.</td></tr>`;
  } else {
    tbody.innerHTML = itensDoLote
      .map((li) => {
        const extId = String(li.extintor_id || li.id);
        const selo = formatarSeloEtiqueta(li);
        const statusBadge = li.impresso
          ? `<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">Impressa</span>`
          : `<span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold">Não imprimida</span>`;

        return `
          <tr class="hover:bg-slate-800/40">
            <td class="p-2.5 text-center">
              <input type="checkbox" class="checkbox-etiqueta-lote-detalhe rounded bg-slate-700 border-slate-600 text-indigo-500" data-impresso="${li.impresso ? "true" : "false"}" value="${escaparHtml(extId)}" ${li.impresso ? "" : "checked"} onchange="atualizarContadorSelecionadosCentral()">
            </td>
            <td class="p-2.5 font-bold text-indigo-300">${escaparHtml(li.os_number || "---")}</td>
            <td class="p-2.5 font-black text-amber-400">${escaparHtml(selo)}</td>
            <td class="p-2.5 font-bold text-white">${escaparHtml(li.nr_cilindro || "---")}</td>
            <td class="p-2.5 text-slate-300">${escaparHtml(`${li.tipo_carga || "---"} / ${li.capacidade || "---"}`)}</td>
            <td class="p-2.5">${statusBadge}</td>
            <td class="p-2.5 text-right">
              <button type="button" onclick="imprimirAvulsaDoLoteItem('${escaparHtml(loteId)}', '${escaparHtml(extId)}')" class="px-2 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white text-[10px] font-bold uppercase">
                Imprimir
              </button>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  container.classList.remove("hidden");
  renderizarTabelaLotesCentral();
  atualizarBotoesRodapeCentral();
};

window.fecharDetalheLote = function () {
  loteDetalheAbertoId = null;
  document.getElementById("detalheLoteContainer")?.classList.add("hidden");
  renderizarTabelaLotesCentral();
  atualizarBotoesRodapeCentral();
};

window.selecionarPendentesDoLoteAberto = function () {
  document.querySelectorAll(".checkbox-etiqueta-lote-detalhe").forEach((cb) => {
    cb.checked = cb.dataset.impresso !== "true";
  });
  atualizarContadorSelecionadosCentral();
};

window.recarregarCentralEtiquetas = async function () {
  const escopo = document.getElementById("filtroEscopoEtiquetas")?.value || "OS_ATUAL";

  const tbodyPend = document.getElementById("tabelaExtintoresPendentesBody");
  if (tbodyPend) {
    tbodyPend.innerHTML = `<tr><td colspan="9" class="p-6 text-center text-slate-400">Carregando etiquetas...</td></tr>`;
  }

  try {
    const [itens, dadosLotes] = await Promise.all([
      buscarItensEmpresaEtiquetas(escopo),
      buscarLotesEmpresaEtiquetas(escopo),
    ]);

    cacheCentralItensPendentes = itens.filter((it) => !it.etiqueta_impressa);
    cacheCentralItensImpressos = itens.filter((it) => Boolean(it.etiqueta_impressa));
    cacheCentralLotes = dadosLotes.lotes || [];
    cacheCentralLoteItens = dadosLotes.itensLotes || [];

    const qtdPendEl = document.getElementById("qtdAbaPendentes");
    const qtdLotEl = document.getElementById("qtdAbaLotes");
    const qtdImpEl = document.getElementById("qtdAbaImpressas");
    if (qtdPendEl) qtdPendEl.innerText = String(cacheCentralItensPendentes.length);
    if (qtdLotEl) qtdLotEl.innerText = String(cacheCentralLotes.length);
    if (qtdImpEl) qtdImpEl.innerText = String(cacheCentralItensImpressos.length);

    renderizarTabelaPendentesCentral();
    renderizarTabelaLotesCentral();
    renderizarTabelaImpressasCentral();

    if (loteDetalheAbertoId) {
      const loteAindaExiste = cacheCentralLotes.some(
        (l) => String(l.id) === String(loteDetalheAbertoId),
      );
      if (loteAindaExiste) {
        window.abrirDetalheLote(loteDetalheAbertoId);
      } else {
        window.fecharDetalheLote();
      }
    }

    await atualizarContadorEtiquetasPendentes();
  } catch (err) {
    console.error("Erro ao carregar Central de Etiquetas:", err);
    if (tbodyPend) {
      tbodyPend.innerHTML = `<tr><td colspan="9" class="p-6 text-center text-red-400">Erro ao carregar etiquetas: ${escaparHtml(err.message || "Falha de conexão")}</td></tr>`;
    }
  }
};

window.filtrarTabelaCentralEtiquetas = function () {
  renderizarTabelaPendentesCentral();
  renderizarTabelaLotesCentral();
  renderizarTabelaImpressasCentral();
};

window.toggleSelecionarTodosEtiquetas = function (tipo, masterCheckbox) {
  const seletor =
    tipo === "pendentes"
      ? ".checkbox-etiqueta-pendente"
      : tipo === "loteDetalhe"
        ? ".checkbox-etiqueta-lote-detalhe"
        : ".checkbox-etiqueta-impressa";

  document.querySelectorAll(seletor).forEach((cb) => {
    cb.checked = masterCheckbox.checked;
  });
  atualizarContadorSelecionadosCentral();
};

window.selecionarProximosPendentes = function () {
  const inputQtd = document.getElementById("inputQtdSelecionarLote");
  const qtd = Math.max(1, Number.parseInt(inputQtd?.value || "10", 10) || 10);
  window.sincronizarQtdLote(qtd);

  const checkboxes = Array.from(document.querySelectorAll(".checkbox-etiqueta-pendente"));
  checkboxes.forEach((cb, idx) => {
    cb.checked = idx < qtd;
  });
  atualizarContadorSelecionadosCentral();
};

window.imprimirAvulsaDaCentral = function (itemId) {
  const todos = [...cacheCentralItensPendentes, ...cacheCentralItensImpressos];
  const item = todos.find((it) => String(it.id) === String(itemId));
  if (!item) {
    alert("Extintor não encontrado.");
    return;
  }
  prepararModalEtiqueta(item);
};

window.imprimirAvulsaDoLoteItem = function (loteId, extintorId) {
  const item = cacheCentralLoteItens.find(
    (li) => String(li.lote_id) === String(loteId) && String(li.extintor_id || li.id) === String(extintorId),
  );
  if (!item) {
    alert("Etiqueta do lote não encontrada.");
    return;
  }
  prepararModalEtiqueta({ ...item, id: item.extintor_id || item.id });
};

window.guardarSelecionadasEmLote = async function () {
  const ids = Array.from(
    document.querySelectorAll(".checkbox-etiqueta-pendente:checked"),
  ).map((cb) => cb.value);

  if (ids.length === 0) {
    alert("Selecione pelo menos uma etiqueta não imprimida para guardar no lote.");
    return;
  }

  const selecionados = cacheCentralItensPendentes.filter((it) =>
    ids.includes(String(it.id)),
  );

  try {
    const loteCriado = await registrarImpressaoEmLote(selecionados, "LOTE", {
      imprimirAgora: false,
    });
    await atualizarIndicadoresTelaEtiquetas();
    alert(
      `Lote ${loteCriado?.codigo_lote || ""} salvo com ${selecionados.length} etiqueta(s) aguardando impressão!`,
    );
  } catch (err) {
    console.error("Erro ao guardar lote:", err);
    alert("Erro ao guardar lote: " + (err.message || "Erro desconhecido."));
  }
};

window.imprimirPendentesDiretoDoLote = async function (loteId) {
  const itensPendentesDoLote = cacheCentralLoteItens
    .filter((li) => String(li.lote_id) === String(loteId) && !li.impresso)
    .map((li) => ({ ...li, id: li.extintor_id || li.id }));

  if (itensPendentesDoLote.length === 0) {
    alert("Este lote não possui etiquetas pendentes.");
    return;
  }

  const imprimiu = await abrirJanelaImpressaoEtiquetas(itensPendentesDoLote);
  if (!imprimiu) return;

  try {
    await registrarImpressaoEmLote(itensPendentesDoLote, "LOTE", {
      imprimirAgora: true,
      loteExistenteId: loteId,
    });
    await atualizarIndicadoresTelaEtiquetas();
  } catch (err) {
    console.error("Erro ao atualizar lote após impressão:", err);
  }
};

window.gerarLoteEImprimir = async function () {
  let selecionados = [];
  let tipoOrigem = "LOTE";
  let loteExistenteId = null;

  if (abaAtualCentralEtiquetas === "pendentes") {
    const ids = Array.from(
      document.querySelectorAll(".checkbox-etiqueta-pendente:checked"),
    ).map((cb) => cb.value);
    selecionados = cacheCentralItensPendentes.filter((it) =>
      ids.includes(String(it.id)),
    );
  } else if (abaAtualCentralEtiquetas === "lotes") {
    if (!loteDetalheAbertoId) {
      alert("Abra um lote primeiro para selecionar as etiquetas.");
      return;
    }
    loteExistenteId = loteDetalheAbertoId;
    const ids = Array.from(
      document.querySelectorAll(".checkbox-etiqueta-lote-detalhe:checked"),
    ).map((cb) => cb.value);
    selecionados = cacheCentralLoteItens
      .filter(
        (li) =>
          String(li.lote_id) === String(loteDetalheAbertoId) &&
          ids.includes(String(li.extintor_id || li.id)),
      )
      .map((li) => ({ ...li, id: li.extintor_id || li.id }));
  } else {
    tipoOrigem = "REIMPRESSAO";
    const ids = Array.from(
      document.querySelectorAll(".checkbox-etiqueta-impressa:checked"),
    ).map((cb) => cb.value);
    selecionados = cacheCentralItensImpressos.filter((it) =>
      ids.includes(String(it.id)),
    );
  }

  if (selecionados.length === 0) {
    alert("Selecione pelo menos uma etiqueta para imprimir.");
    return;
  }

  const imprimiu = await abrirJanelaImpressaoEtiquetas(selecionados);
  if (!imprimiu) return;

  try {
    await registrarImpressaoEmLote(selecionados, tipoOrigem, {
      imprimirAgora: true,
      loteExistenteId,
    });
    await atualizarIndicadoresTelaEtiquetas();
  } catch (err) {
    console.error("Erro ao salvar lote após impressão:", err);
    alert("Etiquetas enviadas para impressão, mas houve erro ao gravar o lote: " + (err.message || ""));
  }
};

window.abrirModalLotes = function (abaInicial = "pendentes") {
  const modal = document.getElementById("modalLotesEtiquetas");
  if (!modal) return;

  modal.classList.remove("hidden");
  modal.classList.add("flex");
  window.alternarAbaEtiquetas(abaInicial);
  window.recarregarCentralEtiquetas();
};

window.fecharModalLotes = function () {
  const modal = document.getElementById("modalLotesEtiquetas");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
};

// Mantém compatibilidade com nomes antigos caso sejam chamados externamente
window.carregarExtintoresPendentes = window.recarregarCentralEtiquetas;
window.toggleSelecionarTodos = (masterCheckbox) =>
  window.toggleSelecionarTodosEtiquetas("pendentes", masterCheckbox);

function inicializarModuloEtiquetas() {
  carregarPreferenciasEtiqueta();

  const esperarEAtualizarBadge = (tentativas = 0) => {
    if (window._supabase && obterEmpresaIdEtiquetas()) {
      atualizarContadorEtiquetasPendentes();
    } else if (tentativas < 20) {
      setTimeout(() => esperarEAtualizarBadge(tentativas + 1), 350);
    }
  };
  esperarEAtualizarBadge();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", inicializarModuloEtiquetas);
} else {
  inicializarModuloEtiquetas();
}

// ==========================================
// 5. EXPORTAÇÕES GLOBAIS
// ==========================================
window.prepararModalEtiqueta = prepararModalEtiqueta;
window.fecharModalEtiqueta = fecharModalEtiqueta;
window.validarEImprimir = validarEImprimir;
window.verificarEImprimirUnitario = verificarEImprimirUnitario;
window.atualizarContadorSelecionadosCentral = atualizarContadorSelecionadosCentral;
window.atualizarContadorEtiquetasPendentes = atualizarContadorEtiquetasPendentes;
