import type { CapturedPage, ProgressFn } from './capture';

const VIEWER_IMG_PATH = '/viewer/img';
const PER_PAGE_PARAMS = ['page', 'w', 'webp', 'auditContext', 'skiphighlight'];
const CONCURRENCY = 3;
const MAX_PAGES_WITHOUT_META = 2000;

interface ViewerSource {
  imageTemplate: URL;
  metaUrl: URL;
}

interface ViewerMeta {
  pages?: number;
  maxPageWidth?: number;
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

function parseViewerUrl(raw: string): URL | null {
  try {
    const url = new URL(raw, location.href);
    if (url.origin !== location.origin || url.pathname !== VIEWER_IMG_PATH || !url.searchParams.get('id')) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Locates the Drive viewer endpoints for the document currently on screen. Thumbnails in the DOM
 * identify the open document; network entries cover viewers that render no thumbnails.
 */
function findViewerSource(): ViewerSource | null {
  const resources = performance.getEntriesByType('resource').map((entry) => entry.name);
  const domImages = Array.from(document.images).map((img) => img.currentSrc || img.src);
  const image = [...domImages, ...[...resources].reverse()].map(parseViewerUrl).find((url) => url !== null);
  if (!image) return null;

  const id = image.searchParams.get('id');
  const imageTemplate = new URL(image);
  PER_PAGE_PARAMS.forEach((param) => imageTemplate.searchParams.delete(param));

  const knownMeta = [...resources]
    .reverse()
    .map((raw) => new URL(raw, location.href))
    .find((url) => url.pathname === '/viewer/meta' && url.searchParams.get('id') === id);
  const metaUrl = knownMeta ?? new URL(imageTemplate);
  metaUrl.pathname = '/viewer/meta';
  return { imageTemplate, metaUrl };
}

async function fetchMeta(url: URL, signal: AbortSignal): Promise<ViewerMeta> {
  try {
    const response = await fetch(url, { credentials: 'include', signal });
    if (!response.ok) return {};
    const text = await response.text();
    return JSON.parse(text.replace(/^\)\]\}'\s*/, '')) as ViewerMeta;
  } catch (error) {
    if (signal.aborted) throw error;
    return {};
  }
}

async function fetchPage(template: URL, index: number, width: number, signal: AbortSignal): Promise<CapturedPage> {
  const url = new URL(template);
  url.searchParams.set('page', String(index));
  url.searchParams.set('skiphighlight', 'true');
  url.searchParams.set('w', String(width));
  const response = await fetch(url, { credentials: 'include', signal });
  if (!response.ok) throw new HttpError(response.status);
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error(`Respuesta inesperada (${blob.type || 'sin tipo'})`);
  const bitmap = await createImageBitmap(blob);
  const page = { offset: index, width: bitmap.width, height: bitmap.height, blob };
  bitmap.close();
  return page;
}

async function fetchPageWithRetry(
  template: URL,
  index: number,
  width: number,
  signal: AbortSignal,
): Promise<CapturedPage> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchPage(template, index, width, signal);
    } catch (error) {
      const permanent = error instanceof HttpError && error.status < 500 && error.status !== 429;
      if (signal.aborted || permanent || attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}

/**
 * Downloads every page straight from the Drive viewer at the requested width.
 * Returns null when the open document isn't served by the Drive viewer.
 */
export async function captureFromViewer(
  targetWidth: number,
  signal: AbortSignal,
  onProgress: ProgressFn,
): Promise<CapturedPage[] | null> {
  const source = findViewerSource();
  if (!source) return null;

  const meta = await fetchMeta(source.metaUrl, signal);
  const width = Math.min(targetWidth, meta.maxPageWidth ?? targetWidth);
  const pages: CapturedPage[] = [];

  if (meta.pages && meta.pages > 0) {
    const total = meta.pages;
    let next = 0;
    const worker = async () => {
      while (next < total) {
        const index = next++;
        pages.push(await fetchPageWithRetry(source.imageTemplate, index, width, signal));
        onProgress(`Descargando páginas en alta resolución… ${pages.length}/${total}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, worker));
  } else {
    for (let index = 0; index < MAX_PAGES_WITHOUT_META; index++) {
      try {
        pages.push(await fetchPageWithRetry(source.imageTemplate, index, width, signal));
      } catch (error) {
        if (index > 0 && error instanceof HttpError && (error.status === 400 || error.status === 404)) break;
        throw error;
      }
      onProgress(`Descargando páginas en alta resolución… ${pages.length}`);
    }
  }

  return pages.sort((a, b) => a.offset - b.offset);
}
