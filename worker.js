
const API_VERSION = "1.1";
const FRONTEND_ORIGIN = "https://cwplayeventos.github.io";
const INSCRICOES_ENCERRAM_EM = new Date("2026-12-18T00:00:00-03:00");
const KIT_COMPLETO_ENCERRA_EM = new Date("2026-12-13T00:00:00-03:00");

const KITS = {
  basico: { name: "Corrida / Caminhada", price: 19.90, shirt: false },
  medalha: { name: "Com Medalha", price: 39.90, shirt: false },
  completo: { name: "Kit Completo", price: 69.90, shirt: true }
};

const corsHeaders = {
  "Access-Control-Allow-Origin": FRONTEND_ORIGIN,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-signature, x-request-id, Authorization",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function clean(value) {
  return String(value ?? "").trim().replace(/[<>]/g, "");
}

function registrationId() {
  return "GDB-" + Date.now().toString().slice(-8) +
    crypto.getRandomValues(new Uint32Array(1))[0].toString().slice(-2);
}

function brl(value) {
  return Number(value).toFixed(2);
}

function inscricoesEncerradas() {
  return Date.now() >= INSCRICOES_ENCERRAM_EM.getTime();
}

function kitCompletoEsgotado() {
  return Date.now() >= KIT_COMPLETO_ENCERRA_EM.getTime();
}

function payerEmail(responsible, id, env) {
  const supplied = clean(responsible?.email);
  const sandbox = String(env.MERCADOPAGO_SANDBOX || "true").toLowerCase() === "true";

  if (sandbox) {
    if (supplied.toLowerCase().endsWith("@testuser.com")) return supplied;
    return id.replace(/[^a-zA-Z0-9-]/g, "").toLowerCase() + "@testuser.com";
  }

  return supplied || "cwplayeventos@gmail.com";
}

function pemToBytes(pem) {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");

  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes.buffer;
}

function base64url(input) {
  const bytes = typeof input === "string"
    ? new TextEncoder().encode(input)
    : new Uint8Array(input);

  let binary = "";
  bytes.forEach(b => binary += String.fromCharCode(b));

  return btoa(binary)
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64urlDecode(value) {
  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

async function googleAccessToken(env) {
  if (!env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_PRIVATE_KEY) {
    throw new Error("Credenciais do Google Sheets não configuradas.");
  }

  const now = Math.floor(Date.now() / 1000);

  const header = base64url(JSON.stringify({
    alg: "RS256",
    typ: "JWT"
  }));

  const claim = base64url(JSON.stringify({
    iss: String(env.GOOGLE_SERVICE_ACCOUNT_EMAIL)
      .trim()
      .replace(/^['"]|['"]$/g, ""),
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));

  const unsigned = header + "." + claim;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToBytes(env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n")),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned)
  );

  const assertion = unsigned + "." + base64url(signature);

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });

  const data = await response.json();

  if (!response.ok || !data.access_token) {
    throw new Error(
      "Falha na autenticação do Google Sheets: " +
      (data.error_description || data.error || response.status)
    );
  }

  return data.access_token;
}

async function sheetsRequest(env, path, options = {}) {
  if (!env.GOOGLE_SHEET_ID) {
    throw new Error("GOOGLE_SHEET_ID não configurado.");
  }

  const token = await googleAccessToken(env);

  const response = await fetch(
    "https://sheets.googleapis.com/v4/spreadsheets/" +
    encodeURIComponent(env.GOOGLE_SHEET_ID) + "/" + path,
    {
      ...options,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    }
  );

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error("Google Sheets: " + (data.error?.message || response.status));
  }

  return data;
}

async function sheetAppend(env, range, values) {
  return sheetsRequest(
    env,
    "values/" + encodeURIComponent(range) + ":append?valueInputOption=USER_ENTERED",
    {
      method: "POST",
      body: JSON.stringify({ values })
    }
  );
}

async function sheetGet(env, range) {
  const data = await sheetsRequest(
    env,
    "values/" + encodeURIComponent(range)
  );

  return data.values || [];
}

async function sheetUpdate(env, range, values) {
  return sheetsRequest(
    env,
    "values/" + encodeURIComponent(range) + "?valueInputOption=USER_ENTERED",
    {
      method: "PUT",
      body: JSON.stringify({ values })
    }
  );
}

function parseSheetAmount(value) {
  if (typeof value === "number") return value;

  const normalized = String(value ?? "")
    .trim()
    .replace(/[^\d,.-]/g, "")
    .replace(/\./g, "")
    .replace(",", ".");

  const amount = Number(normalized);

  return Number.isFinite(amount) ? amount : 0;
}

// ==========================================
// AUTENTICAÇÃO DO DASHBOARD
// ==========================================

function constantTimeEqual(a, b) {
  const encoder = new TextEncoder();
  const first = encoder.encode(String(a));
  const second = encoder.encode(String(b));

  let difference = first.length ^ second.length;
  const length = Math.max(first.length, second.length);

  for (let i = 0; i < length; i++) {
    difference |= (first[i] || 0) ^ (second[i] || 0);
  }

  return difference === 0;
}

async function dashboardSignature(payload, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );

  return {
    key,
    signature: await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(payload)
    )
  };
}

