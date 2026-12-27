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

function sourceLabel(source: string): string {
  if (source === "gmail_pdf") return "Gmail (PDF)";
  if (source === "gmail_body") return "Gmail";
  return "Manual";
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

export function generateSummaryPdf(params: {
  cycle: BillingCycle;
  bills: Bill[];
  missingServices: Service[];
}): GeneratedSummaryPdf {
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

  // Main table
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
      fillColor: [15, 23, 42], // slate-900
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 9.5,
    },
    footStyles: {
      fillColor: [240, 253, 250], // teal-50
      textColor: [15, 118, 110], // teal-700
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

  // Final Y position after table
  const lastY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable
      ?.finalY ?? 120;

  if (missingServices.length > 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.setTextColor(180, 83, 9); // amber-700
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
  doc.setTextColor(148, 163, 184); // slate-400
  doc.text(
    "Facturas Hogar — Control mensual familiar",
    14,
    doc.internal.pageSize.getHeight() - 10
  );

  const filename = `Resumen_Facturas_${cycle.yearMonth}.pdf`;
  const blob = doc.output("blob");
  const file = new File([blob], filename, { type: "application/pdf" });
  const whatsappText = buildWhatsappSummaryText({
    cycle,
    bills,
    missingServices,
  });

  return { file, blob, filename, whatsappText };
}
