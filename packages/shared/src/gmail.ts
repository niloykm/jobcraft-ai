export const GMAIL_COMPOSE_SCOPE = 'https://www.googleapis.com/auth/gmail.compose';
export const GOOGLE_IDENTITY_SCOPES = 'openid email profile';
export const GOOGLE_SIGNIN_SCOPES = `${GOOGLE_IDENTITY_SCOPES} ${GMAIL_COMPOSE_SCOPE}`;

export function hasGmailComposeScope(scope?: string): boolean {
  if (!scope) return false;
  return scope
    .split(/\s+/)
    .map((s) => s.trim())
    .includes(GMAIL_COMPOSE_SCOPE);
}

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? (bytes[i + 1] ?? 0) : 0;
    const b2 = hasB2 ? (bytes[i + 2] ?? 0) : 0;

    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triplet >> 18) & 0x3f];
    out += BASE64_ALPHABET[(triplet >> 12) & 0x3f];
    out += hasB1 ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : '=';
    out += hasB2 ? BASE64_ALPHABET[triplet & 0x3f] : '=';
  }
  return out;
}

function decodeBase64PrefixBytes(base64: string, maxChars = 12): number[] {
  const snippet = base64.slice(0, maxChars);
  const bytes: number[] = [];
  for (let i = 0; i + 3 < snippet.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(snippet[i] ?? '');
    const c1 = BASE64_ALPHABET.indexOf(snippet[i + 1] ?? '');
    const c2Char = snippet[i + 2] ?? '=';
    const c3Char = snippet[i + 3] ?? '=';
    const c2 = c2Char === '=' ? 0 : BASE64_ALPHABET.indexOf(c2Char);
    const c3 = c3Char === '=' ? 0 : BASE64_ALPHABET.indexOf(c3Char);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) break;

    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes.push((triplet >> 16) & 0xff);
    if (c2Char !== '=') bytes.push((triplet >> 8) & 0xff);
    if (c3Char !== '=') bytes.push(triplet & 0xff);
  }
  return bytes;
}

export function encodeMimeHeaderSubject(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  if (!clean) return 'Application';
  if (!/[^\x20-\x7E]/.test(clean)) {
    return clean;
  }

  const encoder = new TextEncoder();
  const encodedWords: string[] = [];
  let chunk = '';

  for (const ch of clean) {
    const candidate = chunk + ch;
    if (encoder.encode(candidate).length > 42 && chunk) {
      encodedWords.push(`=?UTF-8?B?${bytesToBase64(encoder.encode(chunk))}?=`);
      chunk = ch;
    } else {
      chunk = candidate;
    }
  }
  if (chunk) {
    encodedWords.push(`=?UTF-8?B?${bytesToBase64(encoder.encode(chunk))}?=`);
  }
  return encodedWords.join(' ');
}

export function sanitizeAttachmentFilename(filename?: string): string {
  const cleaned = sanitizeHeaderValue(filename || '')
    .replace(/^.*[\\/]/, '')
    .replace(/["'\\/:*?<>|]/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (!cleaned) return 'Tailored_Resume.pdf';
  if (/\.pdf$/i.test(cleaned)) {
    return cleaned.replace(/\.pdf$/i, '.pdf');
  }
  const stem = cleaned.replace(/\.[A-Za-z0-9]{1,8}$/, '');
  return `${stem || 'Tailored_Resume'}.pdf`;
}

export function normalizePdfBase64(pdfBase64: string): string {
  let stripped = pdfBase64
    .trim()
    .replace(/^data:application\/pdf[^,]*,/i, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  if (!stripped) {
    throw new Error('PDF attachment payload is empty.');
  }

  const mod = stripped.length % 4;
  if (mod === 1) {
    throw new Error('PDF attachment payload is not valid base64.');
  }
  if (mod > 0) {
    stripped = stripped.padEnd(stripped.length + (4 - mod), '=');
  }

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(stripped)) {
    throw new Error('PDF attachment payload contains invalid base64 characters.');
  }

  const padding = stripped.endsWith('==') ? 2 : stripped.endsWith('=') ? 1 : 0;
  const decodedBytes = (stripped.length * 3) / 4 - padding;
  if (decodedBytes < 8 || decodedBytes > 15 * 1024 * 1024) {
    throw new Error('PDF attachment size must be between 8 bytes and 15 MB.');
  }

  const headerBytes = decodeBase64PrefixBytes(stripped, 8);
  const headerAscii = String.fromCharCode(...headerBytes.slice(0, 5));
  if (headerAscii !== '%PDF-') {
    throw new Error('Attachment payload must be a valid PDF document.');
  }

  return stripped;
}

export function wrapBase64Lines(base64: string, lineLength = 76): string {
  const lines: string[] = [];
  for (let i = 0; i < base64.length; i += lineLength) {
    lines.push(base64.slice(i, i + lineLength));
  }
  return lines.join('\r\n');
}

export function buildGmailDraftUrl(messageId?: string): string {
  const trimmed = messageId?.trim();
  if (trimmed) {
    return `https://mail.google.com/mail/u/0/#drafts?compose=${encodeURIComponent(trimmed)}`;
  }
  return 'https://mail.google.com/mail/u/0/#drafts';
}

export interface BuildGmailDraftMimeInput {
  to?: string;
  subject: string;
  body: string;
  pdfBase64?: string;
  filename?: string;
  boundary?: string;
}

export function buildGmailDraftMimeMessage(input: BuildGmailDraftMimeInput): string {
  const safeTo = input.to ? sanitizeHeaderValue(input.to) : '';
  const safeSubject = encodeMimeHeaderSubject(input.subject);
  const normalizedBody = input.body.replace(/\r?\n/g, '\r\n');

  const headers: string[] = [];
  if (safeTo) {
    headers.push(`To: ${safeTo}`);
  }
  headers.push(`Subject: ${safeSubject}`);
  headers.push('MIME-Version: 1.0');

  if (input.pdfBase64?.trim()) {
    const cleanPdfBase64 = normalizePdfBase64(input.pdfBase64);
    const safeFilename = sanitizeAttachmentFilename(input.filename);
    const rawBoundary = input.boundary
      ? sanitizeHeaderValue(input.boundary).replace(/[^A-Za-z0-9_=-]/g, '_')
      : '';
    const boundary =
      rawBoundary ||
      `jobcraft_mime_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;

    return [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      normalizedBody,
      '',
      `--${boundary}`,
      `Content-Type: application/pdf; name="${safeFilename}"`,
      `Content-Disposition: attachment; filename="${safeFilename}"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrapBase64Lines(cleanPdfBase64),
      `--${boundary}--`,
    ].join('\r\n');
  }

  return [
    ...headers,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    normalizedBody,
  ].join('\r\n');
}

export function isValidSafeReturnPath(raw?: string): string {
  if (!raw) return '/packets';
  const cleaned = raw.replace(/[\r\n\0]+/g, '').trim();
  if (!cleaned.startsWith('/') || cleaned.startsWith('//') || cleaned.startsWith('/\\')) {
    return '/packets';
  }
  return cleaned;
}