async function createDashboardToken(env) {
  const secret = String(env.ADMIN_PASSWORD || "");

  const payload = base64url(JSON.stringify({
    scope: "dashboard",
    exp: Date.now() + (8 * 60 * 60 * 1000)
  }));

  const result = await dashboardSignature(payload, secret);

  return payload + "." + base64url(result.signature);
}

async function dashboardAuthorized(request, env) {
  const secret = String(env.ADMIN_PASSWORD || "");

  if (!secret) {
    return { authorized: false, unavailable: true };
  }

  const authorization = request.headers.get("Authorization") || "";

  if (!authorization.startsWith("Bearer ")) {
    return { authorized: false, unavailable: false };
  }

  const token = authorization.slice(7).trim();
  const parts = token.split(".");

  if (parts.length !== 2) {
    return { authorized: false, unavailable: false };
  }

  try {
    const payload = parts[0];
    const signature = base64urlDecode(parts[1]);

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature,
      new TextEncoder().encode(payload)
    );

    if (!valid) {
      return { authorized: false, unavailable: false };
    }

    const data = JSON.parse(
      new TextDecoder().decode(base64urlDecode(payload))
    );

    if (
      data.scope !== "dashboard" ||
      !Number.isFinite(data.exp) ||
      data.exp <= Date.now()
    ) {
      return { authorized: false, unavailable: false };
    }

    return { authorized: true, unavailable: false };

  } catch {
    return { authorized: false, unavailable: false };
  }
}

async function dashboardLogin(request, env) {
  const configuredPassword = String(env.ADMIN_PASSWORD || "");

  if (!configuredPassword) {
    return json({
      success: false,
      message: "Acesso administrativo não configurado."
    }, 503);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({
      success: false,
      message: "Requisição inválida."
    }, 400);
  }

  const suppliedPassword = String(body?.password || "");

  if (!constantTimeEqual(suppliedPassword, configuredPassword)) {
    return json({
      success: false,
      message: "Senha administrativa inválida."
    }, 401);
  }

  const token = await createDashboardToken(env);

  return json({
    success: true,
    token,
    expiresIn: 28800
  });
}

// ==========================================
// DADOS DO DASHBOARD - SOMENTE LEITURA
// ==========================================

async function getDashboardData(env) {
  const [registrationRows, participantRows] = await Promise.all([
    sheetGet(env, "Inscrições!A:K"),
    sheetGet(env, "Participantes!A:K")
  ]);

  const registrations = registrationRows
    .slice(1)
    .filter(row => clean(row[0]))
    .map(row => ({
      id: clean(row[0]),
      date: clean(row[1]),
      responsible: clean(row[2]),
      participantCount: Number(row[4] || 0),
      total: parseSheetAmount(row[5]),
      status: clean(row[6]).toUpperCase(),
      email: clean(row[10])
    }));

  const participants = participantRows
    .slice(1)
    .filter(row => clean(row[0]) && clean(row[1]))
    .map(row => ({
      id: clean(row[0]),
      registrationId: clean(row[1]),
      name: clean(row[2]),
      mode: clean(row[4]),
      distance: clean(row[5]),
      kit: clean(row[6]),
      price: parseSheetAmount(row[8]),
      status: clean(row[9]).toUpperCase(),
      gender: clean(row[10])
    }));

  const paid = registrations.filter(r => r.status === "PAGO");

  const cancelled = registrations.filter(r =>
    ["CANCELADO", "CANCELLED", "REJECTED"].includes(r.status)
  );

  const pending = registrations.filter(r =>
    !["PAGO", "CANCELADO", "CANCELLED", "REJECTED"].includes(r.status)
  );

  return {
    summary: {
      registrations: registrations.length,
      participants: participants.length,
      paid: paid.length,
      pending: pending.length,
      cancelled: cancelled.length,
      revenue: Number(
        paid.reduce((sum, r) => sum + r.total, 0).toFixed(2)
      )
    },
    registrations,
    participants,
    updatedAt: new Date().toISOString()
  };
}

