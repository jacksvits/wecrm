// Инвентаризация по Excel: разбор файла и сопоставление строк с номенклатурой.
// Ничего не меняет в БД — только чтение и расчёт текущих остатков/разницы.
import * as XLSX from 'xlsx';
import { normCodeKey, normNameKey } from './supply-parse.js';
import { randomArticle } from './article.js';

export interface InventoryColumnMap {
  name: number;
  article: number;
  barcode: number;
  qty: number;
  price: number;
  unit: number;
}

export interface InventoryParsedRow {
  rowNumber: number; // 1-based номер строки листа Excel (для подписей)
  article: string;
  name: string;
  barcode: string;
  quantity: number;
  unit: string;
  price: number | null;
}

export interface InventoryParseResult {
  fileName?: string;
  sheetName: string;
  headerRow: number; // 0-based индекс строки заголовков
  headers: string[]; // подписи столбцов для ручного выбора
  maxCols: number;
  columnMap: InventoryColumnMap;
  needsMapping: boolean;
  rows: InventoryParsedRow[];
}

export interface InventoryMatchItem {
  key: string;
  productId: string | null;
  productName: string | null;
  article: string | null; // внутренний артикул CRM
  sku: string | null;
  barcode: string | null;
  unit: string;
  matchBy: 'manual' | 'barcode' | 'article' | 'name' | 'name_partial' | 'none';
  stockQty: number;
  docQty: number;
  diff: number; // docQty - stockQty
  price: number | null; // закупочная цена (для суммы документа)
  rowNumbers: number[]; // строки Excel, вошедшие в позицию
  alternatives: { id: string; name: string; article: string | null; sku: string | null }[];
}

export interface InventoryUnmatchedItem {
  key: string;
  name: string;
  article: string;
  barcode: string;
  unit: string;
  quantity: number;
  price: number | null;
  rowNumbers: number[];
  suggestions: { id: string; name: string; article: string | null; sku: string | null }[];
}

const normBarcode = (s: string) => String(s || '').trim().replace(/[\s-]+/g, '').toUpperCase();

export function roundQty(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

// Excel иногда хранит штрихкод/артикул как число — переводим без экспоненциальной записи
function cellText(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    if (Number.isInteger(v)) return v.toFixed(0);
    return String(v);
  }
  return String(v).trim().replace(/(\d+)\.0$/, '$1');
}

