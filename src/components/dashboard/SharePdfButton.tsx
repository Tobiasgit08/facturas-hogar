"use client";

import { useState } from "react";
import { Share2, Download, MessageCircle, Check } from "lucide-react";
import type { Bill, BillingCycle, Service } from "@/lib/db/schema";
import { generateSummaryPdf } from "@/lib/pdf-generator";

interface SharePdfButtonProps {
  cycle: BillingCycle;
  bills: Bill[];
  missingServices: Service[];
  disabled?: boolean;
}

export function SharePdfButton({
  cycle,
  bills,
  missingServices,
  disabled,
}: SharePdfButtonProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [fallbackWhatsappUrl, setFallbackWhatsappUrl] = useState<string | null>(
    null
  );

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function handleShare() {
    if (bills.length === 0) return;
    setStatusMsg(null);
    setFallbackWhatsappUrl(null);

    try {
      const { file, blob, filename, whatsappText } = generateSummaryPdf({
        cycle,
        bills,
        missingServices,
      });

      const canShareFile =
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] });

      if (canShareFile) {
        await navigator.share({
          title: `Resumen Facturas ${cycle.label}`,
          text: whatsappText,
          files: [file],
        });
        setStatusMsg("Resumen compartido.");
        setTimeout(() => setStatusMsg(null), 3000);
        return;
      }

      // Fallback (ej. PC de escritorio o navegador sin file-share): descarga el PDF y ofrece abrir WhatsApp
      triggerDownload(blob, filename);
      const waUrl = `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;
      setFallbackWhatsappUrl(waUrl);
      setStatusMsg(
        `PDF descargado (${filename}). En celular Android se abre WhatsApp directo.`
      );
    } catch (err) {
      // Ignore user cancellation of native share dialog
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      setStatusMsg(
        err instanceof Error
          ? `No se pudo compartir: ${err.message}`
          : "No se pudo generar el PDF."
      );
    }
  }

  function handleDownloadOnly() {
    if (bills.length === 0) return;
    const { blob, filename } = generateSummaryPdf({
      cycle,
      bills,
      missingServices,
    });
    triggerDownload(blob, filename);
    setStatusMsg(`Descargado: ${filename}`);
    setTimeout(() => setStatusMsg(null), 3000);
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={handleShare}
          disabled={disabled || bills.length === 0}
          className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-50 cursor-pointer hover:bg-emerald-700"
        >
          <Share2 className="h-4 w-4" />
          Compartir PDF por WhatsApp
        </button>

        <button
          type="button"
          onClick={handleDownloadOnly}
          disabled={disabled || bills.length === 0}
          title="Descargar PDF"
          className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white px-3.5 text-slate-700 shadow-xs active:scale-95 disabled:opacity-50 hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-5 w-5" />
        </button>
      </div>

      {statusMsg && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <span className="flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            {statusMsg}
          </span>
          {fallbackWhatsappUrl && (
            <a
              href={fallbackWhatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Enviar texto a WhatsApp
            </a>
          )}
        </div>
      )}
    </div>
  );
}
