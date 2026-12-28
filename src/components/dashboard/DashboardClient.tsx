"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  RefreshCw,
  Mail,
  FileText,
  ExternalLink,
  AlertCircle,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Settings,
  Plus,
  Pencil,
  Sparkles,
} from "lucide-react";
import type { AppSettings, Bill, BillingCycle, Service } from "@/lib/db/schema";
import type { ScannedCandidate } from "@/app/api/sync/scan/route";
import { formatArs, formatDateAr } from "@/lib/formatters";
import { BillFormModal } from "@/components/dashboard/BillFormModal";
import { SharePdfButton } from "@/components/dashboard/SharePdfButton";
import { reconnectGoogleAction } from "@/app/actions/auth";

interface DashboardClientProps {
  initialCycle: BillingCycle;
  initialSettings: AppSettings;
  initialServices: Service[];
  initialBills: Bill[];
  needsReconnect: boolean;
}

interface SyncProgress {
  phase: "scanning" | "extracting";
  current: number;
  total: number;
  label: string;
}

const RESUME_SYNC_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutos al volver a la app
const BACKGROUND_POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutos si queda abierta

function shiftYearMonthClient(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function sortBills(list: Bill[]): Bill[] {
  return [...list].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return a.serviceName.localeCompare(b.serviceName);
  });
}

