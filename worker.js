const API_VERSION = "1.1";
const FRONTEND_ORIGIN = "https://cwplayeventos.github.io";
const INSCRICOES_ENCERRAM_EM = new Date("2026-12-18T00:00:00-03:00");
const KIT_COMPLETO_ENCERRA_EM = new Date("2026-12-15T00:00:00-03:00");

const KITS = {
  basico: { name: "Corrida / Caminhada", price: 19.90, shirt: false },
  medalha: { name: "Com Medalha", price: 39.90, shirt: false },
  completo: { name: "Kit Completo", price: 69.90, shirt: true }
};

const corsHeaders = {
  "Access-Control-Allow-Origin": FRONTEND_ORIGIN,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-signature, x-request-id",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
  });
}

function clean(value) {
  return String(value ?? "").trim().replace(/[<>]/g, "");
}

function registrationId() {
  return "GDB-" + Date.now().toString().slice(-8) + crypto.getRandomValues(new Uint32Array(1))[0].toString().slice(-2);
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
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function base64url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = "";
  bytes.forEach(b => binary += String.fromCharCode(b));
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function googleAccessToken(env) {
  if (!env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_PRIVATE_KEY) {
    throw new Error("Credenciais do Google Sheets não configuradas.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(JSON.stringify({
    iss: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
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
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + base64url(signature);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("Falha na autenticação do Google Sheets: " + (data.error_description || data.error || response.status));
  return data.access_token;
}

async function sheetsRequest(env, path, options = {}) {
  if (!env.GOOGLE_SHEET_ID) throw new Error("GOOGLE_SHEET_ID não configurado.");
  const token = await googleAccessToken(env);
  const response = await fetch("https://sheets.googleapis.com/v4/spreadsheets/" +
    encodeURIComponent(env.GOOGLE_SHEET_ID) + "/" + path, {
    ...options,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Google Sheets: " + (data.error?.message || response.status));
  return data;
}

async function sheetAppend(env, range, values) {
  return sheetsRequest(env, "values/" + encodeURIComponent(range) + ":append?valueInputOption=USER_ENTERED", {
    method: "POST",
    body: JSON.stringify({ values })
  });
}

async function sheetGet(env, range) {
  const data = await sheetsRequest(env, "values/" + encodeURIComponent(range));
  return data.values || [];
}

async function sheetUpdate(env, range, values) {
  return sheetsRequest(env, "values/" + encodeURIComponent(range) + "?valueInputOption=USER_ENTERED", {
    method: "PUT",
    body: JSON.stringify({ values })
  });
}

async function appendRegistration(env, registration, participants) {
  const now = new Date().toISOString();
  await sheetUpdate(env, "Inscrições!K1:N1", [["E-mail do responsável", "Aceite do regulamento", "Versão do regulamento", "Data/hora do aceite"]]);
  await sheetAppend(env, "Inscrições!A:N", [[
    registration.id, now, registration.responsible.name,
    registration.responsible.whatsapp, participants.length,
    registration.total, "PENDENTE", registration.mpOrderId || "",
    registration.pixId || "", now,
    registration.responsible.email || "", "SIM",
    registration.termsVersion, registration.termsAcceptedAt
  ]]);
  await sheetAppend(env, "Participantes!A:K", participants.map((p, i) => [
    registration.id + "-" + String(i + 1).padStart(2, "0"),
    registration.id, p.name, p.whatsapp, p.mode, p.distance,
    KITS[p.kitId].name, p.shirt || "", KITS[p.kitId].price,
    "PENDENTE", p.gender
  ]));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

async function gmailAccessToken(env) {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET || !env.GOOGLE_OAUTH_REFRESH_TOKEN) {
    throw new Error("Autorização do Gmail ainda não configurada no Worker.");
  }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      refresh_token: env.GOOGLE_OAUTH_REFRESH_TOKEN,
      grant_type: "refresh_token"
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error("Falha ao renovar autorização do Gmail: " + (data.error_description || data.error || response.status));
  }
  return data.access_token;
}

async function sendGmailMessage(accessToken, recipient, html) {
  const raw = [
    "From: cwplayeventos@gmail.com",
    "To: " + recipient,
    "Subject: Pagamento confirmado - Corrida Beneficente Guerreiros do Baca",
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    html
  ].join("\r\n");
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ raw: base64url(raw) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("Gmail API HTTP " + response.status + ": " + (data.error?.message || "não foi possível enviar a confirmação."));
    error.deliveryRejected = true;
    throw error;
  }
  return data;
}

async function sendPaymentConfirmation(env, id) {
  const required = [
    env.GOOGLE_OAUTH_CLIENT_ID,
    env.GOOGLE_OAUTH_CLIENT_SECRET,
    env.GOOGLE_OAUTH_REFRESH_TOKEN
  ];
  if (required.some(value => !value)) {
    throw new Error("Credenciais OAuth do Gmail ausentes.");
  }

  const rows = await sheetGet(env, "Inscrições!A:N");
  const row = rows.find((r, i) => i > 0 && String(r[0]) === String(id));
  if (!row) throw new Error("Inscrição não encontrada para envio do e-mail.");
  const recipient = clean(row[10]);
  if (!recipient) throw new Error("E-mail do responsável não encontrado na inscrição.");

  const participants = await sheetGet(env, "Participantes!A:K");
  const list = participants
    .filter((p, i) => i > 0 && String(p[1]) === String(id))
    .map(p => ({
      name: escapeHtml(p[2]),
      mode: escapeHtml(p[4]),
      distance: escapeHtml(p[5]),
      kit: escapeHtml(p[6]),
      shirt: clean(p[7]) ? " — Camiseta: " + escapeHtml(p[7]) : ""
    }));
  if (!list.length) throw new Error("Nenhum participante encontrado para a inscrição.");

  const accessToken = await gmailAccessToken(env);
  const lockId = env.EMAIL_DELIVERY_LOCK.idFromName(String(id));
  const lock = env.EMAIL_DELIVERY_LOCK.get(lockId);
  const claimResponse = await lock.fetch("https://email-lock/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ registrationId: String(id), action: "claim" })
  });
  const claim = await claimResponse.json();
  if (!claim.claimed) return { sent: false, reason: "already_claimed" };

  const participantHtml = list.map(p =>
    "<li><strong>" + p.name + "</strong> — " + p.mode + ", " + p.distance +
    " — " + p.kit + p.shirt + "</li>"
  ).join("");

  const total = Number(row[5] || 0).toLocaleString("pt-BR", {
    style: "currency", currency: "BRL"
  });
  const responsibleName = escapeHtml(row[2] || "participante");
  const html = "<!doctype html><html lang=\"pt-BR\"><body style=\"font-family:Arial,sans-serif;color:#222;line-height:1.5\">" +
    "<h2>Pagamento confirmado!</h2>" +
    "<p>Olá, " + responsibleName + ".</p>" +
    "<p>O pagamento da inscrição <strong>" + escapeHtml(id) + "</strong> foi identificado. " +
    "Sua inscrição na <strong>II Corrida Beneficente Guerreiros do Baca</strong> está confirmada.</p>" +
    "<p><strong>Valor confirmado:</strong> " + total + "</p>" +
    "<p><strong>Participantes inscritos:</strong></p><ul>" + participantHtml + "</ul>" +
    "<p><strong>Data:</strong> 20 de dezembro de 2026<br>" +
    "<strong>Horário:</strong> 7h30<br><strong>Local:</strong> Parque Atuba — Curitiba/PR</p>" +
    "<p>Guarde este e-mail como comprovante da confirmação. Agradecemos por participar e apoiar esta iniciativa beneficente!</p>" +
    "<p>Atenciosamente,<br><strong>Clube de Desbravadores Guerreiros do Baca</strong></p>" +
    "</body></html>";

  try {
    await sendGmailMessage(accessToken, recipient, html);
  } catch (error) {
    // A resposta HTTP negativa confirma que a mensagem não foi aceita; libera para nova tentativa.
    // Erros de rede permanecem bloqueados para evitar duplicidade em caso de resposta perdida.
    if (error?.deliveryRejected) {
      await lock.fetch("https://email-lock/release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId: String(id), action: "release" })
      });
    }
    throw error;
  }
  await lock.fetch("https://email-lock/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ registrationId: String(id), action: "complete" })
  });
  console.log("Confirmação de pagamento enviada para inscrição:", id);
  return { sent: true };
}

