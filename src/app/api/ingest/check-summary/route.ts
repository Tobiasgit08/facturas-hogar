import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { verifyIngestSecret } from "@/lib/ingest-auth";
import { getDb } from "@/lib/db";
import { billingCycles, bills } from "@/lib/db/schema";
import {
  ensureAppSettings,
  ensureSeededServices,
  getArgentinaDateParts,
  getOrCreateCycle,
} from "@/lib/cycles";
import { generateServerSummaryEmail } from "@/lib/pdf-generator";

const checkSummarySchema = z.object({
  cycleId: z.number().int().positive().optional(),
  yearMonth: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  force: z.boolean().optional().default(false),
});

function buildTargetSendDateIso(yearMonth: string, day: number): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  const safeDay = Math.max(1, Math.min(day, maxDay));
  return `${y}-${String(m).padStart(2, "0")}-${String(safeDay).padStart(2, "0")}`;
}

export async function POST(req: NextRequest) {
  if (!verifyIngestSecret(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = checkSummarySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Parámetros inválidos" }, { status: 400 });
  }

  const db = getDb();
  const [settings, allServices] = await Promise.all([
    ensureAppSettings(),
    ensureSeededServices(),
  ]);

  let cycle = null;
  if (parsed.data.cycleId) {
    const found = await db
      .select()
      .from(billingCycles)
      .where(eq(billingCycles.id, parsed.data.cycleId))
      .limit(1);
    cycle = found[0] ?? null;
  }
  if (!cycle) {
    const res = await getOrCreateCycle(parsed.data.yearMonth);
    cycle = res.cycle;
  }

  const recipient = settings.recipientEmail?.trim() || "";
  if (!recipient) {
    return NextResponse.json({
      shouldSend: false,
      reason: "No hay email destinatario configurado en Configuración.",
    });
  }

  if (!settings.autoEmailEnabled && !parsed.data.force) {
    return NextResponse.json({
      shouldSend: false,
      reason: "El envío automático por correo está desactivado.",
    });
  }

  if (cycle.summarySentAt && !parsed.data.force) {
    return NextResponse.json({
      shouldSend: false,
      reason: `El resumen de ${cycle.label} ya fue enviado anteriormente.`,
    });
  }

  const cycleBills = await db
    .select()
    .from(bills)
    .where(eq(bills.cycleId, cycle.id))
    .orderBy(asc(bills.dueDate), asc(bills.serviceName));

  if (cycleBills.length === 0) {
    return NextResponse.json({
      shouldSend: false,
      reason: `Todavía no hay facturas cargadas en ${cycle.label}.`,
    });
  }

  const activeServices = allServices.filter((s) => s.active);
  const matchedServiceIds = new Set(
    cycleBills.map((b) => b.serviceId).filter((id): id is number => id !== null)
  );
  const matchedServiceNames = new Set(
    cycleBills.map((b) => b.serviceName.trim().toLowerCase())
  );

  const missingServices = activeServices.filter(
    (s) =>
      !matchedServiceIds.has(s.id) &&
      !matchedServiceNames.has(s.name.trim().toLowerCase())
  );

  const today = getArgentinaDateParts();
  const todayIso = `${today.year}-${String(today.month).padStart(2, "0")}-${String(today.day).padStart(2, "0")}`;
  const targetSendDateIso = buildTargetSendDateIso(
    cycle.yearMonth,
    settings.autoEmailDay
  );

  const allArrived =
    settings.sendWhenAllArrived &&
    activeServices.length > 0 &&
    missingServices.length === 0;
  const reachedScheduledDay = todayIso >= targetSendDateIso;

  if (!parsed.data.force && !allArrived && !reachedScheduledDay) {
    return NextResponse.json({
      shouldSend: false,
      reason: `Aún faltan ${missingServices.length} servicios y el envío programado es el ${targetSendDateIso}.`,
      missingCount: missingServices.length,
      targetSendDateIso,
    });
  }

  const emailPayload = generateServerSummaryEmail({
    cycle,
    bills: cycleBills,
    missingServices,
  });

  return NextResponse.json({
    shouldSend: true,
    cycleId: cycle.id,
    cycleLabel: cycle.label,
    trigger: parsed.data.force
      ? "manual_test"
      : allArrived
        ? "all_arrived"
        : "scheduled_day",
    to: recipient,
    cc: settings.ccEmail?.trim() || null,
    ...emailPayload,
  });
}
