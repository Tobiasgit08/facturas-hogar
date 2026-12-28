import { z } from "zod";
import type { GmailMessageDetail } from "@/lib/gmail";
import { getGmailAttachmentBase64 } from "@/lib/gmail";

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const geminiExtractionSchema = z.object({
  isBill: z.boolean(),
  amountArs: z.number().nonnegative().nullable(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .catch(null),
  secondDueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .catch(null),
  confidence: z.enum(["high", "medium", "low"]).catch("medium"),
  notes: z.string().max(180).nullable().catch(null),
});

export type GeminiBillExtraction = z.infer<typeof geminiExtractionSchema>;

export interface ExtractedBillResult {
  extraction: GeminiBillExtraction;
  source: "gmail_body" | "gmail_pdf";
}

const RESPONSE_JSON_SCHEMA = {
  type: "OBJECT",
  properties: {
    isBill: {
      type: "BOOLEAN",
      description:
        "true si es una factura, boleta o aviso de cobro/vencimiento con un importe a pagar; false si es publicidad, newsletter, cambio de clave o comprobante de pago ya efectuado.",
    },
    amountArs: {
      type: "NUMBER",
      nullable: true,
      description:
        "Monto total a pagar del 1er vencimiento en Pesos Argentinos como número decimal (ej: '$ 45.230,50' -> 45230.5; '$ 18.500' -> 18500). null si no aparece.",
    },
    dueDate: {
      type: "STRING",
      nullable: true,
      description:
        "Fecha del 1er vencimiento en formato ISO YYYY-MM-DD (ej: '10/01/2027' -> '2027-01-10'). null si no aparece.",
    },
    secondDueDate: {
      type: "STRING",
      nullable: true,
      description:
        "Fecha del 2do vencimiento en formato ISO YYYY-MM-DD si existe. null si no aparece.",
    },
    confidence: {
      type: "STRING",
      enum: ["high", "medium", "low"],
      description:
        "Nivel de certeza sobre el monto y fecha extraídos.",
    },
    notes: {
      type: "STRING",
      nullable: true,
      description:
        "Nota breve opcional (máx 100 caracteres), ej: período facturado o detalle relevante.",
    },
  },
  required: ["isBill", "amountArs", "dueDate", "secondDueDate", "confidence", "notes"],
};

function buildPrompt(serviceName: string, detail: GmailMessageDetail, hasPdfAttached: boolean): string {
  return `Sos un asistente experto en analizar facturas de servicios del hogar de Argentina (EDESA, Naturgy, Telecom, Personal, Flow, Salta Cable Color, Aguas del Norte, etc.).

Tu tarea es extraer el monto total a pagar (1er vencimiento) y la fecha de vencimiento de esta comunicación del servicio "${serviceName}".

Reglas estrictas para formato argentino:
- En Argentina el punto "." es separador de miles y la coma "," es separador decimal. Ejemplos:
  "$ 45.230,50" -> 45230.5
  "$ 120.400,00" -> 120400
  "$ 9.850" -> 9850
- Las fechas en Argentina vienen en formato DD/MM/YYYY (día primero, luego mes). Convertilas siempre a YYYY-MM-DD.
- Reconocé variantes del nombre del servicio (por ejemplo, "Salta Cable Color" puede figurar como "SALTA CABLE", "CABLE SALTA", "Cable Color" o "Salta Cable").
- Considerá isBill=true para cualquier factura, boleta, resumen de cuenta, liquidación, cupón de pago, comprobante a pagar o aviso de vencimiento del servicio, incluso si no usa literalmente la palabra "factura".
- Si el correo menciona "Total a pagar", "Importe", "Monto", "Saldo a pagar" o "1° vencimiento", usá ese importe principal (no intereses ni 2do vencimiento salvo que sea el único).
- Si el correo es claramente un comprobante de pago ya realizado ("Gracias por tu pago", "Recibimos tu pago"), una promo o aviso institucional sin factura nueva a pagar, devolvé isBill=false y amountArs=null.
- Si es un aviso de factura pero el importe NO figura en el texto (por ejemplo, solo dice "adjuntamos tu factura en PDF"), devolvé isBill=true, amountArs=null y confidence="low".${
    hasPdfAttached
      ? "\n- Se adjunta el archivo PDF de la factura: leé los datos directamente del PDF con máxima precisión."
      : ""
  }

Metadatos del correo:
- Servicio esperado: ${serviceName}
- Asunto: ${detail.subject}
- Remitente: ${detail.from}
- Fecha del correo: ${detail.dateHeader || detail.receivedAtIso || "desconocida"}`;
}

async function callGemini(
  parts: Array<
    | { text: string }
    | { inline_data: { mime_type: string; data: string } }
  >
): Promise<GeminiBillExtraction> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY no está configurada en .env.local.");
  }

  const url = `${GEMINI_API_BASE}/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: RESPONSE_JSON_SCHEMA,
      },
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(
      `Error en Gemini API (${response.status}): ${errText.slice(0, 240)}`
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error("Gemini no devolvió contenido legible.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    parsedJson = JSON.parse(cleaned);
  }

  return geminiExtractionSchema.parse(parsedJson);
}

function pickBestPdf(detail: GmailMessageDetail) {
  if (detail.pdfAttachments.length === 0) return null;
  const preferred = detail.pdfAttachments.find((a) =>
    /factur|boleta|comprobante|resumen|liquidaci|cupon/i.test(a.filename)
  );
  return preferred ?? detail.pdfAttachments[0];
}

/**
 * Estrategia "Cuerpo primero, PDF como respaldo":
 * 1) Analiza primero el cuerpo del correo (rápido y económico).
 * 2) Solo descarga y envía el PDF adjunto si el cuerpo no trajo monto o tuvo baja confianza.
 */
export async function extractBillFromEmail(params: {
  accessToken: string;
  serviceName: string;
  detail: GmailMessageDetail;
}): Promise<ExtractedBillResult> {
  const { accessToken, serviceName, detail } = params;
  const bodyContent = detail.bodyText || detail.snippet || "";

  let bodyExtraction: GeminiBillExtraction | null = null;

  if (bodyContent.trim().length > 15) {
    const prompt = buildPrompt(serviceName, detail, false);
    bodyExtraction = await callGemini([
      {
        text: `${prompt}\n\nCuerpo del correo:\n"""\n${bodyContent}\n"""`,
      },
    ]);

    // If body is clearly NOT a bill and there's no PDF, or if body already gave amount + decent confidence -> done!
    const hasAmount =
      typeof bodyExtraction.amountArs === "number" &&
      bodyExtraction.amountArs > 0;

    if (!bodyExtraction.isBill && detail.pdfAttachments.length === 0) {
      return { extraction: bodyExtraction, source: "gmail_body" };
    }

    if (
      bodyExtraction.isBill &&
      hasAmount &&
      (bodyExtraction.confidence !== "low" || detail.pdfAttachments.length === 0)
    ) {
      return { extraction: bodyExtraction, source: "gmail_body" };
    }
  }

  // Step 2: PDF Fallback if attached
  const bestPdf = pickBestPdf(detail);
  if (bestPdf) {
    // Limit PDF size to ~12 MB to keep API calls safe
    if (bestPdf.size <= 12 * 1024 * 1024) {
      const pdfBase64 = await getGmailAttachmentBase64(
        accessToken,
        detail.id,
        bestPdf.attachmentId
      );

      const pdfPrompt = buildPrompt(serviceName, detail, true);
      const pdfExtraction = await callGemini([
        {
          text: `${pdfPrompt}\n\nResumen del texto del correo (contexto adicional):\n"""\n${bodyContent.slice(0, 1500)}\n"""`,
        },
        {
          inline_data: {
            mime_type: "application/pdf",
            data: pdfBase64,
          },
        },
      ]);

      return { extraction: pdfExtraction, source: "gmail_pdf" };
    }
  }

  return {
    extraction: bodyExtraction ?? {
      isBill: false,
      amountArs: null,
      dueDate: null,
      secondDueDate: null,
      confidence: "low",
      notes: "No se pudo extraer contenido del correo.",
    },
    source: "gmail_body",
  };
}

/**
 * Extracción para el flujo de Piloto Automático (Google Apps Script -> Vercel),
 * donde el contenido del correo (y el PDF opcional en base64) llega directo en el request
 * sin depender del token OAuth de 7 días.
 */
export async function extractBillFromIngestPayload(params: {
  serviceName: string;
  subject: string;
  from: string;
  dateHeader?: string | null;
  receivedAtIso?: string | null;
  bodyText: string;
  pdfBase64?: string | null;
}): Promise<ExtractedBillResult> {
  const {
    serviceName,
    subject,
    from,
    dateHeader,
    receivedAtIso,
    bodyText,
    pdfBase64,
  } = params;

  const detailStub: GmailMessageDetail = {
    id: "",
    threadId: "",
    subject,
    from,
    dateHeader: dateHeader ?? "",
    receivedAtIso: receivedAtIso ?? null,
    snippet: bodyText.slice(0, 200),
    bodyText,
    pdfAttachments: [],
    gmailUrl: "",
  };

  let bodyExtraction: GeminiBillExtraction | null = null;
  const cleanBody = bodyText.slice(0, 12000).trim();

  if (cleanBody.length > 15) {
    const prompt = buildPrompt(serviceName, detailStub, false);
    bodyExtraction = await callGemini([
      {
        text: `${prompt}\n\nCuerpo del correo:\n"""\n${cleanBody}\n"""`,
      },
    ]);

    const hasAmount =
      typeof bodyExtraction.amountArs === "number" &&
      bodyExtraction.amountArs > 0;

    if (!bodyExtraction.isBill && !pdfBase64) {
      return { extraction: bodyExtraction, source: "gmail_body" };
    }

    if (
      bodyExtraction.isBill &&
      hasAmount &&
      (bodyExtraction.confidence !== "low" || !pdfBase64)
    ) {
      return { extraction: bodyExtraction, source: "gmail_body" };
    }
  }

  if (pdfBase64 && pdfBase64.length > 100) {
    const pdfPrompt = buildPrompt(serviceName, detailStub, true);
    const pdfExtraction = await callGemini([
      {
        text: `${pdfPrompt}\n\nResumen del texto del correo (contexto adicional):\n"""\n${cleanBody.slice(0, 1500)}\n"""`,
      },
      {
        inline_data: {
          mime_type: "application/pdf",
          data: pdfBase64,
        },
      },
    ]);

    return { extraction: pdfExtraction, source: "gmail_pdf" };
  }

  return {
    extraction: bodyExtraction ?? {
      isBill: false,
      amountArs: null,
      dueDate: null,
      secondDueDate: null,
      confidence: "low",
      notes: "No se pudo extraer contenido del correo.",
    },
    source: "gmail_body",
  };
}
