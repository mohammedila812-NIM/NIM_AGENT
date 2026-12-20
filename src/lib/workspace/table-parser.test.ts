import { describe, it, expect } from 'vitest';
import {
  parseCsvTable,
  parseJsonTable,
  parseWorkspaceTable,
  tableToMarkdown,
  tableToCsv,
} from './table-parser';

describe('workspace table parser', () => {
  it('parses RFC CSV including quoted commas and escapes', () => {
    const csv = 'Name,Price,Notes\n"Widget, Pro",$19.99,"Great ""deal"""\nBasic,$9.00,Simple';
    const table = parseCsvTable(csv);
    expect(table).not.toBeNull();
    expect(table!.columns).toEqual(['Name', 'Price', 'Notes']);
    expect(table!.rows[0]).toEqual(['Widget, Pro', '$19.99', 'Great "deal"']);
    expect(table!.rows[1]).toEqual(['Basic', '$9.00', 'Simple']);
  });

  it('parses JSON object arrays and wrapped { items: [...] }', () => {
    const json = JSON.stringify({
      items: [
        { model: 'llama-3.3', latencyMs: 120 },
        { model: 'gpt-5', latencyMs: 240, vision: true },
      ],
    });
    const table = parseJsonTable(json);
    expect(table).not.toBeNull();
    expect(table!.columns).toEqual(['model', 'latencyMs', 'vision']);
    expect(table!.rows[1]).toEqual(['gpt-5', '240', 'true']);
  });

  it('dispatches by extension and serializes to Markdown and CSV', () => {
    const table = parseWorkspaceTable('/data/out.csv', 'A,B\n1|2,3');
    expect(table).not.toBeNull();
    const md = tableToMarkdown(table!);
    expect(md).toContain('| 1\\|2 | 3 |');
    expect(tableToCsv(table!)).toContain('A,B');
  });
});
