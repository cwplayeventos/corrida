
const API_URL = "https://corrida.cwplayeventos.workers.dev/api";
const TOKEN_KEY = "guerreiros_dashboard_token";
const REFRESH_INTERVAL = 60000;

let dashboardData = null;
let refreshTimer = null;

const $ = id => document.getElementById(id);

function money(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return escapeHTML(value);

  return date.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  });
}

function statusLabel(status) {
  const normalized = String(status || "").toUpperCase();

  if (normalized === "PAGO") return "Pago";

  if (["CANCELADO", "CANCELLED"].includes(normalized)) {
    return "Cancelado";
  }

  if (normalized === "REJECTED") return "Rejeitado";

  if (normalized === "ACTION_REQUIRED") return "Ação necessária";

  if (normalized === "IN_PROCESS") return "Em processamento";

  if (normalized === "PENDENTE") return "Pendente";

  return normalized || "Não informado";
}

function statusClass(status) {
  const normalized = String(status || "").toUpperCase();

  if (normalized === "PAGO") return "status-paid";

  if (
    ["CANCELADO", "CANCELLED", "REJECTED"].includes(normalized)
  ) {
    return "status-cancelled";
  }

  if (
    ["PENDENTE", "ACTION_REQUIRED", "IN_PROCESS"].includes(normalized)
  ) {
    return "status-pending";
  }

  return "status-other";
}

function statusBadge(status) {
  return `<span class="status ${statusClass(status)}">${escapeHTML(statusLabel(status))}</span>`;
}

function showLogin(message = "") {
  $("loginScreen").classList.remove("hidden");
  $("dashboardScreen").classList.add("hidden");
  $("loginMessage").textContent = message;
}

function showDashboard() {
  $("loginScreen").classList.add("hidden");
  $("dashboardScreen").classList.remove("hidden");
}

function showToast(message) {
  const toast = $("errorToast");

  toast.textContent = message;
  toast.classList.remove("hidden");

  setTimeout(() => {
    toast.classList.add("hidden");
  }, 5000);
}

function stopRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}

function logout() {
  stopRefresh();

  sessionStorage.removeItem(TOKEN_KEY);

  dashboardData = null;

  showLogin();
}

async function login(password) {
  const response = await fetch(`${API_URL}/admin/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ password })
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || !result.success || !result.token) {
    throw new Error(result.message || "Não foi possível entrar.");
  }

  sessionStorage.setItem(TOKEN_KEY, result.token);

  return result.token;
}

async function loadDashboard() {
  const token = sessionStorage.getItem(TOKEN_KEY);

  if (!token) {
    logout();
    return;
  }

  $("refreshButton").disabled = true;

  try {
    const response = await fetch(`${API_URL}/admin/dashboard`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${token}`
      },
      cache: "no-store"
    });

    const result = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();
      showLogin("Sua sessão expirou. Entre novamente.");
      return;
    }

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Falha ao consultar os dados.");
    }

    dashboardData = result.data;

    renderDashboard(dashboardData);

    $("lastUpdate").textContent =
      "Atualizado às " +
      new Date().toLocaleTimeString("pt-BR");

  } catch (error) {
    showToast(error.message || "Erro ao carregar o dashboard.");
  } finally {
    $("refreshButton").disabled = false;
  }
}

function renderDashboard(data) {
  const summary = data.summary || {};

  $("statRegistrations").textContent =
    summary.registrations ?? 0;

  $("statParticipants").textContent =
    summary.participants ?? 0;

  $("statPaid").textContent =
    summary.paid ?? 0;

  $("statPending").textContent =
    summary.pending ?? 0;

  $("statCancelled").textContent =
    summary.cancelled ?? 0;

  $("statRevenue").textContent =
    money(summary.revenue);

  renderRegistrations();
  populateParticipantFilters();
  renderParticipants();
}

