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
  /** цена без НДС (колонка «Цена» документа) */
  price: number | null;
  /** ставка НДС, % (извлечена из документа; null — без НДС / не указана) */
  vatRate: number | null;
  /** закупочная цена с НДС (сумма с налогом / количество) */
  priceWithVat: number | null;
}

export interface MatchedSupplyRow extends SupplyRow {
  productId: string | null;
  productName: string | null;
  match: 'auto' | 'none';
}

// Сопоставление артикулов: поставщики часто смешивают латиницу и кириллицу-look-alike
const CYR_TO_LAT: Record<string, string> = { А: 'A', В: 'B', С: 'C', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', Т: 'T', У: 'Y', Х: 'X' };
export const normCodeKey = (s: string) => s.trim().replace(/\s+/g, '').toUpperCase().split('').map((ch) => CYR_TO_LAT[ch] || ch).join('');
export const normNameKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

// Обратная кириллицизация look-alike латиницы из кривых PDF ('AOC6ep6aHK' → 'АОСбербанк')
const LAT_TO_CYR: Record<string, string> = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У', a: 'а', c: 'с', e: 'е', k: 'к', o: 'о', p: 'р', x: 'х', '6': 'б' };
const latToCyr = (s: string) => s.split('').map((ch) => LAT_TO_CYR[ch] || ch).join('');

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
  // «с ндс» проверяем раньше «ндс»: «Сумма с НДС» не должна попасть в ставку
  withVat: /с\s*ндс|всего|итог/i,
  vat: /ндс|ставка/i,
};

interface ColMap { article: number; name: number; qty: number; price: number; vat: number; withVat: number }

