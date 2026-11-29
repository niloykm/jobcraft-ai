import { markdownToPlainText } from '@jobcraft/shared';

function sanitizeWinAnsi(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/\u2014|\u2013/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u00B7/g, '|')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2022\u25E6\u25AA]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E]/g, '');
}

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars = 92): string[] {
  const clean = sanitizeWinAnsi(text).trim();
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      if (line) out.push(line);
      line = w.length > maxChars ? w.slice(0, maxChars) : w;
    }
  }
  if (line) out.push(line);
  return out;
}

/**
 * Generates a valid single-column, text-selectable PDF-1.4 document from
 * ATS resume markdown for Gmail draft attachments in split NestJS mode.
 */
export function buildSimpleAtsPdfBase64(markdown: string): string {
  const plain = markdownToPlainText(markdown);
  const rawLines = plain.split('\n');
  const wrappedLines: Array<{ text: string; isHeading: boolean }> = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      wrappedLines.push({ text: '', isHeading: false });
      continue;
    }
    const isHeading =
      /^(SUMMARY|EXPERIENCE|PROJECTS|TECHNICAL SKILLS|EDUCATION)$/.test(trimmed) ||
      wrappedLines.length === 0;
    for (const part of wrapLine(trimmed, isHeading ? 78 : 92)) {
      wrappedLines.push({ text: part, isHeading });
    }
  }

  const linesPerPage = 52;
  const pages: Array<Array<{ text: string; isHeading: boolean }>> = [];
  for (let i = 0; i < wrappedLines.length; i += linesPerPage) {
    pages.push(wrappedLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) {
    pages.push([{ text: 'Resume', isHeading: true }]);
  }

  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  );
  const fontBoldId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'
  );

  const pageIds: number[] = [];
  const pagesObjId = objects.length + pages.length * 2 + 1;

  for (const pageLines of pages) {
    const ops: string[] = [];
    let y = 746;
    for (const item of pageLines) {
      if (!item.text) {
        y -= 8;
        continue;
      }
      const fontName = item.isHeading ? 'F2' : 'F1';
      const fontSize = item.isHeading ? 11 : 9.5;
      ops.push(
        `BT /${fontName} ${fontSize} Tf 46 ${y} Td (${escapePdfLiteral(item.text)}) Tj ET`
      );
      y -= item.isHeading ? 15 : 13;
    }
    const stream = ops.join('\n');
    const contentId = addObj(
      `<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  const kids = pageIds.map((id) => `${id} 0 R`).join(' ');
  const actualPagesObjId = addObj(
    `<< /Type /Pages /Kids [${kids}] /Count ${pageIds.length} >>`
  );
  const catalogId = addObj(`<< /Type /Catalog /Pages ${actualPagesObjId} 0 R >>`);

  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let byteLen = Buffer.byteLength(chunks[0]!, 'utf8');

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(byteLen);
    const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(entry);
    byteLen += Buffer.byteLength(entry, 'utf8');
  }

  const xrefOffset = byteLen;
  const xrefLines = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets
      .slice(1)
      .map((off) => `${String(off).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ];
  chunks.push(...xrefLines);

  return Buffer.from(chunks.join(''), 'utf8').toString('base64');
}
