import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface PkoData {
  number: string;
  date: string;              // ДД.ММ.ГГГГ
  dateShort: string;         // ДД.ММ.ГГГГ
  organization: string;
  payer: string;
  basis: string;
  amount: number;
  amountWords: string;
  attachment?: string;
}

const ONES_M = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const ONES_F = ['', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];

function tripleToWords(value: number, feminine = false): string {
  const parts: string[] = [];
  const hundreds = Math.floor(value / 100) % 10;
  const rest = value % 100;
  const tens = Math.floor(rest / 10) % 10;
  const ones = rest % 10;
  if (hundreds) parts.push(HUNDREDS[hundreds]);
  if (rest < 20) {
    if (rest) parts.push((feminine ? ONES_F : ONES_M)[rest]);
  } else {
    if (tens) parts.push(TENS[tens]);
    if (ones) parts.push((feminine ? ONES_F : ONES_M)[ones]);
  }
  return parts.join(' ');
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(n) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 19) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function amountToWords(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  let rubles = Math.floor(safe + 1e-9);
  let kopecks = Math.round((safe - rubles) * 100);
  if (kopecks >= 100) {
    rubles += 1;
    kopecks = 0;
  }

  const groups: Array<[number, string, string, string, boolean?]> = [
    [Math.floor(rubles / 1_000_000_000) % 1000, 'миллиард', 'миллиарда', 'миллиардов'],
    [Math.floor(rubles / 1_000_000) % 1000, 'миллион', 'миллиона', 'миллионов'],
    [Math.floor(rubles / 1000) % 1000, 'тысяча', 'тысячи', 'тысяч', true],
    [rubles % 1000, 'рубль', 'рубля', 'рублей'],
  ];

  const words: string[] = [];
  for (const [value, one, few, many, feminine] of groups) {
    if (!value) continue;
    words.push(tripleToWords(value, Boolean(feminine)));
    words.push(plural(value, one, few, many));
  }
  if (!words.length) words.push('ноль рублей');
  words.push(kopecks ? `${String(kopecks).padStart(2, '0')} ${plural(kopecks, 'копейка', 'копейки', 'копеек')}` : '00 копеек');

  const result = words.join(' ');
  return result.charAt(0).toUpperCase() + result.slice(1);
}

export function rtfEscape(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/[\u0080-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0)}?`);
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export async function buildPkoPdf(data: PkoData): Promise<Buffer> {
  const templatePath = path.resolve(process.cwd(), 'templates/pko.rtf');
  let rtf = await fs.readFile(templatePath, 'utf8');

  const replacements: Record<string, string> = {
    PKO_NUMBER: data.number,
    PKO_DATE: data.date,
    PKO_DATE_SHORT: data.dateShort,
    ORGANIZATION: data.organization,
    PKO_PAYER: data.payer,
    PKO_BASIS: data.basis,
    PKO_AMOUNT: data.amount.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    PKO_AMOUNT_WORDS: data.amountWords,
    PKO_ATTACHMENT: data.attachment || '',
  };

  for (const [key, value] of Object.entries(replacements)) {
    rtf = rtf.replace(new RegExp(`%%${key}%%`, 'g'), rtfEscape(value));
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pko-'));
  const rtfPath = path.join(tmpDir, `pko-${Date.now()}.rtf`);
  const pdfPath = rtfPath.replace(/\.rtf$/, '.pdf');
  try {
    await fs.writeFile(rtfPath, rtf, 'utf8');
    await execFileAsync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', tmpDir, rtfPath], {
      timeout: 60_000,
      maxBuffer: 10 * 1024 * 1024,
    });
    return await fs.readFile(pdfPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
