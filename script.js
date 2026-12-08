
const API_URL = "https://corrida.cwplayeventos.workers.dev/api";
const REGULATION_VERSION = "2026-12-08-v1";
const INSCRICOES_ENCERRAM_EM = new Date("2026-12-18T00:00:00-03:00");
const KIT_COMPLETO_ENCERRA_EM = new Date("2026-12-15T00:00:00-03:00");
const inscricoesEncerradas = () => Date.now() >= INSCRICOES_ENCERRAM_EM.getTime();
const kitCompletoEsgotado = () => Date.now() >= KIT_COMPLETO_ENCERRA_EM.getTime();

const CONFIG = {
  kits: [
    {
      id: "basico",
      name: "Corrida / Caminhada",
      price: 19.90,
      medal: false,
      shirt: false,
      description: "Somente participação na corrida ou caminhada."
    },
    {
      id: "medalha",
      name: "Com Medalha",
      price: 39.90,
      medal: true,
      shirt: false,
      description: "Participação + medalha."
    },
    {
      id: "completo",
      name: "Kit Completo",
      price: 69.90,
      medal: true,
      shirt: true,
      description: "Participação + medalha + camiseta unissex."
    }
  ],
  distances: ["2,5 km", "5 km"],
  modes: ["Corrida", "Caminhada"],
  shirts: ["PP", "P", "M", "G", "GG", "XGG"]
};

const state = {
  participants: [],
  payment: null,
  timer: null,
  poll: null,
  termsAccepted: false
};

const money = v =>
  v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

const esc = v =>
  String(v).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[c]));

function renderKits() {
  document.getElementById("kitCards").innerHTML =
    CONFIG.kits.map((k, i) => {
      const soldOut = k.id === "completo" && kitCompletoEsgotado();

      return `
        <article class="kit-card ${i === 2 ? "featured" : ""} ${soldOut ? "sold-out" : ""}">
          <h3>${k.name}</h3>
          <div class="price">${money(k.price)}</div>
          <p>${k.description}</p>
          <ul>
            <li>2,5 km ou 5 km</li>
            <li>Corrida ou caminhada</li>
            ${k.medal ? "<li>Medalha inclusa</li>" : ""}
            ${k.shirt ? "<li>Camiseta unissex</li>" : ""}
          </ul>
          ${
            soldOut
              ? '<span class="btn btn-sold-out" aria-disabled="true">ESGOTADO</span>'
              : '<a class="btn btn-primary" href="#inscricao">QUERO ESTE KIT</a>'
          }
        </article>
      `;
    }).join("");
}

function participant() {
  return {
    name: "",
    whatsapp: "",
    mode: "Corrida",
    distance: "2,5 km",
    kitId: "basico",
    shirt: "",
    gender: ""
  };
}

function renderParticipants() {
  const c = document.getElementById("participants");

  c.innerHTML = state.participants.map((p, i) => {
    const k = CONFIG.kits.find(x => x.id === p.kitId) || CONFIG.kits[0];

    return `
      <article class="participant" data-index="${i}">
        <div class="participant-head">
          <h3>Participante ${i + 1}</h3>
          <span>${money(k.price)}</span>
        </div>

        <div class="fields">
          <label>
            Nome completo
            <input data-field="name" value="${esc(p.name)}" required>
          </label>

          <label>
            WhatsApp
            <input data-field="whatsapp" value="${esc(p.whatsapp)}" required>
          </label>

          <label>
            Sexo
            <select data-field="gender" required>
              <option value="">Selecione</option>
              <option value="Masculino" ${p.gender === "Masculino" ? "selected" : ""}>Masculino</option>
              <option value="Feminino" ${p.gender === "Feminino" ? "selected" : ""}>Feminino</option>
            </select>
          </label>

          <label>
            Modalidade
            <div class="radio-group">
              ${CONFIG.modes.map(m => `
                <label class="radio-option">
                  <input data-field="mode" type="radio" name="mode-${i}" value="${m}" ${p.mode === m ? "checked" : ""}>
                  ${m}
                </label>
              `).join("")}
            </div>
          </label>

          <label>
            Distância
            <select data-field="distance">
              ${CONFIG.distances.map(d => `
                <option ${p.distance === d ? "selected" : ""}>${d}</option>
              `).join("")}
            </select>
          </label>

          <label>
            Kit / valor
            <select data-field="kitId">
              ${CONFIG.kits.map(k2 => `
                <option
                  value="${k2.id}"
                  ${p.kitId === k2.id ? "selected" : ""}
                  ${k2.id === "completo" && kitCompletoEsgotado() ? "disabled" : ""}
                >
                  ${k2.name} — ${money(k2.price)}${k2.id === "completo" && kitCompletoEsgotado() ? " — ESGOTADO" : ""}
                </option>
              `).join("")}
            </select>
          </label>

          <label class="shirt-field" style="${k.shirt ? "display:block" : "display:none"}">
            Tamanho da camiseta
            <select data-field="shirt" ${k.shirt ? "required" : ""}>
              <option value="">Selecione</option>
              ${CONFIG.shirts.map(s => `
                <option ${p.shirt === s ? "selected" : ""}>${s}</option>
              `).join("")}
            </select>
          </label>
        </div>
      </article>
    `;
  }).join("");

  c.querySelectorAll(".participant").forEach(card => {
    card.addEventListener("input", changeParticipant);
    card.addEventListener("change", changeParticipant);
  });

  // Bloqueia todos os campos de inscrição após o encerramento.
  if (inscricoesEncerradas()) {
    c.querySelectorAll("input, select, button").forEach(el => {
      el.disabled = true;
    });
  }

  updateSummary();
}

