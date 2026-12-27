import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth, getServerGmailAccessToken } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { bills } from "@/lib/db/schema";
import { getGmailMessageDetail, GmailAuthError } from "@/lib/gmail";
import { extractBillFromEmail } from "@/lib/gemini";

const extractRequestSchema = z.object({
  cycleId: z.number().int().positive(),
  gmailMessageId: z.string().min(1),
  serviceId: z.number().int().positive().nullable().optional(),
  serviceName: z.string().min(1).max(80),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { accessToken, error: tokenError } =
    await getServerGmailAccessToken(req);

  if (!accessToken || tokenError) {
    return NextResponse.json(
      {
        error: "Tu sesión de Gmail expiró. Reconectá con Google.",
        code: "GMAIL_AUTH_REQUIRED",
      },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = extractRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { cycleId, gmailMessageId, serviceId, serviceName } = parsed.data;
  const db = getDb();

  try {
    // 1. Idempotency: if this Gmail message was already extracted and saved, return it immediately
    const existing = await db
      .select()
      .from(bills)
      .where(eq(bills.gmailMessageId, gmailMessageId))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json({
        bill: existing[0],
        alreadyExisted: true,
        skipped: false,
      });
    }

    // 2. Fetch message body + attachment info from Gmail
    const detail = await getGmailMessageDetail(accessToken, gmailMessageId);

    // 3. Extract structured data with Gemini (Body-First, PDF-Fallback)
    const { extraction, source } = await extractBillFromEmail({
      accessToken,
      serviceName,
      detail,
    });

    // Skip emails that are clearly not bills (e.g., newsletters, promos, payment confirmations)
    if (!extraction.isBill && !extraction.amountArs) {
      return NextResponse.json({
        skipped: true,
        reason:
          extraction.notes ||
          "El correo no parece ser una factura nueva a pagar.",
        subject: detail.subject,
        serviceName,
      });
    }

    const amountCents =
      typeof extraction.amountArs === "number" && extraction.amountArs > 0
        ? Math.round(extraction.amountArs * 100)
        : 0;

    // 4. Persist immediately to Neon DB so the cumulative total updates live!
    const inserted = await db
      .insert(bills)
      .values({
        cycleId,
        serviceId: serviceId ?? null,
        serviceName,
        gmailMessageId,
        gmailSubject: detail.subject,
        gmailFrom: detail.from,
        gmailReceivedAt: detail.receivedAtIso
          ? new Date(detail.receivedAtIso)
          : null,
        amountCents,
        dueDate: extraction.dueDate,
        secondDueDate: extraction.secondDueDate,
        source,
        confidence: amountCents > 0 ? extraction.confidence : "low",
        status: "pending",
        notes: extraction.notes,
      })
      .onConflictDoNothing({ target: bills.gmailMessageId })
      .returning();

    const savedBill =
      inserted[0] ??
      (
        await db
          .select()
          .from(bills)
          .where(eq(bills.gmailMessageId, gmailMessageId))
          .limit(1)
      )[0];

    return NextResponse.json({
      bill: savedBill,
      alreadyExisted: false,
      skipped: false,
    });
  } catch (err) {
    if (err instanceof GmailAuthError) {
      return NextResponse.json(
        { error: err.message, code: "GMAIL_AUTH_REQUIRED" },
        { status: 401 }
      );
    }

    const message =
      err instanceof Error
        ? err.message
        : "Error al analizar la factura con Gemini";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