export function parseSupplyXls(buffer: Buffer): SupplyParseResult {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  if (!wb.SheetNames.length) throw new Error('В файле нет листов');
  // лист с таблицей определим по строке заголовков ниже; пока берём первый
  let raw: unknown[][] = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
  if (!raw.length) throw new Error('Лист пуст');

  // Строка заголовков — ищем во всех листах книги, до 60 строк вглубь:
  // в счетах/накладных сверху идёт шапка (банк-реквизиты, «Поставщик», «Покупатель»),
  // таблица с заголовками начинается с ~10-й строки и ниже
  let cols: ColMap | null = null;
  let headerIdx = -1;
  for (const wsName of wb.SheetNames) {
    const sheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wsName], { header: 1, defval: '', raw: true });
    for (let i = 0; i < Math.min(sheet.length, 60); i++) {
      const row = (sheet[i] || []).map((c) => String(c ?? ''));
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
        raw = sheet;
        break;
      }
    }
    if (cols) break;
  }
  if (!cols || headerIdx < 0) {
    throw new Error('Не распознаны заголовки: нужны столбцы «Наименование», «Количество», «Цена» (и «Артикул»)');
  }

  // Поставщик из шапки файла: «Поставщик: ООО …» / «Продавец: …»
  // (название может быть в той же ячейке после двоеточия или в следующей непустой)
  let supplierOrg: string | null = null;
  for (let i = 0; i < Math.min(raw.length, 40); i++) {
    const cells = (raw[i] || []).map((c) => String(c ?? '').trim());
    for (let idx = 0; idx < cells.length; idx++) {
      const cell = cells[idx];
      const m = cell.match(/(?:поставщик|продавец)\s*[:.]\s*(.+)/i);
      if (m && m[1].trim().length >= 3) { supplierOrg = m[1].trim(); break; }
      if (/^\s*(?:поставщик|продавец)\s*[:.]?\s*$/i.test(cell)) {
        const next = cells.slice(idx + 1).find((x) => x.length >= 3);
        if (next) { supplierOrg = next; break; }
      }
    }
    if (supplierOrg) break;
  }

  // Реквизиты поставщика: ИНН/КПП/ОГРН/адрес из строки «Поставщик», банк — из блока реквизитов
  let supplierRequisites: SupplierRequisites | null = null;
  if (supplierOrg) {
    const inn = supplierOrg.match(/ИНН\s*(\d{10,12})/i)?.[1] || null;
    const kpp = supplierOrg.match(/КПП\s*(\d{9})/i)?.[1] || null;
    const ogrn = supplierOrg.match(/ОГРН\s*(\d{13})/i)?.[1] || null;
    let name = supplierOrg.split(/,\s*ИНН/i)[0].trim() || supplierOrg;
    if (/^["«].*["»]$/.test(name)) name = name.slice(1, -1); // снимаем только парные кавычки
    const addrM = supplierOrg.match(/КПП\s*\d{9},\s*(.+?)(?:,\s*тел\.?|$)/i);
    let bik: string | null = null;
    let account: string | null = null;
    let corrAccount: string | null = null;
    let bankName: string | null = null;
    const accounts: { value: string; row: number }[] = [];
    for (let i = 0; i < Math.min(raw.length, 45); i++) {
      const cells = (raw[i] || []).map((c) => String(c ?? '').trim()).filter((x) => x);
      for (let idx = 0; idx < cells.length; idx++) {
        const c = cells[idx];
        if (/^бик[.:]?$/i.test(c)) {
          const v = cells.slice(idx + 1).find((x) => /^\d{9}$/.test(x));
          if (v) bik = v;
        }
        if (/^сч\.?\s*№?$|^сч[её]т$/i.test(c)) {
          const v = cells.slice(idx + 1).find((x) => /^\d{20}$/.test(x));
          if (v) accounts.push({ value: v, row: i });
        }
        // название банка — ячейка со словом «банк», но не подпись («Банк получателя»)
        if (/банк/i.test(c) && !/получателя|плательщика|реквизит/i.test(c) && c.replace(/банк/gi, '').trim().length >= 2) {
          if (!bankName) bankName = c;
        }
      }
    }
    for (const a of accounts) {
      if (a.value.startsWith('30101')) { if (!corrAccount) corrAccount = a.value; }
      else if (!account) account = a.value;
    }
    if (!corrAccount && accounts.length >= 2) corrAccount = accounts[0].value;
    if (!account && accounts.length >= 2) account = accounts[1].value;
    supplierRequisites = {
      name, inn, kpp, ogrn,
      bik, account, corrAccount, bankName,
      legalAddress: addrM ? addrM[1].trim() : null,
    };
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
    // НДС: ставка из колонки «НДС %» (22%, «22», 0.22) или из названия
    let vatRate: number | null = null;
    const vatRaw = cols.vat >= 0 ? String(r[cols.vat] ?? '').trim() : '';
    if (vatRaw) {
      const vm = vatRaw.match(/(\d{1,2})/);
      if (vm) vatRate = Number(vm[1]);
    }
    if (vatRate == null && /ндс/i.test(name)) {
      const nm = name.match(/ндс\s*(\d{1,2})\s*%/i);
      if (nm) vatRate = Number(nm[1]);
    }
    // Закупочная цена с НДС: колонка «Сумма с НДС» / количество, иначе пересчёт
    let priceWithVat: number | null = null;
    const withVatSum = cols.withVat >= 0 ? toNum(r[cols.withVat]) : null;
    if (withVatSum != null && qty > 0) priceWithVat = withVatSum / qty;
    else if (price != null && vatRate != null) priceWithVat = price * (1 + vatRate / 100);
    rows.push({ article, name, quantity: qty, price, vatRate, priceWithVat });
  }
  return { rows, supplierOrg, supplierRequisites };
}

/* ================= PDF ================= */

