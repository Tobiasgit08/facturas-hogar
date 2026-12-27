import { eq, asc } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  appSettings,
  billingCycles,
  services,
  type AppSettings,
  type BillingCycle,
  type Service,
} from "@/lib/db/schema";

const MONTHS_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const DEFAULT_SERVICES = [
  {
    name: "EDESA",
    senderQuery: "edesa",
    keywords: "factura, vencimiento, aviso, boleta",
    expectedDay: 5,
    active: true,
  },
  {
    name: "Naturgy",
    senderQuery: "naturgy",
    keywords: "factura, vencimiento, gas",
    expectedDay: 8,
    active: true,
  },
  {
    name: "Telecom",
    senderQuery: "telecom, personal, flow",
    keywords: "factura, resumen, vencimiento",
    expectedDay: 10,
    active: true,
  },
  {
    name: "Salta Cable Color",
    senderQuery:
      "saltacable, saltacablecolor, cablesalta, cablecolor, salta cable, cable salta, cable color",
    keywords:
      "factura, vencimiento, cuota, boleta, resumen, comprobante, aviso, abono, importe, saldo",
    expectedDay: 12,
    active: true,
  },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function clampDay(year: number, month1Based: number, day: number): number {
  const maxDay = new Date(year, month1Based, 0).getDate();
  return Math.max(1, Math.min(day, maxDay));
}

export function getArgentinaDateParts(now = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Salta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [y, m, d] = formatter.format(now).split("-").map(Number);
  return { year: y, month: m, day: d };
}

export function formatYearMonthLabel(yearMonth: string): string {
  const [yStr, mStr] = yearMonth.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m || m < 1 || m > 12) return yearMonth;
  return `${MONTHS_ES[m - 1]} ${y}`;
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}`;
}

export function getDefaultActiveYearMonth(cycleStartDay: number): string {
  const { year, month, day } = getArgentinaDateParts();
  const base = `${year}-${pad2(month)}`;
  if (day >= cycleStartDay) {
    return shiftYearMonth(base, 1);
  }
  return base;
}

export function computeCycleDateRange(
  yearMonth: string,
  cycleStartDay: number,
  cycleEndDay: number
): { startDate: string; endDate: string } {
  const [year, month] = yearMonth.split("-").map(Number);

  // Start date is in the previous month if cycleStartDay > cycleEndDay (typical 20 prev -> 15 curr)
  let startYear = year;
  let startMonth = month;
  if (cycleStartDay > cycleEndDay) {
    startMonth = month - 1;
    if (startMonth < 1) {
      startMonth = 12;
      startYear -= 1;
    }
  }

  const safeStartDay = clampDay(startYear, startMonth, cycleStartDay);
  const safeEndDay = clampDay(year, month, cycleEndDay);

  return {
    startDate: `${startYear}-${pad2(startMonth)}-${pad2(safeStartDay)}`,
    endDate: `${year}-${pad2(month)}-${pad2(safeEndDay)}`,
  };
}

export async function ensureAppSettings(): Promise<AppSettings> {
  const db = getDb();
  const existing = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const inserted = await db
    .insert(appSettings)
    .values({
      id: 1,
      cycleStartDay: 20,
      cycleEndDay: 15,
      autoSyncOnOpen: true,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) return inserted[0];

  const retry = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .limit(1);
  return retry[0];
}

export async function ensureSeededServices(): Promise<Service[]> {
  const db = getDb();
  const existing = await db
    .select()
    .from(services)
    .orderBy(asc(services.expectedDay), asc(services.name));

  if (existing.length > 0) {
    return existing;
  }

  await db.insert(services).values(DEFAULT_SERVICES);

  return db
    .select()
    .from(services)
    .orderBy(asc(services.expectedDay), asc(services.name));
}

export async function getOrCreateCycle(
  requestedYearMonth?: string | null
): Promise<{ cycle: BillingCycle; settings: AppSettings }> {
  const db = getDb();
  const settings = await ensureAppSettings();

  const yearMonth =
    requestedYearMonth && /^\d{4}-\d{2}$/.test(requestedYearMonth)
      ? requestedYearMonth
      : getDefaultActiveYearMonth(settings.cycleStartDay);

  const existing = await db
    .select()
    .from(billingCycles)
    .where(eq(billingCycles.yearMonth, yearMonth))
    .limit(1);

  if (existing.length > 0) {
    return { cycle: existing[0], settings };
  }

  const { startDate, endDate } = computeCycleDateRange(
    yearMonth,
    settings.cycleStartDay,
    settings.cycleEndDay
  );

  const inserted = await db
    .insert(billingCycles)
    .values({
      yearMonth,
      label: formatYearMonthLabel(yearMonth),
      startDate,
      endDate,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) {
    return { cycle: inserted[0], settings };
  }

  const retry = await db
    .select()
    .from(billingCycles)
    .where(eq(billingCycles.yearMonth, yearMonth))
    .limit(1);
  return { cycle: retry[0], settings };
}
