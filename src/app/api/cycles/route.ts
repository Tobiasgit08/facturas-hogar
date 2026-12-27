import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { billingCycles, bills } from "@/lib/db/schema";
import { ensureSeededServices, getOrCreateCycle } from "@/lib/cycles";

const patchCycleSchema = z.object({
  cycleId: z.number().int().positive(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const yearMonth = req.nextUrl.searchParams.get("yearMonth");
  const [{ cycle, settings }, serviceList] = await Promise.all([
    getOrCreateCycle(yearMonth),
    ensureSeededServices(),
  ]);

  const db = getDb();
  const cycleBills = await db
    .select()
    .from(bills)
    .where(eq(bills.cycleId, cycle.id))
    .orderBy(asc(bills.dueDate), asc(bills.serviceName));

  return NextResponse.json({
    cycle,
    settings,
    services: serviceList,
    bills: cycleBills,
  });
}

export async function PATCH(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchCycleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Fechas inválidas", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (parsed.data.startDate > parsed.data.endDate) {
    return NextResponse.json(
      { error: "La fecha de inicio no puede ser mayor a la fecha de fin." },
      { status: 400 }
    );
  }

  const db = getDb();
  const [updated] = await db
    .update(billingCycles)
    .set({
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
    })
    .where(eq(billingCycles.id, parsed.data.cycleId))
    .returning();

  if (!updated) {
    return NextResponse.json(
      { error: "Ciclo no encontrado" },
      { status: 404 }
    );
  }

  return NextResponse.json({ cycle: updated });
}
