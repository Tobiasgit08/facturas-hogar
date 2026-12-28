/**
 * ============================================================================
 * FACTURAS HOGAR — PILOTO AUTOMÁTICO 365 DÍAS (Google Apps Script)
 * ============================================================================
 * Corre ADENTRO de tu propia cuenta de Google (sin límite de 7 días de OAuth).
 *
 * CÓMO INSTALARLO (una sola vez, 2 minutos):
 * 1. Entrá a https://script.google.com con tu Gmail (tobiascorregidor5@gmail.com)
 * 2. Tocá "Nuevo proyecto" y borrá todo el contenido de Código.gs
 * 3. Pegá este archivo completo y reemplazá TU_URL_DE_VERCEL abajo
 * 4. Guardá (Ctrl + S)
 * 5. Arriba elegí la función "instalarActivadorDiario" y tocá "Ejecutar"
 *    (aceptá los permisos de tu propia cuenta una sola vez).
 *
 * ¡Listo! Todos los días a las 09:00 AM revisa tus boletas nuevas, las manda
 * a tu app/Neon y, cuando se cumplen las condiciones, envía el PDF al Gmail
 * de tu mamá automáticamente.
 * ============================================================================
 */

const APP_URL = "https://TU-URL-DE-VERCEL.vercel.app"; // <-- SIN barra al final
const INGEST_SECRET = "PEGA_AQUI_TU_INGEST_SECRET"; // <-- El mismo valor que cargás en Vercel

/**
 * Ejecutá ESTA función UNA SOLA VEZ para dejar programado el piloto automático
 * todos los días a las 09:00 AM (hora Argentina).
 */
function instalarActivadorDiario() {
  // Limpia activadores duplicados anteriores de esta función
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "sincronizarYEnviarFacturas") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  ScriptApp.newTrigger("sincronizarYEnviarFacturas")
    .timeBased()
    .everyDays(1)
    .atHour(9)
    .create();

  Logger.log("Activador diario instalado correctamente (09:00 AM todos los días).");

  // Corre una primera sincronización ahora mismo para validar
  sincronizarYEnviarFacturas();
}

/**
 * Función principal que corre automáticamente todos los días.
 */
function sincronizarYEnviarFacturas() {
  const config = llamarApi_("/api/ingest/config", "get", null);
  const cycle = config.cycle;
  const services = config.services || [];
  const savedSet = {};
  (config.savedMessageIds || []).forEach(function (id) {
    savedSet[id] = true;
  });

  Logger.log("Ciclo activo: " + cycle.label + " (" + cycle.startDate + " al " + cycle.endDate + ")");

  const seenThisRun = {};
  let nuevasGuardadas = 0;

  for (let s = 0; s < services.length; s++) {
    const service = services[s];
    const threads = GmailApp.search(service.gmailQuery, 0, 5);

    for (let t = 0; t < threads.length; t++) {
      const messages = threads[t].getMessages();
      for (let m = 0; m < messages.length; m++) {
        const msg = messages[m];
        const msgId = msg.getId();

        if (savedSet[msgId] || seenThisRun[msgId]) {
          continue;
        }
        seenThisRun[msgId] = true;

        const bodyText = extraerTextoLimpio_(msg);
        const pdfBase64 = extraerMejorPdfBase64_(msg);

        const payload = {
          cycleId: cycle.id,
          gmailMessageId: msgId,
          serviceId: service.id,
          serviceName: service.name,
          subject: msg.getSubject() || "(Sin asunto)",
          from: msg.getFrom() || "(Remitente desconocido)",
          dateHeader: msg.getDate().toUTCString(),
          receivedAtIso: msg.getDate().toISOString(),
          bodyText: bodyText,
          pdfBase64: pdfBase64,
        };

        try {
          const res = llamarApi_("/api/ingest/bill", "post", payload);
          if (res.bill && !res.alreadyExisted) {
            nuevasGuardadas++;
            Logger.log("Guardada: " + service.name + " -> " + (res.bill.amountCents / 100));
          } else if (res.skipped) {
            Logger.log("Omitido (no es boleta): " + service.name + " - " + payload.subject);
          }
        } catch (err) {
          Logger.log("Error enviando " + service.name + ": " + err.message);
        }
      }
    }
  }

  Logger.log("Sincronización terminada. Nuevas facturas guardadas: " + nuevasGuardadas);

  // Chequear si corresponde enviar el resumen en PDF al Gmail configurado
  verificarYEnviarResumen_(cycle.id, false);
}

