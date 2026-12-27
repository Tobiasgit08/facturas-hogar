import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth, getServerGmailAccessToken } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { billingCycles, bills } from "@/lib/db/schema";
import { ensureSeededServices, getOrCreateCycle } from "@/lib/cycles";
import {
  buildServiceGmailQueries,
  getGmailMessageDetail,
  GmailAuthError,
  searchGmailMessages,
} from "@/lib/gmail";

const scanRequestSchema = z.object({
  yearMonth: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
});

export interface ScannedCandidate {
  gmailMessageId: string;
  serviceId: number;
  serviceName: string;
  subject: string;
  from: string;
  receivedAtIso: string | null;
  snippet: string;
  bodyPreview: string;
  hasPdf: boolean;
  pdfNames: string[];
  alreadySaved: boolean;
  gmailUrl: string;
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { accessToken, error: tokenError } =
    await getServerGmailAccessToken(req);

  if (!accessToken || tokenError) {
    return NextResponse.json(
      {
        error:
          "Tu sesión de Gmail expiró. Tocá 'Reconectar con Google' para continuar.",
        code: "GMAIL_AUTH_REQUIRED",
      },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = scanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Parámetros inválidos" }, { status: 400 });
  }

  try {
    const [{ cycle }, allServices] = await Promise.all([
      getOrCreateCycle(parsed.data.yearMonth),
      ensureSeededServices(),
    ]);

    const activeServices = allServices.filter((s) => s.active);
    const db = getDb();

    const existingBills = await db
      .select({ gmailMessageId: bills.gmailMessageId })
      .from(bills);

    const savedMessageIds = new Set(
      existingBills
        .map((b) => b.gmailMessageId)
        .filter((id): id is string => Boolean(id))
    );

    const matches: ScannedCandidate[] = [];
    const seenMessageIds = new Set<string>();
    const missingServices: Array<{
      id: number;
      name: string;
      query: string;
    }> = [];

    for (const service of activeServices) {
      const { primary, fallback } = buildServiceGmailQueries(
        service,
        cycle.startDate,
        cycle.endDate
      );

      let usedQuery = primary;
      let foundRefs = await searchGmailMessages(accessToken, primary, 10);

      if (foundRefs.length === 0 && fallback) {
        usedQuery = fallback;
        foundRefs = await searchGmailMessages(accessToken, fallback, 8);
      }

      if (foundRefs.length === 0) {
        missingServices.push({ id: service.id, name: service.name, query: usedQuery });
        continue;
      }

      let matchedForService = 0;
      for (const ref of foundRefs) {
        if (seenMessageIds.has(ref.id)) continue;
        seenMessageIds.add(ref.id);

        const detail = await getGmailMessageDetail(accessToken, ref.id);
        matchedForService += 1;

        matches.push({
          gmailMessageId: detail.id,
          serviceId: service.id,
          serviceName: service.name,
          subject: detail.subject,
          from: detail.from,
          receivedAtIso: detail.receivedAtIso,
          snippet: detail.snippet,
          bodyPreview: detail.bodyText.slice(0, 260),
          hasPdf: detail.pdfAttachments.length > 0,
          pdfNames: detail.pdfAttachments.map((a) => a.filename),
          alreadySaved: savedMessageIds.has(detail.id),
          gmailUrl: detail.gmailUrl,
        });
      }

      if (matchedForService === 0) {
        missingServices.push({ id: service.id, name: service.name, query: usedQuery });
      }
    }

    const now = new Date();
    const [updatedCycle] = await db
      .update(billingCycles)
      .set({ lastSyncedAt: now })
      .where(eq(billingCycles.id, cycle.id))
      .returning();

    return NextResponse.json({
      cycle: updatedCycle ?? cycle,
      matches,
      missingServices,
      summary: {
        totalActiveServices: activeServices.length,
        matchedEmails: matches.length,
        newEmails: matches.filter((m) => !m.alreadySaved).length,
        missingCount: missingServices.length,
      },
    });
  } catch (err) {
    if (err instanceof GmailAuthError) {
      return NextResponse.json(
        { error: err.message, code: "GMAIL_AUTH_REQUIRED" },
        { status: 401 }
      );
    }

    const message =
      err instanceof Error ? err.message : "Error al escanear Gmail";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
