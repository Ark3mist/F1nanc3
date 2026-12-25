// pdf.js wrapper: bytes in, text lines out. Text only, nothing is rendered.

let loading;

/**
 * Both pdf.js halves run on the main thread on purpose. A dedicated worker
 * loaded from a URL takes its CSP from HTTP headers, which GitHub Pages cannot
 * set, so it would escape connect-src 'none'. Here the page policy applies.
 */
function loadPdfJs() {
  loading ??= import('../../vendor/pdfjs/pdf.worker.min.mjs')
    .then(() => import('../../vendor/pdfjs/pdf.min.mjs'));
  return loading;
}

export class PdfCancelled extends Error {}

/**
 * @param askPassword (wasWrong) => Promise<string|null>
 * @returns {Promise<string[][]>} lines per page
 */
export async function pdfToLines(data, askPassword) {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({
    data, isEvalSupported: false, useSystemFonts: false, disableFontFace: true,
    useWasm: false, stopAtErrors: false, verbosity: 0,
  });
  let cancelled = false;
  task.onPassword = async (update, reason) => {
    const pw = await askPassword?.(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    if (pw == null) { cancelled = true; task.destroy(); } else update(pw);
  };
  try {
    const doc = await task.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pages.push(itemsToLines(content.items));
      page.cleanup();
    }
    return pages;
  } catch (e) {
    if (cancelled) throw new PdfCancelled('Cancelled');
    throw e;
  } finally {
    if (!cancelled) task.destroy();
  }
}

/** Rebuild visual lines: PDFs store positioned fragments, not rows. */
export function itemsToLines(items) {
  const lines = [];
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const [, , , , x, y] = it.transform;
    const h = it.height || 8;
    let line = lines.find((l) => Math.abs(l.y - y) <= Math.max(2, h * 0.35));
    if (!line) lines.push(line = { y, parts: [] });
    line.parts.push({ x, end: x + it.width, str: it.str, h });
  }
  return lines.sort((a, b) => b.y - a.y).map(({ parts }) => {
    parts.sort((a, b) => a.x - b.x);
    let out = '';
    let end = null;
    for (const p of parts) {
      if (end != null && p.x - end > p.h * 0.15) out += ' ';
      out += p.str;
      end = p.end;
    }
    return out.replace(/\s+/g, ' ').trim();
  });
}
