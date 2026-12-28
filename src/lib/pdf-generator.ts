import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Bill, BillingCycle, Service } from "@/lib/db/schema";
import { formatArs, formatDateAr } from "@/lib/formatters";

export interface GeneratedSummaryPdf {
  file: File;
  blob: Blob;
  filename: string;
  whatsappText: string;
}

export interface ServerGeneratedSummaryEmail {
  filename: string;
  pdfBase64: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}

function sourceLabel(source: string): string {
  if (source === "gmail_pdf") return "Gmail (PDF)";
  if (source === "gmail_body") return "Gmail";
  return "Manual";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildWhatsappSummaryText(params: {
  cycle: BillingCycle;
  bills: Bill[];
  missingServices: Service[];
}): string {
  const { cycle, bills, missingServices } = params;
  const totalCents = bills.reduce((acc, b) => acc + b.amountCents, 0);

  const lines: string[] = [
    `*Resumen de Facturas — ${cycle.label}*`,
    `Período: ${formatDateAr(cycle.startDate)} al ${formatDateAr(cycle.endDate)}`,
    "",
  ];

  for (const bill of bills) {
    const due = bill.dueDate ? ` (vence ${formatDateAr(bill.dueDate)})` : "";
    lines.push(`• *${bill.serviceName}*: ${formatArs(bill.amountCents)}${due}`);
  }

  lines.push("");
  lines.push(`*TOTAL GENERAL: ${formatArs(totalCents)}*`);

  if (missingServices.length > 0) {
    lines.push(
      `_Pendientes de llegar: ${missingServices.map((s) => s.name).join(", ")}_`
    );
  }

  return lines.join("\n");
}

function buildSummaryPdfDocument(params: {
  cycle: BillingCycle;
  bills: Bill[];
  missingServices: Service[];
}): { doc: jsPDF; filename: string } {
  const { cycle, bills, missingServices } = params;
  const totalCents = bills.reduce((acc, b) => acc + b.amountCents, 0);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  // Top teal header banner
  doc.setFillColor(15, 118, 110); // #0f766e
  doc.rect(0, 0, 210, 34, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(`Resumen de Facturas — ${cycle.label}`, 14, 15);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(
    `Ventana del ciclo: ${formatDateAr(cycle.startDate)} al ${formatDateAr(cycle.endDate)}`,
    14,
    23
  );

  const generatedAt = new Date().toLocaleString("es-AR", {
    timeZone: "America/Argentina/Salta",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  doc.setFontSize(8.5);
  doc.text(`Generado el ${generatedAt}`, 14, 29);

  // Summary KPI box on top right
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text("TOTAL ACUMULADO", 196, 13, { align: "right" });
  doc.setFontSize(16);
  doc.text(formatArs(totalCents), 196, 22, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(
    `${bills.length} ${bills.length === 1 ? "factura cargada" : "facturas cargadas"}`,
    196,
    29,
    { align: "right" }
  );

  const rows = bills.map((bill) => [
    bill.serviceName,
    formatDateAr(bill.dueDate),
    sourceLabel(bill.source),
    bill.notes ? bill.notes.slice(0, 48) : "-",
    formatArs(bill.amountCents),
  ]);

  autoTable(doc, {
    startY: 42,
    head: [["Servicio", "Vencimiento", "Origen", "Detalle", "Monto (ARS)"]],
    body: rows,
    foot: [["TOTAL GENERAL", "", "", "", formatArs(totalCents)]],
    theme: "striped",
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 9.5,
    },
    footStyles: {
      fillColor: [240, 253, 250],
      textColor: [15, 118, 110],
      fontStyle: "bold",
      fontSize: 10.5,
    },
    styles: {
      fontSize: 9.5,
      cellPadding: 3.5,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 42 },
      1: { cellWidth: 28 },
      2: { cellWidth: 24 },
      3: { cellWidth: "auto" },
      4: { halign: "right", fontStyle: "bold", cellWidth: 36 },
    },
    didParseCell(data) {
      if (data.section === "head" && data.column.index === 4) {
        data.cell.styles.halign = "right";
      }
      if (data.section === "foot" && data.column.index === 4) {
        data.cell.styles.halign = "right";
      }
    },
  });

  const lastY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? 120;

  if (missingServices.length > 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor(180, 83, 9);
    doc.text(
      `Nota: Servicios aún pendientes de llegar en este ciclo: ${missingServices
        .map((s) => s.name)
        .join(", ")}.`,
      14,
      lastY + 10,
      { maxWidth: 182 }
    );
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    "Facturas Hogar — Control mensual familiar",
    14,
    doc.internal.pageSize.getHeight() - 10
  );

  return {
    doc,
    filename: `Resumen_Facturas_${cycle.yearMonth}.pdf`,
  };
}

export function generateSummaryPdf(params: {
  cycle: BillingCycle;
  bills: Bill[];
  missingServices: Service[];
}): GeneratedSummaryPdf {
  const { doc, filename } = buildSummaryPdfDocument(params);
  const blob = doc.output("blob");
  const file = new File([blob], filename, { type: "application/pdf" });
  const whatsappText = buildWhatsappSummaryText(params);

  return { file, blob, filename, whatsappText };
}

export function generateServerSummaryEmail(params: {
  cycle: BillingCycle;
  bills: Bill[];
  missingServices: Service[];
}): ServerGeneratedSummaryEmail {
  const { cycle, bills, missingServices } = params;
  const { doc, filename } = buildSummaryPdfDocument(params);
  const arrayBuffer = doc.output("arraybuffer");
  const pdfBase64 = Buffer.from(arrayBuffer).toString("base64");
  const totalCents = bills.reduce((acc, b) => acc + b.amountCents, 0);

  const subject = `Resumen de Facturas del Hogar — ${cycle.label} (${formatArs(totalCents)})`;

  const textLines: string[] = [
    `Hola! Te adjunto el resumen automático de facturas de ${cycle.label}.`,
    `Período: ${formatDateAr(cycle.startDate)} al ${formatDateAr(cycle.endDate)}`,
    "",
    ...bills.map(
      (b) =>
        `- ${b.serviceName}: ${formatArs(b.amountCents)}${
          b.dueDate ? ` (vence ${formatDateAr(b.dueDate)})` : ""
        }`
    ),
    "",
    `TOTAL GENERAL: ${formatArs(totalCents)}`,
  ];

  if (missingServices.length > 0) {
    textLines.push(
      "",
      `Nota: Aún no llegaron las boletas de: ${missingServices.map((s) => s.name).join(", ")}.`
    );
  }

  const rowsHtml = bills
    .map(
      (b) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${escapeHtml(b.serviceName)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(formatDateAr(b.dueDate))}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0f172a;">${escapeHtml(formatArs(b.amountCents))}</td>
      </tr>`
    )
    .join("");

  const missingHtml =
    missingServices.length > 0
      ? `<p style="margin-top:14px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:12px;color:#92400e;">
          <strong>Pendientes de llegar:</strong> ${escapeHtml(missingServices.map((s) => s.name).join(", "))}
        </p>`
      : "";

  const htmlBody = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;">
      <div style="background:#0f766e;color:#ffffff;padding:18px 20px;border-radius:12px 12px 0 0;">
        <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.85;">Facturas Hogar • Envío Automático</p>
        <h2 style="margin:4px 0 0;font-size:20px;">Resumen ${escapeHtml(cycle.label)}</h2>
        <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Ciclo del ${escapeHtml(formatDateAr(cycle.startDate))} al ${escapeHtml(formatDateAr(cycle.endDate))}</p>
      </div>
      <div style="border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px;padding:18px 20px;background:#ffffff;">
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          <thead>
            <tr style="background:#f8fafc;text-align:left;color:#475569;font-size:12px;">
              <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;">Servicio</th>
              <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;">Vencimiento</th>
              <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;text-align:right;">Monto</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr style="background:#f0fdfa;">
              <td colspan="2" style="padding:10px;font-weight:700;color:#0f766e;">TOTAL GENERAL</td>
              <td style="padding:10px;text-align:right;font-weight:800;font-size:16px;color:#0f766e;">${escapeHtml(formatArs(totalCents))}</td>
            </tr>
          </tfoot>
        </table>
        ${missingHtml}
        <p style="margin-top:16px;font-size:12px;color:#64748b;">
          Te adjuntamos el resumen en formato PDF (<strong>${escapeHtml(filename)}</strong>) listo para descargar o reenviar.
        </p>
      </div>
    </div>
  `.trim();

  return {
    filename,
    pdfBase64,
    subject,
    textBody: textLines.join("\n"),
    htmlBody,
  };
}
