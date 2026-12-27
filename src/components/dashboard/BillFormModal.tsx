"use client";

import { useState } from "react";
import { X, Save, Trash2 } from "lucide-react";
import type { Bill } from "@/lib/db/schema";

interface BillFormModalProps {
  cycleId: number;
  editingBill: Bill | null;
  prefillService?: { id: number | null; name: string } | null;
  onClose: () => void;
  onSaved: (bill: Bill, isNew: boolean) => void;
  onDeleted?: (billId: number) => void;
}

export function BillFormModal({
  cycleId,
  editingBill,
  prefillService,
  onClose,
  onSaved,
  onDeleted,
}: BillFormModalProps) {
  const [serviceName, setServiceName] = useState(
    editingBill?.serviceName ?? prefillService?.name ?? ""
  );
  const [amountInput, setAmountInput] = useState(
    editingBill ? (editingBill.amountCents / 100).toFixed(2) : ""
  );
  const [dueDate, setDueDate] = useState(editingBill?.dueDate ?? "");
  const [notes, setNotes] = useState(editingBill?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function parseArgentineNumber(raw: string): number {
    const cleaned = raw.trim().replace(/\$/g, "").replace(/\s+/g, "");
    if (!cleaned) return NaN;
    // If both '.' and ',' exist, assume '.' is thousands and ',' is decimal
    if (cleaned.includes(",") && cleaned.includes(".")) {
      return Number(cleaned.replace(/\./g, "").replace(",", "."));
    }
    // If only ',' exists, assume ',' is decimal
    if (cleaned.includes(",")) {
      return Number(cleaned.replace(",", "."));
    }
    return Number(cleaned);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amountArs = parseArgentineNumber(amountInput);
    if (!serviceName.trim()) {
      setError("Ingresá el nombre del servicio.");
      return;
    }
    if (!Number.isFinite(amountArs) || amountArs < 0) {
      setError("Ingresá un monto válido en pesos (ej. 45230,50).");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const url = editingBill ? `/api/bills/${editingBill.id}` : "/api/bills";
      const method = editingBill ? "PATCH" : "POST";
      const payload = editingBill
        ? {
            serviceName: serviceName.trim(),
            amountArs,
            dueDate: dueDate || null,
            notes: notes.trim() || null,
          }
        : {
            cycleId,
            serviceId: prefillService?.id ?? null,
            serviceName: serviceName.trim(),
            amountArs,
            dueDate: dueDate || null,
            notes: notes.trim() || null,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo guardar la factura.");
      }

      onSaved(data.bill, !editingBill);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!editingBill || !onDeleted) return;
    if (!confirm(`¿Eliminar la factura de ${editingBill.serviceName}?`)) return;
    setDeleting(true);
    setError(null);

    try {
      const res = await fetch(`/api/bills/${editingBill.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "No se pudo eliminar.");
      }
      onDeleted(editingBill.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al eliminar");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            {editingBill ? "Editar factura" : "Agregar gasto manual"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Servicio</span>
            <input
              type="text"
              required
              placeholder="Ej. EDESA, Expensas, Agua..."
              value={serviceName}
              onChange={(e) => setServiceName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Monto (ARS $)
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                placeholder="Ej. 45230,50"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Vencimiento
              </span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">
              Nota (opcional)
            </span>
            <input
              type="text"
              placeholder="Ej. Período 12/2026 o detalle"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </label>

          <div className="flex items-center justify-between gap-2 pt-2">
            {editingBill && onDeleted ? (
              <button
                type="button"
                disabled={deleting || saving}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 active:scale-95 disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                {deleting ? "Eliminando..." : "Eliminar"}
              </button>
            ) : (
              <div />
            )}

            <button
              type="submit"
              disabled={saving || deleting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-xs active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              {saving ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
