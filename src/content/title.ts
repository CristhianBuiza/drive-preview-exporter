const EXTENSION_PATTERN = /\.(pdf|docx?|pptx?|odt|odp|rtf|txt)$/i;
const TITLE_SUFFIX = /\s+-\s+Google\s+(Drive|Docs|Documentos|Documents|Docs Editors).*$/i;
const GENERIC_TITLES = /^(my drive|mi unidad|google drive|shared with me|compartido conmigo|recent|recientes|starred|destacados|trash|papelera|home|inicio)$/i;

function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
}

/** Leaf elements near the top of the viewport whose text looks like a file name. */
function findHeaderFileName(): string | null {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const candidates: Array<{ text: string; top: number }> = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.trim() ?? '';
    if (text.length < 3 || text.length > 250 || !EXTENSION_PATTERN.test(text)) continue;
    const parent = node.parentElement;
    if (!parent || !isVisible(parent)) continue;
    const top = parent.getBoundingClientRect().top;
    if (top < -10 || top > 160) continue;
    candidates.push({ text, top });
  }
  candidates.sort((a, b) => a.top - b.top);
  return candidates[0]?.text ?? null;
}

function titleFromDocument(): string | null {
  const title = document.title.replace(TITLE_SUFFIX, '').trim();
  if (!title || GENERIC_TITLES.test(title)) return null;
  return title;
}

export function detectTitle(): string {
  const onFilePage = /\/file\/(?:u\/\d+\/)?d\//.test(location.pathname);
  const fromDocument = titleFromDocument();
  if (onFilePage && fromDocument) return fromDocument;
  return findHeaderFileName() ?? fromDocument ?? 'documento';
}
