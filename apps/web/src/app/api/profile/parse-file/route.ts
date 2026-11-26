import { NextResponse } from 'next/server';
import { getDocumentProxy } from 'unpdf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TEXT_EXT = /\.(txt|md|markdown|tex|latex)$/i;

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface TextRun {
  x: number;
  y: number;
  width: number;
  str: string;
}

async function extractMultilinePdfText(bytes: Uint8Array): Promise<{
  text: string;
  pageCount: number;
}> {
  const pdf = await getDocumentProxy(bytes);
  try {
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const runs: TextRun[] = [];

      for (const item of content.items) {
        if (!('str' in item) || !item.str) continue;
        const transform = Array.isArray(item.transform) ? item.transform : [];
        const x = typeof transform[4] === 'number' ? transform[4] : 0;
        const y = typeof transform[5] === 'number' ? transform[5] : 0;
        const width = typeof item.width === 'number' ? item.width : 0;
        if (!item.str.trim()) continue;
        runs.push({ x, y, width, str: item.str });
      }

      runs.sort((a, b) => b.y - a.y || a.x - b.x);

      const rows: { y: number; runs: TextRun[] }[] = [];
      for (const run of runs) {
        const lastRow = rows[rows.length - 1];
        if (lastRow && Math.abs(lastRow.y - run.y) <= 3.5) {
          lastRow.runs.push(run);
        } else {
          rows.push({ y: run.y, runs: [run] });
        }
      }

      const lines = rows
        .map((row) => {
          row.runs.sort((a, b) => a.x - b.x);
          let line = '';
          let prevEnd = 0;
          for (let i = 0; i < row.runs.length; i += 1) {
            const r = row.runs[i];
            if (!r) continue;
            if (i > 0) {
              const gap = r.x - prevEnd;
              if (gap > 1.5 && !line.endsWith(' ') && !r.str.startsWith(' ')) {
                line += ' ';
              }
            }
            line += r.str;
            prevEnd = r.x + r.width;
          }
          return line.replace(/\s+/g, ' ').trim();
        })
        .filter(Boolean);

      if (lines.length > 0) {
        pageTexts.push(lines.join('\n'));
      }
    }

    return {
      text: normalizeExtractedText(pageTexts.join('\n\n')),
      pageCount: pdf.numPages,
    };
  } finally {
    await pdf.destroy();
  }
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get('file');

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { message: 'Attach a resume file (.pdf, .txt, .md, or .tex) to parse.' },
        { status: 400 }
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { message: 'The uploaded file is empty.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { message: 'File exceeds the 5 MB upload limit.' },
        { status: 400 }
      );
    }

    const filename = file.name || 'resume';
    const isPdf = /\.pdf$/i.test(filename) || file.type === 'application/pdf';

    if (isPdf) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { text, pageCount } = await extractMultilinePdfText(bytes);

      if (!text) {
        return NextResponse.json(
          {
            message:
              'No selectable text found in this PDF (it may be a scanned image). Please export a text-based PDF or paste your resume text.',
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        filename,
        text,
        pageCount,
        charCount: text.length,
      });
    }

    if (!ALLOWED_TEXT_EXT.test(filename) && !file.type.startsWith('text/')) {
      return NextResponse.json(
        {
          message:
            'Unsupported file format. Please upload a .pdf, .txt, .md, or .tex file.',
        },
        { status: 400 }
      );
    }

    const text = normalizeExtractedText(await file.text());
    if (!text) {
      return NextResponse.json(
        { message: 'No readable text found in the uploaded file.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      filename,
      text,
      charCount: text.length,
    });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? `Failed to extract resume file: ${error.message}`
            : 'Failed to extract resume file.',
      },
      { status: 400 }
    );
  }
}
