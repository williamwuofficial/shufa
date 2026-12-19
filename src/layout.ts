/** A page is a block of square cells, written top to bottom in columns that run right to left. */
export interface Layout { cell: number; rows: number; cols: number; x: number; y: number; per: number; beside: boolean }

export function layout(w: number, h: number, rows: number, beside: boolean, count = Infinity): Layout {
  const pad = 14, k = beside ? 2 : 1;
  const cell = Math.floor(Math.min((h - pad * 2) / rows, (w - pad * 2) / k));
  const cols = Math.max(1, Math.min(Math.ceil(count / rows), Math.floor((w - pad * 2) / (cell * k))));
  return { cell, rows, cols, beside, per: rows * cols, x: Math.round((w - cell * cols * k) / 2), y: Math.round((h - cell * rows) / 2) };
}
/** Top-left corner of writing cell i. With a model beside it, the model is one cell to the right. */
export function cellAt(l: Layout, i: number): [number, number] {
  const col = Math.floor(i / l.rows), row = i % l.rows, k = l.beside ? 2 : 1;
  return [l.x + (l.cols - 1 - col) * l.cell * k, l.y + row * l.cell];
}
export function hitCell(l: Layout, x: number, y: number): number {
  const k = l.beside ? 2 : 1, c = Math.floor((x - l.x) / (l.cell * k)), r = Math.floor((y - l.y) / l.cell);
  if (c < 0 || r < 0 || c >= l.cols || r >= l.rows) return -1;
  return (l.cols - 1 - c) * l.rows + r;
}
/** Characters per column for a finished piece: one verse per column if the verses are even, otherwise a tall-ish sheet. */
export function pieceRows(lines: string[], n: number): number {
  const len = new Set(lines.map((s) => [...s].length)), one = [...len][0];
  if (len.size === 1 && one >= 2 && one <= 14 && lines.length > 1) return one === 2 ? 4 : one;
  return n <= 5 ? n : Math.max(4, Math.min(28, Math.round(Math.sqrt(n * 1.25))));
}