function changeParticipant(e) {
  if (inscricoesEncerradas()) return;

  const card = e.currentTarget;
  const i = +card.dataset.index;
  const f = e.target.dataset.field;

  if (!f) return;

  if (f === "mode") {
    state.participants[i].mode = e.target.value;
  } else {
    state.participants[i][f] = e.target.value;
  }

  if (f === "kitId") {
    renderParticipants();
  } else {
    updateSummary();
  }
}

function updateSummary() {
  const total = state.participants.reduce((s, p) => {
    const kit = CONFIG.kits.find(k => k.id === p.kitId) || CONFIG.kits[0];
    return s + kit.price;
  }, 0);

  document.getElementById("participantCount").textContent = state.participants.length;
  document.getElementById("summaryCount").textContent = state.participants.length;
  document.getElementById("summaryTotal").textContent = money(total);

  return total;
}

function qty(d) {
  if (inscricoesEncerradas()) return;

  const n = Math.max(1, Math.min(20, state.participants.length + d));

  if (n === state.participants.length) return;

  if (n > state.participants.length) {
    state.participants.push(participant());
  } else {
    state.participants.pop();
  }

  renderParticipants();
}

async function createPayment(e) {
  e.preventDefault();

  if (inscricoesEncerradas()) {
    document.getElementById("formMessage").textContent =
      "As inscrições para a Corrida Beneficente foram encerradas em 17/12/2026.";
    return;
  }

  const form = e.currentTarget;

  if (!form.reportValidity()) return;

  if (kitCompletoEsgotado() && state.participants.some(p => p.kitId === "completo")) {
    document.getElementById("formMessage").textContent =
      "O Kit Completo está esgotado desde 15/12/2026. Selecione outro kit.";
    return;
  }

  if (!state.termsAccepted) {
    const dialog = document.getElementById("termsDialog");
    document.getElementById("termsRegulationCopy").innerHTML = document.getElementById("regulationContent").innerHTML;
    document.getElementById("acceptTerms").checked = false;
    document.getElementById("confirmTerms").disabled = true;
    document.getElementById("termsMessage").textContent = "";
    if (typeof dialog.showModal === "function") dialog.showModal();
    else document.getElementById("termsDialog").setAttribute("open", "");
    return;
  }

  if (!API_URL || API_URL.includes("COLE_AQUI")) {
    document.getElementById("formMessage").textContent =
      "Configure a URL do backend no script.js.";
    return;
  }

  const btn = document.getElementById("submitBtn");
  const msg = document.getElementById("formMessage");

  btn.disabled = true;
  btn.textContent = "CRIANDO PIX...";
  msg.textContent = "";

  try {
    const r = await fetch(API_URL + "/registrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        responsible: {
          name: document.getElementById("responsibleName").value.trim(),
          whatsapp: document.getElementById("responsibleWhatsapp").value.trim(),
          email: document.getElementById("responsibleEmail").value.trim()
        },
        participants: state.participants,
        terms: { accepted: true, version: REGULATION_VERSION }
      })
    });

    const data = await r.json();

    if (!r.ok || !data.success) {
      throw Error(data.message || "Não foi possível criar a cobrança.");
    }

    showPayment(data);
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "GERAR PAGAMENTO PIX";
  }
}

function showPayment(data) {
  state.payment = data;

  document.getElementById("paymentTotal").textContent = money(data.total);
  document.getElementById("registrationId").textContent = data.registrationId;
  document.getElementById("pixCode").textContent = data.pixCode;
  document.getElementById("qrCode").src = "data:image/png;base64," + data.qrCodeBase64;
  document.getElementById("payment").classList.remove("hidden");
  document.getElementById("payment").scrollIntoView({ behavior: "smooth" });

  startCountdown(new Date(data.expiresAt).getTime());
  startPolling();
}

