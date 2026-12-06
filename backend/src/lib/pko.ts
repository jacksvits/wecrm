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

function line(doc: PDFKit.PDFDocument, x1: number, y1: number, x2: number, y2: number) {
  doc.moveTo(x1, y1).lineTo(x2, y2).stroke();
}

export async function buildPkoPdf(data: PkoData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, info: { Title: `ПКО ${data.number}` } });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const W = 842;
      const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
      doc.registerFont('DejaVu', font);
      doc.font('DejaVu');
      doc.lineWidth(1);

      let y = 42;
      doc.fontSize(18).text('ПРИХОДНЫЙ КАССОВЫЙ ОРДЕР', 36, y, { align: 'center', width: W - 72 });
      y += 32;
      doc.fontSize(11).text(`№ ${data.number}`, W - 220, y, { width: 180, align: 'left' });
      doc.text(`Дата: ${data.date}`, W - 220, y + 18, { width: 180, align: 'left' });
      doc.text('Код по ОКУД: 0310001', 36, y, { width: 180 });
      doc.text(data.organization, 250, y, { width: 330, align: 'center' });
      line(doc, 250, y + 17, 580, y + 17);
      doc.fontSize(9).text('(организация)', 250, y + 19, { width: 330, align: 'center' });

      y = 132;
      doc.fontSize(12).text('Принято от:', 36, y);
      doc.text(data.payer, 140, y, { width: 580 });
      line(doc, 140, y + 17, 720, y + 17);
      doc.fontSize(9).text('(прописью)', 140, y + 19, { width: 580, align: 'center' });

      y = 184;
      doc.fontSize(12).text('Основание:', 36, y);
      doc.text(data.basis, 140, y, { width: 580 });
      line(doc, 140, y + 17, 720, y + 17);

      y = 236;
      const amountText = data.amount.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      doc.fontSize(12).text('Сумма:', 36, y);
      doc.text(`${amountText} руб.`, 140, y, { width: 220 });
      doc.text(data.amountWords, 370, y, { width: 350 });
      line(doc, 140, y + 17, 360, y + 17);
      line(doc, 370, y + 17, 720, y + 17);
      doc.fontSize(9).text('(цифрами)', 140, y + 19, { width: 220, align: 'center' });
      doc.text('(прописью)', 370, y + 19, { width: 350, align: 'center' });

      y = 292;
      doc.fontSize(12).text('В том числе:', 36, y);
      line(doc, 140, y + 17, 720, y + 17);

      y = 344;
      doc.fontSize(12).text(`Приложение: ${data.attachment || '—'}`, 36, y, { width: 680 });

      y = 438;
      doc.fontSize(11).text('Главный бухгалтер', 36, y);
      line(doc, 170, y + 16, 330, y + 16);
      doc.text('Кассир', 400, y);
      line(doc, 460, y + 16, 620, y + 16);
      y += 38;
      doc.fontSize(9).text('(подпись)', 170, y, { width: 160, align: 'center' });
      doc.text('(расшифровка подписи)', 330, y, { width: 220, align: 'center' });
      doc.text('(подпись)', 460, y, { width: 160, align: 'center' });
      doc.text('(расшифровка подписи)', 620, y, { width: 180, align: 'center' });

      doc.rect(28, 28, W - 56, 539).stroke();
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}