// pdf-parse не сохраняет разметку таблиц и к тому же склеивает соседние
// колонки в один токен («796шт2.00300.76601.52Без»). Разбор ведём по потоку
// токенов: артикул → (№ п/п) → наименование → блок «796/шт + кол-во + цена»,
// который может быть как склеенным токеном, так и последовательностью.
const ARTICLE_FRAG_RE = /^[A-Z0-9_\-/().+]{2,}$/;
const ARTICLE_FINAL_RE = /^[A-Z0-9_\-/().+]{4,42}$/;
const NUM_TOKEN_RE = /^\d{1,6}(?:[.,]\d{1,2})?$/;
const NUM_GLUE_RE = /^\d+(?:[.,]\d+)?$/;
const UNIT_GLUE_RE = /^(?:796)?(?:шт\.?)?(\d+(?:[.,]\d{1,2})?)(\d+(?:[.,]\d{1,2})?)?/;
const TOTALS_RE = /всего|итого|к оплате/i;
const UUID_HEX_RE = /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i; // идентификаторы Диадок в подвале
const UNIT_TOKENS = new Set(['шт', 'шт.', '796']);
// Мусор, который никогда не бывает частью наименования (подвалы, НДС, ГТД)
const TAIL_SKIP_RE = /^(?:передан|через|диадок|страница|из|акциз\w*|без|гтд)$/i;
const TAIL_SKIP_ANY_RE = /%|китай|декларац|прослежив|GMT/i;

// Итоговая проверка кода: разделитель + латинская буква + цифра, без кириллицы.
// Отсекает мусор: «ИНН/КПП9715...», «Р/с», UUID, ГТД «10131020/31», телефоны.
function looksLikeArticle(t: string): boolean {
  if (!/^[A-Z0-9_\-/().+А-Яа-яЁё]{4,42}$/.test(t)) return false;
  if (!/[-_/()]/.test(t)) return false;
  if (!/[A-Z]/.test(t)) return false;
  if (!/\d/.test(t)) return false;
  // кириллица допустима только в смешанных кодах вида «OEMW1360A(С4)»;
  // «ИНН/КПП9715…» латиницы не содержат — отсекаются
  if (/[А-Яа-яЁё]/.test(t) && !(/[A-Z]/.test(t) && /\d/.test(t))) return false;
  return true;
}

// Токен может начинать следующий артикул (фрагмент с буквой и разделителем/цифрой)
function isArticleStart(t: string): boolean {
  return ARTICLE_FRAG_RE.test(t) && /[A-Z]/.test(t) && /[-_/()]|\d/.test(t);
}

// Реквизиты поставщика/продавца из документа (для карточки организации)
export interface SupplierRequisites {
  name: string | null;
  inn: string | null;
  kpp: string | null;
  ogrn: string | null;
  bik: string | null;
  /** расчётный счёт */
  account: string | null;
  /** корреспондентский счёт */
  corrAccount: string | null;
  bankName: string | null;
  legalAddress: string | null;
}

export interface SupplyParseResult {
  rows: SupplyRow[];
  supplierOrg: string | null;
  supplierRequisites: SupplierRequisites | null;
}