function populateParticipantFilters() {
  const participants = dashboardData?.participants || [];

  const filters = [
    {
      id: "participantKit",
      field: "kit",
      placeholder: "Todos os kits"
    },
    {
      id: "participantDistance",
      field: "distance",
      placeholder: "Todas as distâncias"
    },
    {
      id: "participantMode",
      field: "mode",
      placeholder: "Todas as modalidades"
    }
  ];

  filters.forEach(filter => {
    const select = $(filter.id);
    const selected = select.value;

    const values = [...new Set(
      participants
        .map(item => String(item[filter.field] || "").trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, "pt-BR"));

    select.innerHTML =
      `<option value="">${filter.placeholder}</option>` +
      values.map(value =>
        `<option value="${escapeHTML(value)}">${escapeHTML(value)}</option>`
      ).join("");

    if (values.includes(selected)) {
      select.value = selected;
    }
  });
}

function renderRegistrations() {
  if (!dashboardData) return;

  const search = $("registrationSearch").value
    .trim()
    .toLowerCase();

  const status = $("registrationStatus").value.toUpperCase();

  const registrations = dashboardData.registrations
    .filter(item => {
      const matchesSearch =
        String(item.id || "").toLowerCase().includes(search) ||
        String(item.responsible || "").toLowerCase().includes(search);

      const matchesStatus =
        !status || item.status === status ||
        (status === "CANCELADO" && item.status === "CANCELLED");

      return matchesSearch && matchesStatus;
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  $("registrationCount").textContent =
    `${registrations.length} registros`;

  $("registrationsTable").innerHTML = registrations.length
    ? registrations.map(item => `
        <tr>
          <td>${escapeHTML(item.id)}</td>
          <td>${formatDate(item.date)}</td>
          <td>${escapeHTML(item.responsible)}</td>
          <td>${Number(item.participantCount || 0)}</td>
          <td>${money(item.total)}</td>
          <td>${statusBadge(item.status)}</td>
          <td>${item.status === "PAGO" ? `<button class="button-secondary" data-send-registration="${escapeHTML(item.id)}">Enviar e-mail</button>` : "—"}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="7" class="empty">Nenhuma inscrição encontrada.</td></tr>`;
}

function renderParticipants() {
  if (!dashboardData) return;

  const search = $("participantSearch").value
    .trim()
    .toLowerCase();

  const status = $("participantStatus").value.toUpperCase();
  const kit = $("participantKit").value;
  const distance = $("participantDistance").value;
  const mode = $("participantMode").value;

  const participants = dashboardData.participants.filter(item => {
    const matchesSearch =
      String(item.name || "").toLowerCase().includes(search) ||
      String(item.registrationId || "").toLowerCase().includes(search);

    const matchesStatus =
      !status || item.status === status ||
      (status === "CANCELADO" && item.status === "CANCELLED");

    const matchesKit = !kit || item.kit === kit;
    const matchesDistance = !distance || item.distance === distance;
    const matchesMode = !mode || item.mode === mode;

    return (
      matchesSearch &&
      matchesStatus &&
      matchesKit &&
      matchesDistance &&
      matchesMode
    );
  });

  $("participantCount").textContent =
    `${participants.length} registros`;

  $("participantsTable").innerHTML = participants.length
    ? participants.map(item => `
        <tr>
          <td>${escapeHTML(item.name)}</td>
          <td>${escapeHTML(item.registrationId)}</td>
          <td>${escapeHTML(item.mode)}</td>
          <td>${escapeHTML(item.distance)}</td>
          <td>${escapeHTML(item.kit)}</td>
          <td>${money(item.price)}</td>
          <td>${statusBadge(item.status)}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="7" class="empty">Nenhum participante encontrado.</td></tr>`;
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const button = $("loginButton");
  const password = $("password").value;

  button.disabled = true;
  button.textContent = "Entrando...";
  $("loginMessage").textContent = "";

  try {
    await login(password);

    $("password").value = "";

    showDashboard();

    await loadDashboard();

    stopRefresh();

    refreshTimer = setInterval(
      loadDashboard,
      REFRESH_INTERVAL
    );

  } catch (error) {
    $("loginMessage").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Entrar no painel";
  }
});

$("registrationsTable").addEventListener("click", async event => {
  const button = event.target.closest("[data-send-registration]");
  if (!button) return;
  const registrationId = button.dataset.sendRegistration;
  if (!confirm("Enviar novamente o e-mail de confirmação da inscrição " + registrationId + "? O envio pode ser duplicado.")) return;
  await sendManualConfirmation("/admin/send-paid-confirmation", { registrationId }, button);
});

$("sendAllPaidButton").addEventListener("click", async () => {
  const count = dashboardData?.summary?.paid || 0;
  if (!count) { showToast("Não há inscrições PAGO para enviar."); return; }
  if (!confirm("ATENÇÃO: serão enviados e-mails para TODAS as " + count + " inscrições PAGO. Mesmo quem já recebeu poderá receber novamente. Deseja continuar?")) return;
  await sendManualConfirmation("/admin/send-all-paid-confirmations", {}, $("sendAllPaidButton"));
});

async function sendManualConfirmation(path, payload, button) {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) { logout(); showLogin("Sua sessão expirou. Entre novamente."); return; }
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "Enviando...";
  try {
    const response = await fetch(API_URL + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.message || "Falha no envio.");
    const summary = result.summary;
    if (summary) alert("Processamento concluído.\nEncontradas: " + summary.paidFound + "\nEnviados: " + summary.sent + "\nSem e-mail: " + summary.skippedWithoutEmail + "\nErros: " + summary.errors.length);
    else alert("E-mail enviado para a inscrição " + result.result.registrationId + "\nDestinatário: " + result.result.email);
  } catch (error) { showToast(error.message || "Erro ao enviar e-mail."); }
  finally { button.disabled = false; button.textContent = originalText; }
}

$("refreshButton").addEventListener("click", loadDashboard);

$("logoutButton").addEventListener("click", logout);

$("registrationSearch").addEventListener("input", renderRegistrations);

$("registrationStatus").addEventListener("change", renderRegistrations);

$("participantSearch").addEventListener("input", renderParticipants);

$("participantStatus").addEventListener("change", renderParticipants);
$("participantKit").addEventListener("change", renderParticipants);
$("participantDistance").addEventListener("change", renderParticipants);
$("participantMode").addEventListener("change", renderParticipants);

async function initializeDashboard() {
  const token = sessionStorage.getItem(TOKEN_KEY);

  if (!token) {
    showLogin();
    return;
  }

  showDashboard();

  await loadDashboard();

  if (sessionStorage.getItem(TOKEN_KEY)) {
    stopRefresh();

    refreshTimer = setInterval(
      loadDashboard,
      REFRESH_INTERVAL
    );
  }
}

initializeDashboard();
