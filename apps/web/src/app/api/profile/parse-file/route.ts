import { NextResponse } from 'next/server';
import { extractText } from 'unpdf';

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
    const isPdf =
      /\.pdf$/i.test(filename) || file.type === 'application/pdf';

    if (isPdf) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await extractText(bytes, { mergePages: true });
      const text = normalizeExtractedText(result.text ?? '');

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
        pageCount: result.totalPages ?? 1,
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