// «ПродавецООО "КЛОТИС ТРЕЙД"» → ООО "КЛОТИС ТРЕЙД" (реквизит (2) счёта-фактуры/УПД)
function extractSellerFromTokens(tokens: string[]): string | null {
  const idx = tokens.findIndex((t) => /продавец/i.test(t));
  if (idx < 0) return null;
  const parts: string[] = [];
  const first = tokens[idx].replace(/^продавец/i, '');
  if (first) parts.push(first);
  for (let k = idx + 1; k < Math.min(idx + 8, tokens.length); k++) {
    const t = tokens[k];
    if (/^\(\d+[а-я]?\)$/.test(t)) break; // маркер реквизита «(2)»
    if (/^[А-ЯЁA-Z0-9"«».,-]+$/i.test(t)) parts.push(t);
    else break;
  }
  let name = parts.join(' ').replace(/[",]+$/g, '').replace(/^[",]+/g, '').trim();
  if (((name.match(/"/g) || []).length % 2) === 1) name += '"'; // сохраняем парные кавычки
  return name.length >= 3 ? name : null;
}

// Реквизиты продавца из потока токенов УПД/счёт-фактуры:
// «ИНН/КПП 9715264583/771501001», «Р/с40702810338000146617.□АОСбербанк.БИК044525225.К/с30101810400000000225»
function extractRequisitesFromTokens(tokens: string[]): SupplierRequisites | null {
  const text = tokens.join(' ');
  const innKpp = text.match(/(\d{10,12})\s*\/\s*(\d{9})/);
  const inn = innKpp ? innKpp[1] : (text.match(/ИНН\s*[/.]?\s*(\d{10,12})/i)?.[1] || null);
  const kpp = innKpp ? innKpp[2] : (text.match(/КПП\s*[/.]?\s*(\d{9})/i)?.[1] || null);
  const ogrn = text.match(/ОГРН\s*(\d{13})/i)?.[1] || null;
  const bik = text.match(/(?:БИК|6HK|BИK|БNK|6ИK)\s*[.:]?\s*(\d{9})/i)?.[1] || null;
  const account = text.match(/[РP]\s*\/\s*[сc]\s*[.:]?\s*(\d{20})/i)?.[1] || null;
  const corrAccount = text.match(/[КK]\s*\/\s*[сc]\s*[.:]?\s*(\d{20})/i)?.[1] || null;
  const bankRaw = text.match(/[РP]\s*\/\s*[сc]\s*[.:]?\s*\d{20}[,\.\s□•]*([^.□\d]{2,40}?)[,\.\s]*(?:БИК|6HK|BИK|БNK)/i)?.[1];
  const bankName = bankRaw ? latToCyr(bankRaw.replace(/\s+/g, ' ')).trim() : null;
  // адрес продавца — токен вида «PoccnЯ,127254,MockBa,...» с индексом
  // адрес продавца — последовательность токенов от «Адрес» до маркера «(2а)»
  let legalAddress: string | null = null;
  const addrIdx = tokens.findIndex((t) => /^Адрес/i.test(t));
  if (addrIdx >= 0) {
    const parts: string[] = [];
    for (let k = addrIdx; k < Math.min(addrIdx + 30, tokens.length); k++) {
      const t = tokens[k];
      if (/^\(\d+[а-я]?\)$/.test(t)) break; // маркер реквизита «(2а)»
      parts.push(t);
    }
    const joined = latToCyr(parts.join(' ')).replace(/[\uFF0C]/g, ',').replace(/^Адрес/, '').trim();
    if (joined.length >= 8) legalAddress = joined;
  }
  const name = extractSellerFromTokens(tokens);
  if (!inn && !kpp && !bik && !account && !name) return null;
  return { name, inn, kpp, ogrn, bik, account, corrAccount, bankName, legalAddress };
}

export async function parseSupplyPdf(buffer: Buffer): Promise<SupplyParseResult> {
  const data = await pdfParse(buffer);
  const tokens = String(data.text || '').split(/\s+/).filter(Boolean);
  const supplierOrg = extractSellerFromTokens(tokens);
  const supplierRequisites = extractRequisitesFromTokens(tokens);
  const rows: SupplyRow[] = [];

  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (TOTALS_RE.test(t) && rows.length > 0) break; // «Всего к оплате» после таблицы (в заголовках тоже есть «– всего»)
    if (UUID_HEX_RE.test(t)) { i++; continue; }

    // Склейка фрагментов артикула («CRT-HP-CF» + «218A-GRFT»)
    let article = '';
    let j = i;
    while (j < tokens.length && ARTICLE_FRAG_RE.test(tokens[j]) && /[A-Z]/.test(tokens[j]) && !UUID_HEX_RE.test(tokens[j])) {
      article += tokens[j];
      j++;
    }
    // Бренд-префикс без цифр: «OEM» + «W1360A(С4)», «GP_TK-» + «1170»
    if (article && !/\d/.test(article) && j < tokens.length && /^(?=.*\d)[A-Z0-9_\-/().+А-Яа-яЁё]{2,}$/.test(tokens[j])) {
      article += tokens[j];
      j++;
    }
    if (!looksLikeArticle(article)) { i++; continue; }

    // Поиск блока единицы измерения: склеенный токен «796шт2.00...» или
    // отдельные «796»/«шт» в пределах ближайших токенов наименования
    const limit = Math.min(j + 40, tokens.length);
    let unitIdx = -1;
    let glued: RegExpMatchArray | null = null;
    for (let k = j; k < limit; k++) {
      const tk = tokens[k];
      if (UUID_HEX_RE.test(tk)) continue;
      if (/^796/i.test(tk) || /^шт/i.test(tk)) { // «796», «шт» или склейка «796шт2.00…»
        const g = tk.match(UNIT_GLUE_RE);
        if (g && g[1]) { unitIdx = k; glued = g; break; }
        if (UNIT_TOKENS.has(tk.toLowerCase())) { unitIdx = k; break; }
        continue;
      }
      if (UNIT_TOKENS.has(tk.toLowerCase())) { unitIdx = k; break; }
    }
    if (unitIdx < 0) { i++; continue; }

    // Наименование: ≥3 букв и ≥1 кириллического символа
    let nameStart = j;
    if (/^\d+$/.test(tokens[nameStart] || '')) nameStart++; // № п/п отдельным токеном
    const firstNameTok = tokens[nameStart] || '';
    if (!(/^\d+[A-Za-zА-Яа-яЁё]/.test(firstNameTok) || /^[A-Za-zА-Яа-яЁё(«]/.test(firstNameTok))) { i++; continue; }
    let name = tokens.slice(nameStart, unitIdx).join(' ');
    name = name.replace(/^\d+/, '').replace(/^[—–-]\s*/, '').replace(/\s+/g, ' ').trim();
    if (name.replace(/[^A-ZА-Яa-zа-я]/g, '').length < 3 || !/[А-Яа-яЁё]/.test(name)) { i++; continue; }

    // Количество и цена. Деньги в счетах — ровно 2 знака после запятой,
    // поэтому склейки вида «1.001588.741588.74» разбираются как 1.00 / 1588.74 / 1588.74.
    // Разорванные pdf-parse'ом числа сначала склеиваем обратно.
    let run = tokens[unitIdx].replace(/^(?:796)?(?:шт\.?)?/i, '');
    let after = unitIdx + 1;
    while (after < tokens.length && (run.match(/\d+(?:[.,]\d{2})?/g) || []).length < 3) {
      // pdf-parse рвёт длинные числа: «1.001» + «588.741588.74Без» — берём числовое начало токена
      const lead = (tokens[after].match(/^[\d.,]+/) || [])[0];
      if (!lead || !/\d/.test(lead)) break;
      run += lead;
      after++;
    }
    const nums = (run.match(/\d+(?:[.,]\d{2})?/g) || []).map((s) => toNum(s)!);
    const quantity = nums.length > 0 ? nums[0] : null;
    const price = nums.length > 1 ? nums[1] : null;
    if (quantity == null || price == null) { i++; continue; }

    // НДС из хвоста строки: «акциза22%132.33733.85156Китай…» — ставка, сумма
    // налога и стоимость с налогом (токены после чисел qty/price, ≤4 штук)
    let vatRate: number | null = null;
    let priceWithVat: number | null = null;
    for (let k = after; k < Math.min(after + 4, tokens.length); k++) {
      const tk = tokens[k];
      const vm = tk.match(/(\d{1,2})%/);
      if (!vm) continue;
      vatRate = Number(vm[1]);
      let merged = tk.slice(tk.indexOf('%') + 1);
      let k2 = k + 1;
      while ((merged.match(/\d+(?:[.,]\d{2})?/g) || []).length < 3 && k2 < Math.min(k + 3, tokens.length)) {
        const lead = (tokens[k2].match(/^[\d.,]+/) || [])[0];
        if (!lead || !/\d/.test(lead)) break;
        merged += lead;
        k2++;
      }
      const vatNums = (merged.match(/\d+(?:[.,]\d{2})?/g) || []).map((s) => toNum(s)!);
      if (vatNums.length >= 2 && quantity > 0) {
        // vatNums[0] — сумма налога, vatNums[1] — стоимость с налогом
        priceWithVat = vatNums[1] / quantity; // без округления: итог документа = сумма строк с точностью до копейки
      }
      break;
    }
    if (priceWithVat == null && price != null && vatRate != null) {
      priceWithVat = price * (1 + vatRate / 100);
    }

    const row: SupplyRow = { article, name, quantity, price, vatRate, priceWithVat };
    rows.push(row);

    // Хвост наименования: pdf-parse переносит часть названия за подвал страницы
    // («Передан через Диадок … Страница 1 из 4»). Собираем фрагменты до следующего артикула.
    let m = after;
    while (m < tokens.length) {
      const tk = tokens[m];
      if (TOTALS_RE.test(tk) && rows.length > 0) break;
      if (UUID_HEX_RE.test(tk) || TAIL_SKIP_RE.test(tk) || TAIL_SKIP_ANY_RE.test(tk) || NUM_TOKEN_RE.test(tk) || /\d[A-Za-zА-Яа-яЁё]/.test(tk) || tk.length < 2) { m++; continue; }
      if (isArticleStart(tk)) break; // начало следующей строки
      // бренд перед кодом: «OEM» + «W1360A(С4)» — тоже начало строки
      if (ARTICLE_FRAG_RE.test(tk) && /[A-Z]/.test(tk) && !/\d|[-_/()]/.test(tk) && /\d|[-_/()]/.test(tokens[m + 1] || '')) break;
      if (/[A-Za-zА-Яа-я]/.test(tk)) row.name = `${row.name} ${tk}`.replace(/\s+/g, ' ').trim();
      m++;
    }
    i = Math.max(m, after);
    if (m < tokens.length && TOTALS_RE.test(tokens[m])) break; // таблица закончилась
  }
  return { rows, supplierOrg, supplierRequisites };
}

/* ================= Вход по имени файла ================= */

export async function parseSupplyFile(buffer: Buffer, fileName: string): Promise<SupplyParseResult> {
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
  organization = '',
): Promise<(T & { productId: string | null; productName: string | null; match: 'auto' | 'none' })[]> {
  // 0) запомненные сопоставления этого поставщика — приоритетнее прочих правил
  const mappings = await prisma.supplierNomenclature.findMany({
    where: { organization },
    include: { product: { select: { id: true, name: true } } },
  });
  const bySupplierArticle = new Map<string, { id: string; name: string }>();
  for (const m of mappings) {
    const key = normCodeKey(m.article);
    if (key && !bySupplierArticle.has(key)) bySupplierArticle.set(key, { id: m.product.id, name: m.product.name });
  }
  const products = await prisma.product.findMany({
    where: { kind: 'product' },
    select: { id: true, name: true, article: true, sku: true },
    take: 20000,
  });
  const byCode = new Map<string, { id: string; name: string }>();
  const byName = new Map<string, { id: string; name: string }>();
  const allCodes: { key: string; rec: { id: string; name: string } }[] = [];
  for (const p of products) {
    const rec = { id: p.id, name: p.name };
    for (const code of [p.article, p.sku]) {
      const key = code ? normCodeKey(code) : '';
      if (key && !byCode.has(key)) byCode.set(key, rec);
      if (key && key.length >= 5) allCodes.push({ key, rec });
    }
    const nKey = normNameKey(p.name);
    if (nKey && !byName.has(nKey)) byName.set(nKey, rec);
  }
  return rows.map((r) => {
    const rowKey = r.article ? normCodeKey(r.article) : '';
    // 1) точное совпадение артикула/sku; 2) точное совпадение названия;
    // 3) вхождение кода: «CRT-HP-CF218A-GRFT» ↔ sku «CF218A» (как у человека)
    const supplierHit = rowKey ? bySupplierArticle.get(rowKey) : undefined;
    const codeHit = rowKey ? byCode.get(rowKey) : undefined;
    const nameHit = byName.get(normNameKey(r.name));
    let containsHit: { id: string; name: string } | undefined;
    if (!codeHit && !nameHit && rowKey.length >= 5) {
      containsHit = allCodes.find((c) => rowKey.includes(c.key) || c.key.includes(rowKey))?.rec;
    }
    const hit = supplierHit || codeHit || nameHit || containsHit;
    return { ...r, productId: hit?.id ?? null, productName: hit?.name ?? null, match: hit ? 'auto' : 'none' };
  });
}