/**
 * Función opcional: ejecutala manualmente desde Apps Script si querés probar
 * el envío del correo con el PDF AHORA MISMO sin esperar al día programado.
 */
function probarEnvioAhora() {
  const config = llamarApi_("/api/ingest/config", "get", null);
  verificarYEnviarResumen_(config.cycle.id, true);
}

function verificarYEnviarResumen_(cycleId, force) {
  const check = llamarApi_("/api/ingest/check-summary", "post", {
    cycleId: cycleId,
    force: Boolean(force),
  });

  if (!check.shouldSend) {
    Logger.log("No se envía resumen hoy: " + (check.reason || "sin motivo"));
    return;
  }

  const pdfBytes = Utilities.base64Decode(check.pdfBase64);
  const pdfBlob = Utilities.newBlob(pdfBytes, "application/pdf", check.filename);

  const mailOptions = {
    htmlBody: check.htmlBody,
    attachments: [pdfBlob],
    name: "Facturas Hogar",
  };
  if (check.cc) {
    mailOptions.cc = check.cc;
  }

  GmailApp.sendEmail(check.to, check.subject, check.textBody, mailOptions);
  Logger.log("Resumen PDF enviado correctamente a: " + check.to);

  // Marcar como enviado en Neon para que nunca se repita este mes
  if (!force) {
    llamarApi_("/api/ingest/mark-sent", "post", {
      cycleId: check.cycleId,
      sentTo: check.to,
    });
  }
}

function extraerTextoLimpio_(msg) {
  const plain = (msg.getPlainBody() || "").trim();
  if (plain.length > 80) {
    return plain.slice(0, 12000);
  }
  const html = (msg.getBody() || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (html || plain).slice(0, 12000);
}

function extraerMejorPdfBase64_(msg) {
  const attachments = msg.getAttachments({ includeInlineImages: false });
  const pdfs = [];
  for (let i = 0; i < attachments.length; i++) {
    const att = attachments[i];
    const name = (att.getName() || "").toLowerCase();
    const contentType = (att.getContentType() || "").toLowerCase();
    const bytes = att.getBytes();
    if (
      (contentType.indexOf("pdf") !== -1 || name.endsWith(".pdf")) &&
      bytes.length >= 3000 &&
      bytes.length <= 10 * 1024 * 1024
    ) {
      pdfs.push({ name: name, bytes: bytes });
    }
  }
  if (pdfs.length === 0) return null;

  let chosen = pdfs[0];
  for (let j = 0; j < pdfs.length; j++) {
    if (/factur|boleta|comprobante|resumen|liquidaci|cupon/i.test(pdfs[j].name)) {
      chosen = pdfs[j];
      break;
    }
  }
  return Utilities.base64Encode(chosen.bytes);
}

function llamarApi_(path, method, payload) {
  const url = APP_URL.replace(/\/+$/, "") + path;
  const options = {
    method: method,
    headers: {
      "x-ingest-secret": INGEST_SECRET,
      Accept: "application/json",
    },
    muteHttpExceptions: true,
  };

  if (payload !== null && payload !== undefined) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(payload);
  }

  const response = UrlFetchApp.fetch(url, options);
  const code = response.getResponseCode();
  const text = response.getContentText();

  if (code < 200 || code >= 300) {
    throw new Error("HTTP " + code + " en " + path + ": " + text.slice(0, 250));
  }

  return JSON.parse(text);
}
