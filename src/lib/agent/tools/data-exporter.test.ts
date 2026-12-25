import { describe, it, expect } from 'vitest';
import { sanitizeFilename, createDataUrl, formatExportResult, exportDataToFile } from './data-exporter';
import { validateToolCall } from './schemas';

describe('Data Exporter Tool', () => {
  it('sanitizes filename and enforces extension', () => {
    expect(sanitizeFilename('my/dirty\\table?name', 'csv')).toBe('my_dirty_table_name.csv');
    expect(sanitizeFilename('report.json', 'json')).toBe('report.json');
    expect(sanitizeFilename('prices', 'md')).toBe('prices.md');
  });

  it('creates valid Data URL with correct mime type and utf-8 encoding', () => {
    const csvContent = 'Product,Price\nLaptop,999';
    const dataUrl = createDataUrl(csvContent, 'csv');
    expect(dataUrl).toContain('data:text/csv;charset=utf-8,');
    expect(decodeURIComponent(dataUrl.split(',')[1])).toBe(csvContent);
  });

  it('validates export_data schema with Zod', () => {
    const valid = {
      tool: 'export_data',
      format: 'csv',
      filename: 'deals.csv',
      content: 'Item,Price\nGPU,500',
    };
    const res = validateToolCall(valid);
    expect(res.success).toBe(true);
  });

  it('executes exportDataToFile and formats readable result', async () => {
    const result = await exportDataToFile({
      format: 'json',
      filename: 'products.json',
      content: JSON.stringify([{ name: 'MacBook', price: 1299 }]),
    });
    expect(result.success).toBe(true);
    expect(result.filename).toBe('products.json');

    const formatted = formatExportResult(result);
    expect(formatted).toContain('FILE EXPORTED SUCCESSFULLY');
    expect(formatted).toContain('products.json');
  });

  it('neutralizes CSV formulas, enforces size cap, and hardens sanitizeFilename (M-06)', async () => {
    const res = await exportDataToFile({
      format: 'csv',
      filename: '..\x00bad..',
      content: '=SUM(1,2),+cmd\n-100,@mention',
    });
    expect(res.success).toBe(true);
    expect(res.filename).not.toMatch(/\0|^\.\./);

    const url = createDataUrl('=SUM(1,2),+cmd\n-100,@mention', 'csv');
    const decoded = decodeURIComponent(url.split(',')[1]);
    expect(decoded).toContain("'=SUM(1,2)");
    expect(decoded).toContain("'+cmd");
    expect(decoded).toContain("'-100");
    expect(decoded).toContain("'@mention");

    const huge = await exportDataToFile({
      format: 'csv',
      filename: 'huge.csv',
      content: 'a'.repeat(2 * 1024 * 1024),
    });
    expect(huge.success).toBe(false);
    expect(huge.error).toMatch(/size|limit/i);
  });
});
