const KNOWN_EXTENSIONS = /\.(pdf|docx?|pptx?|odt|odp|rtf|txt)$/i;

export function sanitizeFilename(name: string, fallback = 'documento'): string {
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const truncated = cleaned.slice(0, 150).trim();
  return truncated || fallback;
}

export function stripKnownExtension(name: string): string {
  return name.replace(KNOWN_EXTENSIONS, '');
}

/** Turns a raw document title into a safe base name without extension. */
export function baseNameFromTitle(title: string): string {
  return sanitizeFilename(stripKnownExtension(title.trim()));
}

export function sanitizeFolder(folder: string): string {
  return folder
    .split(/[\\/]+/)
    .map((part) => sanitizeFilename(part, ''))
    .filter((part) => part && part !== '..')
    .join('/');
}

export function pageFileName(base: string, index: number, total: number): string {
  const width = Math.max(3, String(total).length);
  return `${base}_${String(index + 1).padStart(width, '0')}.png`;
}