function startCountdown(t) {
  clearInterval(state.timer);

  state.timer = setInterval(() => {
    const ms = Math.max(0, t - Date.now());
    const s = Math.floor(ms / 1000);

    document.getElementById("countdown").textContent =
      `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

    if (!ms) {
      clearInterval(state.timer);
      document.getElementById("paymentStatusText").textContent =
        "Esta cobrança expirou.";

      // Não oferece novo PIX após o encerramento das inscrições.
      if (!inscricoesEncerradas()) {
        document.getElementById("newPixBtn").classList.remove("hidden");
      }
    }
  }, 1000);
}

function startPolling() {
  clearInterval(state.poll);

  state.poll = setInterval(async () => {
    if (!state.payment) return;

    try {
      const r = await fetch(
        API_URL + "/registrations/" +
        encodeURIComponent(state.payment.registrationId) + "/status"
      );

      const d = await r.json();

      if (d.status === "PAGO" || d.status === "paid") {
        clearInterval(state.poll);
        clearInterval(state.timer);

        document.getElementById("paymentStatusText").textContent =
          "Pagamento identificado automaticamente.";

        document.getElementById("paidBox").classList.remove("hidden");
        document.getElementById("paidBox").scrollIntoView({
  behavior: "smooth",
  block: "center"
});
        document.getElementById("newPixBtn").classList.add("hidden");
      }
    } catch (e) {}
  }, 5000);
}

async function newPix() {
  if (inscricoesEncerradas()) {
    document.getElementById("paymentMessage").textContent =
      "O prazo para gerar novos pagamentos PIX foi encerrado em 17/12/2026.";
    document.getElementById("newPixBtn").classList.add("hidden");
    return;
  }

  if (!state.payment) return;

  document.getElementById("newPixBtn").classList.add("hidden");

  try {
    const r = await fetch(
      API_URL + "/registrations/" +
      encodeURIComponent(state.payment.registrationId) + "/pix",
      { method: "POST" }
    );

    const d = await r.json();

    if (!r.ok || !d.success) {
      throw Error(d.message || "Erro ao gerar novo Pix.");
    }

    showPayment(d);
  } catch (e) {
    document.getElementById("paymentMessage").textContent = e.message;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  renderKits();

  state.participants = [participant()];
  renderParticipants();

  const plusBtn = document.getElementById("plusParticipant");
  const minusBtn = document.getElementById("minusParticipant");
  const form = document.getElementById("registrationForm");
  const submitBtn = document.getElementById("submitBtn");
  const newPixBtn = document.getElementById("newPixBtn");
  const termsDialog = document.getElementById("termsDialog");
  const termsCheckbox = document.getElementById("acceptTerms");
  const confirmTermsBtn = document.getElementById("confirmTerms");

  termsCheckbox.onchange = () => {
    confirmTermsBtn.disabled = !termsCheckbox.checked;
  };
  document.getElementById("cancelTerms").onclick = () => {
    termsDialog.close();
    state.termsAccepted = false;
  };
  confirmTermsBtn.onclick = () => {
    if (!termsCheckbox.checked) return;
    state.termsAccepted = true;
    termsDialog.close();
    form.requestSubmit();
  };

  plusBtn.onclick = () => qty(1);
  minusBtn.onclick = () => qty(-1);

  form.onsubmit = createPayment;
  newPixBtn.onclick = newPix;

  if (inscricoesEncerradas()) {
    // Desativa os controles de novas inscrições.
    form.querySelectorAll("input, select, textarea, button").forEach(el => {
      el.disabled = true;
    });

    plusBtn.disabled = true;
    minusBtn.disabled = true;
    submitBtn.disabled = true;

    submitBtn.textContent = "INSCRIÇÕES ENCERRADAS";

    // O botão de novo PIX não deve aparecer após o encerramento.
    newPixBtn.classList.add("hidden");
  }

  // Atualiza a disponibilidade se a página continuar aberta durante a virada do prazo.
  setInterval(() => {
    if (!kitCompletoEsgotado()) return;
    let changed = false;
    state.participants.forEach(p => {
      if (p.kitId === "completo") {
        p.kitId = "basico";
        p.shirt = "";
        changed = true;
      }
    });
    renderKits();
    if (changed) renderParticipants();
    document.querySelectorAll('[data-field="kitId"] option[value="completo"]').forEach(option => {
      option.disabled = true;
      option.textContent = "Kit Completo — R$ 69,90 — ESGOTADO";
    });
  }, 15000);

  document.getElementById("copyPix").onclick = async () => {
    await navigator.clipboard.writeText(
      document.getElementById("pixCode").textContent
    );

    document.getElementById("copyPix").textContent = "COPIADO";

    setTimeout(() => {
      document.getElementById("copyPix").textContent = "COPIAR";
    }, 1500);
  };
});