export function DashboardClient({
  initialCycle,
  initialSettings,
  initialServices,
  initialBills,
  needsReconnect: initialNeedsReconnect,
}: DashboardClientProps) {
  const [cycle, setCycle] = useState<BillingCycle>(initialCycle);
  const [services, setServices] = useState<Service[]>(initialServices);
  const [bills, setBills] = useState<Bill[]>(() => sortBills(initialBills));

  const [editingDates, setEditingDates] = useState(false);
  const [startDateInput, setStartDateInput] = useState(initialCycle.startDate);
  const [endDateInput, setEndDateInput] = useState(initialCycle.endDate);
  const [savingDates, setSavingDates] = useState(false);

  const [loadingCycle, setLoadingCycle] = useState(false);
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(initialNeedsReconnect);

  // Modal state for add / edit manual or detected bill
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<Bill | null>(null);
  const [prefillService, setPrefillService] = useState<{
    id: number | null;
    name: string;
  } | null>(null);

  const syncInFlightRef = useRef(false);
  const pendingSyncRef = useRef<{
    cycle: BillingCycle;
    options?: { silent?: boolean };
  } | null>(null);
  const lastSyncTimestampRef = useRef<number>(0);
  const activeCycleRef = useRef<BillingCycle>(initialCycle);
  const autoSyncEnabled = initialSettings.autoSyncOnOpen;

  useEffect(() => {
    activeCycleRef.current = cycle;
  }, [cycle]);

  const activeServices = services.filter((s) => s.active);
  const totalCents = bills.reduce((acc, b) => acc + b.amountCents, 0);

  const matchedServiceIds = new Set(
    bills.map((b) => b.serviceId).filter((id): id is number => id !== null)
  );
  const matchedServiceNames = new Set(
    bills.map((b) => b.serviceName.trim().toLowerCase())
  );

  const missingServices = activeServices.filter(
    (s) =>
      !matchedServiceIds.has(s.id) &&
      !matchedServiceNames.has(s.name.trim().toLowerCase())
  );

  const receivedCount = activeServices.length - missingServices.length;

  const runIncrementalSync = useCallback(
    async (targetCycle: BillingCycle, options?: { silent?: boolean }) => {
      if (syncInFlightRef.current) {
        // Queue the latest cycle sync (e.g. if user switched month mid-sync)
        pendingSyncRef.current = { cycle: targetCycle, options };
        return;
      }
      syncInFlightRef.current = true;
      lastSyncTimestampRef.current = Date.now();

      setSyncProgress({
        phase: "scanning",
        current: 0,
        total: 0,
        label: "Revisando Gmail automáticamente...",
      });
      if (!options?.silent) {
        setSyncNotice(null);
      }
      setErrorMsg(null);

      try {
        const scanRes = await fetch("/api/sync/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ yearMonth: targetCycle.yearMonth }),
        });
        const scanData = await scanRes.json();

        if (scanRes.status === 401 && scanData.code === "GMAIL_AUTH_REQUIRED") {
          setNeedsReconnect(true);
          throw new Error(scanData.error);
        }

        if (!scanRes.ok) {
          throw new Error(scanData.error || "No se pudo escanear Gmail");
        }

        const updatedCycle: BillingCycle = scanData.cycle;
        // Guard in case user switched month mid-sync
        if (activeCycleRef.current.yearMonth !== targetCycle.yearMonth) {
          return;
        }
        setCycle(updatedCycle);

        const matches: ScannedCandidate[] = scanData.matches ?? [];
        const newCandidates = matches.filter((m) => !m.alreadySaved);

        if (newCandidates.length === 0) {
          if (!options?.silent) {
            setSyncNotice("Todo al día: no hay facturas nuevas en Gmail.");
          }
          return;
        }

        let addedCount = 0;
        const extractErrors: string[] = [];

        for (let i = 0; i < newCandidates.length; i++) {
          if (activeCycleRef.current.yearMonth !== targetCycle.yearMonth) {
            return;
          }

          const item = newCandidates[i];
          setSyncProgress({
            phase: "extracting",
            current: i + 1,
            total: newCandidates.length,
            label: `Sumando ${item.serviceName} (${i + 1}/${newCandidates.length})...`,
          });

          const extRes = await fetch("/api/sync/extract", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              cycleId: updatedCycle.id,
              gmailMessageId: item.gmailMessageId,
              serviceId: item.serviceId,
              serviceName: item.serviceName,
            }),
          });

          const extData = await extRes.json();

          if (extRes.status === 401 && extData.code === "GMAIL_AUTH_REQUIRED") {
            setNeedsReconnect(true);
            throw new Error(extData.error);
          }

          if (!extRes.ok) {
            extractErrors.push(
              `${item.serviceName}: ${extData.error || "error al leer"}`
            );
            continue;
          }

          if (extData.skipped) {
            continue;
          }

          if (extData.bill) {
            addedCount += 1;
            const savedBill: Bill = extData.bill;
            setBills((prev) => {
              const exists = prev.some((b) => b.id === savedBill.id);
              const next = exists
                ? prev.map((b) => (b.id === savedBill.id ? savedBill : b))
                : [...prev, savedBill];
              return sortBills(next);
            });
          }
        }

        if (extractErrors.length > 0) {
          setErrorMsg(
            `Algunas facturas no se pudieron leer: ${extractErrors.join(" | ")}`
          );
        }

        if (addedCount > 0) {
          setSyncNotice(
            `Se ${addedCount === 1 ? "sumó 1 factura nueva" : `sumaron ${addedCount} facturas nuevas`} automáticamente.`
          );
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Error al sincronizar");
      } finally {
        syncInFlightRef.current = false;
        setSyncProgress(null);

        const pending = pendingSyncRef.current;
        pendingSyncRef.current = null;
        if (
          pending &&
          pending.cycle.yearMonth === activeCycleRef.current.yearMonth
        ) {
          void runIncrementalSync(pending.cycle, pending.options);
        }
      }
    },
    []
  );

  // 1) Auto-sync al abrir la app
  useEffect(() => {
    if (autoSyncEnabled && !initialNeedsReconnect) {
      void runIncrementalSync(initialCycle, { silent: true });
    }
  }, [
    autoSyncEnabled,
    initialCycle,
    initialNeedsReconnect,
    runIncrementalSync,
  ]);

  // 2) Auto-sync al volver a abrir/enfocar la PWA en Android + revisión periódica en segundo plano
  useEffect(() => {
    if (!autoSyncEnabled || needsReconnect) return;

    function maybeSyncOnReturn() {
      if (document.visibilityState !== "visible") return;
      const elapsed = Date.now() - lastSyncTimestampRef.current;
      if (elapsed >= RESUME_SYNC_COOLDOWN_MS) {
        void runIncrementalSync(activeCycleRef.current, { silent: true });
      }
    }

    document.addEventListener("visibilitychange", maybeSyncOnReturn);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void runIncrementalSync(activeCycleRef.current, { silent: true });
      }
    }, BACKGROUND_POLL_INTERVAL_MS);

    return () => {
      document.removeEventListener("visibilitychange", maybeSyncOnReturn);
      window.clearInterval(intervalId);
    };
  }, [autoSyncEnabled, needsReconnect, runIncrementalSync]);

  async function loadCycle(targetYearMonth: string) {
    setLoadingCycle(true);
    setErrorMsg(null);
    setSyncNotice(null);
    setEditingDates(false);

    try {
      const res = await fetch(
        `/api/cycles?yearMonth=${encodeURIComponent(targetYearMonth)}`
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo cargar el ciclo");
      }
      const nextCycle: BillingCycle = data.cycle;
      activeCycleRef.current = nextCycle;
      setCycle(nextCycle);
      setServices(data.services);
      setBills(sortBills(data.bills));
      setStartDateInput(nextCycle.startDate);
      setEndDateInput(nextCycle.endDate);

      // 3) Auto-sync automáticamente al cambiar de mes
      if (autoSyncEnabled && !needsReconnect) {
        void runIncrementalSync(nextCycle, { silent: true });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error cargando mes");
    } finally {
      setLoadingCycle(false);
    }
  }

  async function handleSaveDates(e: React.FormEvent) {
    e.preventDefault();
    setSavingDates(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/cycles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleId: cycle.id,
          startDate: startDateInput,
          endDate: endDateInput,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudieron guardar las fechas");
      }
      const updatedCycle: BillingCycle = data.cycle;
      activeCycleRef.current = updatedCycle;
      setCycle(updatedCycle);
      setEditingDates(false);

      // 4) Auto-sync automáticamente al ajustar las fechas del ciclo
      if (autoSyncEnabled && !needsReconnect) {
        void runIncrementalSync(updatedCycle, { silent: false });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSavingDates(false);
    }
  }

  function openNewManualModal(service?: Service) {
    setEditingBill(null);
    setPrefillService(service ? { id: service.id, name: service.name } : null);
    setModalOpen(true);
  }

  function openEditModal(bill: Bill) {
    setPrefillService(null);
    setEditingBill(bill);
    setModalOpen(true);
  }

  function handleBillSaved(saved: Bill, isNew: boolean) {
    setBills((prev) => {
      const next = isNew
        ? [...prev, saved]
        : prev.map((b) => (b.id === saved.id ? saved : b));
      return sortBills(next);
    });
  }

  function handleBillDeleted(billId: number) {
    setBills((prev) => prev.filter((b) => b.id !== billId));
  }

  const isSyncing = syncProgress !== null;

  return (
    <div className="space-y-4 pb-6">
      {needsReconnect && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">
            Necesitás renovar la conexión con Gmail
          </p>
          <p className="mt-1 text-xs text-amber-800">
            Tocá el botón para reconectar tu cuenta de Google en un solo paso
            (sin tener que cerrar sesión).
          </p>
          <form action={reconnectGoogleAction} className="mt-3">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow-xs active:scale-95 hover:bg-amber-700 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reconectar con Google ahora
            </button>
          </form>
        </div>
      )}

      {/* Cabecera de ciclo mensual + total acumulado en vivo */}
      <section className="rounded-2xl bg-teal-700 p-4 text-white shadow-sm">
        <div className="flex items-center justify-between">
          <button
            type="button"
            disabled={loadingCycle}
            onClick={() =>
              loadCycle(shiftYearMonthClient(cycle.yearMonth, -1))
            }
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 active:scale-95 disabled:opacity-50 cursor-pointer"
            aria-label="Mes anterior"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <div className="text-center">
            <p className="text-[11px] font-medium uppercase tracking-wider text-teal-100">
              Ciclo mensual
            </p>
            <h2 className="text-lg font-bold">{cycle.label}</h2>
          </div>

          <button
            type="button"
            disabled={loadingCycle}
            onClick={() => loadCycle(shiftYearMonthClient(cycle.yearMonth, 1))}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 active:scale-95 disabled:opacity-50 cursor-pointer"
            aria-label="Mes siguiente"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-xl bg-white/10 px-3.5 py-3">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-teal-100">Total acumulado</span>
            <span className="text-xs font-medium text-teal-100">
              {receivedCount} de {activeServices.length} servicios
              {bills.length > receivedCount
                ? ` (+${bills.length - receivedCount} extra)`
                : ""}
            </span>
          </div>
          <p className="mt-0.5 text-3xl font-bold tracking-tight">
            {formatArs(totalCents)}
          </p>
          <div className="mt-2 flex items-center justify-between text-[11px] text-teal-100/90">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  isSyncing ? "animate-pulse bg-amber-300" : "bg-emerald-300"
                }`}
              />
              {isSyncing
                ? syncProgress.label
                : cycle.lastSyncedAt
                  ? `Sync automático • ${new Date(
                      cycle.lastSyncedAt
                    ).toLocaleTimeString("es-AR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}`
                  : "Sincronización automática activa"}
            </span>
            <button
              type="button"
              onClick={() => void runIncrementalSync(cycle, { silent: false })}
              disabled={isSyncing || loadingCycle}
              title="Revisar Gmail ahora"
              className="rounded-lg p-1 text-teal-100 hover:bg-white/15 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          {cycle.summarySentAt && (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-500/25 px-2.5 py-1 text-[11px] font-medium text-emerald-50">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-200" />
              <span className="truncate">
                PDF enviado
                {cycle.summarySentTo ? ` a ${cycle.summarySentTo}` : ""} el{" "}
                {new Date(cycle.summarySentAt).toLocaleDateString("es-AR", {
                  day: "2-digit",
                  month: "2-digit",
                })}
              </span>
            </div>
          )}
        </div>

        {/* Ventana de fechas */}
        <div className="mt-3 flex items-center justify-between text-xs text-teal-50">
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-teal-200" />
            <span>
              {formatDateAr(cycle.startDate)} al {formatDateAr(cycle.endDate)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setEditingDates((v) => !v)}
            className="underline decoration-teal-200 underline-offset-2 cursor-pointer"
          >
            {editingDates ? "Cerrar" : "Ajustar fechas"}
          </button>
        </div>

        {editingDates && (
          <form
            onSubmit={handleSaveDates}
            className="mt-3 space-y-2 rounded-xl bg-white p-3 text-slate-900"
          >
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] font-medium text-slate-600">
                  Desde
                </span>
                <input
                  type="date"
                  value={startDateInput}
                  onChange={(e) => setStartDateInput(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-slate-600">
                  Hasta
                </span>
                <input
                  type="date"
                  value={endDateInput}
                  onChange={(e) => setEndDateInput(e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={savingDates}
              className="w-full rounded-lg bg-teal-700 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              {savingDates ? "Guardando..." : "Aplicar ventana y actualizar"}
            </button>
          </form>
        )}
      </section>

      {/* Progreso visual cuando están entrando facturas nuevas */}
      {syncProgress && syncProgress.total > 0 && (
        <div className="rounded-2xl border border-teal-200 bg-teal-50 p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-900">
            <Sparkles className="h-4 w-4 animate-pulse text-teal-700" />
            <span>{syncProgress.label}</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-teal-200">
            <div
              className="h-full rounded-full bg-teal-700 transition-all duration-300"
              style={{
                width: `${Math.round(
                  (syncProgress.current / syncProgress.total) * 100
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Acción principal: Compartir PDF por WhatsApp + Descargar */}
      <SharePdfButton
        cycle={cycle}
        bills={bills}
        missingServices={missingServices}
        disabled={loadingCycle}
      />

      {/* Acciones secundarias: Agregar manual y Configuración */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => openNewManualModal()}
          disabled={loadingCycle}
          className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-800 shadow-xs active:scale-95 hover:bg-slate-50 cursor-pointer"
        >
          <Plus className="h-4 w-4 text-teal-700" />
          Agregar manual
        </button>

        <Link
          href="/settings"
          className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-800 shadow-xs active:scale-95 hover:bg-slate-50"
        >
          <Settings className="h-4 w-4 text-slate-500" />
          Servicios y ciclo
        </Link>
      </div>

      {syncNotice && !isSyncing && (
        <div className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <p>{syncNotice}</p>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <p>{errorMsg}</p>
        </div>
      )}

      {/* Facturas recibidas y guardadas en Neon */}
      <section className="space-y-2.5">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          Facturas cargadas ({bills.length})
        </h3>

        {bills.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center">
            <p className="text-sm font-medium text-slate-700">
              {isSyncing
                ? `Buscando facturas de ${cycle.label}...`
                : `Todavía no llegaron facturas para ${cycle.label}`}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              A medida que entren a tu Gmail, se van a sumar automáticamente acá
              cada vez que abras la app.
            </p>
          </div>
        ) : (
          bills.map((bill) => {
            const needsReview =
              bill.confidence !== "high" || bill.amountCents === 0;
            const gmailUrl = bill.gmailMessageId
              ? `https://mail.google.com/mail/u/0/#all/${bill.gmailMessageId}`
              : null;

            return (
              <article
                key={bill.id}
                className={`rounded-2xl border bg-white p-4 shadow-xs ${
                  needsReview ? "border-amber-300" : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="text-sm font-bold text-slate-900">
                        {bill.serviceName}
                      </h4>
                      {bill.source === "gmail_pdf" && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                          <FileText className="h-2.5 w-2.5" />
                          PDF
                        </span>
                      )}
                      {bill.source === "gmail_body" && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                          <Mail className="h-2.5 w-2.5" />
                          Mail
                        </span>
                      )}
                      {bill.source === "manual" && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          Manual
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Vence:{" "}
                      <strong className="font-semibold text-slate-700">
                        {formatDateAr(bill.dueDate)}
                      </strong>
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-lg font-bold tracking-tight text-slate-900">
                      {formatArs(bill.amountCents)}
                    </p>
                    <button
                      type="button"
                      onClick={() => openEditModal(bill)}
                      className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                      Editar
                    </button>
                  </div>
                </div>

                {needsReview && (
                  <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      {bill.amountCents === 0
                        ? "No se detectó el monto automáticamente. Tocá Editar para cargarlo."
                        : "Revisá el monto o vencimiento por las dudas."}
                    </span>
                  </div>
                )}

                {(bill.notes || gmailUrl) && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    <span className="truncate">
                      {bill.notes || bill.gmailSubject || ""}
                    </span>
                    {gmailUrl && (
                      <a
                        href={gmailUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-medium text-teal-700 hover:underline"
                      >
                        Ver mail
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>

      {/* Servicios que todavía no llegaron este mes */}
      {missingServices.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              Faltan llegar ({missingServices.length})
            </h3>
            <Link
              href="/settings"
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Ajustar filtros
            </Link>
          </div>

          <div className="space-y-2">
            {missingServices.map((service) => (
              <div
                key={service.id}
                className="flex items-center justify-between rounded-2xl border border-dashed border-slate-300 bg-white/80 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-700">
                    {service.name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {service.expectedDay
                      ? `Suele llegar alrededor del día ${service.expectedDay}`
                      : "Aún sin factura en este ciclo"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openNewManualModal(service)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs active:scale-95 hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-teal-700" />
                  Cargar
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {modalOpen && (
        <BillFormModal
          cycleId={cycle.id}
          editingBill={editingBill}
          prefillService={prefillService}
          onClose={() => setModalOpen(false)}
          onSaved={handleBillSaved}
          onDeleted={handleBillDeleted}
        />
      )}
    </div>
  );
}
