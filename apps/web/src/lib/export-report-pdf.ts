"use client";

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { DistanceBucketsDto } from "@vkm/validators";

export interface ReportPdfOptions {
  title: string;
  filename: string;
  from: string;
  to: string;
  buckets?: DistanceBucketsDto;
  headers: string[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
}

function formatGeneratedAtIst(): string {
  return new Date().toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Generate a report PDF directly from report API data using jsPDF + jspdf-autotable.
 * Never takes a screenshot of the DOM.
 */
export function exportReportPdf(options: ReportPdfOptions): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const rangeLabel =
    options.from || options.to
      ? `Date range (IST): ${options.from || "Start"} to ${options.to || "Today"}`
      : "Date range (IST): All time";

  doc.setFontSize(16);
  doc.text(options.title, 40, 44);

  doc.setFontSize(10);
  doc.text(rangeLabel, 40, 64);
  doc.text(`Generated (Asia/Kolkata): ${formatGeneratedAtIst()}`, 40, 78);

  let tableStartY = 96;
  if (options.buckets) {
    const b = options.buckets;
    const unresolvedText =
      b.unresolvedCount > 0
        ? `${b.unresolvedCount} (up to ${b.unresolvedUpperBoundKm.toLocaleString("en-IN")} km)`
        : "0";
    doc.text(
      `Distance summary — Verified: ${b.verifiedKm.toLocaleString("en-IN")} km | Unverified: ${b.unverifiedKm.toLocaleString("en-IN")} km | Unresolved: ${unresolvedText}`,
      40,
      94,
    );
    tableStartY = 112;
  }

  const body = options.totalsRow ? [...options.rows, options.totalsRow] : options.rows;

  autoTable(doc, {
    startY: tableStartY,
    head: [options.headers],
    body,
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [15, 107, 75], textColor: 255 },
  });

  doc.save(options.filename);
}