// ==========================================
// INSCRIÇÕES E CONFIRMAÇÃO POR E-MAIL
// ==========================================

async function appendRegistration(env, registration, participants) {
  const now = new Date().toISOString();

  await sheetUpdate(env, "Inscrições!K1:N1", [[
    "E-mail do responsável",
    "Aceite do regulamento",
    "Versão do regulamento",
    "Data/hora do aceite"
  ]]);

  await sheetAppend(env, "Inscrições!A:N", [[
    registration.id,
    now,
    registration.responsible.name,
    registration.responsible.whatsapp,
    participants.length,
    registration.total,
    "PENDENTE",
    registration.mpOrderId || "",
    registration.pixId || "",
    now,
    registration.responsible.email || "",
    "SIM",
    registration.termsVersion,
    registration.termsAcceptedAt
  ]]);

  await sheetAppend(env, "Participantes!A:K", participants.map((p, i) => [
    registration.id + "-" + String(i + 1).padStart(2, "0"),
    registration.id,
    p.name,
    p.whatsapp,
    p.mode,
    p.distance,
    KITS[p.kitId].name,
    p.shirt || "",
    KITS[p.kitId].price,
    "PENDENTE",
    p.gender
  ]));
}

async function sendRegistrationConfirmation(env, registrationId, row, forceResend = false) {
  if (!env.GOOGLE_APPS_SCRIPT_URL || !env.GOOGLE_APPS_SCRIPT_TOKEN) {
    throw new Error(
      "Configure GOOGLE_APPS_SCRIPT_URL e GOOGLE_APPS_SCRIPT_TOKEN antes de ativar o envio de confirmações."
    );
  }

  const email = clean(row[10]);

  if (!email) {
    throw new Error(
      "E-mail do responsável não encontrado na inscrição " + registrationId + "."
    );
  }

  const participantRows = await sheetGet(env, "Participantes!A:K");

  const participants = participantRows
    .filter((p, i) => i > 0 && String(p[1]) === String(registrationId))
    .map(p => ({
      name: clean(p[2]),
      distance: clean(p[5]),
      kit: clean(p[6])
    }));

  const response = await fetch(env.GOOGLE_APPS_SCRIPT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: env.GOOGLE_APPS_SCRIPT_TOKEN,
      registrationId,
      email,
      forceResend,
      total: parseSheetAmount(row[5]),
      participants
    })
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.ok !== true) {
    throw new Error(
      "Falha ao enviar confirmação por e-mail: " +
      (result.error || response.status)
    );
  }

  console.log(
    "Confirmação de inscrição processada:",
    registrationId,
    result.alreadySent ? "já enviada" : "enviada"
  );

  return { alreadySent: result.alreadySent === true };
}

async function updateRegistrationPaid(env, id, mpOrderId, status) {
  const rows = await sheetGet(env, "Inscrições!A:K");

  const index = rows.findIndex(
    (row, i) => i > 0 && String(row[0]) === String(id)
  );

  if (index < 1) return;

  await sheetUpdate(
    env,
    "Inscrições!G" + (index + 1) + ":J" + (index + 1),
    [[
      status,
      mpOrderId || "",
      rows[index][8] || "",
      new Date().toISOString()
    ]]
  );

  const participants = await sheetGet(env, "Participantes!A:J");

  for (let i = 1; i < participants.length; i++) {
    if (String(participants[i][1]) === String(id)) {
      await sheetUpdate(
        env,
        "Participantes!J" + (i + 1),
        [[status]]
      );
    }
  }

  if (status === "PAGO") {
    await sendRegistrationConfirmation(env, id, rows[index]);
  }
}

