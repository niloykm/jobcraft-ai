import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 48;
const MARGIN_TOP = 50;
const MARGIN_BOTTOM = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

function sanitizeForWinAnsi(raw: string): string {
  return raw
    .replace(/\u2014|\u2013/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2022\u25E6\u25AA]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function cleanInlineMarkdown(raw: string): string {
  return sanitizeForWinAnsi(
    raw
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .trim()
  );
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = words[0] || '';

  for (let i = 1; i < words.length; i += 1) {
    const word = words[i] || '';
    const candidate = `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function buildAtsResumePdfBytes(markdown: string): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const colorPrimary = rgb(0.07, 0.09, 0.15);
  const colorBody = rgb(0.14, 0.17, 0.22);
  const colorMuted = rgb(0.32, 0.36, 0.43);
  const colorRule = rgb(0.84, 0.86, 0.9);

  let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN_TOP;
    }
  };

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let justDrewH1 = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      y -= 5;
      justDrewH1 = false;
      continue;
    }

    if (line.startsWith('# ')) {
      const text = cleanInlineMarkdown(line.slice(2));
      const wrapped = wrapText(text, fontBold, 17, CONTENT_WIDTH);
      ensureSpace(wrapped.length * 21 + 6);
      for (const w of wrapped) {
        page.drawText(w, {
          x: MARGIN_X,
          y,
          size: 17,
          font: fontBold,
          color: colorPrimary,
        });
        y -= 20;
      }
      justDrewH1 = true;
      continue;
    }

    if (line.startsWith('## ')) {
      justDrewH1 = false;
      const heading = cleanInlineMarkdown(line.slice(3)).toUpperCase();
      ensureSpace(26);
      y -= 6;
      page.drawText(heading, {
        x: MARGIN_X,
        y,
        size: 10.5,
        font: fontBold,
        color: colorPrimary,
      });
      y -= 4;
      page.drawLine({
        start: { x: MARGIN_X, y },
        end: { x: PAGE_WIDTH - MARGIN_X, y },
        thickness: 0.7,
        color: colorRule,
      });
      y -= 13;
      continue;
    }

    if (line.startsWith('### ')) {
      justDrewH1 = false;
      const subheading = cleanInlineMarkdown(line.slice(4));
      const wrapped = wrapText(subheading, fontBold, 10, CONTENT_WIDTH);
      ensureSpace(wrapped.length * 14 + 4);
      y -= 2;
      for (const w of wrapped) {
        page.drawText(w, {
          x: MARGIN_X,
          y,
          size: 10,
          font: fontBold,
          color: colorPrimary,
        });
        y -= 13.5;
      }
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      justDrewH1 = false;
      const bulletContent = cleanInlineMarkdown(line.replace(/^[-*]\s+/, ''));
      const bulletIndent = 12;
      const wrapped = wrapText(
        bulletContent,
        fontRegular,
        9.5,
        CONTENT_WIDTH - bulletIndent
      );
      ensureSpace(wrapped.length * 13 + 2);
      wrapped.forEach((w, idx) => {
        if (idx === 0) {
          page.drawText('-', {
            x: MARGIN_X + 2,
            y,
            size: 9.5,
            font: fontBold,
            color: colorMuted,
          });
        }
        page.drawText(w, {
          x: MARGIN_X + bulletIndent,
          y,
          size: 9.5,
          font: fontRegular,
          color: colorBody,
        });
        y -= 13;
      });
      continue;
    }

    const bodyText = cleanInlineMarkdown(line);
    const fontSize = justDrewH1 ? 9 : 9.5;
    const textColor = justDrewH1 ? colorMuted : colorBody;
    justDrewH1 = false;

    const wrapped = wrapText(bodyText, fontRegular, fontSize, CONTENT_WIDTH);
    ensureSpace(wrapped.length * 13 + 3);
    for (const w of wrapped) {
      page.drawText(w, {
        x: MARGIN_X,
        y,
        size: fontSize,
        font: fontRegular,
        color: textColor,
      });
      y -= 13;
    }
  }

  return pdfDoc.save();
}

export async function downloadAtsResumePdf(
  filename: string,
  markdown: string
): Promise<void> {
  const pdfBytes = await buildAtsResumePdfBytes(markdown);
  const normalizedBytes = new Uint8Array(pdfBytes);
  const blob = new Blob([normalizedBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
