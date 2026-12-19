import { paintStroke } from './brush';
import { drawGlyph, loadFace } from './data';
import { INK } from './sheet';
import { settings } from './store';
import { hanOf, type Piece } from './types';

const PAPER: Record<string, string> = { rice: '#f7f2e6', red: '#b3261b', stele: '#1d1c1a' };
/** Renders a saved piece as a finished sheet: columns right to left, no grid, seal at the lower left. */
export async function renderPiece(p: Piece, maxSide: number, withSeal = true): Promise<HTMLCanvasElement> {
  const n = [...p.chars].length, rows = p.rows, cols = Math.ceil(n / rows), seal = withSeal ? hanOf(settings.seal).slice(0, 4) : [];
  const side = seal.length ? 0.75 : 0.35, W = cols + 0.5 + side, H = rows + 1.1, cell = Math.min(maxSide / Math.max(W, H), 420);
  const c = document.createElement('canvas'); c.width = Math.round(W * cell); c.height = Math.round(H * cell);
  const x = c.getContext('2d')!; x.fillStyle = PAPER[p.paper] ?? PAPER.rice; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = x.strokeStyle = INK[p.paper as keyof typeof INK] ?? INK.rice;
  for (let i = 0; i < n; i++) for (const s of p.cells[i] ?? []) paintStroke(x, s, (side + cols - 1 - Math.floor(i / rows)) * cell, (0.55 + (i % rows)) * cell, cell);
  if (seal.length) {
    await loadFace('zhuan').catch(() => {});
    const s = cell * 0.44, sx = cell * 0.2, sy = c.height - cell * 0.6 - s;
    x.fillStyle = p.paper === 'red' ? '#f3cf7a' : '#b8281a'; x.beginPath(); x.roundRect(sx, sy, s, s, s * 0.08); x.fill();
    x.fillStyle = p.paper === 'red' ? '#b3261b' : '#f7f2e6';
    const k = seal.length === 1 ? 1 : 2, g = (s * 0.92) / k, o = s * 0.04;
    seal.forEach((ch, i) => { // read top to bottom, right column first
      const col = seal.length === 2 ? 0 : Math.floor(i / 2), row = i % 2, dx = k === 1 ? 0 : seal.length === 2 ? g / 2 : (1 - col) * g;
      drawGlyph(x, 'zhuan', ch, sx + o + dx - g * 0.08, sy + o + (k === 1 ? 0 : row * g) - g * 0.08, g * 1.16, false);
    });
  }
  return c;
}