async function updateRegistrationPaid(env, id, mpOrderId, status) {
  const rows = await sheetGet(env, "Inscrições!A:J");
  const index = rows.findIndex((row, i) => i > 0 && String(row[0]) === String(id));
  if (index < 1) return;
  await sheetUpdate(env, "Inscrições!G" + (index + 1) + ":J" + (index + 1), [[
    status, mpOrderId || "", rows[index][8] || "", new Date().toISOString()
  ]]);
  const participants = await sheetGet(env, "Participantes!A:J");
  for (let i = 1; i < participants.length; i++) {
    if (String(participants[i][1]) === String(id)) {
      await sheetUpdate(env, "Participantes!J" + (i + 1), [[status]]);
    }
  }
  if (status === "PAGO") {
    try {
      await sendPaymentConfirmation(env, id);
    } catch (error) {
      console.error("Falha no e-mail de confirmação da inscrição " + id + ":", error?.message || error);
    }
  }
}

async function mpRequest(env, path, options = {}) {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado.");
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
    const requestId = response.headers.get("x-request-id") ||
      response.headers.get("x-correlation-id") ||
      response.headers.get("x-meli-session-id") ||
      "";
    const errorDetails = Array.isArray(data.errors)
      ? data.errors.map(item => {
          if (typeof item === "string") return item;
          const nested = Array.isArray(item?.details)
            ? item.details.map(detail => typeof detail === "string" ? detail : JSON.stringify(detail)).join("; ")
            : "";
          return [item?.code, item?.message, nested].filter(Boolean).join(": ");
        }).filter(Boolean).join(" | ")
      : "";
    const causes = Array.isArray(data.cause)
      ? data.cause.map(item => item?.description || item?.code || JSON.stringify(item)).filter(Boolean).join("; ")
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
    headers: { "X-Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({
      type: "online",
      total_amount: brl(total),
      external_reference: id,
      processing_mode: "automatic",
      transactions: {
        payments: [{
          amount: brl(total),
          payment_method: { id: "pix", type: "bank_transfer" },
          expiration_time: "PT" + expirationMinutes + "M"
        }]
      },
      payer: { email: payerEmail(responsible, id, env) }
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
  return mpRequest(env, "/v1/orders/" + encodeURIComponent(id));
}

function isPaid(order) {
  return order?.status === "processed" || order?.status === "approved" ||
    order?.transactions?.payments?.some(p => p.status === "processed");
}

async function createRegistration(request, env) {
  if (inscricoesEncerradas()) return json({ success: false, message: "As inscrições para a Corrida Beneficente foram encerradas em 17/12/2026." }, 403);
  const body = await request.json();
  const responsible = body?.responsible;
  const participants = body?.participants;
  const terms = body?.terms;
  if (terms?.accepted !== true || terms?.version !== "2026-12-08-v1") {
    return json({ success: false, message: "É necessário ler e aceitar a versão vigente do regulamento antes de gerar o PIX." }, 400);
  }
  const email = clean(responsible?.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ success: false, message: "Informe um e-mail válido para receber a confirmação da inscrição." }, 400);
  }
  if (!responsible?.name || !responsible?.whatsapp) throw new Error("Informe o responsável e o WhatsApp.");
  if (!Array.isArray(participants) || participants.length < 1 || participants.length > 20) throw new Error("Quantidade de participantes inválida.");
  const normalized = participants.map(p => ({
    name: clean(p.name), whatsapp: clean(p.whatsapp), gender: clean(p.gender),
    mode: clean(p.mode), distance: clean(p.distance), kitId: clean(p.kitId), shirt: clean(p.shirt)
  }));
  if (kitCompletoEsgotado() && normalized.some(p => p.kitId === "completo")) {
    return json({ success: false, message: "O Kit Completo está esgotado desde 15/12/2026. Selecione outro kit." }, 400);
  }
  if (normalized.some(p =>
    !p.name || !p.whatsapp ||
    !["Masculino", "Feminino"].includes(p.gender) ||
    !["Corrida", "Caminhada"].includes(p.mode) ||
    !["2,5 km", "5 km"].includes(p.distance) ||
    !KITS[p.kitId] ||
    (KITS[p.kitId].shirt && !["PP", "P", "M", "G", "GG", "XGG"].includes(p.shirt))
  )) throw new Error("Preencha todos os dados dos participantes.");
  const total = normalized.reduce((sum, p) => sum + KITS[p.kitId].price, 0);
  const id = registrationId();
  const mp = await createMpOrder(env, id, total, { email: clean(responsible.email) });
  const registration = {
    id,
    responsible: { name: clean(responsible.name), whatsapp: clean(responsible.whatsapp), email },
    termsVersion: terms.version,
    termsAcceptedAt: new Date().toISOString(),
    total, mpOrderId: mp.orderId, pixId: mp.paymentId
  };
  await appendRegistration(env, registration, normalized);
  return json({ success: true, registrationId: id, total, ...mp });
}

