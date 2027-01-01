import { baseNameFromTitle } from '../shared/filename';
import {
  DEFAULT_OPTIONS,
  type ExportFormat,
  type ExportOptions,
  type InfoResponse,
  type ItemStatus,
  type JobState,
  type Orientation,
  type PageSize,
  type Quality,
  type RuntimeMessage,
} from '../shared/types';
import { isSupportedTabUrl, parseUrlList } from '../shared/urls';

type Tab = 'current' | 'list';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const els = {
  tabs: document.querySelectorAll<HTMLButtonElement>('[data-tab]'),
  panelCurrent: $('#panel-current'),
  panelList: $('#panel-list'),
  currentStatus: $('#current-status'),
  filename: $<HTMLInputElement>('#filename'),
  urlList: $<HTMLTextAreaElement>('#url-list'),
  listSummary: $('#list-summary'),
  quality: $<HTMLSelectElement>('#quality'),
  pdfOptions: $('#pdf-options'),
  pageSize: $<HTMLSelectElement>('#page-size'),
  orientation: $<HTMLSelectElement>('#orientation'),
  compress: $<HTMLInputElement>('#compress'),
  folder: $<HTMLInputElement>('#folder'),
  exportButton: $<HTMLButtonElement>('#export'),
  error: $('#error'),
  job: $('#job'),
  jobTitle: $('#job-title'),
  jobProgress: $('#job-progress'),
  jobItems: $('#job-items'),
  cancel: $<HTMLButtonElement>('#cancel'),
  clear: $<HTMLButtonElement>('#clear'),
};

let activeTab: Tab = 'current';
let currentTab: chrome.tabs.Tab | null = null;
let currentTabReady = false;
let jobRunning = false;

const STATUS_LABEL: Record<ItemStatus, string> = {
  pending: 'En cola',
  running: 'Exportando',
  done: 'Listo',
  error: 'Error',
  cancelled: 'Cancelado',
};

function readOptions(): ExportOptions {
  const format = document.querySelector<HTMLInputElement>('input[name="format"]:checked')?.value as ExportFormat;
  return {
    format: format ?? DEFAULT_OPTIONS.format,
    quality: els.quality.value as Quality,
    pageSize: els.pageSize.value as PageSize,
    orientation: els.orientation.value as Orientation,
    compressPdf: els.compress.checked,
    folder: els.folder.value.trim(),
  };
}

function applyOptions(options: ExportOptions): void {
  const radio = document.querySelector<HTMLInputElement>(`input[name="format"][value="${options.format}"]`);
  if (radio) radio.checked = true;
  els.quality.value = options.quality;
  els.pageSize.value = options.pageSize;
  els.orientation.value = options.orientation;
  els.compress.checked = options.compressPdf;
  els.folder.value = options.folder;
  updatePdfVisibility();
}

function updatePdfVisibility(): void {
  els.pdfOptions.hidden = readOptions().format !== 'pdf';
}

function showError(message: string | null): void {
  els.error.hidden = !message;
  els.error.textContent = message ?? '';
}

function selectTab(tab: Tab): void {
  activeTab = tab;
  els.tabs.forEach((button) => button.setAttribute('aria-selected', String(button.dataset.tab === tab)));
  els.panelCurrent.hidden = tab !== 'current';
  els.panelList.hidden = tab !== 'list';
  showError(null);
  updateExportButton();
  void chrome.storage.local.set({ activeTab: tab });
}

function updateListSummary(): void {
  const { urls, invalid } = parseUrlList(els.urlList.value);
  const parts = [`${urls.length} URL${urls.length === 1 ? '' : 's'} válida${urls.length === 1 ? '' : 's'}`];
  if (invalid.length) parts.push(`${invalid.length} ignorada${invalid.length === 1 ? '' : 's'} (no son de Google Drive)`);
  els.listSummary.textContent = els.urlList.value.trim() ? parts.join(' · ') : '';
  updateExportButton();
}

function updateExportButton(): void {
  const ready = activeTab === 'current' ? currentTabReady : parseUrlList(els.urlList.value).urls.length > 0;
  els.exportButton.disabled = jobRunning || !ready;
  els.exportButton.textContent = jobRunning ? 'Exportando…' : 'Exportar';
}

