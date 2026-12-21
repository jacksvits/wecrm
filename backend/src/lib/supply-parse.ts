// Парсинг документов поступления (счёт / счёт-фактура / УПД / накладная)
// в строки оприходования. Поддержка: XLSX/XLS и текстовых PDF.
// Сопоставление строк с каталогом — по артикулу/sku, затем по точному названию
// (те же нормализации, что в импорте прайсов routes/products.ts).
import * as XLSX from 'xlsx';
import pdfParse from 'pdf-parse';

export interface SupplyRow {
  article: string;
  name: string;
  quantity: number;
  price: number | null;
}

export interface MatchedSupplyRow extends SupplyRow {
  productId: string | null;
  productName: string | null;
  match: 'auto' | 'none';
}

export const normCodeKey = (s: string) => s.trim().replace(/\s+/g, '').toUpperCase();
export const normNameKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

// «12 593», «12593,50», «12 590 руб.» и т.п. → число
function toNum(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  const s = String(v).trim().replace(/[\s\u00A0\u202F]/g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/* ================= XLSX ================= */

const HEADER_KEYWORDS: Record<keyof ColMap, RegExp> = {
  article: /артикул|код\s*товара|код\s*номенклатуры|^код$|арт\./i,
  name: /наименование|название|номенклатура|^\s*товар|работ,\s*услуг/i,
  qty: /количество|кол-во|объ[её]м/i,
  price: /цена|тариф/i,
};

interface ColMap { article: number; name: number; qty: number; price: number }

export function parseSupplyXls(buffer: Buffer): SupplyRow[] {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const wsName = wb.SheetNames[0];
  if (!wsName) throw new Error('В файле нет листов');
  const raw = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wsName], { header: 1, defval: '', raw: true });
  if (!raw.length) throw new Error('Лист пуст');

  // Строка заголовков — первая с совпадениями по названию и количеству/цене
  let cols: ColMap | null = null;
  let headerIdx = -1;
  for (let i = 0; i < Math.min(raw.length, 10); i++) {
    const row = (raw[i] || []).map((c) => String(c ?? ''));
    const map: Record<string, number> = {};
    let hits = 0;
    row.forEach((cell, idx) => {
      for (const [key, re] of Object.entries(HEADER_KEYWORDS)) {
        if (map[key] === undefined && re.test(cell.trim())) { map[key] = idx; hits++; break; }
      }
    });
    if (map.name !== undefined && (map.qty !== undefined || map.price !== undefined) && hits >= 2) {
      cols = map as unknown as ColMap;
      headerIdx = i;
      break;
    }
  }
  if (!cols || headerIdx < 0) {
    throw new Error('Не распознаны заголовки: нужны столбцы «Наименование», «Количество», «Цена» (и «Артикул»)');
  }

  const rows: SupplyRow[] = [];
  for (let i = headerIdx + 1; i < raw.length; i++) {
    const r = raw[i] || [];
    const cell = (idx: number) => (idx >= 0 && idx < r.length ? String(r[idx] ?? '').trim() : '');
    const name = cell(cols.name);
    const article = cell(cols.article);
    const qty = toNum(r[cols.qty]);
    const price = cols.price >= 0 ? toNum(r[cols.price]) : null;
    if (!name && !article) continue;
    if (/итого|всего|к оплате/i.test(name) && !qty) continue; // итоговые строки
    if (qty == null) continue;
    rows.push({ article, name, quantity: qty, price });
  }
  return rows;
}

/* ================= PDF ================= */

// Артикул поставщика: код с разделителями (CRT-HP-CF218A-GRFT, OEM W1360A(C4), GP_TK-1170)
const ARTICLE_RE = /^[A-ZА-Я0-9][A-ZА-Я0-9_\-/().+]*$/;
const NUM_TOKEN_RE = /^\d{1,6}(?:[.,]\d{1,2})?$/;
const SKIP_LINE_RE = /наименование|по\s*п\/п|сч[её]т-фактура|исправление|дата\s+отгрузки|подпись/i;
const TOTALS_RE = /всего|итого|к оплате/i;
const UNIT_TOKENS = new Set(['шт', 'шт.', '796']);

function looksLikeArticle(t: string): boolean {
  if (t.length < 3 || t.length > 42) return false;
  if (!ARTICLE_RE.test(t)) return false;
  if (!/[-_/()]/.test(t)) return false; // чисто числовые коды (796 и т.п.) — не артикулы
  return true;
}

function collectNumbers(tokens: string[], fromIdx: number): number[] {
  const nums: number[] = [];
  for (let i = fromIdx; i < tokens.length; i++) {
    let t = tokens[i];
    // иногда в PDF число разбивается пробелом: «601 . 52» / «2 . 00»
    if (t === '.' || t === ',') {
      const prev = tokens[i - 1];
      const next = tokens[i + 1];
      if (prev && next && NUM_TOKEN_RE.test(prev) && /^\d{1,2}$/.test(next)) { nums[nums.length - 1] = toNum(`${prev}.${next}`)!; i++; continue; }
      continue;
    }
    if (NUM_TOKEN_RE.test(t)) nums.push(toNum(t)!);
  }
  return nums;
}