// ==========================================
// REGULARIZAÇÃO MANUAL DE E-MAILS DE CONFIRMAÇÃO
// ==========================================

async function resendPaidConfirmations(env) {
  const rows = await sheetGet(env, "Inscrições!A:K");
  const paidRows = rows
    .slice(1)
    .filter(row =>
      clean(row[0]) &&
      clean(row[6]).toUpperCase() === "PAGO"
    );

  const summary = {
    paidFound: paidRows.length,
    sent: 0,
    alreadySent: 0,
    skippedWithoutEmail: 0,
    errors: []
  };

  // Execução sequencial para reduzir risco de concorrência no Apps Script.
  for (const row of paidRows) {
    const id = clean(row[0]);

    if (!clean(row[10])) {
      summary.skippedWithoutEmail++;
      continue;
    }

    try {
      const result = await sendRegistrationConfirmation(env, id, row);
      if (result.alreadySent) {
        summary.alreadySent++;
      } else {
        summary.sent++;
      }
    } catch (error) {
      summary.errors.push({
        registrationId: id,
        message: error?.message || "Falha no envio"
      });
    }
  }

  return summary;
}

// ==========================================
// MERCADO PAGO
// ==========================================

async function forceSendPaidConfirmation(env, registrationId) {
  const rows = await sheetGet(env, "Inscrições!A:K");
  const row = rows.find((item, index) => index > 0 && clean(item[0]) === String(registrationId));
  if (!row) throw new Error("Inscrição não encontrada.");
  if (clean(row[6]).toUpperCase() !== "PAGO") throw new Error("O envio manual é permitido somente para inscrições com status PAGO.");
  await sendRegistrationConfirmation(env, registrationId, row, true);
  return { registrationId, email: clean(row[10]), sent: true, forced: true };
}

async function forceSendAllPaidConfirmations(env) {
  const rows = await sheetGet(env, "Inscrições!A:K");
  const paidRows = rows.slice(1).filter(row => clean(row[0]) && clean(row[6]).toUpperCase() === "PAGO");
  const summary = { paidFound: paidRows.length, sent: 0, skippedWithoutEmail: 0, errors: [] };
  for (const row of paidRows) {
    const id = clean(row[0]);
    if (!clean(row[10])) { summary.skippedWithoutEmail++; continue; }
    try { await sendRegistrationConfirmation(env, id, row, true); summary.sent++; }
    catch (error) { summary.errors.push({ registrationId: id, message: error?.message || "Falha no envio" }); }
  }
  return summary;
}

