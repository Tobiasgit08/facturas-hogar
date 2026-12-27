import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { services } from "@/lib/db/schema";
import { ensureSeededServices } from "@/lib/cycles";

const createServiceSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(80),
  senderQuery: z.string().trim().max(250).optional().nullable(),
  keywords: z.string().trim().max(250).optional().nullable(),
  expectedDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  active: z.boolean().optional().default(true),
});

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const list = await ensureSeededServices();
  return NextResponse.json({ services: list });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createServiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos inválidos", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const db = getDb();
  const [created] = await db
    .insert(services)
    .values({
      name: parsed.data.name,
      senderQuery: parsed.data.senderQuery || null,
      keywords: parsed.data.keywords || null,
      expectedDay: parsed.data.expectedDay ?? null,
      active: parsed.data.active,
    })
    .returning();

  return NextResponse.json({ service: created }, { status: 201 });
}
