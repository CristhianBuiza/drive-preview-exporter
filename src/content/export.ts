import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { pageFileName } from '../shared/filename';
import { layoutPage } from '../shared/pageSize';
import type { ExportOptions } from '../shared/types';
import type { CapturedPage, ProgressFn } from './capture';

export interface BuiltFile {
  blob: Blob;
  name: string;
}

async function toJpeg(blob: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blob);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el canvas');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  return new Uint8Array(await jpeg.arrayBuffer());
}

async function buildPdf(pages: CapturedPage[], options: ExportOptions, onProgress: ProgressFn): Promise<Blob> {
  let doc: jsPDF | null = null;
  for (let i = 0; i < pages.length; i++) {
    onProgress(`Generando PDF… ${i + 1}/${pages.length}`);
    const page = pages[i];
    const layout = layoutPage(page.width, page.height, options.pageSize, options.orientation);
    const format: [number, number] = [layout.pageWidth, layout.pageHeight];
    const orientation = layout.pageWidth > layout.pageHeight ? 'landscape' : 'portrait';
    if (!doc) doc = new jsPDF({ unit: 'mm', format, orientation, compress: true });
    else doc.addPage(format, orientation);

    const data = options.compressPdf ? await toJpeg(page.blob) : new Uint8Array(await page.blob.arrayBuffer());
    doc.addImage(data, options.compressPdf ? 'JPEG' : 'PNG', layout.x, layout.y, layout.width, layout.height, undefined, 'FAST');
  }
  if (!doc) throw new Error('No hay páginas para exportar');
  return doc.output('blob');
}

async function buildZip(pages: CapturedPage[], base: string, onProgress: ProgressFn): Promise<Blob> {
  const zip = new JSZip();
  pages.forEach((page, i) => zip.file(pageFileName(base, i, pages.length), page.blob));
  return zip.generateAsync({ type: 'blob', compression: 'STORE' }, (meta) =>
    onProgress(`Generando ZIP… ${Math.round(meta.percent)}%`),
  );
}

export async function buildOutputs(
  pages: CapturedPage[],
  options: ExportOptions,
  base: string,
  onProgress: ProgressFn,
): Promise<BuiltFile[]> {
  switch (options.format) {
    case 'pdf':
      return [{ blob: await buildPdf(pages, options, onProgress), name: `${base}.pdf` }];
    case 'zip':
      return [{ blob: await buildZip(pages, base, onProgress), name: `${base}.zip` }];
    case 'png':
      return pages.map((page, i) => ({ blob: page.blob, name: pageFileName(base, i, pages.length) }));
  }
}
