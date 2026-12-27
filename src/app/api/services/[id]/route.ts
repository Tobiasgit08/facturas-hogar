import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { services } from "@/lib/db/schema";

const updateServiceSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  senderQuery: z.string().trim().max(250).optional().nullable(),
  keywords: z.string().trim().max(250).optional().nullable(),
  expectedDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  active: z.boolean().optional(),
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
  const parsed = updateServiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const db = getDb();
  const [updated] = await db
    .update(services)
    .set({
      ...parsed.data,
      senderQuery:
        parsed.data.senderQuery === undefined
          ? undefined
          : parsed.data.senderQuery || null,
      keywords:
        parsed.data.keywords === undefined
          ? undefined
          : parsed.data.keywords || null,
      updatedAt: new Date(),
    })
    .where(eq(services.id, id))
    .returning();

  if (!updated) {
    return NextResponse.json(
      { error: "Servicio no encontrado" },
      { status: 404 }
    );
  }

  return NextResponse.json({ service: updated });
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
    .delete(services)
    .where(eq(services.id, id))
    .returning({ id: services.id });

  if (deleted.length === 0) {
    return NextResponse.json(
      { error: "Servicio no encontrado" },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true, id });
}