async function mpRequest(env, path, options = {}) {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) {
    throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado.");
  }

  const response = await fetch("https://api.mercadopago.com" + path, {
    ...options,
    headers: {
      Authorization: "Bearer " + env.MERCADOPAGO_ACCESS_TOKEN,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const requestId =
      response.headers.get("x-request-id") ||
      response.headers.get("x-correlation-id") ||
      response.headers.get("x-meli-session-id") ||
      "";

    const errorDetails = Array.isArray(data.errors)
      ? data.errors.map(item => {
          if (typeof item === "string") return item;

          const nested = Array.isArray(item?.details)
            ? item.details.map(detail =>
                typeof detail === "string" ? detail : JSON.stringify(detail)
              ).join("; ")
            : "";

          return [item?.code, item?.message, nested]
            .filter(Boolean)
            .join(": ");
        }).filter(Boolean).join(" | ")
      : "";

    const causes = Array.isArray(data.cause)
      ? data.cause.map(item =>
          item?.description || item?.code || JSON.stringify(item)
        ).filter(Boolean).join("; ")
      : "";

    const detail = [
      data.message,
      data.error,
      data.status_detail,
      errorDetails,
      causes
    ].filter(Boolean).join(" | ") || JSON.stringify(data) || String(response.status);

    console.error("Mercado Pago API error:", JSON.stringify({
      path,
      status: response.status,
      requestId: requestId || null,
      error: data
    }));

    throw new Error(
      "Mercado Pago HTTP " + response.status + ": " + detail +
      (requestId ? " | Referência: " + requestId : " | Sem x-request-id na resposta")
    );
  }

  return data;
}

async function createMpOrder(env, id, total, responsible) {
  const expirationMinutes = Number(env.PIX_EXPIRATION_MINUTES || 30);

  if (!Number.isFinite(expirationMinutes) || expirationMinutes < 30) {
    throw new Error("PIX_EXPIRATION_MINUTES deve ser no mínimo 30.");
  }

  const expires = new Date(Date.now() + expirationMinutes * 60000);

  const order = await mpRequest(env, "/v1/orders", {
    method: "POST",
    headers: {
      "X-Idempotency-Key": crypto.randomUUID()
    },
    body: JSON.stringify({
      type: "online",
      total_amount: brl(total),
      external_reference: id,
      processing_mode: "automatic",
      transactions: {
        payments: [{
          amount: brl(total),
          payment_method: {
            id: "pix",
            type: "bank_transfer"
          },
          expiration_time: "PT" + expirationMinutes + "M"
        }]
      },
      payer: {
        email: payerEmail(responsible, id, env)
      }
    })
  });

  const payment = order?.transactions?.payments?.[0];
  const method = payment?.payment_method;

  if (!method?.qr_code || !method?.qr_code_base64) {
    throw new Error("Mercado Pago não retornou os dados do Pix.");
  }

  return {
    orderId: order.id,
    paymentId: payment.id,
    pixCode: method.qr_code,
    qrCodeBase64: method.qr_code_base64,
    expiresAt: expires.toISOString()
  };
}

async function getOrder(env, id) {
  return mpRequest(
    env,
    "/v1/orders/" + encodeURIComponent(id)
  );
}

function isPaid(order) {
  return order?.status === "processed" ||
    order?.status === "approved" ||
    order?.transactions?.payments?.some(p => p.status === "processed");
}

// ==========================================
// CRIAÇÃO DE INSCRIÇÃO
// ==========================================

async function createRegistration(request, env) {
  if (inscricoesEncerradas()) {
    return json({
      success: false,
      message: "As inscrições para a Corrida Beneficente foram encerradas em 17/12/2026."
    }, 403);
  }

  const body = await request.json();

  const responsible = body?.responsible;
  const participants = body?.participants;
  const terms = body?.terms;

  if (terms?.accepted !== true || terms?.version !== "2026-12-08-v1") {
    return json({
      success: false,
      message: "É necessário ler e aceitar a versão vigente do regulamento antes de gerar o PIX."
    }, 400);
  }

  const email = clean(responsible?.email);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({
      success: false,
      message: "Informe um e-mail válido para receber a confirmação da inscrição."
    }, 400);
  }

  if (!responsible?.name || !responsible?.whatsapp) {
    throw new Error("Informe o responsável e o WhatsApp.");
  }

  if (!Array.isArray(participants) || participants.length < 1 || participants.length > 20) {
    throw new Error("Quantidade de participantes inválida.");
  }

  const normalized = participants.map(p => ({
    name: clean(p.name),
    whatsapp: clean(p.whatsapp),
    gender: clean(p.gender),
    mode: clean(p.mode),
    distance: clean(p.distance),
    kitId: clean(p.kitId),
    shirt: clean(p.shirt)
  }));

  if (kitCompletoEsgotado() && normalized.some(p => p.kitId === "completo")) {
    return json({
      success: false,
      message: "O Kit Completo está esgotado. Selecione outro kit."
    }, 400);
  }

  if (normalized.some(p =>
    !p.name ||
    !p.whatsapp ||
    !["Masculino", "Feminino"].includes(p.gender) ||
    !["Corrida", "Caminhada"].includes(p.mode) ||
    !["2,5 km", "5 km"].includes(p.distance) ||
    !KITS[p.kitId] ||
    (KITS[p.kitId].shirt && !["PP", "P", "M", "G", "GG", "XGG"].includes(p.shirt))
  )) {
    throw new Error("Preencha todos os dados dos participantes.");
  }

  const total = normalized.reduce(
    (sum, p) => sum + KITS[p.kitId].price,
    0
  );

  const id = registrationId();

  const mp = await createMpOrder(
    env,
    id,
    total,
    { email: clean(responsible.email) }
  );

  const registration = {
    id,
    responsible: {
      name: clean(responsible.name),
      whatsapp: clean(responsible.whatsapp),
      email
    },
    termsVersion: terms.version,
    termsAcceptedAt: new Date().toISOString(),
    total,
    mpOrderId: mp.orderId,
    pixId: mp.paymentId
  };

  await appendRegistration(env, registration, normalized);

  return json({
    success: true,
    registrationId: id,
    total,
    ...mp
  });
}

