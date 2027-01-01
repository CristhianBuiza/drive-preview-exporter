import { sanitizeFolder } from './shared/filename';
import {
  DEFAULT_OPTIONS,
  type ContentRequest,
  type ExportOptions,
  type ExportResponse,
  type JobItem,
  type JobState,
  type OutputFile,
  type RuntimeMessage,
} from './shared/types';

const PAGE_LOAD_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

let job: JobState = { running: false, cancelRequested: false, items: [], current: 0 };
let currentTabId: number | null = null;
let workWindowId: number | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function publish(): Promise<void> {
  await chrome.storage.session.set({ job });
  await updateBadge();
}

async function updateBadge(): Promise<void> {
  if (job.running) {
    await chrome.action.setBadgeBackgroundColor({ color: '#1a73e8' });
    await chrome.action.setBadgeText({ text: `${job.current + 1}/${job.items.length}` });
  } else if (job.items.some((item) => item.status === 'error')) {
    await chrome.action.setBadgeBackgroundColor({ color: '#d93025' });
    await chrome.action.setBadgeText({ text: '!' });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
}

function sendToTab<T>(tabId: number, message: ContentRequest): Promise<T> {
  return chrome.tabs.sendMessage(tabId, message) as Promise<T>;
}

async function injectContentScript(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
}

function waitForTabComplete(tabId: number): { promise: Promise<chrome.tabs.Tab>; cancel: () => void } {
  let cleanup = () => {};
  const promise = new Promise<chrome.tabs.Tab>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('La página tardó demasiado en cargar.'));
    }, PAGE_LOAD_TIMEOUT_MS);
    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (id !== tabId || info.status !== 'complete') return;
      cleanup();
      resolve(tab);
    };
    const onRemoved = (id: number) => {
      if (id !== tabId) return;
      cleanup();
      reject(new Error('La pestaña se cerró.'));
    };
    cleanup = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
  return { promise, cancel: () => cleanup() };
}

async function getWorkTab(): Promise<number> {
  if (workWindowId !== null) {
    try {
      const win = await chrome.windows.get(workWindowId, { populate: true });
      const tabId = win.tabs?.[0]?.id;
      if (tabId !== undefined) return tabId;
    } catch {
      workWindowId = null;
    }
  }
  const win = await chrome.windows.create({ focused: true, type: 'normal', width: 1280, height: 900 });
  workWindowId = win?.id ?? null;
  const tabId = win?.tabs?.[0]?.id;
  if (tabId === undefined) throw new Error('No se pudo abrir la ventana de trabajo.');
  return tabId;
}

async function openInWorkTab(url: string): Promise<number> {
  const tabId = await getWorkTab();
  const loaded = waitForTabComplete(tabId);
  try {
    await chrome.tabs.update(tabId, { url, active: true });
  } catch (error) {
    loaded.cancel();
    throw error;
  }
  const tab = await loaded.promise;
  const host = tab.url ? new URL(tab.url).hostname : '';
  if (host === 'accounts.google.com') {
    throw new Error('Google pidió iniciar sesión: inicia sesión o verifica que tienes acceso al archivo.');
  }
  if (host !== 'drive.google.com' && host !== 'docs.google.com') {
    throw new Error(`La URL redirigió a un sitio no soportado (${host}).`);
  }
  return tabId;
}

function waitForDownload(downloadId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('La descarga tardó demasiado.')), DOWNLOAD_TIMEOUT_MS);
    const onChanged = (delta: chrome.downloads.DownloadDelta) => {
      if (delta.id !== downloadId || !delta.state) return;
      if (delta.state.current === 'complete') finish();
      else if (delta.state.current === 'interrupted') finish(new Error(delta.error?.current ?? 'Descarga interrumpida'));
    };
    const finish = (error?: Error) => {
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(onChanged);
      if (error) reject(error);
      else resolve();
    };
    chrome.downloads.onChanged.addListener(onChanged);
    chrome.downloads.search({ id: downloadId }).then(([item]) => {
      if (item?.state === 'complete') finish();
      else if (item?.state === 'interrupted') finish(new Error(item.error ?? 'Descarga interrumpida'));
    });
  });
}

