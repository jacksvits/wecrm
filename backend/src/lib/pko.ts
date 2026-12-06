import PDFDocument from 'pdfkit';

export interface PkoData {
  number: string;
  date: string;
  dateShort: string;
  organization: string;
  payer: string;
  basis: string;
  amount: number;
  amountWords: string;
  attachment?: string;
  directorName?: string;
  directorPosition?: string;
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
  if (kopecks >= 100) { rubles += 1; kopecks = 0; }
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

export function formatDate(date: Date): string {
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export async function buildPkoPdf(data: PkoData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 0, info: { Title: `ПКО ${data.number}` } });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.registerFont('DejaVu', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
      doc.font('DejaVu');

      doc.image('/app/templates/pko-blank.png', 0, 0, { width: 595, height: 842 });

      const amount = data.amount.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const director = data.directorName || '';
      const orgParts = data.organization.trim().split(/\s+/);
      const shortOrganization = orgParts.length > 2
        ? `${orgParts[0]} ${orgParts[1]} ${orgParts.slice(2).map((part) => `${part.charAt(0)}.`).join('')}`
        : data.organization;

      const white = (x: number, y: number, w: number, h: number) => doc.rect(x, y, w, h).fill('#ffffff');
      const text = (value: string, x: number, y: number, size = 10, width = 100, align: PDFKit.Mixins.TextOptions['align'] = 'left') => {
        doc.fillColor('#000000').fontSize(size).text(value, x, y, { width, align, lineGap: 0 });
      };

      text(shortOrganization, 35, 100, 10, 240);
      text(shortOrganization, 390, 60, 8, 150);
      text(data.number, 235, 156, 8, 83, 'center');
      text(data.date, 318, 156, 8, 82, 'center');
      text(amount, 218, 207, 10, 65, 'center');
      text(data.payer, 85, 257, 11, 320);
      text(data.basis, 85, 266, 10, 330);
      text(amount, 105, 290, 11, 120);
      text(data.amountWords, 35, 302, 11, 370);
      text('В том числе: Без налога (НДС)', 35, 322, 11, 250);
      text(data.attachment || '', 110, 330, 10, 305);
      text(director, 250, 356, 10, 140, 'center');
      text(director, 250, 372, 10, 140, 'center');

      text(data.number, 386, 121, 8, 75, 'center');
      text(data.date, 475, 121, 8, 75, 'center');
      text(data.payer, 422, 154, 10, 138);
      text(data.basis, 435, 168, 8, 125);
      text(`${amount} руб.`, 450, 226, 10, 110, 'right');
      text(data.amountWords, 422, 281, 7, 150);
      text('Без налога (НДС)', 422, 315, 9, 138);
      text(data.date, 475, 324, 9, 75, 'center');
      text(director, 490, 379, 9, 70, 'center');

      doc.end();
    } catch (e) { reject(e); }
  });
}
