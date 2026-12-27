import type { Service } from "@/lib/db/schema";

const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export class GmailAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = "GmailAuthError";
    this.status = status;
  }
}

export interface GmailPdfAttachment {
  filename: string;
  attachmentId: string;
  mimeType: string;
  size: number;
}

export interface GmailMessageDetail {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  dateHeader: string;
  receivedAtIso: string | null;
  snippet: string;
  bodyText: string;
  pdfAttachments: GmailPdfAttachment[];
  gmailUrl: string;
}

interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  body?: {
    attachmentId?: string;
    size?: number;
    data?: string;
  };
  parts?: GmailPart[];
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailMessageResponse {
  id: string;
  threadId: string;
  snippet?: string;
  internalDate?: string;
  payload?: {
    mimeType?: string;
    headers?: GmailHeader[];
    body?: {
      data?: string;
      size?: number;
    };
    parts?: GmailPart[];
  };
}

// America/Argentina/Salta is fixed UTC-3 (no DST).
// Using Unix timestamps in Gmail's after:/before: avoids Pacific-Time boundary drift.
function argentinaDayStartEpochSeconds(isoDate: string, addDays = 0): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d + addDays, 3, 0, 0);
  return Math.floor(ms / 1000);
}

const SPANISH_STOPWORDS = new Set([
  "de",
  "del",
  "la",
  "las",
  "el",
  "los",
  "y",
  "e",
  "en",
  "a",
  "al",
  "para",
  "por",
  "con",
  "sa",
  "srl",
]);

