export interface CapturedPage {
  offset: number;
  width: number;
  height: number;
  blob: Blob;
}

export type ProgressFn = (text: string) => void;

const MIN_PAGE_PX = 200;
const SAME_PAGE_TOLERANCE_PX = 40;
const FIRST_PAGE_TIMEOUT_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error('Exportación cancelada');
}

/** Drive renders full-size pages from blob: URLs; thumbnails use regular /viewer/img URLs. */
function previewImages(): HTMLImageElement[] {
  return Array.from(document.images).filter((img) => {
    if (!(img.currentSrc || img.src).startsWith('blob:')) return false;
    const rect = img.getBoundingClientRect();
    return rect.width >= 100 && rect.height >= 100;
  });
}

function isLoaded(img: HTMLImageElement): boolean {
  return img.complete && img.naturalWidth >= MIN_PAGE_PX && img.naturalHeight >= MIN_PAGE_PX;
}

export function countLoadedPages(): number {
  return previewImages().filter(isLoaded).length;
}

function findScrollContainer(from: Element): HTMLElement {
  for (let el = from.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (/(auto|scroll|overlay)/.test(overflowY) && el.scrollHeight > el.clientHeight + 10) return el;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

function offsetWithin(img: HTMLImageElement, scroller: HTMLElement): number {
  const imgTop = img.getBoundingClientRect().top;
  if (scroller === document.scrollingElement || scroller === document.documentElement) {
    return imgTop + window.scrollY;
  }
  return imgTop - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

function visibleIn(img: HTMLImageElement, scroller: HTMLElement): boolean {
  const rect = img.getBoundingClientRect();
  const isRoot = scroller === document.scrollingElement || scroller === document.documentElement;
  const view = isRoot ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
  return rect.bottom > view.top && rect.top < view.bottom;
}

export async function waitForFirstPage(signal: AbortSignal): Promise<HTMLImageElement> {
  const deadline = Date.now() + FIRST_PAGE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    throwIfAborted(signal);
    const img = previewImages().find(isLoaded);
    if (img) return img;
    await sleep(250);
  }
  throw new Error(
    'No se encontraron páginas de vista previa. Verifica que el archivo exista, que tengas acceso y que sea un PDF, Word o PowerPoint con vista previa en Google Drive.',
  );
}

/** Waits until the images in view have finished loading and no new ones keep appearing. */
async function settle(scroller: HTMLElement, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + 8_000;
  let lastSignature = '';
  let stableSince = Date.now();
  while (Date.now() < deadline) {
    throwIfAborted(signal);
    const inView = previewImages().filter((img) => visibleIn(img, scroller));
    const allLoaded = inView.every(isLoaded);
    const signature = inView.map((img) => `${img.currentSrc || img.src}:${img.naturalWidth}`).join('|');
    if (signature !== lastSignature || !allLoaded) {
      lastSignature = signature;
      stableSince = Date.now();
    } else if (inView.length > 0 && Date.now() - stableSince >= 900) {
      return;
    }
    await sleep(150);
  }
}

async function renderToPng(img: HTMLImageElement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo codificar la página'))), 'image/png');
  });
}

export async function captureAllPages(signal: AbortSignal, onProgress: ProgressFn): Promise<CapturedPage[]> {
  const first = await waitForFirstPage(signal);
  const scroller = findScrollContainer(first);
  const pages: CapturedPage[] = [];
  const captured = new WeakMap<HTMLImageElement, string>();

  const captureLoaded = async () => {
    for (const img of previewImages()) {
      if (!isLoaded(img)) continue;
      const src = img.currentSrc || img.src;
      if (captured.get(img) === src) continue;
      const offset = offsetWithin(img, scroller);
      const existing = pages.find((p) => Math.abs(p.offset - offset) < SAME_PAGE_TOLERANCE_PX);
      if (existing && existing.width >= img.naturalWidth) {
        captured.set(img, src);
        continue;
      }
      try {
        const blob = await renderToPng(img);
        const page = { offset, width: img.naturalWidth, height: img.naturalHeight, blob };
        if (existing) Object.assign(existing, page);
        else pages.push(page);
        captured.set(img, src);
      } catch (error) {
        console.warn('[Drive Preview Exporter] Página omitida', error);
      }
    }
    onProgress(`Capturando páginas… ${pages.length}`);
  };

  const scrollTo = async (top: number) => {
    scroller.scrollTop = top;
    await sleep(120);
    await settle(scroller, signal);
    await captureLoaded();
  };

  const originalScroll = scroller.scrollTop;
  try {
    await scrollTo(0);

    let bottomRounds = 0;
    while (bottomRounds < 3) {
      throwIfAborted(signal);
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      if (atBottom) {
        bottomRounds++;
        await sleep(600);
        await captureLoaded();
        continue;
      }
      bottomRounds = 0;
      await scrollTo(scroller.scrollTop + Math.max(200, scroller.clientHeight * 0.6));
    }

    await fillGaps(pages, scrollTo, signal);
  } finally {
    scroller.scrollTop = originalScroll;
  }

  if (pages.length === 0) throw new Error('No se pudo capturar ninguna página.');
  return pages.sort((a, b) => a.offset - b.offset);
}

/** Revisits stretches noticeably taller than a typical page, where a page may have been skipped. */
async function fillGaps(
  pages: CapturedPage[],
  scrollTo: (top: number) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  if (pages.length < 3) return;
  const sorted = [...pages].sort((a, b) => a.offset - b.offset);
  const gaps = sorted.slice(1).map((p, i) => p.offset - sorted[i].offset);
  const typical = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  for (let i = 0; i < gaps.length; i++) {
    throwIfAborted(signal);
    if (gaps[i] > typical * 1.6) {
      for (let top = sorted[i].offset + typical; top < sorted[i + 1].offset - typical / 2; top += typical) {
        await scrollTo(top);
      }
    }
  }
}
