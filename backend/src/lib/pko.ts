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

      doc.image('/app/templates/pko-template.png', 0, 0, { width: 595, height: 842 });

      const amount = data.amount.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const director = data.directorName || '';
      const shortOrganization = data.organization.split(/\s+/).slice(0, 2).join(' ');

      const white = (x: number, y: number, w: number, h: number) => doc.rect(x, y, w, h).fill('#ffffff');
      const text = (value: string, x: number, y: number, size = 10, width = 100, align: PDFKit.Mixins.TextOptions['align'] = 'left') => {
        doc.fillColor('#000000').fontSize(size).text(value, x, y, { width, align, lineGap: 0 });
      };

      // Main organization
      white(35, 124, 240, 18); text(data.organization, 35, 126, 11, 240);
      // Receipt organization
      white(422, 78, 138, 18); text(shortOrganization, 422, 81, 9, 138);
      // Number/date
      white(235, 190, 83, 15); text(data.number, 235, 192, 9, 83, 'center');
      white(318, 190, 82, 15); text(data.date, 318, 192, 9, 82, 'center');
      // Amount in accounting table
      white(330, 258, 70, 17); text(amount, 330, 260, 11, 70, 'center');
      // Main payer/basis/sum words/attachment/signatures
      white(87, 281, 343, 16); text(data.payer, 87, 282, 11, 343);
      white(105, 296, 325, 29); text(data.basis, 105, 297, 10, 325);
      white(35, 349, 370, 17); text(data.amountWords, 35, 350, 11, 370);
      white(35, 368, 250, 15); text('В том числе: Без налога (НДС)', 35, 369, 11, 250);
      white(105, 388, 325, 16); text(data.attachment || '', 105, 389, 10, 325);
      white(250, 421, 140, 17); text(director, 250, 422, 10, 140, 'center');
      white(250, 450, 140, 17); text(director, 250, 451, 10, 140, 'center');

      // Receipt fields
      white(465, 130, 95, 15); text(data.number, 465, 132, 9, 95, 'center');
      white(465, 148, 95, 15); text(data.date, 465, 150, 9, 95, 'center');
      white(422, 174, 138, 17); text(data.payer, 422, 175, 10, 138);
      white(422, 205, 138, 33); text(data.basis, 422, 206, 8, 138);
      white(465, 245, 95, 16); text(`${amount} руб.`, 465, 246, 10, 95, 'right');
      white(422, 286, 138, 29); text(data.amountWords, 422, 287, 9, 138);
      white(465, 360, 95, 15); text(data.date, 465, 361, 10, 95, 'center');
      white(495, 424, 65, 28); text(director, 495, 425, 9, 65, 'center');

      doc.end();
    } catch (e) { reject(e); }
  });
}
