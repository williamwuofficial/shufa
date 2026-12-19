export type FaceId = 'kai' | 'yan' | 'xing' | 'cao' | 'ming' | 'li' | 'zhuan';
/** [x, y, pressure, ms since previous point] repeated; x and y in cell units, (0,0) = top left of the cell. */
export interface Stroke { w: number; dry: boolean; p: number[] }
export type Cells = Record<string, Stroke[]>;
/** [text with punctuation, pinyin separated by spaces, translation] */
export type Line = [string, string, string];
export interface Text { id: string; cat: string; zh: string; en: string; author: string; authorEn: string; era: string; note: string; lines: Line[] }
export interface Sheet { id: string; textId: string; face: FaceId; cells: Cells; updated: number }
export interface Piece { id: string; title: string; textId: string; face: FaceId; chars: string; cells: Cells; rows: number; paper: string; created: number }
export const isHan = (c: string) => /\p{Script=Han}/u.test(c) && c !== '々' && c !== '〇';
export const hanOf = (s: string) => [...s].filter(isHan);
