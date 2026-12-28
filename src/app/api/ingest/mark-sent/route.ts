import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { verifyIngestSecret } from "@/lib/ingest-auth";
import { getDb } from "@/lib/db";
import { billingCycles } from "@/lib/db/schema";

const markSentSchema = z.object({
  cycleId: z.number().int().positive(),
  sentTo: z.string().email().max(200),
});

export async function POST(req: NextRequest) {
  if (!verifyIngestSecret(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = markSentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  const db = getDb();
  const [updated] = await db
    .update(billingCycles)
    .set({
      summarySentAt: new Date(),
      summarySentTo: parsed.data.sentTo,
    })
    .where(eq(billingCycles.id, parsed.data.cycleId))
    .returning();

  if (!updated) {
    return NextResponse.json(
      { error: "Ciclo no encontrado" },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, cycle: updated });
}
