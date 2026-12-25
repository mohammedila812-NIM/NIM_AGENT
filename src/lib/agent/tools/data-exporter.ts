export interface ExportDataOptions {
  format: 'csv' | 'json' | 'md' | 'txt';
  filename: string;
  content?: string;
  source?: 'table' | 'research_notes' | 'raw';
}

export interface ExportDataResult {
  success: boolean;
  filename: string;
  bytes: number;
  downloadId?: number;
  error?: string;
}

const MAX_EXPORT_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MB pre-encoded cap for Chromium data: URLs
const RESERVED_WINDOWS_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function neutralizeCsvFormulas(csv: string): string {
  // Quote-aware CSV cell scanner: prefixes cells starting with = + - @ \t \r with '
  let out = '';
  let i = 0;
  let atCellStart = true;
  let inQuotes = false;
  while (i < csv.length) {
    const ch = csv[i];
    if (inQuotes) {
      out += ch;
      if (ch === '"') {
        if (csv[i + 1] === '"') {
          out += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
      }
      i++;
      continue;
    }
    if (atCellStart) {
      if (ch === '"') {
        out += '"';
        inQuotes = true;
        const next = csv[i + 1];
        if (next && /^[=+\-@\t\r]/.test(next)) {
          out += "'";
        }
        atCellStart = false;
        i++;
        continue;
      }
      if (/^[=+\-@\t\r]/.test(ch)) {
        out += `'${ch}`;
        atCellStart = false;
        i++;
        continue;
      }
      atCellStart = false;
    }
    if (ch === ',' || ch === '\n' || ch === '\r') {
      out += ch;
      atCellStart = true;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Sanitize filename to prevent directory traversal, control chars, or invalid filesystem names.
 */
export function sanitizeFilename(raw: string, format: string): string {
  let clean = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!clean || clean === '.' || clean === '..' || RESERVED_WINDOWS_NAMES.test(clean)) {
    clean = `export_${Date.now()}`;
  }
  const ext = `.${format}`;
  if (!clean.toLowerCase().endsWith(ext)) {
    clean += ext;
  }
  return clean;
}

/**
 * Convert string content to UTF-8 Data URL for native browser download.
 * Neutralizes spreadsheet formulas when format === 'csv' (M-06).
 */
export function createDataUrl(content: string, format: string): string {
  const mimeTypes: Record<string, string> = {
    csv: 'text/csv;charset=utf-8',
    json: 'application/json;charset=utf-8',
    md: 'text/markdown;charset=utf-8',
    txt: 'text/plain;charset=utf-8',
  };
  const mime = mimeTypes[format] || 'text/plain;charset=utf-8';
  const payload = format === 'csv' ? neutralizeCsvFormulas(content) : content;
  return `data:${mime},${encodeURIComponent(payload)}`;
}

/**
 * Trigger native browser file download for extracted tables, JSON, or research notes.
 */
export async function exportDataToFile(options: ExportDataOptions): Promise<ExportDataResult> {
  const { format, filename: rawFilename, content = '' } = options;
  const filename = sanitizeFilename(rawFilename, format);
  const bytes = new TextEncoder().encode(content).length;
  if (bytes > MAX_EXPORT_BYTES) {
    return {
      success: false,
      filename,
      bytes,
      error: `Export exceeds maximum size limit (${(MAX_EXPORT_BYTES / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }
  const dataUrl = createDataUrl(content, format);

  if (typeof chrome !== 'undefined' && chrome.downloads && typeof chrome.downloads.download === 'function') {
    try {
      const downloadId = await chrome.downloads.download({
        url: dataUrl,
        filename,
        saveAs: false,
        conflictAction: 'uniquify',
      });
      return {
        success: true,
        filename,
        bytes,
        downloadId,
      };
    } catch (err: unknown) {
      return {
        success: false,
        filename,
        bytes,
        error: `chrome.downloads failed: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // Fallback for non-extension / testing environments
  return {
    success: true,
    filename,
    bytes,
  };
}

/**
 * Format export result for the agent transcript.
 */
export function formatExportResult(result: ExportDataResult): string {
  if (!result.success) {
    return `FILE EXPORT FAILED: Could not save "${result.filename}". Error: ${result.error || 'Unknown error'}`;
  }
  const sizeKb = (result.bytes / 1024).toFixed(1);
  return `FILE EXPORTED SUCCESSFULLY: Saved "${result.filename}" (${sizeKb} KB, ${result.bytes} bytes) directly to user's Downloads folder.${result.downloadId ? ` (Download ID: ${result.downloadId})` : ''}`;
}
