import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { verifyIngestSecret } from "@/lib/ingest-auth";
import { getDb } from "@/lib/db";
import { billingCycles, bills } from "@/lib/db/schema";
import { extractBillFromIngestPayload } from "@/lib/gemini";

const ingestBillSchema = z.object({
  cycleId: z.number().int().positive(),
  gmailMessageId: z.string().min(1),
  serviceId: z.number().int().positive().nullable().optional(),
  serviceName: z.string().min(1).max(80),
  subject: z.string().max(300).default("(Sin asunto)"),
  from: z.string().max(300).default("(Remitente desconocido)"),
  dateHeader: z.string().max(120).nullable().optional(),
  receivedAtIso: z.string().nullable().optional(),
  bodyText: z.string().max(25000).default(""),
  pdfBase64: z.string().max(16_000_000).nullable().optional(),
});

export async function POST(req: NextRequest) {
  if (!verifyIngestSecret(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = ingestBillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const db = getDb();

  try {
    // Idempotency: never duplicate an already-processed Gmail message
    const existing = await db
      .select()
      .from(bills)
      .where(eq(bills.gmailMessageId, data.gmailMessageId))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json({
        bill: existing[0],
        alreadyExisted: true,
        skipped: false,
      });
    }

    const { extraction, source } = await extractBillFromIngestPayload({
      serviceName: data.serviceName,
      subject: data.subject,
      from: data.from,
      dateHeader: data.dateHeader,
      receivedAtIso: data.receivedAtIso,
      bodyText: data.bodyText,
      pdfBase64: data.pdfBase64,
    });

    if (!extraction.isBill && !extraction.amountArs) {
      return NextResponse.json({
        skipped: true,
        reason:
          extraction.notes ||
          "El correo no parece ser una factura nueva a pagar.",
      });
    }

    const amountCents =
      typeof extraction.amountArs === "number" && extraction.amountArs > 0
        ? Math.round(extraction.amountArs * 100)
        : 0;

    const inserted = await db
      .insert(bills)
      .values({
        cycleId: data.cycleId,
        serviceId: data.serviceId ?? null,
        serviceName: data.serviceName,
        gmailMessageId: data.gmailMessageId,
        gmailSubject: data.subject,
        gmailFrom: data.from,
        gmailReceivedAt: data.receivedAtIso
          ? new Date(data.receivedAtIso)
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

    await db
      .update(billingCycles)
      .set({ lastSyncedAt: new Date() })
      .where(eq(billingCycles.id, data.cycleId));

    const savedBill =
      inserted[0] ??
      (
        await db
          .select()
          .from(bills)
          .where(eq(bills.gmailMessageId, data.gmailMessageId))
          .limit(1)
      )[0];

    return NextResponse.json({
      bill: savedBill,
      alreadyExisted: false,
      skipped: false,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Error al procesar factura";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
