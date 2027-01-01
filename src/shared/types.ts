export type ExportFormat = 'pdf' | 'zip' | 'png';
export type PageSize = 'fit' | 'a3' | 'a4' | 'a5' | 'letter' | 'legal';
export type Orientation = 'auto' | 'portrait' | 'landscape';
/** `screen` captures what the viewer renders; the others request larger pages from Drive. */
export type Quality = 'screen' | 'high' | 'max';

export const QUALITY_WIDTH_PX: Record<Exclude<Quality, 'screen'>, number> = {
  high: 1600,
  max: 3200,
};

export interface ExportOptions {
  format: ExportFormat;
  quality: Quality;
  pageSize: PageSize;
  orientation: Orientation;
  /** Re-encode pages as JPEG inside the PDF to keep file size down. */
  compressPdf: boolean;
  /** Subfolder inside the browser's download directory. Empty = root. */
  folder: string;
}

export const DEFAULT_OPTIONS: ExportOptions = {
  format: 'pdf',
  quality: 'high',
  pageSize: 'fit',
  orientation: 'auto',
  compressPdf: true,
  folder: 'Drive Exports',
};

export type ItemStatus = 'pending' | 'running' | 'done' | 'error' | 'cancelled';

export interface JobItem {
  url: string;
  /** Set when exporting an already open tab instead of navigating to `url`. */
  tabId?: number;
  /** Overrides the detected document title. */
  filename?: string;
  status: ItemStatus;
  title?: string;
  pages?: number;
  message?: string;
}

export interface JobState {
  running: boolean;
  cancelRequested: boolean;
  items: JobItem[];
  current: number;
  progress?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface OutputFile {
  url: string;
  name: string;
}

export type ContentRequest =
  | { type: 'dpe:info' }
  | { type: 'dpe:export'; options: ExportOptions; filename?: string }
  | { type: 'dpe:cancel' }
  | { type: 'dpe:release' }
  | { type: 'dpe:anchor-download'; url: string; name: string };

export interface InfoResponse {
  title: string;
  pagesLoaded: number;
}

export type ExportResponse =
  | { ok: true; title: string; pages: number; files: OutputFile[] }
  | { ok: false; error: string };

export type RuntimeMessage =
  | { type: 'dpe:start'; items: Array<Pick<JobItem, 'url' | 'tabId' | 'filename'>>; options: ExportOptions }
  | { type: 'dpe:cancel-job' }
  | { type: 'dpe:clear-job' }
  | { type: 'dpe:progress'; text: string };
