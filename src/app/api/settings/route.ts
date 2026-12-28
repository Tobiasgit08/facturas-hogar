import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { ensureAppSettings } from "@/lib/cycles";

const optionalEmailSchema = z
  .string()
  .trim()
  .email("Ingresá un email válido")
  .max(200)
  .nullable()
  .optional()
  .or(z.literal(""));

const updateSettingsSchema = z.object({
  cycleStartDay: z.coerce.number().int().min(1).max(31).optional(),
  cycleEndDay: z.coerce.number().int().min(1).max(31).optional(),
  autoSyncOnOpen: z.boolean().optional(),
  autoEmailEnabled: z.boolean().optional(),
  recipientEmail: optionalEmailSchema,
  ccEmail: optionalEmailSchema,
  autoEmailDay: z.coerce.number().int().min(1).max(31).optional(),
  sendWhenAllArrived: z.boolean().optional(),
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
  const updateData: Record<string, unknown> = {
    updatedAt: new Date(),
  };

  if (parsed.data.cycleStartDay !== undefined) {
    updateData.cycleStartDay = parsed.data.cycleStartDay;
  }
  if (parsed.data.cycleEndDay !== undefined) {
    updateData.cycleEndDay = parsed.data.cycleEndDay;
  }
  if (parsed.data.autoSyncOnOpen !== undefined) {
    updateData.autoSyncOnOpen = parsed.data.autoSyncOnOpen;
  }
  if (parsed.data.autoEmailEnabled !== undefined) {
    updateData.autoEmailEnabled = parsed.data.autoEmailEnabled;
  }
  if (parsed.data.recipientEmail !== undefined) {
    updateData.recipientEmail = parsed.data.recipientEmail || null;
  }
  if (parsed.data.ccEmail !== undefined) {
    updateData.ccEmail = parsed.data.ccEmail || null;
  }
  if (parsed.data.autoEmailDay !== undefined) {
    updateData.autoEmailDay = parsed.data.autoEmailDay;
  }
  if (parsed.data.sendWhenAllArrived !== undefined) {
    updateData.sendWhenAllArrived = parsed.data.sendWhenAllArrived;
  }

  const [updated] = await db
    .update(appSettings)
    .set(updateData)
    .where(eq(appSettings.id, 1))
    .returning();

  return NextResponse.json({ settings: updated });
}
