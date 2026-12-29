import { ZipArchive } from 'archiver';
import fs from 'node:fs';
import type { Response } from 'express';
import type { TechnicalReport, WorkshopSettings } from '../shared/types.ts';
import { EVIDENCE_DIR, resolveSafePath, safeFolderName } from './db.ts';
import { generateReportPdfBuffer } from './pdf.ts';

/**
 * Streams a ZIP archive containing the vector PDF report plus original evidence videos/photos.
 */
export async function streamReportZip(
  res: Response,
  report: TechnicalReport,
  settings: WorkshopSettings
): Promise<void> {
  const safeName = safeFolderName(report.number);
  const pdfBuffer = await generateReportPdfBuffer(report, settings);

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}_completo.zip"`);

  const archive = new ZipArchive({ zlib: { level: 6 } });
  archive.on('error', (err) => {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Error al generar el archivo ZIP.' });
    } else {
      res.destroy(err);
    }
  });

  archive.pipe(res);
  archive.append(pdfBuffer, { name: `${safeName}.pdf` });

  const folder = resolveSafePath(EVIDENCE_DIR, safeName);
  const usedNames = new Set<string>();

  for (const ev of report.evidence) {
    try {
      const filePath = resolveSafePath(folder, ev.storedName);
      if (!fs.existsSync(filePath)) continue;

      const baseClean = ev.fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 100) || ev.storedName;
      let zipEntryName = `evidencia/${baseClean}`;
      let counter = 1;
      while (usedNames.has(zipEntryName)) {
        const dot = baseClean.lastIndexOf('.');
        if (dot > 0) {
          zipEntryName = `evidencia/${baseClean.slice(0, dot)}_${counter}${baseClean.slice(dot)}`;
        } else {
          zipEntryName = `evidencia/${baseClean}_${counter}`;
        }
        counter++;
      }
      usedNames.add(zipEntryName);
      archive.file(filePath, { name: zipEntryName });
    } catch {
      // Skip invalid paths safely
    }
  }

  await archive.finalize();
}
