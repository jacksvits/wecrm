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

function line(doc: PDFKit.PDFDocument, x1: number, y1: number, x2: number, y2: number) {
  doc.moveTo(x1, y1).lineTo(x2, y2).stroke();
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
      doc.lineWidth(0.8);

      const amount = data.amount.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const director = data.directorName || '';

      // Header / main org
      doc.fontSize(8).text('Унифицированная форма КО-1', 298, 72, { width: 120, align: 'left' });
      doc.text('Утверждена постановлением Госкомстата России от 18.08.98 № 88', 182, 82, { width: 235, align: 'left' });
      doc.fontSize(11).text(data.organization, 35, 126, { width: 240 });
      line(doc, 35, 141, 275, 141);
      doc.fontSize(7).text('организация', 35, 143, { width: 240, align: 'center' });
      line(doc, 35, 170, 275, 170);
      doc.text('структурное подразделение', 35, 172, { width: 240, align: 'center' });

      // Codes
      doc.fontSize(9).text('Коды', 356, 100, { width: 40, align: 'center' });
      line(doc, 308, 107, 397, 107); line(doc, 397, 107, 397, 137); line(doc, 397, 137, 308, 137); line(doc, 308, 137, 308, 107); line(doc, 308, 122, 397, 122);
      doc.fontSize(9).text('Форма по ОКУД', 235, 113, { width: 70, align: 'right' });
      doc.fontSize(12).text('0310001', 308, 115, { width: 89, align: 'center' });
      doc.fontSize(9).text('по ОКПО', 235, 128, { width: 70, align: 'right' });

      // Title + number/date
      doc.fontSize(13).text('ПРИХОДНЫЙ КАССОВЫЙ ОРДЕР', 55, 175, { width: 170, align: 'center' });
      line(doc, 235, 170, 400, 170); line(doc, 235, 170, 235, 204); line(doc, 400, 170, 400, 204); line(doc, 235, 204, 400, 204);
      line(doc, 318, 170, 318, 204); line(doc, 318, 186, 400, 186); line(doc, 235, 186, 318, 186);
      doc.fontSize(8).text('Номер документа', 235, 172, { width: 83, align: 'center' });
      doc.text('Дата составления', 318, 172, { width: 82, align: 'center' });
      doc.fontSize(12).text(data.number, 235, 192, { width: 83, align: 'center' });
      doc.text(data.date, 318, 192, { width: 82, align: 'center' });

      // Accounting table
      const tY = 210;
      doc.rect(35, tY, 370, 68).stroke();
      line(doc, 80, tY, 80, tY+68); line(doc, 120, tY, 120, tY+68); line(doc, 170, tY, 170, tY+68); line(doc, 260, tY, 260, tY+68); line(doc, 330, tY, 330, tY+68);
      line(doc, 80, tY+34, 330, tY+34);
      doc.fontSize(11).text('Дебет', 35, tY+22, { width: 45, align: 'center' });
      doc.fontSize(8).text('Кредит', 120, tY+2, { width: 210, align: 'center' });
      doc.text('код структурного подразделения', 80, tY+16, { width: 40, align: 'center' });
      doc.text('корреспондирующий счет, субсчет', 120, tY+16, { width: 90, align: 'center' });
      doc.text('код аналитического учета', 260, tY+16, { width: 70, align: 'center' });
      doc.fontSize(10).text('Сумма, руб. коп.', 330, tY+18, { width: 70, align: 'center' });
      doc.fontSize(11).text('50.01', 35, tY+50, { width: 45, align: 'center' });
      doc.text('62.01', 170, tY+50, { width: 90, align: 'center' });
      doc.text(amount, 330, tY+50, { width: 70, align: 'center' });

      // Main fields
      let y = 282;
      doc.fontSize(11).text('Принято от:', 35, y); doc.text(data.payer, 87, y, { width: 320 });
      y = 296; doc.text('Основание:', 35, y); doc.text(data.basis, 87, y, { width: 320 });
      y = 329; doc.text('Сумма:', 35, y);
      y = 350; doc.text(data.amountWords, 35, y, { width: 360 });
      y = 369; doc.text('В том числе: Без налога (НДС)', 35, y);
      y = 388; doc.text(`Приложение: ${data.attachment || ''}`, 35, y, { width: 370 });

      // Main signatures
      y = 406; doc.text('Главный бухгалтер', 35, y); line(doc, 120, y+14, 245, y+14); line(doc, 250, y+14, 390, y+14);
      doc.fontSize(7).text('подпись', 120, y+16, { width: 125, align: 'center' }); doc.text('расшифровка подписи', 250, y+16, { width: 140, align: 'center' });
      y = 435; doc.fontSize(11).text('Получил кассир', 35, y); line(doc, 120, y+14, 245, y+14); line(doc, 250, y+14, 390, y+14); doc.text(director, 250, y-1, { width: 140, align: 'center' });
      doc.fontSize(7).text('подпись', 120, y+16, { width: 125, align: 'center' }); doc.text('расшифровка подписи', 250, y+16, { width: 140, align: 'center' });

      // Receipt separator and fields
      line(doc, 410, 45, 410, 455);
      let r = 81;
      doc.fontSize(11).text(data.organization, 422, r, { width: 140 });
      line(doc, 422, r+15, 560, r+15); doc.fontSize(7).text('организация', 422, r+17, { width: 138, align: 'center' });
      r = 100; doc.fontSize(18).text('КВИТАНЦИЯ', 460, r, { width: 100, align: 'center' });
      r = 114; doc.fontSize(8).text('к приходному кассовому ордеру', 422, r, { width: 138, align: 'center' });
      r = 126; doc.fontSize(10).text('№', 422, r); doc.fontSize(12).text(data.number, 465, r-2, { width: 95, align: 'center' }); line(doc, 465, r+13, 560, r+13);
      r = 138; doc.fontSize(10).text('от', 422, r); doc.fontSize(11).text(data.date, 465, r-1, { width: 95, align: 'center' }); line(doc, 465, r+13, 560, r+13);
      r = 160; doc.fontSize(10).text('Принято от', 422, r); doc.fontSize(11).text(data.payer, 422, r+18, { width: 138 });
      r = 199; doc.fontSize(10).text('Основание', 422, r); doc.fontSize(8).text(data.basis, 422, r+18, { width: 138 });
      r = 263; doc.fontSize(10).text('Сумма', 422, r); doc.fontSize(11).text(`${amount} руб.`, 465, r-2, { width: 95, align: 'right' }); line(doc, 465, r+13, 560, r+13); doc.fontSize(7).text('цифрами', 465, r+15, { width: 95, align: 'center' });
      r = 296; doc.fontSize(9).text(data.amountWords, 422, r, { width: 138 }); line(doc, 422, r+28, 560, r+28); doc.fontSize(7).text('прописью', 422, r+30, { width: 138, align: 'center' });
      r = 318; doc.fontSize(10).text('В том числе', 422, r); doc.fontSize(10).text('Без налога (НДС)', 422, r+18, { width: 138 });
      r = 350; doc.fontSize(11).text(data.date, 465, r, { width: 95, align: 'center' }); line(doc, 465, r+15, 560, r+15);
      r = 369; doc.fontSize(11).text('М.П. (штампа)', 422, r);
      r = 388; doc.fontSize(10).text('Главный бухгалтер', 422, r); line(doc, 422, r+18, 490, r+18); line(doc, 495, r+18, 560, r+18); doc.fontSize(7).text('подпись', 422, r+20, { width: 68, align: 'center' }); doc.text('расшифровка подписи', 495, r+20, { width: 65, align: 'center' });
      r = 425; doc.fontSize(10).text('Кассир', 422, r); line(doc, 422, r+18, 490, r+18); line(doc, 495, r+18, 560, r+18); doc.fontSize(10).text(director, 495, r-1, { width: 65, align: 'center' }); doc.fontSize(7).text('подпись', 422, r+20, { width: 68, align: 'center' }); doc.text('расшифровка подписи', 495, r+20, { width: 65, align: 'center' });

      doc.end();
    } catch (e) { reject(e); }
  });
}
