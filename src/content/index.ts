import { baseNameFromTitle, sanitizeFilename } from '../shared/filename';
import {
  QUALITY_WIDTH_PX,
  type ContentRequest,
  type ExportOptions,
  type ExportResponse,
  type InfoResponse,
  type OutputFile,
} from '../shared/types';
import { captureAllPages, countLoadedPages, waitForFirstPage, type CapturedPage, type ProgressFn } from './capture';
import { captureFromViewer } from './direct';
import { buildOutputs } from './export';
import { detectTitle } from './title';

declare global {
  interface Window {
    __drivePreviewExporterLoaded?: boolean;
  }
}

let activeExport: AbortController | null = null;
let objectUrls: string[] = [];

function reportProgress(text: string): void {
  chrome.runtime.sendMessage({ type: 'dpe:progress', text }).catch(() => {});
}

function releaseUrls(): void {
  objectUrls.forEach((url) => URL.revokeObjectURL(url));
  objectUrls = [];
}

async function capturePages(options: ExportOptions, signal: AbortSignal, progress: ProgressFn): Promise<CapturedPage[]> {
  await waitForFirstPage(signal);
  if (options.quality !== 'screen') {
    try {
      const pages = await captureFromViewer(QUALITY_WIDTH_PX[options.quality], signal, progress);
      if (pages?.length) return pages;
    } catch (error) {
      if (signal.aborted) throw new Error('Exportación cancelada');
      console.warn('[Drive Preview Exporter] Descarga en alta resolución falló; se capturará la pantalla', error);
    }
  }
  return captureAllPages(signal, progress);
}

async function runExport(request: Extract<ContentRequest, { type: 'dpe:export' }>): Promise<ExportResponse> {
  if (activeExport) return { ok: false, error: 'Ya hay una exportación en curso en esta pestaña.' };
  const controller = new AbortController();
  activeExport = controller;
  let lastProgress = 'Preparando…';
  const progress = (text: string) => {
    lastProgress = text;
    reportProgress(text);
  };
  // Keeps the service worker alive during long silent waits (e.g. slow page loads).
  const heartbeat = setInterval(() => reportProgress(lastProgress), 10_000);

  try {
    releaseUrls();
    const title = detectTitle();
    const base = request.filename ? sanitizeFilename(request.filename) : baseNameFromTitle(title);
    progress('Buscando páginas…');
    const pages = await capturePages(request.options, controller.signal, progress);
    const built = await buildOutputs(pages, request.options, base, progress);
    const files: OutputFile[] = built.map(({ blob, name }) => {
      const url = URL.createObjectURL(blob);
      objectUrls.push(url);
      return { url, name };
    });
    return { ok: true, title, pages: pages.length, files };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearInterval(heartbeat);
    activeExport = null;
  }
}

function anchorDownload(url: string, name: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function handleMessage(
  message: ContentRequest,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
): boolean {
  switch (message.type) {
    case 'dpe:info': {
      const info: InfoResponse = { title: detectTitle(), pagesLoaded: countLoadedPages() };
      sendResponse(info);
      return false;
    }
    case 'dpe:export':
      runExport(message).then(sendResponse);
      return true;
    case 'dpe:cancel':
      activeExport?.abort();
      sendResponse({ ok: true });
      return false;
    case 'dpe:release':
      releaseUrls();
      sendResponse({ ok: true });
      return false;
    case 'dpe:anchor-download':
      anchorDownload(message.url, message.name);
      sendResponse({ ok: true });
      return false;
  }
}

if (!window.__drivePreviewExporterLoaded) {
  window.__drivePreviewExporterLoaded = true;
  chrome.runtime.onMessage.addListener(handleMessage);
}