async function downloadFile(tabId: number, file: OutputFile, folder: string): Promise<void> {
  const filename = folder ? `${folder}/${file.name}` : file.name;
  try {
    const id = await chrome.downloads.download({ url: file.url, filename, conflictAction: 'uniquify', saveAs: false });
    await waitForDownload(id);
  } catch (error) {
    console.warn('[Drive Preview Exporter] chrome.downloads falló, usando descarga directa', error);
    await sendToTab(tabId, { type: 'dpe:anchor-download', url: file.url, name: file.name });
    await sleep(1500);
  }
}

async function processItem(item: JobItem, options: ExportOptions): Promise<void> {
  const tabId = item.tabId ?? (await openInWorkTab(item.url));
  currentTabId = tabId;
  try {
    await injectContentScript(tabId);
    const result = await sendToTab<ExportResponse>(tabId, {
      type: 'dpe:export',
      options,
      filename: item.filename,
    });
    if (!result) throw new Error('La pestaña no respondió.');
    if (!result.ok) throw new Error(result.error);
    item.title = result.title;
    item.pages = result.pages;

    const folder = sanitizeFolder(options.folder);
    for (let i = 0; i < result.files.length; i++) {
      if (job.cancelRequested) throw new Error('Exportación cancelada');
      job.progress = result.files.length > 1 ? `Descargando ${i + 1}/${result.files.length}…` : 'Descargando…';
      await publish();
      await downloadFile(tabId, result.files[i], folder);
    }
  } finally {
    await sendToTab(tabId, { type: 'dpe:release' }).catch(() => {});
    currentTabId = null;
  }
}

async function runJob(options: ExportOptions): Promise<void> {
  try {
    for (let i = 0; i < job.items.length; i++) {
      const item = job.items[i];
      if (job.cancelRequested) {
        item.status = 'cancelled';
        continue;
      }
      job.current = i;
      job.progress = 'Abriendo documento…';
      item.status = 'running';
      await publish();
      try {
        await processItem(item, options);
        item.status = 'done';
        item.message = undefined;
      } catch (error) {
        item.status = job.cancelRequested ? 'cancelled' : 'error';
        item.message = error instanceof Error ? error.message : String(error);
      }
      await publish();
    }
  } finally {
    if (workWindowId !== null) {
      await chrome.windows.remove(workWindowId).catch(() => {});
      workWindowId = null;
    }
    job.running = false;
    job.progress = undefined;
    job.finishedAt = Date.now();
    await publish();
  }
}

function startJob(message: Extract<RuntimeMessage, { type: 'dpe:start' }>): { ok: boolean; error?: string } {
  if (job.running) return { ok: false, error: 'Ya hay una exportación en curso.' };
  if (message.items.length === 0) return { ok: false, error: 'No hay documentos para exportar.' };
  job = {
    running: true,
    cancelRequested: false,
    current: 0,
    startedAt: Date.now(),
    items: message.items.map((item) => ({ ...item, status: 'pending' })),
  };
  void runJob({ ...DEFAULT_OPTIONS, ...message.options });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  switch (message.type) {
    case 'dpe:start':
      sendResponse(startJob(message));
      return false;
    case 'dpe:cancel-job':
      if (job.running) {
        job.cancelRequested = true;
        if (currentTabId !== null) sendToTab(currentTabId, { type: 'dpe:cancel' }).catch(() => {});
        void publish();
      }
      sendResponse({ ok: true });
      return false;
    case 'dpe:clear-job':
      if (!job.running) {
        job = { running: false, cancelRequested: false, items: [], current: 0 };
        void publish();
      }
      sendResponse({ ok: true });
      return false;
    case 'dpe:progress':
      if (job.running && sender.tab?.id === currentTabId && job.progress !== message.text) {
        job.progress = message.text;
        void publish();
      }
      return false;
  }
});

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === workWindowId) workWindowId = null;
});

// A stored job still marked as running means the service worker was restarted mid-export.
chrome.storage.session.get('job').then(({ job: stored }) => {
  const previous = stored as JobState | undefined;
  if (!previous?.running || job.running) return;
  job = {
    ...previous,
    running: false,
    progress: undefined,
    items: previous.items.map((item) =>
      item.status === 'running' || item.status === 'pending'
        ? { ...item, status: 'error', message: 'Interrumpido: la extensión se reinició.' }
        : item,
    ),
  };
  void publish();
});