async function detectCurrentTab(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab ?? null;
  if (!tab?.id || !isSupportedTabUrl(tab.url)) {
    els.currentStatus.textContent = 'Abre un archivo de Google Drive en la vista previa y vuelve a abrir esta ventana.';
    return;
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    const info = (await chrome.tabs.sendMessage(tab.id, { type: 'dpe:info' })) as InfoResponse;
    currentTabReady = true;
    if (!els.filename.value) els.filename.value = baseNameFromTitle(info.title);
    els.currentStatus.textContent =
      info.pagesLoaded > 0
        ? `Documento detectado: ${info.pagesLoaded} página(s) visibles; el resto se cargará al exportar.`
        : 'No veo páginas cargadas todavía. Abre la vista previa del archivo y espera a que aparezca.';
  } catch (error) {
    els.currentStatus.textContent = `No se pudo acceder a la pestaña: ${error instanceof Error ? error.message : error}`;
  }
  updateExportButton();
}

function renderJob(job: JobState | undefined): void {
  jobRunning = Boolean(job?.running);
  updateExportButton();
  if (!job || job.items.length === 0) {
    els.job.hidden = true;
    return;
  }
  els.job.hidden = false;
  const done = job.items.filter((item) => item.status === 'done').length;
  const failed = job.items.filter((item) => item.status === 'error').length;
  els.jobTitle.textContent = job.running
    ? `Exportando ${job.current + 1} de ${job.items.length}`
    : `Terminado: ${done} listo(s)${failed ? `, ${failed} con error` : ''}`;
  els.jobProgress.textContent = job.running ? (job.cancelRequested ? 'Cancelando…' : (job.progress ?? '')) : '';
  els.cancel.hidden = !job.running;
  els.clear.hidden = job.running;

  els.jobItems.replaceChildren(
    ...job.items.map((item) => {
      const li = document.createElement('li');
      li.className = item.status;
      const status = document.createElement('span');
      status.className = 'status';
      status.textContent = `${STATUS_LABEL[item.status]}${item.pages ? ` (${item.pages} pág.)` : ''}`;
      const name = document.createElement('span');
      name.textContent = item.title ?? item.filename ?? item.url;
      li.append(status, name);
      if (item.message && item.status !== 'done') {
        const message = document.createElement('span');
        message.className = 'message';
        message.textContent = item.message;
        li.append(message);
      }
      return li;
    }),
  );
}

async function startExport(): Promise<void> {
  showError(null);
  const options = readOptions();
  let items: Extract<RuntimeMessage, { type: 'dpe:start' }>['items'];
  if (activeTab === 'current') {
    if (!currentTab?.id || !currentTab.url) return;
    items = [{ url: currentTab.url, tabId: currentTab.id, filename: els.filename.value.trim() || undefined }];
  } else {
    items = parseUrlList(els.urlList.value).urls.map((url) => ({ url }));
  }
  const response = (await chrome.runtime.sendMessage({ type: 'dpe:start', items, options })) as {
    ok: boolean;
    error?: string;
  };
  if (!response?.ok) showError(response?.error ?? 'No se pudo iniciar la exportación.');
}

async function init(): Promise<void> {
  const stored = await chrome.storage.local.get(['options', 'urlList', 'activeTab']);
  applyOptions({ ...DEFAULT_OPTIONS, ...(stored.options as Partial<ExportOptions> | undefined) });
  els.urlList.value = (stored.urlList as string | undefined) ?? '';
  selectTab((stored.activeTab as Tab | undefined) ?? 'current');
  updateListSummary();

  const { job } = await chrome.storage.session.get('job');
  renderJob(job as JobState | undefined);
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes.job) renderJob(changes.job.newValue as JobState | undefined);
  });

  els.tabs.forEach((button) => button.addEventListener('click', () => selectTab(button.dataset.tab as Tab)));
  document.querySelectorAll('input[name="format"]').forEach((radio) => radio.addEventListener('change', updatePdfVisibility));
  document.querySelector('.options')!.addEventListener('change', () => {
    void chrome.storage.local.set({ options: readOptions() });
  });
  els.urlList.addEventListener('input', () => {
    updateListSummary();
    void chrome.storage.local.set({ urlList: els.urlList.value });
  });
  els.exportButton.addEventListener('click', () => void startExport());
  els.cancel.addEventListener('click', () => void chrome.runtime.sendMessage({ type: 'dpe:cancel-job' }));
  els.clear.addEventListener('click', () => void chrome.runtime.sendMessage({ type: 'dpe:clear-job' }));

  await detectCurrentTab();
}

void init();
