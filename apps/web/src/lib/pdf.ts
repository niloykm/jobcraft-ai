import { sanitizeResumeMarkdown } from '@jobcraft/shared';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { brandConfig } from './brand';

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN_X = 46;
const MARGIN_TOP = 46;
const MARGIN_BOTTOM = 44;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

export interface AtsPdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
}

function sanitizeForWinAnsi(raw: string): string {
  return raw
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

function splitOversizedToken(
  token: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  if (font.widthOfTextAtSize(token, size) <= maxWidth) {
    return [token];
  }
  const chunks: string[] = [];
  let current = '';
  for (const char of token) {
    const candidate = current + char;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !current) {
      current = candidate;
    } else {
      chunks.push(current);
      current = char;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  const rawWords = text.split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return [];

  const words = rawWords.flatMap((word) =>
    splitOversizedToken(word, font, size, maxWidth)
  );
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

export async function buildAtsResumePdfBytes(
  markdown: string,
  metadata?: AtsPdfMetadata
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  if (metadata?.title) {
    pdfDoc.setTitle(sanitizeForWinAnsi(metadata.title));
  }
  if (metadata?.author) {
    pdfDoc.setAuthor(sanitizeForWinAnsi(metadata.author));
  }
  if (metadata?.subject) {
    pdfDoc.setSubject(sanitizeForWinAnsi(metadata.subject));
  }
  pdfDoc.setCreator(brandConfig.productName);
  pdfDoc.setProducer(`${brandConfig.productName} PDF Generator`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const colorPrimary = rgb(0.07, 0.09, 0.15);
  const colorBody = rgb(0.14, 0.17, 0.22);
  const colorMuted = rgb(0.32, 0.36, 0.43);
  const colorRule = rgb(0.82, 0.85, 0.89);

  let page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN_TOP;
    }
  };

  const normalizedMarkdown = sanitizeResumeMarkdown(markdown);
  const lines = normalizedMarkdown.replace(/\r\n/g, '\n').split('\n');
  let justDrewH1 = false;
  let currentSection = 'header';

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      y -= 4.5;
      justDrewH1 = false;
      continue;
    }

    if (line.startsWith('# ')) {
      const text = cleanInlineMarkdown(line.slice(2));
      const wrapped = wrapText(text, fontBold, 17, CONTENT_WIDTH);
      ensureSpace(wrapped.length * 21 + 8);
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
      const lower = heading.toLowerCase();
      if (lower.includes('experience')) currentSection = 'experience';
      else if (lower.includes('project')) currentSection = 'projects';
      else if (lower.includes('education')) currentSection = 'education';
      else if (lower.includes('skill')) currentSection = 'skills';
      else if (lower.includes('summary')) currentSection = 'summary';
      else currentSection = 'other';

      // Require space for heading + rule + at least 1 line below so headings are never orphaned
      ensureSpace(54);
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
        thickness: 0.75,
        color: colorRule,
      });
      y -= 13;
      continue;
    }

    if (line.startsWith('### ')) {
      justDrewH1 = false;
      const rawSubheading = line.slice(4).trim();
      const projectLinkMatch = rawSubheading.match(
        /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)(.*)$/i
      );

      if (projectLinkMatch) {
        const projName = cleanInlineMarkdown(projectLinkMatch[1] || '');
        const projUrl = sanitizeForWinAnsi(projectLinkMatch[2] || '');
        const techRaw = cleanInlineMarkdown(
          (projectLinkMatch[3] || '').replace(/^\s*\|\s*/, '')
        );
        const techSuffix = techRaw ? ` | ${techRaw}` : '';
        const nameWidth = fontBold.widthOfTextAtSize(projName, 10);
        const techWidth = techSuffix
          ? fontRegular.widthOfTextAtSize(techSuffix, 9)
          : 0;
        const urlWidth = fontOblique.widthOfTextAtSize(projUrl, 8.5);
        const leftTotal = nameWidth + techWidth;

        if (leftTotal + 16 + urlWidth <= CONTENT_WIDTH) {
          ensureSpace(34);
          y -= 2;
          page.drawText(projName, {
            x: MARGIN_X,
            y,
            size: 10,
            font: fontBold,
            color: colorPrimary,
          });
          if (techSuffix) {
            page.drawText(techSuffix, {
              x: MARGIN_X + nameWidth,
              y,
              size: 9,
              font: fontRegular,
              color: colorMuted,
            });
          }
          page.drawText(projUrl, {
            x: PAGE_WIDTH - MARGIN_X - urlWidth,
            y,
            size: 8.5,
            font: fontOblique,
            color: colorMuted,
          });
          y -= 13.5;
          continue;
        }

        const titleWrapped = wrapText(
          `${projName}${techSuffix}`,
          fontBold,
          10,
          CONTENT_WIDTH
        );
        const urlWrapped = wrapText(projUrl, fontOblique, 8.5, CONTENT_WIDTH);
        ensureSpace((titleWrapped.length * 13.5) + (urlWrapped.length * 11.5) + 18);
        y -= 2;
        if (leftTotal <= CONTENT_WIDTH) {
          page.drawText(projName, {
            x: MARGIN_X,
            y,
            size: 10,
            font: fontBold,
            color: colorPrimary,
          });
          if (techSuffix) {
            page.drawText(techSuffix, {
              x: MARGIN_X + nameWidth,
              y,
              size: 9,
              font: fontRegular,
              color: colorMuted,
            });
          }
          y -= 13;
        } else {
          for (const w of titleWrapped) {
            page.drawText(w, {
              x: MARGIN_X,
              y,
              size: 10,
              font: fontBold,
              color: colorPrimary,
            });
            y -= 13;
          }
        }
        for (const w of urlWrapped) {
          page.drawText(w, {
            x: MARGIN_X,
            y,
            size: 8.5,
            font: fontOblique,
            color: colorMuted,
          });
          y -= 11.5;
        }
        continue;
      }

      const parenMetaMatch = rawSubheading.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
      const innerMeta = parenMetaMatch?.[2]?.trim() || '';
      const hasMetaParen =
        Boolean(parenMetaMatch?.[1]) &&
        (currentSection === 'experience' ||
          /\d{4}|present|ongoing|current|remote|hybrid|on-?site|\|/i.test(innerMeta));

      if (hasMetaParen && parenMetaMatch) {
        const title = cleanInlineMarkdown(parenMetaMatch[1] || '');
        const meta = cleanInlineMarkdown(innerMeta);
        const titleWidth = fontBold.widthOfTextAtSize(title, 10);
        const metaWidth = fontOblique.widthOfTextAtSize(meta, 9);

        if (titleWidth + 16 + metaWidth <= CONTENT_WIDTH) {
          ensureSpace(34);
          y -= 2;
          page.drawText(title, {
            x: MARGIN_X,
            y,
            size: 10,
            font: fontBold,
            color: colorPrimary,
          });
          page.drawText(meta, {
            x: PAGE_WIDTH - MARGIN_X - metaWidth,
            y,
            size: 9,
            font: fontOblique,
            color: colorMuted,
          });
          y -= 13.5;
          continue;
        }

        const titleWrapped = wrapText(title, fontBold, 10, CONTENT_WIDTH);
        const metaWrapped = wrapText(meta, fontOblique, 9, CONTENT_WIDTH);
        ensureSpace((titleWrapped.length * 13.5) + (metaWrapped.length * 12) + 18);
        y -= 2;
        for (const w of titleWrapped) {
          page.drawText(w, {
            x: MARGIN_X,
            y,
            size: 10,
            font: fontBold,
            color: colorPrimary,
          });
          y -= 13;
        }
        for (const w of metaWrapped) {
          page.drawText(w, {
            x: MARGIN_X,
            y,
            size: 9,
            font: fontOblique,
            color: colorMuted,
          });
          y -= 12;
        }
        continue;
      }

      const pipeIdx = rawSubheading.indexOf(' | ');
      if (pipeIdx > 0) {
        const leftPart = cleanInlineMarkdown(rawSubheading.slice(0, pipeIdx));
        const rightPart = ` | ${cleanInlineMarkdown(rawSubheading.slice(pipeIdx + 3))}`;
        const leftWidth = fontBold.widthOfTextAtSize(leftPart, 10);
        const rightWidth = fontRegular.widthOfTextAtSize(rightPart, 9);
        if (leftWidth + rightWidth <= CONTENT_WIDTH) {
          ensureSpace(34);
          y -= 2;
          page.drawText(leftPart, {
            x: MARGIN_X,
            y,
            size: 10,
            font: fontBold,
            color: colorPrimary,
          });
          page.drawText(rightPart, {
            x: MARGIN_X + leftWidth,
            y,
            size: 9,
            font: fontRegular,
            color: colorMuted,
          });
          y -= 13.5;
          continue;
        }
      }

      const subheading = cleanInlineMarkdown(rawSubheading);
      const wrapped = wrapText(subheading, fontBold, 10, CONTENT_WIDTH);
      ensureSpace(wrapped.length * 14 + 18);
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

    const bulletMatch = rawLine.match(/^(\s*)[-*]\s+(.*)$/);
    if (bulletMatch) {
      justDrewH1 = false;
      const isNested = (bulletMatch[1]?.length ?? 0) >= 2;
      const bulletIndent = isNested ? 24 : 12;
      const dashX = isNested ? MARGIN_X + 13 : MARGIN_X + 2;
      const bulletMaxWidth = CONTENT_WIDTH - bulletIndent;
      const rawBulletBody = (bulletMatch[2] || '').trim();

      const boldPrefixMatch = rawBulletBody.match(/^\*\*([^*]+)\*\*(.*)$/);
      if (boldPrefixMatch?.[1]) {
        const boldText = cleanInlineMarkdown(boldPrefixMatch[1]);
        const rawRest = boldPrefixMatch[2] || '';
        const hasLeadingSpace = /^\s/.test(rawRest);
        const restClean = cleanInlineMarkdown(rawRest);
        const boldWidth = fontBold.widthOfTextAtSize(boldText, 9.5);

        if (boldWidth <= bulletMaxWidth) {
          const restWithLead = restClean
            ? `${hasLeadingSpace ? ' ' : ''}${restClean}`
            : '';

          let firstLineRest = '';
          let overflowWords: string[] = [];

          if (restWithLead) {
            const words = restClean.split(/\s+/).filter(Boolean);
            let current = '';
            for (let i = 0; i < words.length; i += 1) {
              const word = words[i] || '';
              const nextChunk =
                i === 0
                  ? `${hasLeadingSpace ? ' ' : ''}${word}`
                  : `${current} ${word}`;
              if (boldWidth + fontRegular.widthOfTextAtSize(nextChunk, 9.5) <= bulletMaxWidth) {
                current = nextChunk;
              } else {
                overflowWords = words.slice(i);
                break;
              }
            }
            firstLineRest = current;
          }

          const overflowLines =
            overflowWords.length > 0
              ? wrapText(overflowWords.join(' '), fontRegular, 9.5, bulletMaxWidth)
              : [];
          const totalLines = 1 + overflowLines.length;
          ensureSpace(totalLines * 13 + 2);

          page.drawText('-', {
            x: dashX,
            y,
            size: 9.5,
            font: fontBold,
            color: colorMuted,
          });
          page.drawText(boldText, {
            x: MARGIN_X + bulletIndent,
            y,
            size: 9.5,
            font: fontBold,
            color: colorPrimary,
          });
          if (firstLineRest) {
            page.drawText(firstLineRest, {
              x: MARGIN_X + bulletIndent + boldWidth,
              y,
              size: 9.5,
              font: fontRegular,
              color: colorBody,
            });
          }
          y -= 13;

          for (const extraLine of overflowLines) {
            page.drawText(extraLine, {
              x: MARGIN_X + bulletIndent,
              y,
              size: 9.5,
              font: fontRegular,
              color: colorBody,
            });
            y -= 13;
          }
          continue;
        }
      }

      const bulletContent = cleanInlineMarkdown(rawBulletBody);
      const wrapped = wrapText(bulletContent, fontRegular, 9.5, bulletMaxWidth);
      ensureSpace(wrapped.length * 13 + 2);
      wrapped.forEach((w, idx) => {
        if (idx === 0) {
          page.drawText('-', {
            x: dashX,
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

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function downloadPdfBytes(filename: string, bytes: Uint8Array): void {
  const normalizedBytes = new Uint8Array(bytes);
  const blob = new Blob([normalizedBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadAtsResumePdf(
  filename: string,
  markdown: string,
  metadata?: AtsPdfMetadata
): Promise<Uint8Array> {
  const pdfBytes = await buildAtsResumePdfBytes(markdown, metadata);
  downloadPdfBytes(filename, pdfBytes);
  return pdfBytes;
}
