"use strict";

/**
 * Extrae texto plano de un PDF. pdf-parse@1.1.4 (paquete abandonado) bundlea
 * pdfjs-dist v1.9-v2.0 y falla con "bad XRef entry" en Node 22 incluso con
 * PDFs válidos — reemplazado por pdfjs-dist directo (mantenido, oficial).
 * Solo texto, sin canvas/rendering — build "legacy" pensado para Node sin DOM.
 */
async function extractTextFromPdf(buffer) {
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
  });

  try {
    const pdfDocument = await loadingTask.promise;
    const pageTexts = [];

    for (let pageNum = 1; pageNum <= pdfDocument.numPages; pageNum++) {
      const page = await pdfDocument.getPage(pageNum);
      const textContent = await page.getTextContent();
      // AVYNA puede dibujar primero todas las etiquetas del formulario y después
      // los valores. El orden del stream (y hasEOL) no representa el orden
      // visual. Reunimos renglones por altura y luego ordenamos por coordenada X.
      // Los valores de AVYNA tienen ligeros desfases de baseline (< 2 puntos).
      const items = textContent.items
        .filter(item => typeof item.str === "string" && item.str.trim())
        .sort((a, b) => b.transform[5] - a.transform[5]);
      const rows = [];
      for (const item of items) {
        const y = item.transform[5];
        const row = rows[rows.length - 1];
        if (row && Math.abs(row.y - y) <= 2) {
          row.items.push(item);
        } else {
          rows.push({ y, items: [item] });
        }
      }
      pageTexts.push(rows.map(row => row.items
        .sort((a, b) => a.transform[4] - b.transform[4])
        .map(item => item.str.trim())
        .join(" ")).join("\n"));
    }

    return pageTexts.join("\n");
  } finally {
    await loadingTask.destroy();
  }
}

module.exports = { extractTextFromPdf };
