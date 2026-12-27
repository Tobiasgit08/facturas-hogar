import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { bills } from "@/lib/db/schema";

const createBillSchema = z.object({
  cycleId: z.number().int().positive(),
  serviceId: z.number().int().positive().nullable().optional(),
  serviceName: z.string().trim().min(1, "El servicio es obligatorio").max(80),
  amountArs: z.coerce.number().min(0, "El monto debe ser mayor o igual a 0"),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .or(z.literal("")),
  notes: z.string().trim().max(250).nullable().optional(),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createBillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const db = getDb();
  const [created] = await db
    .insert(bills)
    .values({
      cycleId: parsed.data.cycleId,
      serviceId: parsed.data.serviceId ?? null,
      serviceName: parsed.data.serviceName,
      amountCents: Math.round(parsed.data.amountArs * 100),
      dueDate: parsed.data.dueDate || null,
      source: "manual",
      confidence: "high",
      status: "pending",
      notes: parsed.data.notes || null,
    })
    .returning();

  return NextResponse.json({ bill: created }, { status: 201 });
}
