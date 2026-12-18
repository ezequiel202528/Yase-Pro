/**
 * Exibe um modal de confirmação genérico com título, mensagem e ação customizáveis.
 */
function resetarConfirmacaoPadrao() {
  const modal = document.getElementById("confirmacaoGeral");
  if (!modal) return;

  const tituloEl = document.getElementById("tituloConfirmacao");
  const msgEl = document.getElementById("msgConfirmacao");
  const btnConfirmar = document.getElementById("btnConfirmarAcaoGeral");
  const btnCancelar = modal.querySelector('button[onclick="fecharConfirmacao()"]');
  const iconBox = document.getElementById("iconeConfirmacaoBox") || modal.querySelector(".w-16.h-16");

  if (tituloEl) tituloEl.innerText = "Excluir?";
  if (msgEl) msgEl.innerText = "Esta operação é irreversível.";
  if (btnConfirmar) {
    btnConfirmar.className = "flex-[1.5] bg-red-500 text-white py-3 rounded-xl text-[10px] font-black";
    btnConfirmar.innerText = "CONFIRMAR";
    btnConfirmar.disabled = false;
  }
  if (btnCancelar) {
    btnCancelar.innerText = "CANCELAR";
    btnCancelar.onclick = null;
  }
  if (iconBox) {
    iconBox.className = "w-16 h-16 bg-red-50 text-red-500 rounded-3xl flex items-center justify-center text-2xl mx-auto mb-6";
    iconBox.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
  }
}

function solicitarConfirmacao({
  titulo,
  mensagem,
  corBtn,
  textoBtn,
  textoCancelar,
  icone,
  corIcone,
  callback,
  onCancel,
}) {
  const modal = document.getElementById("confirmacaoGeral");
  const btn = document.getElementById("btnConfirmarAcaoGeral");
  if (!modal || !btn) {
    if (window.confirm(titulo || "Confirmar ação?")) {
      callback?.();
    } else {
      onCancel?.();
    }
    return;
  }

  const tituloEl = document.getElementById("tituloConfirmacao");
  const msgEl = document.getElementById("msgConfirmacao");
  const btnCancelar = modal.querySelector('button[onclick="fecharConfirmacao()"]');
  const iconBox = document.getElementById("iconeConfirmacaoBox") || modal.querySelector(".w-16.h-16");

  if (tituloEl) tituloEl.innerText = titulo || "Tem certeza?";
  if (msgEl) msgEl.innerHTML = mensagem || "Esta ação é permanente.";

  if (iconBox && (icone || corIcone)) {
    iconBox.className = `w-16 h-16 rounded-3xl flex items-center justify-center text-2xl mx-auto mb-6 ${corIcone || "bg-red-50 text-red-500"}`;
    iconBox.innerHTML = `<i class="${icone || "fa-solid fa-triangle-exclamation"}"></i>`;
  }

  btn.className = `flex-[1.5] text-white font-bold py-3.5 rounded-xl text-[10px] uppercase shadow-lg transition-all ${corBtn || "bg-red-500 hover:bg-red-600 shadow-red-200"}`;
  btn.innerText = textoBtn || "Confirmar";
  btn.disabled = false;

  if (btnCancelar) {
    btnCancelar.innerText = textoCancelar || "CANCELAR";
    btnCancelar.onclick = () => {
      fecharConfirmacao();
      if (typeof onCancel === "function") onCancel();
    };
  }

  modal.classList.remove("hidden");
  modal.classList.add("flex");

  btn.onclick = async () => {
    btn.disabled = true;
    const originalText = btn.innerText;
    btn.innerHTML =
      '<i class="fa-solid fa-circle-notch animate-spin"></i> Processando...';

    try {
      if (typeof callback === "function") {
        await callback();
      }
    } finally {
      btn.disabled = false;
      btn.innerText = originalText;
      fecharConfirmacao();
    }
  };
}

function fecharConfirmacao() {
  const modal = document.getElementById("confirmacaoGeral");
  if (modal) {
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }
  resetarConfirmacaoPadrao();
}

window.solicitarConfirmacao = solicitarConfirmacao;
window.fecharConfirmacao = fecharConfirmacao;
