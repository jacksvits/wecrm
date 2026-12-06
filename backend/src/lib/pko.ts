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

      // Header
      doc.fontSize(7).text('Унифицированная форма КО-1', 355, 78, { width: 180, align: 'left' });
      doc.text('Утверждена постановлением Госкомстата России от 18.08.98 № 88', 190, 92, { width: 350, align: 'left' });
      doc.fontSize(11).text(data.organization, 35, 145, { width: 240 });
      line(doc, 35, 160, 275, 160);
      doc.fontSize(7).text('организация', 35, 162, { width: 240, align: 'center' });
      line(doc, 35, 190, 275, 190);
      doc.text('структурное подразделение', 35, 192, { width: 240, align: 'center' });

      // Codes
      line(doc, 385, 115, 445, 115); line(doc, 445, 115, 445, 145); line(doc, 445, 145, 385, 145); line(doc, 385, 145, 385, 115);
      doc.fontSize(9).text('Коды', 385, 105, { width: 60, align: 'center' });
      doc.fontSize(9).text('Форма по ОКУД', 275, 130, { width: 105, align: 'right' });
      doc.fontSize(12).text('0310001', 385, 123, { width: 60, align: 'center' });
      line(doc, 385, 135, 445, 135);
      doc.fontSize(9).text('по ОКПО', 275, 150, { width: 105, align: 'right' });
      doc.fontSize(12).text('', 385, 140, { width: 60, align: 'center' });

      // Title and number/date table
      doc.fontSize(13).text('ПРИХОДНЫЙ КАССОВЫЙ ОРДЕР', 55, 220, { width: 225, align: 'center' });
      line(doc, 235, 225, 385, 225); line(doc, 235, 225, 235, 260); line(doc, 385, 225, 385, 260); line(doc, 235, 260, 385, 260);
      line(doc, 310, 225, 310, 260); line(doc, 310, 245, 385, 245); line(doc, 235, 245, 310, 245);
      doc.fontSize(8).text('Номер документа', 235, 229, { width: 75, align: 'center' });
      doc.text('Дата составления', 310, 226, { width: 75, align: 'center' });
      doc.fontSize(12).text(data.number, 235, 248, { width: 75, align: 'center' });
      doc.text(data.date, 310, 248, { width: 75, align: 'center' });

      // Accounting table
      const tY = 285;
      doc.rect(30, tY, 400, 90).stroke();
      line(doc, 70, tY, 70, tY+90); line(doc, 95, tY, 95, tY+90); line(doc, 155, tY, 155, tY+90); line(doc, 235, tY, 235, tY+90); line(doc, 290, tY, 290, tY+90); line(doc, 375, tY, 375, tY+90);
      line(doc, 95, tY+45, 375, tY+45);
      doc.fontSize(11).text('Дебет', 30, tY+30, { width: 40, align: 'center' });
      doc.fontSize(8).text('Кредит', 95, tY+2, { width: 280, align: 'center' });
      doc.text('код структурного подразделения', 95, tY+16, { width: 60, align: 'center' });
      doc.text('корреспондирующий счет, субсчет', 155, tY+16, { width: 80, align: 'center' });
      doc.text('код аналитического учета', 235, tY+16, { width: 55, align: 'center' });
      doc.fontSize(11).text('Сумма, руб. коп.', 290, tY+20, { width: 85, align: 'center' });
      doc.fontSize(8).text('Код целевого назначения', 375, tY+20, { width: 55, align: 'center' });
      doc.fontSize(11).text('50.01', 30, tY+55, { width: 40, align: 'center' });
      doc.text('62.01', 155, tY+55, { width: 80, align: 'center' });
      doc.text(amount, 290, tY+55, { width: 85, align: 'center' });

      // Main fields
      let y = 405;
      doc.fontSize(11).text('Принято от:', 35, y); doc.text(data.payer, 115, y, { width: 315 });
      y = 445; doc.text('Основание:', 35, y); doc.text(data.basis, 115, y, { width: 315 });
      y = 500; doc.text('Сумма:', 35, y);
      y = 535; doc.text(data.amountWords, 35, y, { width: 395 }); line(doc, 35, y+15, 430, y+15); doc.fontSize(7).text('прописью', 35, y+17, { width: 395, align: 'center' });
      y = 575; doc.fontSize(11).text('В том числе: Без налога (НДС)', 35, y);
      y = 610; doc.text(`Приложение: ${data.attachment || ''}`, 35, y, { width: 395 });

      // Main signatures
      y = 660; doc.text('Главный бухгалтер', 35, y); line(doc, 130, y+14, 250, y+14); line(doc, 275, y+14, 425, y+14);
      doc.fontSize(7).text('подпись', 130, y+16, { width: 120, align: 'center' }); doc.text('расшифровка подписи', 275, y+16, { width: 150, align: 'center' });
      y = 710; doc.fontSize(11).text('Получил кассир', 35, y); line(doc, 130, y+14, 250, y+14); line(doc, 275, y+14, 425, y+14); doc.fontSize(11).text(director, 275, y-2, { width: 150, align: 'center' });
      doc.fontSize(7).text('подпись', 130, y+16, { width: 120, align: 'center' }); doc.text('расшифровка подписи', 275, y+16, { width: 150, align: 'center' });

      // Receipt
      line(doc, 455, 45, 455, 750);
      let r = 100;
      doc.fontSize(13).text(data.organization, 470, r, { width: 105, align: 'center' });
      line(doc, 470, r+17, 575, r+17); doc.fontSize(7).text('организация', 470, r+19, { width: 105, align: 'center' });
      r = 145; doc.fontSize(18).text('КВИТАНЦИЯ', 470, r, { width: 105, align: 'center' });
      r = 178; doc.fontSize(8).text('к приходному кассовому ордеру', 470, r, { width: 105, align: 'center' });
      r = 210; doc.fontSize(8).text('№', 475, r); doc.fontSize(12).text(data.number, 495, r-3, { width: 80, align: 'center' }); line(doc, 495, r+13, 575, r+13);
      r = 235; doc.fontSize(8).text('от', 475, r); doc.fontSize(10).text(data.date, 495, r-1, { width: 80, align: 'center' }); line(doc, 495, r+13, 575, r+13);
      r = 275; doc.fontSize(10).text('Принято от', 470, r); doc.fontSize(11).text(data.payer, 470, r+18, { width: 105 });
      r = 335; doc.fontSize(10).text('Основание', 470, r); doc.fontSize(8).text(data.basis, 470, r+18, { width: 105 });
      r = 410; doc.fontSize(10).text('Сумма', 470, r); doc.fontSize(11).text(`${amount} руб.`, 500, r-2, { width: 75, align: 'right' }); line(doc, 500, r+13, 575, r+13); doc.fontSize(7).text('цифрами', 500, r+15, { width: 75, align: 'center' });
      r = 460; doc.fontSize(9).text(data.amountWords, 470, r, { width: 105 }); line(doc, 470, r+28, 575, r+28); doc.fontSize(7).text('прописью', 470, r+30, { width: 105, align: 'center' });
      r = 510; doc.fontSize(10).text('В том числе', 470, r); doc.fontSize(10).text('Без налога (НДС)', 470, r+18, { width: 105 });
      r = 575; doc.fontSize(11).text(data.date, 500, r, { width: 75, align: 'center' }); line(doc, 500, r+15, 575, r+15);
      r = 610; doc.fontSize(11).text('М.П. (штампа)', 470, r);
      r = 650; doc.fontSize(10).text('Главный бухгалтер', 470, r); line(doc, 470, r+18, 520, r+18); line(doc, 525, r+18, 575, r+18); doc.fontSize(7).text('подпись', 470, r+20, { width: 50, align: 'center' }); doc.text('расшифровка подписи', 525, r+20, { width: 50, align: 'center' });
      r = 700; doc.fontSize(10).text('Кассир', 470, r); line(doc, 470, r+18, 520, r+18); line(doc, 525, r+18, 575, r+18); doc.fontSize(10).text(director, 525, r-1, { width: 50, align: 'center' }); doc.fontSize(7).text('подпись', 470, r+20, { width: 50, align: 'center' }); doc.text('расшифровка подписи', 525, r+20, { width: 50, align: 'center' });

      doc.end();
    } catch (e) { reject(e); }
  });
}
