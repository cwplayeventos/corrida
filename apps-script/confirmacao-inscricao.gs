
/**
 * Confirmação de inscrição — Corrida Beneficente
 * Publicar como Web App executando como a conta cwplayeventos@gmail.com.
 * Defina a propriedade de script EMAIL_WEBHOOK_TOKEN antes da publicação.
 */
function doPost(e) {
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const expected = PropertiesService.getScriptProperties().getProperty("EMAIL_WEBHOOK_TOKEN");

    if (!expected || !payload.token || payload.token !== expected) {
      return output({ ok: false, error: "unauthorized" }, 401);
    }

    const registrationId = String(payload.registrationId || "").trim();
    const recipient = String(payload.email || "").trim();

    if (!registrationId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return output({ ok: false, error: "invalid_payload" }, 400);
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(15000);

    try {
      const props = PropertiesService.getScriptProperties();
      const key = "EMAIL_SENT_" + registrationId;

      // Bloqueia duplicidade normal, mas permite reenvio explicitamente forçado.
      if (props.getProperty(key) && payload.forceResend !== true) {
        return output({ ok: true, alreadySent: true });
      }

      const names = Array.isArray(payload.participants)
        ? payload.participants.map(p => String(p.name || "").trim()).filter(Boolean)
        : [];

      const amount = Number(payload.total || 0).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
      });

      const subject = "Inscrição confirmada — Corrida Beneficente";

      const body = [
        "Olá!",
        "",
        "O pagamento da sua inscrição foi confirmado.",
        "Número da inscrição: " + registrationId,
        "Participante(s): " + (names.join(", ") || "conforme cadastro"),
        "Valor confirmado: " + amount,
        "",
        "Guarde esta mensagem como comprovante da confirmação.",
        "Equipe Corrida Beneficente"
      ].join("\n");

      const html = [
        "<p>Olá!</p>",
        "<p><strong>O pagamento da sua inscrição foi confirmado.</strong></p>",
        "<p><strong>Número da inscrição:</strong> " + escapeHtml(registrationId) + "</p>",
        "<p><strong>Participante(s):</strong> " + escapeHtml(names.join(", ") || "conforme cadastro") + "</p>",
        "<p><strong>Valor confirmado:</strong> " + escapeHtml(amount) + "</p>",
        "<p>Guarde esta mensagem como comprovante da confirmação.</p>",
        "<p>Equipe Corrida Beneficente</p>"
      ].join("");

      MailApp.sendEmail({
        to: recipient,
        subject: subject,
        body: body,
        htmlBody: html,
        name: "Corrida Beneficente"
      });

      props.setProperty(key, new Date().toISOString());

      return output({ ok: true, sent: true });

    } finally {
      lock.releaseLock();
    }

  } catch (err) {
    return output({
      ok: false,
      error: String(err && err.message || err)
    }, 500);
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

function output(data, status) {
  // ContentService não permite definir status HTTP;
  // o corpo contém o resultado.
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
