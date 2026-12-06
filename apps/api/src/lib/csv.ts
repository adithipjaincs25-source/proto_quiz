import { AppError } from '@/lib/errors.js';

const MAX_CSV_BYTES = 1_048_576; // 1 MB
const MAX_CSV_ROWS = 2000;
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes CSV/spreadsheet formula injection by prefixing dangerous leading characters
 * with a single quote.
 */
export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const headerLine = headers.map(sanitizeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(sanitizeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\n');
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export interface ParsedCsv {
  headers: string[];
  rows: Array<{ rowNumber: number; values: Record<string, string> }>;
}

export function parseStrictCsv(csvText: string, expectedHeaders: string[]): ParsedCsv {
  if (Buffer.byteLength(csvText, 'utf8') > MAX_CSV_BYTES) {
    throw new AppError(400, 'CSV_TOO_LARGE', 'CSV payload exceeds 1 MB limit');
  }

  const normalized = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) {
    throw new AppError(400, 'CSV_EMPTY', 'CSV payload is empty');
  }

  const lines = normalized.split('\n').filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    throw new AppError(400, 'CSV_NO_ROWS', 'CSV must include a header row and at least one data row');
  }

  if (lines.length - 1 > MAX_CSV_ROWS) {
    throw new AppError(400, 'CSV_TOO_MANY_ROWS', `CSV exceeds maximum of ${MAX_CSV_ROWS} rows`);
  }

  const headers = parseCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const missing = expectedHeaders.filter((h) => !headers.includes(h));
  const extra = headers.filter((h) => !expectedHeaders.includes(h));

  if (missing.length > 0 || extra.length > 0) {
    throw new AppError(
      400,
      'CSV_INVALID_COLUMNS',
      `CSV columns must exactly match: ${expectedHeaders.join(', ')}`,
      { missing, extra },
    );
  }

  const rows: ParsedCsv['rows'] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]!);
    if (cells.length !== headers.length) {
      throw new AppError(
        400,
        'CSV_COLUMN_MISMATCH',
        `Row ${i + 1} has ${cells.length} columns, expected ${headers.length}`,
      );
    }
    const values: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      values[headers[c]!] = cells[c]!;
    }
    rows.push({ rowNumber: i + 1, values });
  }

  return { headers, rows };
}
