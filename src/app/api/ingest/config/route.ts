import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { verifyIngestSecret } from "@/lib/ingest-auth";
import { getDb } from "@/lib/db";
import { billingCycles, bills } from "@/lib/db/schema";
import { ensureSeededServices, getOrCreateCycle } from "@/lib/cycles";
import { buildServiceGmailQuery } from "@/lib/gmail";

export async function GET(req: NextRequest) {
  if (!verifyIngestSecret(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const yearMonth = req.nextUrl.searchParams.get("yearMonth");
  const [{ cycle, settings }, allServices] = await Promise.all([
    getOrCreateCycle(yearMonth),
    ensureSeededServices(),
  ]);

  const activeServices = allServices.filter((s) => s.active);
  const db = getDb();

  const existingBills = await db
    .select({ gmailMessageId: bills.gmailMessageId })
    .from(bills);

  const savedMessageIds = existingBills
    .map((b) => b.gmailMessageId)
    .filter((id): id is string => Boolean(id));

  await db
    .update(billingCycles)
    .set({ lastSyncedAt: new Date() })
    .where(eq(billingCycles.id, cycle.id));

  return NextResponse.json({
    cycle: {
      id: cycle.id,
      yearMonth: cycle.yearMonth,
      label: cycle.label,
      startDate: cycle.startDate,
      endDate: cycle.endDate,
      summarySentAt: cycle.summarySentAt,
    },
    services: activeServices.map((s) => ({
      id: s.id,
      name: s.name,
      gmailQuery: buildServiceGmailQuery(s, cycle.startDate, cycle.endDate),
    })),
    savedMessageIds,
    autoEmailEnabled: settings.autoEmailEnabled,
  });
}