/**
 * Извлекает строки из текстового слоя PDF.
 * Учитывает переносы наименований на следующую строку и итоговые блоки
 * (все суффиксные строки до «Всего к оплате» без маркера единицы
 * измерения присоединяются к наименованию последней строки).
 */
export async function parseSupplyPdf(buffer: Buffer): Promise<SupplyRow[]> {
  const data = await pdfParse(buffer);
  const lines = String(data.text || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  const rows: SupplyRow[] = [];
  let totalsSeen = false;

  for (const line of lines) {
    if (SKIP_LINE_RE.test(line) && !looksLikeArticle(line.split(' ')[0] || '')) continue;
    if (TOTALS_RE.test(line)) { totalsSeen = true; continue; }
    if (totalsSeen) continue;

    const tokens = line.split(' ').filter(Boolean);

    // Маркер единицы измерения (шт / код 796)
    const unitIdx = tokens.findIndex((t) => UNIT_TOKENS.has(t.toLowerCase()));

    // Артикул может состоять из нескольких токенов:
    // «CRT-HP-CF 218A-GRFT» (пробел в коде) или «OEM W1360A(C4)» (бренд без разделителя)
    let article = tokens[0] || '';
    let aIdx = 1;
    if (!looksLikeArticle(article) && tokens.length > 2 && /^[A-Z]{2,6}$/.test(article) && /[-_/()[\]0-9]/.test(tokens[1] || '')) {
      article = article + tokens[1];
      aIdx = 2;
    }
    while (aIdx < tokens.length && looksLikeArticle(tokens[aIdx]) && !NUM_TOKEN_RE.test(tokens[aIdx]) && /[0-9A-ZА-Я]/.test(tokens[aIdx])) {
      article += tokens[aIdx];
      aIdx++;
    }

    // Начало строки: артикул + маркер единицы + минимум два числа (кол-во, цена)
    if (looksLikeArticle(article) && unitIdx > aIdx) {
      const nums = collectNumbers(tokens, unitIdx + 1);
      if (nums.length >= 2) {
        let nameStart = aIdx;
        // следующий токен — порядковый номер строки
        if (NUM_TOKEN_RE.test(tokens[nameStart] || '') && tokens.length > nameStart + 1) nameStart++;
        const name = tokens.slice(nameStart, unitIdx).join(' ').replace(/^[—–-]\s*/, '').trim();
        rows.push({ article, name, quantity: nums[0], price: nums[1] });
        continue;
      }
    }

    // Продолжение наименования предыдущей строки (перенос в PDF)
    const last = rows[rows.length - 1];
    const hasLetters = /[A-ZА-Яa-zа-я]{3,}/.test(line);
    const trailingNums = collectNumbers(tokens, Math.max(0, tokens.length - 4));
    const isContinuation = last && hasLetters && unitIdx < 0 && trailingNums.length < 2;
    if (isContinuation) {
      last.name = `${last.name} ${line}`.replace(/\s+/g, ' ').trim();
    }
  }
  return rows;
}

/* ================= Вход по имени файла ================= */

export async function parseSupplyFile(buffer: Buffer, fileName: string): Promise<SupplyRow[]> {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (['xlsx', 'xls'].includes(ext)) return parseSupplyXls(buffer);
  if (ext === 'pdf') return parseSupplyPdf(buffer);
  throw new Error('Поддерживаются файлы XLSX, XLS и PDF');
}

/* ================= Сопоставление с каталогом ================= */

/**
 * Авто-сопоставление: точное совпадение артикула/sku (после нормализации),
 * затем точное совпадение названия.
 */
export async function matchSupplyRows<T extends { article: string; name: string }>(
  rows: T[],
  prisma: any,
): Promise<(T & { productId: string | null; productName: string | null; match: 'auto' | 'none' })[]> {
  const products = await prisma.product.findMany({
    where: { kind: 'product' },
    select: { id: true, name: true, article: true, sku: true },
    take: 20000,
  });
  const byCode = new Map<string, { id: string; name: string }>();
  const byName = new Map<string, { id: string; name: string }>();
  for (const p of products) {
    const rec = { id: p.id, name: p.name };
    for (const code of [p.article, p.sku]) {
      const key = code ? normCodeKey(code) : '';
      if (key && !byCode.has(key)) byCode.set(key, rec);
    }
    const nKey = normNameKey(p.name);
    if (nKey && !byName.has(nKey)) byName.set(nKey, rec);
  }
  return rows.map((r) => {
    const codeHit = r.article ? byCode.get(normCodeKey(r.article)) : undefined;
    const nameHit = byName.get(normNameKey(r.name));
    const hit = codeHit || nameHit;
    return { ...r, productId: hit?.id ?? null, productName: hit?.name ?? null, match: hit ? 'auto' : 'none' };
  });
}
