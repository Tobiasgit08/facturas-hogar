import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { bills } from "@/lib/db/schema";

const updateBillSchema = z.object({
  serviceName: z.string().trim().min(1).max(80).optional(),
  amountArs: z.coerce.number().min(0).optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .or(z.literal("")),
  notes: z.string().trim().max(250).nullable().optional(),
  status: z.enum(["pending", "paid"]).optional(),
});

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = updateBillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const db = getDb();
  const updateData: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (parsed.data.serviceName !== undefined) {
    updateData.serviceName = parsed.data.serviceName;
  }
  if (parsed.data.amountArs !== undefined) {
    updateData.amountCents = Math.round(parsed.data.amountArs * 100);
    updateData.confidence = "high";
  }
  if (parsed.data.dueDate !== undefined) {
    updateData.dueDate = parsed.data.dueDate || null;
  }
  if (parsed.data.notes !== undefined) {
    updateData.notes = parsed.data.notes || null;
  }
  if (parsed.data.status !== undefined) {
    updateData.status = parsed.data.status;
  }

  const [updated] = await db
    .update(bills)
    .set(updateData)
    .where(eq(bills.id, id))
    .returning();

  if (!updated) {
    return NextResponse.json(
      { error: "Factura no encontrada" },
      { status: 404 }
    );
  }

  return NextResponse.json({ bill: updated });
}

export async function DELETE(_req: NextRequest, context: RouteContext) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { id: rawId } = await context.params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const db = getDb();
  const deleted = await db
    .delete(bills)
    .where(eq(bills.id, id))
    .returning({ id: bills.id });

  if (deleted.length === 0) {
    return NextResponse.json(
      { error: "Factura no encontrada" },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, id });
}