async function registrationStatus(id, env) {
  const rows = await sheetGet(env, "Inscrições!A:J");
  const row = rows.find((r, i) => i > 0 && String(r[0]) === String(id));
  if (!row) return json({ message: "Inscrição não encontrada." }, 404);
  const mpOrderId = row[7];
  if (!mpOrderId) return json({ status: row[6] || "PENDENTE" });
  const order = await getOrder(env, mpOrderId);
  const paid = isPaid(order);
  if (paid) {
    if (row[6] !== "PAGO") {
      await updateRegistrationPaid(env, id, mpOrderId, "PAGO");
    } else {
      try {
        await sendPaymentConfirmation(env, id);
      } catch (error) {
        console.error("Falha no e-mail de confirmação da inscrição " + id + ":", error?.message || error);
      }
    }
  }
  return json({ status: paid ? "PAGO" : (order?.status || row[6] || "PENDENTE") });
}

async function newPix(id, env) {
  if (inscricoesEncerradas()) return json({ success: false, message: "O prazo para gerar pagamentos PIX foi encerrado em 17/12/2026." }, 403);
  const rows = await sheetGet(env, "Inscrições!A:J");
  const row = rows.find((r, i) => i > 0 && String(r[0]) === String(id));
  if (!row) throw new Error("Inscrição não encontrada.");
  if (row[6] === "PAGO") throw new Error("Esta inscrição já está paga.");
  const mp = await createMpOrder(env, id, Number(row[5]), { email: "cwplayeventos@gmail.com" });
  const index = rows.findIndex(r => String(r[0]) === String(id));
  await sheetUpdate(env, "Inscrições!H" + (index + 1) + ":I" + (index + 1), [[mp.orderId, mp.paymentId]]);
  return json({ success: true, registrationId: id, total: Number(row[5]), ...mp });
}