// ==========================================
// CONSULTA DE STATUS E NOVO PIX
// ==========================================

async function registrationStatus(id, env) {
  const rows = await sheetGet(env, "Inscrições!A:J");

  const row = rows.find(
    (r, i) => i > 0 && String(r[0]) === String(id)
  );

  if (!row) {
    return json({
      message: "Inscrição não encontrada."
    }, 404);
  }

  const mpOrderId = row[7];

  if (!mpOrderId) {
    return json({
      status: row[6] || "PENDENTE"
    });
  }

  const order = await getOrder(env, mpOrderId);
  const paid = isPaid(order);

  if (paid) {
    await updateRegistrationPaid(env, id, mpOrderId, "PAGO");
  }

  return json({
    status: paid ? "PAGO" : (order?.status || row[6] || "PENDENTE")
  });
}

async function newPix(id, env) {
  if (inscricoesEncerradas()) {
    return json({
      success: false,
      message: "O prazo para gerar pagamentos PIX foi encerrado em 17/12/2026."
    }, 403);
  }

  const rows = await sheetGet(env, "Inscrições!A:J");

  const row = rows.find(
    (r, i) => i > 0 && String(r[0]) === String(id)
  );

  if (!row) {
    throw new Error("Inscrição não encontrada.");
  }

  if (row[6] === "PAGO") {
    throw new Error("Esta inscrição já está paga.");
  }

  const mp = await createMpOrder(
    env,
    id,
    Number(row[5]),
    { email: "cwplayeventos@gmail.com" }
  );

  const index = rows.findIndex(r => String(r[0]) === String(id));

  await sheetUpdate(
    env,
    "Inscrições!H" + (index + 1) + ":I" + (index + 1),
    [[mp.orderId, mp.paymentId]]
  );

  return json({
    success: true,
    registrationId: id,
    total: Number(row[5]),
    ...mp
  });
}

// ==========================================
// WEBHOOK MERCADO PAGO
// ==========================================

async function handleWebhook(request, env, url) {
  const raw = await request.text();

  let body = {};

  try {
    body = JSON.parse(raw);
  } catch {}

  const secret = env.MERCADOPAGO_WEBHOOK_SECRET;

  if (secret) {
    const signature = request.headers.get("x-signature") || "";
    const requestId = request.headers.get("x-request-id") || "";

    const dataId = String(
      url.searchParams.get("data.id") || body?.data?.id || ""
    ).toLowerCase();

    const ts = (signature.match(/(?:^|,)ts=([^,]+)/) || [])[1];
    const received = (signature.match(/(?:^|,)v1=([^,]+)/) || [])[1];

    if (!ts || !received || !requestId || !dataId) {
      return new Response(null, {
        status: 401,
        headers: corsHeaders
      });
    }

    const manifest =
      "id:" + dataId +
      ";request-id:" + requestId +
      ";ts:" + ts + ";";

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );

    const digest = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(manifest)
    );

    const expected = [...new Uint8Array(digest)]
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");

    if (expected.length !== received.length) {
      return new Response(null, {
        status: 401,
        headers: corsHeaders
      });
    }

    const a = new TextEncoder().encode(expected);
    const b = new TextEncoder().encode(received);

    if (!a.every((v, i) => v === b[i])) {
      return new Response(null, {
        status: 401,
        headers: corsHeaders
      });
    }
  }

  const orderId = body?.data?.id || url.searchParams.get("data.id");

  if (!orderId) {
    return new Response(null, {
      status: 200,
      headers: corsHeaders
    });
  }

  const order = await getOrder(env, orderId);

  if (!isPaid(order) || !order?.external_reference) {
    return new Response(null, {
      status: 200,
      headers: corsHeaders
    });
  }

  await updateRegistrationPaid(
    env,
    order.external_reference,
    orderId,
    "PAGO"
  );

  return new Response(null, {
    status: 200,
    headers: corsHeaders
  });
}

