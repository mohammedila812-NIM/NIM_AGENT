/**
 * Lightweight zero-dependency CSV & JSON array table parser for WorkspacePanel.
 * Turns raw agent exports into interactive sortable/searchable grids with
 * 1-click Markdown table copy and clean CSV serialization.
 */

export interface ParsedDataTable {
  columns: string[];
  rows: string[][];
}

function parseCsvLine(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r') {
        // Skip CR, handle on LF
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function parseCsvTable(content: string): ParsedDataTable | null {
  const parsed = parseCsvLine(content.trim());
  if (parsed.length < 2) return null;
  const header = parsed[0].map((h, idx) => h.trim() || `Col ${idx + 1}`);
  if (header.length === 0) return null;

  const rows = parsed.slice(1).map((r) => {
    const normalized = header.map((_, i) => (r[i] ?? '').trim());
    return normalized;
  });

  return { columns: header, rows };
}

function stringifyCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function parseJsonTable(content: string): ParsedDataTable | null {
  try {
    const parsed = JSON.parse(content) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).rows)
      ? ((parsed as Record<string, unknown>).rows as unknown[])
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).items)
      ? ((parsed as Record<string, unknown>).items as unknown[])
      : null;

    if (!arr || arr.length === 0) return null;
    const objects = arr.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item));
    if (objects.length === 0) return null;

    const columnSet = new Set<string>();
    for (const obj of objects.slice(0, 200)) {
      for (const k of Object.keys(obj)) {
        columnSet.add(k);
      }
    }
    const columns = Array.from(columnSet);
    if (columns.length === 0) return null;

    const rows = objects.map((obj) => columns.map((c) => stringifyCell(obj[c])));
    return { columns, rows };
  } catch {
    return null;
  }
}

export function parseWorkspaceTable(path: string, content: string): ParsedDataTable | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.csv')) {
    return parseCsvTable(content);
  }
  if (lower.endsWith('.json')) {
    return parseJsonTable(content);
  }
  return null;
}

export function tableToMarkdown(table: ParsedDataTable, maxRows = 100): string {
  const safeCell = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const header = `| ${table.columns.map(safeCell).join(' | ')} |`;
  const divider = `| ${table.columns.map(() => '---').join(' | ')} |`;
  const body = table.rows.slice(0, maxRows).map((r) => `| ${r.map(safeCell).join(' | ')} |`);
  return [header, divider, ...body].join('\n');
}

export function tableToCsv(table: ParsedDataTable): string {
  const escapeCsv = (val: string) => {
    // Neutralize CSV formula injection (CWE-1236)
    const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = table.columns.map(escapeCsv).join(',');
  const lines = table.rows.map((r) => r.map(escapeCsv).join(','));
  return [header, ...lines].join('\n');
}
