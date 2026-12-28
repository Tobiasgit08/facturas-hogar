"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  Save,
  SlidersHorizontal,
  Building2,
  Send,
} from "lucide-react";
import type { AppSettings, Service } from "@/lib/db/schema";

interface SettingsClientProps {
  initialSettings: AppSettings;
  initialServices: Service[];
}

interface ServiceFormState {
  name: string;
  senderQuery: string;
  keywords: string;
  expectedDay: string;
}

const EMPTY_FORM: ServiceFormState = {
  name: "",
  senderQuery: "",
  keywords: "factura, vencimiento",
  expectedDay: "",
};

export function SettingsClient({
  initialSettings,
  initialServices,
}: SettingsClientProps) {
  const [cycleStartDay, setCycleStartDay] = useState(
    String(initialSettings.cycleStartDay)
  );
  const [cycleEndDay, setCycleEndDay] = useState(
    String(initialSettings.cycleEndDay)
  );
  const [autoSyncOnOpen, setAutoSyncOnOpen] = useState(
    initialSettings.autoSyncOnOpen
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);

  const [autoEmailEnabled, setAutoEmailEnabled] = useState(
    initialSettings.autoEmailEnabled
  );
  const [recipientEmail, setRecipientEmail] = useState(
    initialSettings.recipientEmail ?? ""
  );
  const [ccEmail, setCcEmail] = useState(initialSettings.ccEmail ?? "");
  const [autoEmailDay, setAutoEmailDay] = useState(
    String(initialSettings.autoEmailDay)
  );
  const [sendWhenAllArrived, setSendWhenAllArrived] = useState(
    initialSettings.sendWhenAllArrived
  );
  const [savingEmailSettings, setSavingEmailSettings] = useState(false);
  const [emailSettingsMsg, setEmailSettingsMsg] = useState<string | null>(null);

  const [services, setServices] = useState<Service[]>(initialServices);
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState<ServiceFormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<ServiceFormState>(EMPTY_FORM);
  const [busyId, setBusyId] = useState<number | "new" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg(null);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cycleStartDay: Number(cycleStartDay),
          cycleEndDay: Number(cycleEndDay),
          autoSyncOnOpen,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo guardar la configuración");
      }
      setSettingsMsg("Configuración guardada.");
      setTimeout(() => setSettingsMsg(null), 2500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error al guardar configuración"
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveEmailSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingEmailSettings(true);
    setEmailSettingsMsg(null);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoEmailEnabled,
          recipientEmail: recipientEmail.trim() || null,
          ccEmail: ccEmail.trim() || null,
          autoEmailDay: Number(autoEmailDay),
          sendWhenAllArrived,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || "No se pudo guardar el envío automático"
        );
      }
      setEmailSettingsMsg("Envío automático guardado.");
      setTimeout(() => setEmailSettingsMsg(null), 2500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Error al guardar envío automático"
      );
    } finally {
      setSavingEmailSettings(false);
    }
  }

  async function handleAddService(e: React.FormEvent) {
    e.preventDefault();
    if (!addForm.name.trim()) return;
    setBusyId("new");
    setErrorMsg(null);

    try {
      const res = await fetch("/api/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: addForm.name.trim(),
          senderQuery: addForm.senderQuery.trim() || null,
          keywords: addForm.keywords.trim() || null,
          expectedDay: addForm.expectedDay ? Number(addForm.expectedDay) : null,
          active: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo agregar el servicio");
      }
      setServices((prev) => [...prev, data.service]);
      setAddForm(EMPTY_FORM);
      setShowAddForm(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error al crear servicio"
      );
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(service: Service) {
    setEditingId(service.id);
    setEditForm({
      name: service.name,
      senderQuery: service.senderQuery ?? "",
      keywords: service.keywords ?? "",
      expectedDay: service.expectedDay ? String(service.expectedDay) : "",
    });
  }

  async function handleSaveEdit(id: number) {
    setBusyId(id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/services/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name.trim(),
          senderQuery: editForm.senderQuery.trim() || null,
          keywords: editForm.keywords.trim() || null,
          expectedDay: editForm.expectedDay
            ? Number(editForm.expectedDay)
            : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo actualizar");
      }
      setServices((prev) =>
        prev.map((s) => (s.id === id ? data.service : s))
      );
      setEditingId(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error al actualizar servicio"
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleActive(service: Service) {
    setBusyId(service.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/services/${service.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !service.active }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo actualizar el estado");
      }
      setServices((prev) =>
        prev.map((s) => (s.id === service.id ? data.service : s))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al actualizar");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm("¿Eliminar este servicio de la lista?")) return;
    setBusyId(id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/services/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "No se pudo eliminar");
      }
      setServices((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al eliminar");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="min-h-dvh px-4 pb-10 pt-5">
      <header className="flex items-center gap-3">
        <Link
          href="/"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs active:scale-95"
          aria-label="Volver al inicio"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-lg font-bold text-slate-900">Configuración</h1>
          <p className="text-xs text-slate-500">
            Ciclo mensual y filtros de Gmail por servicio
          </p>
        </div>
      </header>

      {errorMsg && (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Ventana del ciclo */}
      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-teal-700" />
          <h2 className="text-sm font-semibold text-slate-900">
            Ventana de ciclo mensual
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Definí entre qué días llegan normalmente tus boletas de un mismo mes
          (ej. del 20 del mes anterior al 15 del mes actual).
        </p>

        <form onSubmit={handleSaveSettings} className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Día inicio (mes ant.)
              </span>
              <input
                type="number"
                min={1}
                max={31}
                value={cycleStartDay}
                onChange={(e) => setCycleStartDay(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Día cierre (mes actual)
              </span>
              <input
                type="number"
                min={1}
                max={31}
                value={cycleEndDay}
                onChange={(e) => setCycleEndDay(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
          </div>

          <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
            <span className="text-xs font-medium text-slate-700">
              Buscar facturas nuevas al abrir la app
            </span>
            <input
              type="checkbox"
              checked={autoSyncOnOpen}
              onChange={(e) => setAutoSyncOnOpen(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-emerald-700">
              {settingsMsg ?? ""}
            </span>
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingSettings ? "Guardando..." : "Guardar ciclo"}
            </button>
          </div>
        </form>
      </section>

      {/* Envío automático por Gmail (Piloto Automático 365 días) */}
      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-2">
          <Send className="h-4 w-4 text-teal-700" />
          <h2 className="text-sm font-semibold text-slate-900">
            Envío automático por Gmail
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          El Piloto Automático envía el resumen en PDF al Gmail que elijas sin
          que tengas que abrir la app durante el mes.
        </p>

        <form onSubmit={handleSaveEmailSettings} className="mt-4 space-y-3">
          <label className="flex items-center justify-between rounded-xl bg-teal-50/70 px-3 py-2.5">
            <span className="text-xs font-semibold text-teal-900">
              Activar envío mensual automático
            </span>
            <input
              type="checkbox"
              checked={autoEmailEnabled}
              onChange={(e) => setAutoEmailEnabled(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">
              Gmail destinatario (ej. tu mamá)
            </span>
            <input
              type="email"
              placeholder="mama@gmail.com"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-2 block">
              <span className="text-xs font-medium text-slate-700">
                Copia (CC) opcional
              </span>
              <input
                type="email"
                placeholder="tobiascorregidor5@gmail.com"
                value={ccEmail}
                onChange={(e) => setCcEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">
                Día de envío
              </span>
              <input
                type="number"
                min={1}
                max={31}
                value={autoEmailDay}
                onChange={(e) => setAutoEmailDay(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
          </div>

          <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5">
            <span className="text-xs font-medium text-slate-700">
              Enviar antes si ya llegaron todos los servicios
            </span>
            <input
              type="checkbox"
              checked={sendWhenAllArrived}
              onChange={(e) => setSendWhenAllArrived(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
          </label>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-medium text-emerald-700">
              {emailSettingsMsg ?? ""}
            </span>
            <button
              type="submit"
              disabled={savingEmailSettings}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs active:scale-95 disabled:opacity-60 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {savingEmailSettings ? "Guardando..." : "Guardar envío"}
            </button>
          </div>
        </form>
      </section>

      {/* Servicios */}
      <section className="mt-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Servicios ({services.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white active:scale-95 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Agregar
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-500">
          Podés poner varios remitentes o palabras clave separados por coma (ej.{" "}
          <span className="font-mono">edesa, facturacion@edesa.com.ar</span>).
        </p>

        {showAddForm && (
          <form
            onSubmit={handleAddService}
            className="mt-3 space-y-2.5 rounded-2xl border border-teal-200 bg-teal-50/40 p-4"
          >
            <p className="text-xs font-semibold text-teal-900">
              Nuevo servicio
            </p>
            <input
              type="text"
              required
              placeholder="Nombre (ej. Aguas del Norte)"
              value={addForm.name}
              onChange={(e) =>
                setAddForm((f) => ({ ...f, name: e.target.value }))
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
            <input
              type="text"
              placeholder="Remitente o dominio en Gmail (ej. aguasdelnorte)"
              value={addForm.senderQuery}
              onChange={(e) =>
                setAddForm((f) => ({ ...f, senderQuery: e.target.value }))
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="Palabras clave (opcional)"
                value={addForm.keywords}
                onChange={(e) =>
                  setAddForm((f) => ({ ...f, keywords: e.target.value }))
                }
                className="col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
              <input
                type="number"
                min={1}
                max={31}
                placeholder="Día aprox"
                value={addForm.expectedDay}
                onChange={(e) =>
                  setAddForm((f) => ({ ...f, expectedDay: e.target.value }))
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyId === "new"}
                className="rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                {busyId === "new" ? "Agregando..." : "Crear servicio"}
              </button>
            </div>
          </form>
        )}

        <div className="mt-3 space-y-2.5">
          {services.map((service) => {
            const isEditing = editingId === service.id;
            const isBusy = busyId === service.id;

            if (isEditing) {
              return (
                <div
                  key={service.id}
                  className="space-y-2 rounded-2xl border border-teal-300 bg-white p-3.5 shadow-xs"
                >
                  <input
                    type="text"
                    value={editForm.name}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, name: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium focus:border-teal-600 focus:outline-none"
                    placeholder="Nombre del servicio"
                  />
                  <input
                    type="text"
                    value={editForm.senderQuery}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        senderQuery: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    placeholder="Remitente/s (separados por coma)"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={editForm.keywords}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          keywords: e.target.value,
                        }))
                      }
                      className="col-span-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      placeholder="Palabras clave (opcional)"
                    />
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={editForm.expectedDay}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          expectedDay: e.target.value,
                        }))
                      }
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      placeholder="Día"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSaveEdit(service.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Guardar
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={service.id}
                className={`rounded-2xl border bg-white p-3.5 shadow-xs transition ${
                  service.active
                    ? "border-slate-200"
                    : "border-slate-200/70 opacity-60"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-slate-900">
                        {service.name}
                      </h3>
                      {service.expectedDay && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          ~día {service.expectedDay}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      <span className="font-medium text-slate-600">De:</span>{" "}
                      {service.senderQuery || "(busca por nombre)"}
                    </p>
                    {service.keywords && (
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        Claves: {service.keywords}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleActive(service)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                        service.active
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {service.active ? "Activo" : "Pausado"}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(service)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                      aria-label={`Editar ${service.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDelete(service.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      aria-label={`Eliminar ${service.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