function cellQty(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  const s = String(v).trim().replace(/[\s\u00A0\u202F]/g, '').replace(',', '.').replace(/[^\d.-]/g, '');
  if (!s || s === '-' || s === '.') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

type ColKey = keyof InventoryColumnMap;
const EMPTY_MAP: InventoryColumnMap = { name: -1, article: -1, barcode: -1, qty: -1, price: -1, unit: -1 };

const HEADER_RES: Record<ColKey, RegExp[]> = {
  // Чем выше правило в списке — тем точнее совпадение заголовка
  barcode: [/^штрих\s*-?\s*код$/i, /^barcode$/i, /штрих\s*-?\s*код|^ean|^upc/i],
  article: [/^артикул$/i, /^арт\.?$/i, /артикул|код\s*товара|код\s*номенклатуры|^код$|^sku$|offer_?id/i],
  name: [/^(наименование|название|номенклатура|товар)$/i, /наименование|название|номенклатура|^\s*товар|позиция|описание\s*товара/i],
  qty: [/^(количество|кол-во|кол\.?|факт|фактически|остаток|уч[её]т)$/i, /фактическ.*(кол|остат)|количество.*(факт|документ|по\s+документу)/i, /количество|кол-во|остаток/i],
  price: [/^цена$/i, /цена(?!.*сумм)|закупочная\s*цена|стоимость\s*ед/i],
  unit: [/^(ед\.?\s*изм\.?|ед\.|единица)$/i, /ед\.?\s*изм|единица\s+изм/i],
};

function scoreHeaderRow(cells: string[]): { map: InventoryColumnMap; score: number } {
  const map: InventoryColumnMap = { ...EMPTY_MAP };
  const scores: Record<ColKey, number> = { name: 0, article: 0, barcode: 0, qty: 0, price: 0, unit: 0 };
  const clean = cells.map((c) => String(c ?? '').trim().replace(/\s+/g, ' '));

  // Проход по правилам от точных к широким, чтобы «Количество» не перехватывало «Количество в упаковке»
  for (const key of ['barcode', 'article', 'name', 'qty', 'unit', 'price'] as ColKey[]) {
    for (let ruleIdx = 0; ruleIdx < HEADER_RES[key].length; ruleIdx++) {
      if (map[key] !== -1) break;
      const re = HEADER_RES[key][ruleIdx];
      for (let col = 0; col < clean.length; col++) {
        const text = clean[col];
        if (!text || text.length > 60) continue;
        if (key === 'qty' && /сумма|цена|стоимость/i.test(text)) continue;
        if (re.test(text)) {
          map[key] = col;
          scores[key] = HEADER_RES[key].length - ruleIdx;
          break;
        }
      }
    }
  }
  const hits = (map.name >= 0 ? 1 : 0) + (map.article >= 0 ? 1 : 0) + (map.barcode >= 0 ? 1 : 0) + (map.qty >= 0 ? 2 : 0);
  const hasIdentity = map.name >= 0 || map.article >= 0 || map.barcode >= 0;
  const score = hasIdentity && map.qty >= 0
    ? hits * 10 + scores.name + scores.article + scores.barcode + scores.qty
    : 0;
  return { map, score };
}

function pickBestSheetAndHeader(wb: XLSX.WorkBook) {
  let best: { sheetName: string; raw: unknown[][]; headerRow: number; map: InventoryColumnMap; score: number } | null = null;
  for (const sheetName of wb.SheetNames) {
    const raw = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, defval: '', raw: true });
    for (let i = 0; i < Math.min(raw.length, 60); i++) {
      const row = (raw[i] || []).map((c) => String(c ?? ''));
      if (!row.some((c) => c.trim())) continue;
      const { map, score } = scoreHeaderRow(row);
      if (score > 0 && (!best || score > best.score)) {
        best = { sheetName, raw, headerRow: i, map, score };
      }
    }
  }
  if (best) return best;
  // Заголовки не распознаны: берём первый лист и первую непустую строку для ручного выбора
  const sheetName = wb.SheetNames[0];
  const raw = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, defval: '', raw: true });
  let headerRow = raw.findIndex((r) => (r || []).some((c) => String(c ?? '').trim()));
  if (headerRow < 0) headerRow = 0;
  return { sheetName, raw, headerRow, map: { ...EMPTY_MAP }, score: 0 };
}

export function parseInventoryXls(
  buffer: Buffer,
  manual?: { map?: Partial<InventoryColumnMap>; headerRow?: number; sheetName?: string; explicit?: boolean },
): InventoryParseResult {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  if (!wb.SheetNames.length) throw new Error('В файле нет листов');

  const auto = pickBestSheetAndHeader(wb);
  const useManual = !!manual?.explicit;
  const sheetName = useManual && manual?.sheetName && wb.SheetNames.includes(manual.sheetName)
    ? manual.sheetName
    : auto.sheetName;
  const raw = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, defval: '', raw: true });
  const headerRow = useManual && manual?.headerRow !== undefined && Number.isInteger(Number(manual.headerRow)) && Number(manual.headerRow) >= 0
    ? Number(manual.headerRow)
    : auto.headerRow;
  const map: InventoryColumnMap = useManual
    ? { ...EMPTY_MAP, ...manual.map }
    : auto.map;

  let maxCols = 0;
  for (const r of raw.slice(0, 200)) maxCols = Math.max(maxCols, (r || []).length);
  maxCols = Math.max(maxCols, ...Object.values(map).map((v) => Number(v) + 1), 1);

  const headerCells = (raw[headerRow] || []).map((c, idx) => {
    const t = cellText(c);
    return t || `Столбец ${idx + 1}`;
  });
  const headers = Array.from({ length: maxCols }, (_, i) => headerCells[i] || `Столбец ${i + 1}`);

  const hasIdentity = map.name >= 0 || map.article >= 0 || map.barcode >= 0;
  const needsMapping = !(map.qty >= 0 && hasIdentity);

  const rows: InventoryParsedRow[] = [];
  if (!needsMapping) {
    for (let i = headerRow + 1; i < raw.length; i++) {
      const r = raw[i] || [];
      const get = (col: number) => (col >= 0 ? r[col] : '');
      const name = map.name >= 0 ? cellText(get(map.name)) : '';
      const article = map.article >= 0 ? cellText(get(map.article)) : '';
      const barcode = map.barcode >= 0 ? cellText(get(map.barcode)) : '';
      const qtyRaw = get(map.qty);
      if (!name && !article && !barcode && !cellText(qtyRaw)) continue; // пустая строка
      // Строки итогов без кода/штрихкода пропускаем, чтобы не плодить «товары Итого»
      if (/^(итого|всего|итог\b)/i.test(name.trim()) && !article && !barcode) continue;
      if (!name && !article && !barcode) continue;
      const unit = map.unit >= 0 ? cellText(get(map.unit)).slice(0, 30) : '';
      const price = map.price >= 0 ? cellQty(get(map.price)) : null;
      rows.push({
        rowNumber: i + 1,
        name: name.slice(0, 500),
        article: article.slice(0, 200),
        barcode: barcode.slice(0, 100),
        quantity: roundQty(cellQty(qtyRaw) ?? 0),
        unit,
        price,
      });
    }
  }

  return {
    sheetName,
    headerRow,
    headers,
    maxCols,
    columnMap: map,
    needsMapping,
    rows,
  };
}