async function handleWebhook(request, env, url) {
  const raw = await request.text();
  let body = {};
  try { body = JSON.parse(raw); } catch {}
  const secret = env.MERCADOPAGO_WEBHOOK_SECRET;
  if (secret) {
    const signature = request.headers.get("x-signature") || "";
    const requestId = request.headers.get("x-request-id") || "";
    const dataId = String(url.searchParams.get("data.id") || body?.data?.id || "").toLowerCase();
    const ts = (signature.match(/(?:^|,)ts=([^,]+)/) || [])[1];
    const received = (signature.match(/(?:^|,)v1=([^,]+)/) || [])[1];
    if (!ts || !received || !requestId || !dataId) return new Response(null, { status: 401, headers: corsHeaders });
    const manifest = "id:" + dataId + ";request-id:" + requestId + ";ts:" + ts + ";";
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest));
    const expected = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
    if (expected.length !== received.length || !crypto.subtle.timingSafeEqual) {
      if (expected !== received) return new Response(null, { status: 401, headers: corsHeaders });
    } else {
      const a = new TextEncoder().encode(expected), b = new TextEncoder().encode(received);
      if (a.length !== b.length || !a.every((v, i) => v === b[i])) return new Response(null, { status: 401, headers: corsHeaders });
    }
  }
  const orderId = body?.data?.id || url.searchParams.get("data.id");
  if (!orderId) return new Response(null, { status: 200, headers: corsHeaders });
  const order = await getOrder(env, orderId);
  if (!isPaid(order) || !order?.external_reference) return new Response(null, { status: 200, headers: corsHeaders });
  await updateRegistrationPaid(env, order.external_reference, orderId, "PAGO");
  return new Response(null, { status: 200, headers: corsHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    try {
      if (url.pathname === "/api/health" && request.method === "GET") {
        return json({ ok: true, service: "guerreiros-baca", version: API_VERSION, mercadopago: String(env.MERCADOPAGO_SANDBOX || "true").toLowerCase() === "true" ? "sandbox" : "production", diagnostics: { mercadopagoTokenConfigured: Boolean(env.MERCADOPAGO_ACCESS_TOKEN), googleEmailConfigured: Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL), googlePrivateKeyConfigured: Boolean(env.GOOGLE_PRIVATE_KEY), googleSheetIdConfigured: Boolean(env.GOOGLE_SHEET_ID), gmailOAuthConfigured: Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && env.GOOGLE_OAUTH_REFRESH_TOKEN), emailLockConfigured: Boolean(env.EMAIL_DELIVERY_LOCK) } });
      }
      if (url.pathname === "/api/registrations" && request.method === "POST") {
        return await createRegistration(request, env);
      }
      const statusMatch = url.pathname.match(/^\/api\/registrations\/([^/]+)\/status$/);
      if (statusMatch && request.method === "GET") return await registrationStatus(decodeURIComponent(statusMatch[1]), env);
      const pixMatch = url.pathname.match(/^\/api\/registrations\/([^/]+)\/pix$/);
      if (pixMatch && request.method === "POST") return await newPix(decodeURIComponent(pixMatch[1]), env);
      if (url.pathname === "/api/webhooks/mercadopago" && request.method === "POST") {
        return await handleWebhook(request, env, url);
      }
      return json({ success: false, message: "Rota não encontrada." }, 404);
    } catch (error) {
      console.error("Worker corrida:", error?.stack || error);
      return json({ success: false, message: error?.message || "Erro interno do servidor." }, 400);
    }
  }
};


export class EmailDeliveryLock {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    const body = await request.json().catch(() => ({}));
    if (!body.registrationId || !["claim", "complete", "release"].includes(body.action)) {
      return Response.json({ error: "Invalid request" }, { status: 400 });
    }
    const key = "confirmation:" + String(body.registrationId);
    const result = await this.state.storage.transaction(async txn => {
      const current = await txn.get(key);
      if (body.action === "claim") {
        if (current) return { claimed: false, status: current };
        await txn.put(key, "claimed");
        return { claimed: true, status: "claimed" };
      }
      if (current === "claimed" && body.action === "complete") {
        await txn.put(key, "sent");
        return { claimed: false, status: "sent" };
      }
      if (current === "claimed" && body.action === "release") {
        await txn.delete(key);
        return { claimed: false, status: "released" };
      }
      return { claimed: false, status: current || "missing" };
    });
    return Response.json(result);
  }
}
