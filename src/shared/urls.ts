const SUPPORTED_HOSTS = new Set(['drive.google.com', 'docs.google.com']);

export interface ParsedUrlList {
  urls: string[];
  invalid: string[];
}

/**
 * Normalizes a Drive/Docs link to the URL whose preview should be exported.
 * Returns null for anything outside drive.google.com / docs.google.com.
 */
export function normalizeDriveUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !SUPPORTED_HOSTS.has(url.hostname)) return null;

  const fileMatch = url.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([\w-]{10,})/);
  if (fileMatch) return previewUrl(fileMatch[1], url);

  const id = url.searchParams.get('id');
  if (url.hostname === 'drive.google.com' && id && /^[\w-]{10,}$/.test(id)) return previewUrl(id, url);

  return url.toString();
}

/** Keeps `resourcekey`, without which older shared links deny access. */
function previewUrl(id: string, source: URL): string {
  const preview = new URL(`https://drive.google.com/file/d/${id}/view`);
  const resourceKey = source.searchParams.get('resourcekey');
  if (resourceKey) preview.searchParams.set('resourcekey', resourceKey);
  return preview.toString();
}

export function parseUrlList(text: string): ParsedUrlList {
  const urls: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/[\s,]+/)) {
    const line = raw.trim();
    if (!line) continue;
    const normalized = normalizeDriveUrl(line);
    if (!normalized) {
      invalid.push(line);
      continue;
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    urls.push(normalized);
  }
  return { urls, invalid };
}

export function isSupportedTabUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return SUPPORTED_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}