interface ProductRec {
  id: string;
  name: string;
  article: string | null;
  sku: string | null;
  barcode: string | null;
  unit: string | null;
  analogGroupId: string | null;
}

const brief = (p: ProductRec) => ({ id: p.id, name: p.name, article: p.article, sku: p.sku });

function nameTokens(s: string): string[] {
  return (normNameKey(s).match(/[a-zа-яё0-9]{2,}/gi) || []).filter((t) => !/^\d{1}$/.test(t));
}

// Оценка близости названий: доля общих значимых слов
function nameSimilarity(aTokens: string[], bTokens: string[]): number {
  if (!aTokens.length || !bTokens.length) return 0;
  const setB = new Set(bTokens);
  let common = 0;
  for (const t of new Set(aTokens)) if (setB.has(t)) common++;
  return common / Math.max(new Set(aTokens).size, new Set(bTokens).size);
}

export function warehouseDivisionWhere(division?: string | null) {
  if (division === 'production') return { OR: [{ division: 'production' }, { division: 'sale', ownProduction: true }] };
  if (division === 'sale') return { division: 'sale' };
  return {};
}

export async function matchInventoryRows(
  prisma: any,
  inputRows: { rowNumber?: number; article?: string; name?: string; barcode?: string; quantity?: number; unit?: string; price?: number | null; productId?: string | null }[],
  warehouse: { id: string; division?: string | null },
) {
  const where = { kind: 'product', ...warehouseDivisionWhere(warehouse.division) } as any;
  const products: ProductRec[] = await prisma.product.findMany({
    where,
    select: { id: true, name: true, article: true, sku: true, barcode: true, unit: true, analogGroupId: true },
    take: 50000,
  });
  const productById = new Map(products.map((p) => [p.id, p]));

  const byBarcode = new Map<string, ProductRec[]>();
  const byCode = new Map<string, ProductRec[]>();
  const byName = new Map<string, ProductRec[]>();
  const pushMap = (m: Map<string, ProductRec[]>, k: string, p: ProductRec) => {
    if (!k) return;
    const arr = m.get(k);
    if (arr) { if (!arr.some((x) => x.id === p.id)) arr.push(p); }
    else m.set(k, [p]);
  };
  for (const p of products) {
    const bKey = p.barcode ? normBarcode(p.barcode) : '';
    if (bKey.length >= 4) pushMap(byBarcode, bKey, p);
    for (const code of [p.article, p.sku]) {
      const cKey = code ? normCodeKey(code) : '';
      if (cKey) pushMap(byCode, cKey, p);
    }
    pushMap(byName, normNameKey(p.name), p);
  }

  const codeKeysList: { key: string; product: ProductRec }[] = [];
  for (const p of products) {
    for (const code of [p.sku, p.article]) {
      const key = code ? normCodeKey(code) : '';
      if (key.length >= 5) codeKeysList.push({ key, product: p });
    }
  }

  // Индекс по словам для быстрого частичного поиска по названию
  const byToken = new Map<string, ProductRec[]>();
  const tokensById = new Map<string, string[]>();
  for (const p of products) {
    const toks = nameTokens(p.name);
    tokensById.set(p.id, toks);
    for (const t of new Set(toks)) {
      if (t.length < 3) continue;
      const arr = byToken.get(t) || [];
      if (arr.length < 2000) arr.push(p);
      byToken.set(t, arr);
    }
  }

  const findCandidates = (row: { name?: string; article?: string; barcode?: string }): { product: ProductRec; matchBy: InventoryMatchItem['matchBy']; score: number }[] => {
    const bKey = row.barcode ? normBarcode(row.barcode) : '';
    if (bKey) {
      const hits = byBarcode.get(bKey);
      if (hits?.length) return hits.map((product) => ({ product, matchBy: 'barcode', score: 100 }));
    }
    const aKey = row.article ? normCodeKey(row.article) : '';
    if (aKey) {
      const hits = byCode.get(aKey);
      if (hits?.length) return hits.map((product) => ({ product, matchBy: 'article', score: 95 }));
      // В колонку «Артикул» иногда вставляют штрихкод
      if (/^\d{8,14}$/.test(row.article!.trim())) {
        const bcHits = byBarcode.get(normBarcode(row.article!));
        if (bcHits?.length) return bcHits.map((product) => ({ product, matchBy: 'barcode', score: 92 }));
      }
      // Артикул, вложенный в длинный код («Поставщик-Код»)
      if (aKey.length >= 5) {
        for (const c of codeKeysList) {
          if (aKey.includes(c.key) || c.key.includes(aKey)) {
            return [{ product: c.product, matchBy: 'article', score: 70 }];
          }
        }
      }
    }
    const nKey = row.name ? normNameKey(row.name) : '';
    if (nKey) {
      const exact = byName.get(nKey);
      if (exact?.length) return exact.map((product) => ({ product, matchBy: 'name', score: 90 }));
      const rowTokens = nameTokens(nKey);
      const candMap = new Map<string, ProductRec>();
      const longTokens = [...rowTokens].sort((a, b) => b.length - a.length).slice(0, 4);
      for (const t of longTokens) {
        for (const p of byToken.get(t) || []) candMap.set(p.id, p);
      }
      const scored: { product: ProductRec; matchBy: InventoryMatchItem['matchBy']; score: number }[] = [];
      for (const product of candMap.values()) {
        const sim = nameSimilarity(rowTokens, tokensById.get(product.id) || []);
        if (sim >= 0.5) scored.push({ product, matchBy: 'name_partial', score: Math.round(sim * 80) });
      }
      scored.sort((a, b) => b.score - a.score);
      return scored.slice(0, 5);
    }
    return [];
  };

  // Поиск похожих позиций для подсказок в несопоставленных строках (мягкий порог)
  const looseSuggestions = (name: string): ProductRec[] => {
    const rowTokens = nameTokens(name);
    if (!rowTokens.length) return [];
    const candMap = new Map<string, ProductRec>();
    for (const t of rowTokens.filter((x) => x.length >= 3).slice(0, 4)) {
      for (const p of byToken.get(t) || []) candMap.set(p.id, p);
    }
    return [...candMap.values()]
      .map((p) => ({ p, sim: nameSimilarity(rowTokens, tokensById.get(p.id) || []) }))
      .filter((x) => x.sim >= 0.3)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 4)
      .map((x) => x.p);
  };

  // 1) Сопоставляем каждую исходную строку
  const matchedGroups = new Map<string, { product: ProductRec; matchBy: InventoryMatchItem['matchBy']; docQty: number; rowNumbers: number[]; sampleName: string; unit: string; price: number | null }>();
  const unmatchedGroups = new Map<string, { name: string; article: string; barcode: string; unit: string; quantity: number; price: number | null; rowNumbers: number[]; suggestions: ProductRec[] }>();

  for (let idx = 0; idx < inputRows.length; idx++) {
    const r = inputRows[idx];
    const qty = roundQty(Number(r.quantity) || 0);
    let product: ProductRec | null = null;
    let matchBy: InventoryMatchItem['matchBy'] = 'none';
    let alternatives: ProductRec[] = [];

    if (r.productId === null) {
      // Явно сброшенная пользователем связь — считаем несопоставленной
    } else if (r.productId) {
      product = productById.get(String(r.productId)) || await prisma.product.findUnique({
        where: { id: String(r.productId) },
        select: { id: true, name: true, article: true, sku: true, barcode: true, unit: true, analogGroupId: true },
      });
      matchBy = 'manual';
    } else {
      const cands = findCandidates(r);
      if (cands.length) {
        product = cands[0].product;
        matchBy = cands[0].matchBy;
        alternatives = cands.slice(1).map((c) => c.product);
      }
    }

    if (product) {
      const gKey = product.id;
      const g = matchedGroups.get(gKey);
      if (g) {
        g.docQty = roundQty(g.docQty + qty);
        g.rowNumbers.push(Number(r.rowNumber) || idx + 1);
        if (g.price == null && r.price != null) g.price = Number(r.price);
      } else {
        matchedGroups.set(gKey, {
          product,
          matchBy,
          docQty: qty,
          rowNumbers: [Number(r.rowNumber) || idx + 1],
          sampleName: r.name || '',
          unit: product.unit || r.unit || 'шт',
          price: r.price != null && Number.isFinite(Number(r.price)) ? Number(r.price) : null,
        });
      }
    } else {
      const uKey = (r.article ? `a:${normCodeKey(r.article)}` : '') + (r.barcode ? `b:${normBarcode(r.barcode)}` : '') || `n:${normNameKey(r.name || '')}`;
      const g = unmatchedGroups.get(uKey);
      const sugg = !g ? looseSuggestions(r.name || r.article || '') : [];
      if (g) {
        g.quantity = roundQty(g.quantity + qty);
        g.rowNumbers.push(Number(r.rowNumber) || idx + 1);
        if (g.price == null && r.price != null) g.price = Number(r.price);
      } else {
        unmatchedGroups.set(uKey, {
          name: (r.name || r.article || r.barcode || '').trim(),
          article: (r.article || '').trim(),
          barcode: (r.barcode || '').trim(),
          unit: (r.unit || 'шт').trim() || 'шт',
          quantity: qty,
          price: r.price != null && Number.isFinite(Number(r.price)) ? Number(r.price) : null,
          rowNumbers: [Number(r.rowNumber) || idx + 1],
          suggestions: sugg,
        });
      }
    }
  }

  // 2) Остатки с учётом групп аналогов (физический баланс ведётся на держателе группы)
  const allMatchedProducts = [...matchedGroups.values()].map((g) => g.product);
  const groupIds = [...new Set(allMatchedProducts.map((p) => p.analogGroupId).filter(Boolean))] as string[];
  const groups = groupIds.length ? await prisma.productAnalogGroup.findMany({ where: { id: { in: groupIds } } }) : [];
  const holderByGroup = new Map<string, string>(groups.map((g: any) => [g.id, g.stockProductId]));
  const holderOf = (p: ProductRec) => (p.analogGroupId ? holderByGroup.get(p.analogGroupId) || p.id : p.id);
  const holderIds = [...new Set(allMatchedProducts.map(holderOf))];

  const balances = holderIds.length
    ? await prisma.stockBalance.findMany({ where: { warehouseId: warehouse.id, productId: { in: holderIds } }, select: { productId: true, quantity: true } })
    : [];
  const stockByHolder = new Map<string, number>(balances.map((b: any) => [b.productId, Number(b.quantity) || 0]));

  // 3) Закупочная цена из вида цен «Закупочная» (для суммы оприходования в документах)
  const matchedIds = [...matchedGroups.keys()];
  const priceByProduct = new Map<string, number>();
  if (matchedIds.length) {
    const purchType = await prisma.priceType.findFirst({
      where: { OR: [{ id: 'purch' }, { name: 'Закупочная' }, { label: 'Закупочная' }] },
      orderBy: { sortOrder: 'asc' },
      select: { id: true },
    });
    if (purchType) {
      const prices = await prisma.productPrice.findMany({
        where: { productId: { in: matchedIds }, priceTypeId: purchType.id },
        select: { productId: true, price: true },
      });
      for (const pr of prices) priceByProduct.set(pr.productId, Number(pr.price));
    }
  }

  const items: InventoryMatchItem[] = [...matchedGroups.entries()].map(([productId, g]) => {
    const p = g.product;
    const stockQty = roundQty(stockByHolder.get(holderOf(p)) ?? 0);
    const price = priceByProduct.has(productId) ? priceByProduct.get(productId)! : g.price;
    return {
      key: productId,
      productId,
      productName: p.name,
      article: p.article,
      sku: p.sku,
      barcode: p.barcode,
      unit: g.unit,
      matchBy: g.matchBy,
      stockQty,
      docQty: g.docQty,
      diff: roundQty(g.docQty - stockQty),
      price: price ?? null,
      rowNumbers: g.rowNumbers,
      alternatives: [], // заполняется ниже при необходимости
    };
  });

  // Альтернативы для автоматически сопоставленных позиций (если одно название встречается у нескольких карточек)
  for (const it of items) {
    const g = matchedGroups.get(it.productId!)!;
    if (g.matchBy === 'name' || g.matchBy === 'article' || g.matchBy === 'barcode') {
      const same = byName.get(normNameKey(g.product.name)) || [];
      it.alternatives = same.filter((p) => p.id !== it.productId).slice(0, 4).map(brief);
    }
  }
  items.sort((a, b) => (Math.abs(b.diff) > 0 ? 1 : 0) - (Math.abs(a.diff) > 0 ? 1 : 0) || a.productName!.localeCompare(b.productName!, 'ru'));

  const unmatched: InventoryUnmatchedItem[] = [...unmatchedGroups.entries()].map(([key, u]) => ({
    key,
    name: u.name,
    article: u.article,
    barcode: u.barcode,
    unit: u.unit,
    quantity: u.quantity,
    price: u.price,
    rowNumbers: u.rowNumbers,
    suggestions: u.suggestions.filter((s) => s.id).slice(0, 4).map(brief),
  }));

  return {
    items,
    unmatched,
    summary: {
      totalSourceRows: inputRows.length,
      matchedPositions: items.length,
      withDiff: items.filter((i) => Math.abs(i.diff) > 0.0001).length,
      matchedCount: items.filter((i) => Math.abs(i.diff) <= 0.0001).length,
      unmatchedPositions: unmatched.length,
    },
  };
}

