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

// Фрагмент артикула: латиница/цифры/разделители без пробелов и без кириллицы.
// pdf-parse выдаёт таблицу потоком фрагментов («CRT-HP-CF», «218A-GRFT»), которые
// склеиваем обратно в код. Строки таблицы в таком потоке идут последовательно.
const ARTICLE_FRAG_RE = /^[A-Z0-9_\-/().+]{2,}$/;
const ARTICLE_FINAL_RE = /^[A-Z0-9_\-/().+]{4,42}$/;
const NUM_TOKEN_RE = /^\d{1,6}(?:[.,]\d{1,2})?$/;
const TOTALS_RE = /всего|итого|к оплате/i;
const UUID_HEX_RE = /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i; // идентификаторы Диадок в подвале
const UNIT_TOKENS = new Set(['шт', 'шт.', '796']);

// Итоговая проверка кода: разделитель + латинская буква + цифра, без кириллицы.
// Отсекает мусор: «ИНН/КПП9715...», «Р/с», UUID, ГТД «10131020/31», телефоны.
function looksLikeArticle(t: string): boolean {
  if (!ARTICLE_FINAL_RE.test(t)) return false;
  if (!/[-_/()]/.test(t)) return false;
  if (!/[A-Z]/.test(t)) return false;
  if (/[А-Яа-я]/.test(t)) return false;
  if (!/\d/.test(t)) return false;
  return true;
}

/**
 * Извлекает строки из текстового слоя PDF (счёт, счёт-фактура, УПД, накладная).
 * pdf-parse не сохраняет разметку таблиц, поэтому разбор ведём по потоку токенов:
 * артикул → (№ п/п) → наименование → «796/шт» → количество → цена.
 * Таблица заканчивается на «Всего / Итого / К оплате».
 */
export async function parseSupplyPdf(buffer: Buffer): Promise<SupplyRow[]> {
  const data = await pdfParse(buffer);
  const tokens = String(data.text || '').split(/\s+/).filter(Boolean);
  const rows: SupplyRow[] = [];

  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (TOTALS_RE.test(t)) break; // «Всего к оплате» — конец таблицы
    if (UUID_HEX_RE.test(t)) { i++; continue; }

    // Склейка фрагментов артикула («CRT-HP-CF» + «218A-GRFT»); каждый фрагмент
    // обязан содержать латинскую букву — иначе это № п/п или число из суммы.
    let article = '';
    let j = i;
    while (j < tokens.length && ARTICLE_FRAG_RE.test(tokens[j]) && /[A-Z]/.test(tokens[j]) && !UUID_HEX_RE.test(tokens[j])) {
      article += tokens[j];
      j++;
    }

    if (!looksLikeArticle(article)) { i++; continue; }

    // Маркер единицы измерения в пределах ближайших токенов наименования
    const limit = Math.min(j + 30, tokens.length);
    let unitIdx = -1;
    for (let k = j; k < limit; k++) {
      if (UNIT_TOKENS.has(tokens[k].toLowerCase())) { unitIdx = k; break; }
    }
    if (unitIdx < 0) { i++; continue; }

    // Наименование: ≥3 букв и ≥1 кириллического символа (защита от ложных
    // срабатываний на реквизитах до таблицы)
    let nameStart = j;
    if (/^\d+$/.test(tokens[nameStart] || '')) nameStart++; // № п/п отдельным токеном
    let name = tokens.slice(nameStart, unitIdx).join(' ');
    name = name.replace(/^\d+/, '').replace(/^[—–-]\s*/, '').replace(/\s+/g, ' ').trim();
    if (name.replace(/[^A-ZА-Яa-zа-я]/g, '').length < 3 || !/[А-Яа-яЁё]/.test(name)) { i++; continue; }

    // После «796» может идти «шт», затем строго два числа: количество и цена
    let p = unitIdx + 1;
    if (UNIT_TOKENS.has((tokens[p] || '').toLowerCase()) && !/^\d+$/.test(tokens[p] || '')) p++;
    if (!NUM_TOKEN_RE.test(tokens[p] || '') || !NUM_TOKEN_RE.test(tokens[p + 1] || '')) { i++; continue; }

    const quantity = toNum(tokens[p])!;
    const price = toNum(tokens[p + 1])!;
    rows.push({ article, name, quantity, price });
    i = p + 2; // хвост строки (сумма, НДС, страна, ГТД) пропускается как мусор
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
