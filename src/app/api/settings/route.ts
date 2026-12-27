import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { ensureAppSettings } from "@/lib/cycles";

const updateSettingsSchema = z.object({
  cycleStartDay: z.coerce.number().int().min(1).max(31),
  cycleEndDay: z.coerce.number().int().min(1).max(31),
  autoSyncOnOpen: z.boolean().optional(),
});

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const settings = await ensureAppSettings();
  return NextResponse.json({ settings });
}

export async function PATCH(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Configuración inválida", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  await ensureAppSettings();
  const db = getDb();
  const [updated] = await db
    .update(appSettings)
    .set({
      cycleStartDay: parsed.data.cycleStartDay,
      cycleEndDay: parsed.data.cycleEndDay,
      autoSyncOnOpen: parsed.data.autoSyncOnOpen,
      updatedAt: new Date(),
    })
    .where(eq(appSettings.id, 1))
    .returning();

  return NextResponse.json({ settings: updated });
}