// ==========================================
// ROTAS PRINCIPAIS
// ==========================================

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    try {
      // HEALTH CHECK
      if (url.pathname === "/api/health" && request.method === "GET") {
        return json({
          ok: true,
          service: "guerreiros-baca",
          version: API_VERSION,
          mercadopago:
            String(env.MERCADOPAGO_SANDBOX || "true").toLowerCase() === "true"
              ? "sandbox"
              : "production",
          diagnostics: {
            mercadopagoTokenConfigured: Boolean(env.MERCADOPAGO_ACCESS_TOKEN),
            googleEmailConfigured: Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL),
            googlePrivateKeyConfigured: Boolean(env.GOOGLE_PRIVATE_KEY),
            googleSheetIdConfigured: Boolean(env.GOOGLE_SHEET_ID)
          }
        });
      }

      // LOGIN DO DASHBOARD
      if (url.pathname === "/api/admin/login" && request.method === "POST") {
        return await dashboardLogin(request, env);
      }

      // DISPARO MANUAL E PROTEGIDO: CONFIRMAÇÕES DE INSCRIÇÕES PAGAS
      if (url.pathname === "/api/admin/resend-paid-confirmations" && request.method === "POST") {
        const auth = await dashboardAuthorized(request, env);

        if (auth.unavailable) {
          return json({
            success: false,
            message: "Acesso administrativo não configurado."
          }, 503);
        }

        if (!auth.authorized) {
          return json({
            success: false,
            message: "Sessão inválida ou expirada. Faça login novamente."
          }, 401);
        }

        const summary = await resendPaidConfirmations(env);
        return json({
          success: summary.errors.length === 0,
          message: "Verificação de confirmações concluída.",
          summary
        });
      }

      if (url.pathname === "/api/admin/send-paid-confirmation" && request.method === "POST") {
        const auth = await dashboardAuthorized(request, env);
        if (!auth.authorized) return json({ success: false, message: "Sessão inválida ou expirada. Faça login novamente." }, auth.unavailable ? 503 : 401);
        const body = await request.json().catch(() => ({}));
        if (!body.registrationId) return json({ success: false, message: "Informe o número da inscrição." }, 400);
        const result = await forceSendPaidConfirmation(env, clean(body.registrationId));
        return json({ success: true, message: "E-mail enviado.", result });
      }

      if (url.pathname === "/api/admin/send-all-paid-confirmations" && request.method === "POST") {
        const auth = await dashboardAuthorized(request, env);
        if (!auth.authorized) return json({ success: false, message: "Sessão inválida ou expirada. Faça login novamente." }, auth.unavailable ? 503 : 401);
        const summary = await forceSendAllPaidConfirmations(env);
        return json({ success: summary.errors.length === 0, message: "Envio manual em lote concluído.", summary });
      }

      // CONSULTA PROTEGIDA DO DASHBOARD
      if (url.pathname === "/api/admin/dashboard" && request.method === "GET") {
        const auth = await dashboardAuthorized(request, env);

        if (auth.unavailable) {
          return json({
            success: false,
            message: "Acesso administrativo não configurado."
          }, 503);
        }

        if (!auth.authorized) {
          return json({
            success: false,
            message: "Sessão inválida ou expirada. Faça login novamente."
          }, 401);
        }

        const data = await getDashboardData(env);

        return json({
          success: true,
          data
        });
      }

      // CRIAÇÃO DE INSCRIÇÃO
      if (url.pathname === "/api/registrations" && request.method === "POST") {
        return await createRegistration(request, env);
      }

      // CONSULTA DE STATUS
      const statusMatch = url.pathname.match(
        /^\/api\/registrations\/([^/]+)\/status$/
      );

      if (statusMatch && request.method === "GET") {
        return await registrationStatus(
          decodeURIComponent(statusMatch[1]),
          env
        );
      }

      // GERAÇÃO DE NOVO PIX
      const pixMatch = url.pathname.match(
        /^\/api\/registrations\/([^/]+)\/pix$/
      );

      if (pixMatch && request.method === "POST") {
        return await newPix(
          decodeURIComponent(pixMatch[1]),
          env
        );
      }

      // WEBHOOK MERCADO PAGO
      if (url.pathname === "/api/webhooks/mercadopago" && request.method === "POST") {
        return await handleWebhook(request, env, url);
      }

      return json({
        success: false,
        message: "Rota não encontrada."
      }, 404);

    } catch (error) {
      console.error("Worker corrida:", error?.stack || error);

      return json({
        success: false,
        message: error?.message || "Erro interno do servidor."
      }, 400);
    }
  }
};
