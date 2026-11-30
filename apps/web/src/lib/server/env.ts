import { existsSync, readFileSync } from 'fs';
import { dirname, resolve } from 'path';

let defaultEnvLoaded = false;

export function parseEnvContent(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice('export '.length).trimStart()
      : trimmed;

    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    const rawValue = withoutExport.slice(eqIdx + 1).trim();
    let value = '';

    if (rawValue.startsWith('"')) {
      let endIdx = -1;
      for (let i = 1; i < rawValue.length; i += 1) {
        if (rawValue[i] === '"' && rawValue[i - 1] !== '\\') {
          endIdx = i;
          break;
        }
      }
      const inner = endIdx >= 0 ? rawValue.slice(1, endIdx) : rawValue.slice(1);
      value = inner
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    } else if (rawValue.startsWith("'")) {
      const endIdx = rawValue.indexOf("'", 1);
      value = endIdx >= 0 ? rawValue.slice(1, endIdx) : rawValue.slice(1);
    } else {
      value = rawValue.replace(/\s+#.*$/, '').trim();
    }

    result[key] = value;
  }

  return result;
}

export function findMonorepoRoot(startDir = process.cwd()): string {
  let current = resolve(startDir);
  for (let depth = 0; depth <= 4; depth += 1) {
    if (existsSync(resolve(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return resolve(startDir);
}

/**
 * Loads `.env.local` and `.env` from both the app working directory and the
 * monorepo root in priority order, without overwriting non-empty `process.env`
 * values or letting blank placeholders (`KEY=`) shadow real credentials.
 */
export function loadMonorepoRootEnv(startDir?: string): void {
  const cwd = resolve(startDir ?? process.cwd());
  const repoRoot = findMonorepoRoot(cwd);

  const candidates = Array.from(
    new Set([
      resolve(cwd, '.env.local'),
      resolve(cwd, '.env'),
      resolve(repoRoot, '.env.local'),
      resolve(repoRoot, '.env'),
    ])
  );

  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const parsed = parseEnvContent(readFileSync(filePath, 'utf8'));
      for (const [key, value] of Object.entries(parsed)) {
        if (!value.trim()) continue;
        if (!process.env[key]?.trim()) {
          process.env[key] = value;
        }
      }
    } catch {
      // ignore unreadable env files
    }
  }

  if (startDir === undefined) {
    defaultEnvLoaded = true;
  }
}

export function ensureEnvLoaded(): void {
  if (defaultEnvLoaded || process.env.JOBCRAFT_DISABLE_DOTENV === '1') return;
  loadMonorepoRootEnv();
}