export interface ApplyInventoryParams {
  warehouse: { id: string; name?: string; division?: string | null };
  items: {
    productId: string | null;
    name: string;
    article: string;
    barcode: string;
    unit: string;
    quantity: number;
    price: number | null;
    createNew: boolean;
  }[];
  docDate: Date;
  userId: string;
  baseComment?: string;
  fileLabel?: string;
}

// Транзакционное проведение инвентаризации на выбранном складе (вызывается внутри prisma.$transaction).
export async function applyInventoryToWarehouse(tx: any, params: ApplyInventoryParams) {
  const { warehouse, items: normalized, docDate, userId, baseComment = '', fileLabel = '' } = params;
  const whDiv = warehouse.division || 'sale';
  // Вид цен «Закупочная» — для оценки оприходования излишков и цены новых карточек
  const purchType = await tx.priceType.findFirst({
    where: { OR: [{ id: 'purch' }, { name: 'Закупочная' }, { label: 'Закупочная' }] },
    orderBy: { sortOrder: 'asc' },
    select: { id: true },
  });
  const purchTypeId: string | null = purchType?.id || null;

  let createdCount = 0;
  const createdNames: string[] = [];
  // resolved: существующая карточка, остаток которой нужно привести к targetQty
  const resolved: { productId: string; analogGroupId: string | null; name: string; unit: string; price: number | null; targetQty: number }[] = [];

  for (const item of normalized) {
    let product: any = null;
    if (item.productId) {
      product = await tx.product.findUnique({ where: { id: item.productId }, select: { id: true, name: true, unit: true, division: true, ownProduction: true, analogGroupId: true } });
      if (!product) throw new Error(`Товар не найден в каталоге (id ${item.productId})`);
      const pDiv = product.division || 'sale';
      const allowed = pDiv === whDiv || (pDiv === 'sale' && product.ownProduction && whDiv === 'production');
      if (!allowed) throw new Error(`Товар «${product.name}» относится к другому контуру — выберите подходящий склад или снимите выбор`);
    } else {
      // Защита от дублей при повторной отправке: если товар с таким штрихкодом/артикулом уже есть — выравниваем его
      if (item.barcode) {
        product = await tx.product.findFirst({ where: { kind: 'product', barcode: item.barcode }, select: { id: true, name: true, unit: true, division: true, ownProduction: true, analogGroupId: true } });
      }
      if (!product && item.article) {
        product = await tx.product.findFirst({ where: { kind: 'product', OR: [{ sku: item.article }, { article: item.article }] }, select: { id: true, name: true, unit: true, division: true, ownProduction: true, analogGroupId: true } });
      }
      if (!product && item.name) {
        product = await tx.product.findFirst({ where: { kind: 'product', name: item.name, division: whDiv === 'production' ? 'production' : 'sale' }, select: { id: true, name: true, unit: true, division: true, ownProduction: true, analogGroupId: true } });
      }
      // Если найденную таким образом карточку нельзя оприходовать на этот контур — не подменяем ею новую
      if (product) {
        const pDiv = product.division || 'sale';
        const allowed = pDiv === whDiv || (pDiv === 'sale' && product.ownProduction && whDiv === 'production');
        if (!allowed) product = null;
      }
    }

    if (product) {
      resolved.push({ productId: product.id, analogGroupId: product.analogGroupId, name: product.name, unit: product.unit || item.unit, price: item.price, targetQty: item.quantity });
      continue;
    }

    // Создаём новую карточку номенклатуры
    let article: string | null = null;
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = randomArticle();
      const exists = await tx.product.findUnique({ where: { article: candidate }, select: { id: true } });
      if (!exists) { article = candidate; break; }
    }
    if (!article) throw new Error('Не удалось сгенерировать уникальный внутренний артикул');
    let sku: string | null = item.article || null;
    if (sku) {
      const skuOwner = await tx.product.findUnique({ where: { sku }, select: { id: true } });
      if (skuOwner) sku = null; // точный SKU уже занят — оставляем его только в комментарии не надо, sku не ставим
    }
    const newName = item.name || item.article || `Товар ${item.barcode}`;
    const newDivision = whDiv === 'production' ? 'production' : 'sale';
    const created = await tx.product.create({
      data: {
        name: newName,
        article,
        sku,
        barcode: item.barcode || null,
        unit: item.unit || 'шт',
        kind: 'product',
        source: 'system',
        division: newDivision,
        ownProduction: false,
      },
      select: { id: true, name: true, unit: true, analogGroupId: true },
    });
    if (item.price != null && item.price > 0 && purchTypeId) {
      await tx.productPrice.create({ data: { productId: created.id, priceTypeId: purchTypeId, price: item.price } });
    }
    createdCount++;
    if (createdNames.length < 50) createdNames.push(created.name);
    resolved.push({ productId: created.id, analogGroupId: created.analogGroupId, name: created.name, unit: created.unit, price: item.price, targetQty: item.quantity });
  }

  // Группы аналогов: физический остаток живёт на держателе группы
  const groupIds = [...new Set(resolved.map((r) => r.analogGroupId).filter(Boolean))] as string[];
  const groups = groupIds.length ? await tx.productAnalogGroup.findMany({ where: { id: { in: groupIds } } }) : [];
  const holderByGroup = new Map<string, string>(groups.map((g: any) => [g.id, g.stockProductId]));
  const holderOf = (r: { productId: string; analogGroupId: string | null }) =>
    (r.analogGroupId && holderByGroup.get(r.analogGroupId)) || r.productId;

  // Закупочные цены для строк, где не задана цена в файле
  const repIds = [...new Set(resolved.map((r) => r.productId))] as string[];
  const purchPriceByProduct = new Map<string, number>();
  if (purchTypeId && repIds.length) {
    const pps = await tx.productPrice.findMany({ where: { productId: { in: repIds }, priceTypeId: purchTypeId }, select: { productId: true, price: true } });
    for (const p of pps) purchPriceByProduct.set(p.productId, Number(p.price));
  }

  // Объединяем цели по держателю остатка (если несколько карточек группы попали в файл)
  interface TargetAgg { holderId: string; lineProductId: string; name: string; targetQty: number; price: number | null }
  const targetByHolder = new Map<string, TargetAgg>();
  for (const r of resolved) {
    const hid = holderOf(r);
    const existing = targetByHolder.get(hid);
    const price = r.price != null ? r.price : (purchPriceByProduct.get(r.productId) ?? null);
    if (existing) {
      existing.targetQty = roundQty(existing.targetQty + r.targetQty);
      if (existing.price == null && price != null) existing.price = price;
    } else {
      targetByHolder.set(hid, { holderId: hid, lineProductId: r.productId, name: r.name, targetQty: r.targetQty, price });
    }
  }

  const holderIds = [...targetByHolder.keys()];
  const balances = holderIds.length
    ? await tx.stockBalance.findMany({ where: { warehouseId: warehouse.id, productId: { in: holderIds } }, select: { productId: true, quantity: true } })
    : [];
  const stockByHolder = new Map<string, number>(balances.map((b: any) => [b.productId, Number(b.quantity) || 0]));

  const deltas: { holderId: string; lineProductId: string; diff: number; targetQty: number; price: number | null }[] = [];
  for (const t of targetByHolder.values()) {
    const current = roundQty(stockByHolder.get(t.holderId) ?? 0);
    const diff = roundQty(t.targetQty - current);
    if (Math.abs(diff) > 0.0001) {
      deltas.push({ holderId: t.holderId, lineProductId: t.lineProductId, diff, targetQty: t.targetQty, price: t.price });
    }
  }

  const maxAgg = await tx.stockDocument.aggregate({ _max: { number: true } });
  let nextNumber = (maxAgg._max.number || 0) + 1;
  const createdDocs: { id: string; number: number; type: string; status: string; linesCount: number }[] = [];
  const movementRows: any[] = [];

  for (const docType of ['income', 'outcome'] as const) {
    const subset = deltas.filter((d) => (docType === 'income' ? d.diff > 0 : d.diff < 0));
    if (!subset.length) continue;
    const number = nextNumber++;
    const kindLabel = docType === 'income' ? 'излишки' : 'недостача';
    const docComment = [baseComment || `Инвентаризация (${kindLabel})`, fileLabel].filter(Boolean).join(' · ').slice(0, 500);
    const doc = await tx.stockDocument.create({
      data: {
        type: docType,
        number,
        date: docDate,
        warehouseId: warehouse.id,
        comment: docComment,
        userId,
        status: 'accepted',
        lines: {
          create: subset.map((d) => ({
            productId: d.lineProductId,
            quantity: roundQty(Math.abs(d.diff)),
            price: d.price,
          })),
        },
      },
      select: { id: true, number: true, type: true, status: true },
    });
    createdDocs.push({ ...doc, linesCount: subset.length });
    for (const d of subset) {
      movementRows.push({
        productId: d.lineProductId,
        warehouseId: warehouse.id,
        type: docType,
        quantity: roundQty(Math.abs(d.diff)),
        price: d.price,
        date: docDate,
        userId,
        comment: `Инвентаризация (док. №${number})${fileLabel ? ` · ${fileLabel}` : ''}`.slice(0, 300),
      });
    }
  }

  if (movementRows.length) await tx.stockMovement.createMany({ data: movementRows });
  for (const d of deltas) {
    await tx.stockBalance.upsert({
      where: { productId_warehouseId: { productId: d.holderId, warehouseId: warehouse.id } },
      create: { productId: d.holderId, warehouseId: warehouse.id, quantity: d.targetQty },
      update: { quantity: d.targetQty },
    });
  }

  return {
    createdProducts: createdCount,
    createdNames,
    adjustedPositions: deltas.length,
    unchangedPositions: targetByHolder.size - deltas.length,
    documents: createdDocs,
  };
}
