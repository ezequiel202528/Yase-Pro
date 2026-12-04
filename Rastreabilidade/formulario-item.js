// Monitora a digitação de um novo cilindro para limpar seleções anteriores
document.getElementById("nr_cilindro")?.addEventListener("input", () => {
  if (!window.editandoID && window.idSelecionadoComponentes) {
    window.idSelecionadoComponentes = null;
    document
      .querySelectorAll(".row-highlight-active")
      .forEach((el) => el.classList.remove("row-highlight-active"));
  }
});

function limparCamposAposRegistro() {
  const idsParaLimpar = [
    "X_input_id",
    "ano_fab",
    "nr_cilindro",
    "ult_reteste",
    "tipo_carga",
    "capacidade",
    "nbr_select",
    "lote_nitrogenio",
    "ampola_vinculada",
    "selo_anterior",
    "data_selagem",
    "cod_barras",
    "deposito_galpao",
    "N-Patrimonio",
    "local_extintor",
    "obs_ensaio",
    "p_vazio_valvula",
    "p_cheio_valvula",
    "p_atual",
    "porcent_dif",
    "tara_cilindro",
    "p_cil_vazio_kg",
    "perda_massa_porcent",
    "vol_litros",
    "dvm_et",
    "dvp_ep",
    "ee_resultado",
    "et_ensaio",
    "ep_ensaio",
    "ee_calculado",
    "ep_porcent_final",
  ];

  idsParaLimpar.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });

  const displayRecarga = document.getElementById("display_prox_recarga");
  const displayReteste = document.getElementById("display_prox_reteste");
  const displayFabricante = document.getElementById("nome_fabricante_preview");
  if (displayRecarga) {
    displayRecarga.innerText = "--/--/----";
  }
  if (displayReteste) {
    displayReteste.innerText = "----";
  }
  if (displayFabricante) {
    displayFabricante.innerText = "";
  }

  const checkboxes = document.querySelectorAll('input[type="checkbox"]');
  checkboxes.forEach((cb) => {
    // Protege o switch de etiqueta e os switches de modo para não serem limpos pelo reset
    if (
      cb.id !== "switchEtiqueta" &&
      cb.id !== "switchModoBalcao" &&
      cb.id !== "switchModoDemanda"
    ) {
      cb.checked = false;
    }
  });

  const badgeComp = document.getElementById("badge-comp");
  if (badgeComp) {
    badgeComp.innerText = "0";
    badgeComp.classList.add("hidden");
  }
  window.editandoID = null;
  window.idSelecionadoComponentes = null;
  window.fabricanteValido = false;
  if (typeof window.atualizarChecklistPneumaticoCO2 === "function") {
    window.atualizarChecklistPneumaticoCO2();
  }
  if (typeof window.atualizarCapacidadesPorTipo === "function") {
    window.atualizarCapacidadesPorTipo();
  }
  if (typeof setLevel === "function") {
    setLevel(2);
  }
  setTimeout(() => {
    document.getElementById("X_input_id")?.focus();
  }, 100);
}

function converterDataBRparaISO(dataBR) {
  if (
    !dataBR ||
    dataBR === "----" ||
    dataBR.includes("undefined") ||
    dataBR.length < 8
  )
    return null;
  const partes = dataBR.trim().split("/");
  if (partes.length !== 3) return null;
  const [d, m, a] = partes;
  return `${a}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

document.addEventListener("keydown", function (e) {
  if (e.key === "Enter") {
    // Ignora a navegação automática se o usuário estiver dentro de qualquer Modal
    if (e.target.closest(".fixed") || e.target.closest("[id^='modal']")) return;

    // Ignora botões e áreas de texto
    if (e.target.tagName === "BUTTON" || e.target.tagName === "TEXTAREA")
      return;

    const sequence = [
      "cod_barras",
      "X_input_id",
      "nr_cilindro",
      "ano_fab",
      "ult_reteste",
      "tipo_carga",
      "capacidade",
      "nbr_select",
      "lote_nitrogenio",
      "ampola_vinculada",
      "data_selagem",
      "selo_anterior",
      "pallet",
      "deposito_galpao",
      "local_extintor",

      "p_vazio_valvula",
      "p_cheio_valvula",
      "p_atual",
      "porcent_dif",

      "tara_cilindro",
      "p_cil_vazio_kg",
      "perda_massa_porcent",

      "vol_litros",
      "dvm_et",
      "dvp_ep",
      "ee_resultado",

      "et_ensaio",
      "ep_ensaio",
      "ee_calculado",
      "ep_porcent_final",
    ];
    const currentIndex = sequence.indexOf(e.target.id);
    if (currentIndex !== -1) {
      e.preventDefault();

      for (let i = currentIndex + 1; i < sequence.length; i++) {
        const nextField = document.getElementById(sequence[i]);

        if (nextField && nextField.offsetParent !== null) {
          nextField.focus();
          if (nextField.tagName === "INPUT" && !nextField.readOnly) {
            nextField.select();
          }
          return;
        }
      }
      const btnRegistrar = document.querySelector(
        'button[onclick="registrarItem()"]',
      );
      if (btnRegistrar) btnRegistrar.focus();
    }
  }
});

window.limparCamposAposRegistro = limparCamposAposRegistro;
window.converterDataBRparaISO = converterDataBRparaISO;