function splitCsvTerms(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function sanitizeGmailToken(term: string): string {
  return term.replace(/["()]/g, " ").replace(/\s+/g, " ").trim();
}

function quoteIfNeeded(term: string): string {
  const clean = sanitizeGmailToken(term);
  return /\s/.test(clean) ? `"${clean}"` : clean;
}

function extractPhraseWords(phrase: string): string[] {
  const rawWords = sanitizeGmailToken(phrase)
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (rawWords.length <= 1) return rawWords;
  const significant = rawWords.filter(
    (w) => !SPANISH_STOPWORDS.has(w.toLowerCase())
  );
  return significant.length >= 2 ? significant : rawWords;
}

function buildIdentityClauses(
  service: Pick<Service, "name" | "senderQuery">,
  includeSubjectForSingleWords: boolean
): string[] {
  const senders = splitCsvTerms(service.senderQuery);
  const identityParts: string[] = [];
  const seenExact = new Set<string>();
  const seenWordSets = new Set<string>();

  const addClause = (clause: string) => {
    const key = clause.toLowerCase();
    if (!seenExact.has(key)) {
      seenExact.add(key);
      identityParts.push(clause);
    }
  };

  const addMultiWordTerm = (term: string) => {
    const words = extractPhraseWords(term);
    if (words.length >= 2) {
      // Unordered word group "(salta cable)" matches "SALTA CABLE", "CABLE SALTA",
      // "Salta Cable Color", etc. across From, Subject, Body, and attachments.
      const setKey = [...new Set(words.map((w) => w.toLowerCase()))]
        .sort()
        .join("|");
      if (!seenWordSets.has(setKey)) {
        seenWordSets.add(setKey);
        addClause(`(${words.join(" ")})`);
      }
    } else if (words.length === 1) {
      addSingleWordTerm(words[0]);
    }
  };

  const addSingleWordTerm = (term: string) => {
    const clean = sanitizeGmailToken(term);
    if (!clean) return;
    addClause(`from:${quoteIfNeeded(clean)}`);
    if (includeSubjectForSingleWords && !clean.includes("@")) {
      addClause(`subject:${quoteIfNeeded(clean)}`);
    }
  };

  if (senders.length > 0) {
    for (const rawSender of senders) {
      const clean = sanitizeGmailToken(rawSender);
      if (!clean) continue;

      if (/\s/.test(clean)) {
        addMultiWordTerm(clean);
      } else {
        addSingleWordTerm(clean);
      }
    }

    // In fallback mode, also include multi-word service name in case senderQuery missed it
    if (includeSubjectForSingleWords && /\s/.test(service.name.trim())) {
      addMultiWordTerm(service.name);
    }
  } else {
    const cleanName = sanitizeGmailToken(service.name);
    if (/\s/.test(cleanName)) {
      addMultiWordTerm(cleanName);
    } else if (cleanName) {
      addClause(`from:${cleanName}`);
      addClause(`subject:${cleanName}`);
    }
  }

  return identityParts;
}

export interface ServiceGmailQueries {
  primary: string;
  fallback: string | null;
}

export function buildServiceGmailQueries(
  service: Pick<Service, "name" | "senderQuery" | "keywords">,
  startDate: string,
  endDate: string
): ServiceGmailQueries {
  // Gmail "after:" is inclusive (>=), "before:" is exclusive (<) -> next day 00:00 ART
  const datePrefix = [
    `after:${argentinaDayStartEpochSeconds(startDate, 0)}`,
    `before:${argentinaDayStartEpochSeconds(endDate, 1)}`,
  ];

  const primaryIdentity = buildIdentityClauses(service, false);
  const fallbackIdentity = buildIdentityClauses(service, true);
  const keywords = splitCsvTerms(service.keywords)
    .map((k) => sanitizeGmailToken(k))
    .filter(Boolean);

  const primaryClauses = [...datePrefix];
  if (primaryIdentity.length > 0) {
    primaryClauses.push(`(${primaryIdentity.join(" OR ")})`);
  }
  if (keywords.length > 0) {
    // Also allow any email with a PDF attachment from this service even if wording differs
    const kwGroup = [...keywords.map((k) => quoteIfNeeded(k)), "filename:pdf"].join(
      " OR "
    );
    primaryClauses.push(`(${kwGroup})`);
  }

  const primary = primaryClauses.join(" ");

  const fallbackClauses = [...datePrefix];
  if (fallbackIdentity.length > 0) {
    fallbackClauses.push(`(${fallbackIdentity.join(" OR ")})`);
  }
  const fallbackCandidate = fallbackClauses.join(" ");

  return {
    primary,
    fallback: fallbackCandidate !== primary ? fallbackCandidate : null,
  };
}

export function buildServiceGmailQuery(
  service: Pick<Service, "name" | "senderQuery" | "keywords">,
  startDate: string,
  endDate: string
): string {
  return buildServiceGmailQueries(service, startDate, endDate).primary;
}

function decodeBase64Url(data: string): string {
  const base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(base64, "base64").toString("utf-8");
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

export function htmlToCleanText(html: string): string {
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|section|article|table)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(stripped)
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function gmailFetch<T>(
  accessToken: string,
  path: string
): Promise<T> {
  const response = await fetch(`${GMAIL_API_BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (response.status === 401 || response.status === 403) {
    throw new GmailAuthError(
      "Tu sesión de Gmail expiró o no tiene permisos suficientes. Reconectá con Google.",
      response.status
    );
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(
      `Error al consultar Gmail (${response.status}): ${errorText.slice(0, 200)}`
    );
  }

  return (await response.json()) as T;
}

export async function searchGmailMessages(
  accessToken: string,
  query: string,
  maxResults = 10
): Promise<Array<{ id: string; threadId: string }>> {
  const params = new URLSearchParams({
    q: query,
    maxResults: String(maxResults),
  });

  const data = await gmailFetch<{
    messages?: Array<{ id: string; threadId: string }>;
  }>(accessToken, `/messages?${params.toString()}`);

  return data.messages ?? [];
}

function collectParts(
  part: GmailPart,
  plainTexts: string[],
  htmlTexts: string[],
  pdfs: GmailPdfAttachment[]
) {
  const mime = (part.mimeType ?? "").toLowerCase();
  const filename = part.filename ?? "";

  if (
    (mime === "application/pdf" || filename.toLowerCase().endsWith(".pdf")) &&
    part.body?.attachmentId
  ) {
    const size = part.body.size ?? 0;
    // Ignore tiny PDFs (< 500 bytes) that are usually empty or corrupt placeholders
    if (size === 0 || size >= 500) {
      pdfs.push({
        filename: filename || "factura.pdf",
        attachmentId: part.body.attachmentId,
        mimeType: "application/pdf",
        size,
      });
    }
  } else if (mime === "text/plain" && part.body?.data) {
    plainTexts.push(decodeBase64Url(part.body.data));
  } else if (mime === "text/html" && part.body?.data) {
    htmlTexts.push(decodeBase64Url(part.body.data));
  }

  if (part.parts) {
    for (const child of part.parts) {
      collectParts(child, plainTexts, htmlTexts, pdfs);
    }
  }
}

export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string
): Promise<GmailMessageDetail> {
  const msg = await gmailFetch<GmailMessageResponse>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}?format=full`
  );

  const headers = msg.payload?.headers ?? [];
  const getHeader = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ??
    "";

  const plainTexts: string[] = [];
  const htmlTexts: string[] = [];
  const pdfAttachments: GmailPdfAttachment[] = [];

  if (msg.payload) {
    collectParts(msg.payload as GmailPart, plainTexts, htmlTexts, pdfAttachments);
  }

  // Prefer cleaned HTML if plain text is very short (many utility bills put details only in HTML tables)
  const joinedPlain = plainTexts.join("\n").trim();
  const joinedHtmlClean = htmlTexts.map(htmlToCleanText).join("\n").trim();

  let bodyText = joinedPlain;
  if (joinedHtmlClean.length > joinedPlain.length * 1.3 || !joinedPlain) {
    bodyText = joinedHtmlClean || joinedPlain;
  }

  // Truncate excessive body length to keep downstream AI calls snappy
  if (bodyText.length > 12000) {
    bodyText = bodyText.slice(0, 12000);
  }

  const receivedAtIso = msg.internalDate
    ? new Date(Number(msg.internalDate)).toISOString()
    : null;

  return {
    id: msg.id,
    threadId: msg.threadId,
    subject: getHeader("Subject") || "(Sin asunto)",
    from: getHeader("From") || "(Remitente desconocido)",
    dateHeader: getHeader("Date"),
    receivedAtIso,
    snippet: decodeHtmlEntities(msg.snippet ?? ""),
    bodyText,
    pdfAttachments,
    gmailUrl: `https://mail.google.com/mail/u/0/#all/${msg.id}`,
  };
}

export async function getGmailAttachmentBase64(
  accessToken: string,
  messageId: string,
  attachmentId: string
): Promise<string> {
  const data = await gmailFetch<{ data?: string }>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
  );

  if (!data.data) {
    throw new Error("El adjunto PDF vino vacío desde Gmail.");
  }

  // Convert URL-safe base64 to standard base64
  return data.data.replace(/-/g, "+").replace(/_/g, "/");
}
