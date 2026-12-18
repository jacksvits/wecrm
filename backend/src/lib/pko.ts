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

      doc.registerFont('reg', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
      doc.registerFont('bold', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf');
      doc.lineWidth(0.65).strokeColor('#000000').fillColor('#000000');

      const text = (value: string, x: number, y: number, width: number, size = 8, options: PDFKit.Mixins.TextOptions = {}, font = 'reg') => {
        doc.font(font).fontSize(size).fillColor('#000000').text(value || '', x, y, { width, lineGap: 0, ...options });
      };
      const fitText = (value: string, x: number, y: number, width: number, size = 8, align: PDFKit.Mixins.TextOptions['align'] = 'left', font = 'reg') => {
        let actualSize = size;
        doc.font(font);
        while (actualSize > 5 && doc.fontSize(actualSize).widthOfString(value || '') > width) actualSize -= 0.25;
        text(value, x, y, width, actualSize, { align, height: actualSize + 2, ellipsis: true }, font);
      };
      const multiline = (value: string, x: number, y: number, width: number, height: number, size = 7, align: PDFKit.Mixins.TextOptions['align'] = 'left') => {
        let actualSize = size;
        while (actualSize > 4.5) {
          const needed = doc.font('reg').fontSize(actualSize).heightOfString(value || '', { width, lineGap: 1 });
          if (needed <= height) break;
          actualSize -= 0.25;
        }
        text(value, x, y, width, actualSize, { align, height, ellipsis: true, lineGap: 1 });
      };
      const hline = (x1: number, x2: number, y: number) => doc.moveTo(x1, y).lineTo(x2, y).stroke();
      const vline = (x: number, y1: number, y2: number) => doc.moveTo(x, y1).lineTo(x, y2).stroke();

      const safeAmount = Number.isFinite(data.amount) ? Math.abs(data.amount) : 0;
      const totalKopecks = Math.round(safeAmount * 100);
      const rubles = Math.floor(totalKopecks / 100);
      const kopecks = String(totalKopecks % 100).padStart(2, '0');
      const amount = `${rubles.toLocaleString('ru-RU')},${kopecks}`;
      const shortDirector = (data.directorName || '').trim().split(/\s+/).filter(Boolean)
        .map((part, index) => index === 0 ? part : (part.endsWith('.') ? part : `${part.charAt(0)}.`)).join(' ');

      // Унифицированная форма КО-1: левая часть — ордер, правая — квитанция.
      text('Унифицированная форма № КО-1', 92, 34, 175, 8, { align: 'center' }, 'bold');
      text('Утверждена постановлением Госкомстата', 92, 45, 175, 7, { align: 'center' });
      text('России от 18.08.98 № 88', 92, 55, 175, 7, { align: 'center' });

      multiline(data.organization, 28, 82, 160, 19, 6.8, 'center');
      hline(28, 218, 102);
      text('(организация)', 28, 104, 190, 5.5, { align: 'center' });
      hline(28, 340, 121);
      text('(структурное подразделение)', 28, 123, 190, 5.5, { align: 'center' });

      doc.rect(267, 69, 73, 52).stroke();
      hline(267, 340, 85); hline(267, 340, 103);
      text('Код', 267, 73, 73, 7, { align: 'center' });
      text('Форма по ОКУД', 195, 86, 68, 7, { align: 'right' });
      text('по ОКПО', 215, 104, 48, 7, { align: 'right' });
      text('0310001', 267, 89, 73, 8, { align: 'center' });

      fitText('ПРИХОДНЫЙ КАССОВЫЙ ОРДЕР', 28, 153, 203, 10.5, 'center', 'bold');
      doc.rect(231, 132, 109, 33).stroke();
      hline(231, 340, 150); vline(286, 132, 165);
      text('Номер', 231, 135, 55, 6.8, { align: 'center' });
      text('документа', 231, 143, 55, 6.8, { align: 'center' });
      text('Дата', 286, 135, 54, 6.8, { align: 'center' });
      text('составления', 286, 143, 54, 6.8, { align: 'center' });
      fitText(data.number, 233, 154, 51, 7.2, 'center');
      fitText(data.date, 288, 154, 50, 7.2, 'center');

      // Бухгалтерская таблица ордера.
      doc.rect(28, 174, 312, 65).stroke();
      [54, 77, 120, 162, 218, 261, 312].forEach((x) => vline(x, 174, 239));
      hline(77, 218, 187);
      doc.lineWidth(1.15); hline(28, 340, 224); doc.lineWidth(0.65);
      text('Дебет', 30, 178, 22, 6.7);
      text('Кредит', 77, 176, 85, 7, { align: 'center' });
      multiline('код структурного подразделения', 56, 190, 19, 31, 5.2, 'center');
      multiline('корреспондирующий счет, субсчет', 79, 190, 39, 31, 5.2, 'center');
      multiline('код аналитического учета', 122, 190, 38, 31, 5.2, 'center');
      multiline('Сумма, руб. коп.', 164, 187, 52, 25, 6.4, 'center');
      multiline('Код целевого назначения', 220, 187, 90, 25, 6.4, 'center');
      fitText(amount, 164, 228, 52, 7.6, 'center');

      text('Принято от', 28, 247, 55, 7.5);
      multiline(data.payer, 84, 239, 256, 21, 7.2);
      hline(80, 340, 248); hline(80, 340, 258);
      text('Основание:', 28, 266, 55, 7.5);
      multiline(data.basis, 84, 260, 256, 25, 6.6);
      hline(80, 340, 269); hline(28, 340, 280);
      text('Сумма', 28, 296, 32, 7.5);
      multiline(data.amountWords, 62, 291, 278, 25, 6.5);
      hline(60, 340, 300); hline(28, 340, 311);
      text('(прописью)', 92, 320, 70, 5.3, { align: 'center' });
      fitText(rubles.toLocaleString('ru-RU'), 218, 320, 55, 7, 'right');
      text('руб.', 278, 320, 22, 7);
      text(kopecks, 305, 320, 18, 7, { align: 'center' });
      text('коп.', 325, 320, 15, 7);
      text('В том числе', 28, 332, 52, 7.5);
      fitText('Без налога (НДС)', 82, 330, 258, 7);
      hline(80, 340, 342);
      text('Приложение', 28, 350, 52, 7.5);
      multiline(data.attachment || '', 82, 347, 258, 12, 6.8);
      hline(80, 340, 360);

      text('Главный бухгалтер', 28, 374, 82, 7);
      hline(112, 163, 382); hline(175, 273, 382);
      text('(подпись)', 112, 384, 51, 5.3, { align: 'center' });
      text('(расшифровка подписи)', 175, 384, 98, 5.3, { align: 'center' });
      fitText(shortDirector, 175, 371, 98, 6.6, 'center');
      text('Получил кассир', 28, 394, 70, 7);
      hline(100, 151, 402); hline(163, 261, 402);
      text('(подпись)', 100, 404, 51, 5.3, { align: 'center' });
      text('(расшифровка подписи)', 163, 404, 98, 5.3, { align: 'center' });

      // Линия отреза между ордером и квитанцией.
      vline(345, 35, 407); vline(378, 35, 407);
      doc.save().dash(3, { space: 3 }).moveTo(365, 35).lineTo(365, 407).stroke().restore();
      doc.save().translate(354, 302).rotate(-90);
      text('Линия отреза', 0, 0, 100, 7, { align: 'center' });
      doc.restore();

      // Квитанция к приходному кассовому ордеру.
      multiline(data.organization, 383, 40, 175, 19, 6.8, 'center');
      hline(383, 558, 60);
      text('(организация)', 383, 62, 175, 5.5, { align: 'center' });
      text('КВИТАНЦИЯ', 383, 81, 175, 11, { align: 'center' }, 'bold');
      fitText('к приходному кассовому ордеру №', 383, 115, 96, 6.7);
      fitText(data.number, 483, 113, 75, 7.2, 'center');
      hline(482, 558, 127);
      fitText(`от «${data.dateShort}» г.`, 383, 132, 175, 7.2);
      text('Принято от', 383, 150, 52, 7.2);
      multiline(data.payer, 437, 145, 121, 23, 6.8);
      hline(435, 558, 154); hline(383, 558, 166);
      text('Основание:', 383, 179, 55, 7.2);
      multiline(data.basis, 383, 187, 175, 39, 6.4);
      hline(383, 558, 196); hline(383, 558, 205); hline(383, 558, 214);

      text('Сумма', 383, 235, 38, 7.2);
      fitText(rubles.toLocaleString('ru-RU'), 423, 233, 51, 7.2, 'right');
      text('руб.', 480, 235, 23, 7.2);
      text(kopecks, 514, 235, 20, 7.2, { align: 'center' });
      text('коп.', 538, 235, 20, 7.2);
      hline(421, 475, 247); hline(511, 535, 247);
      multiline(data.amountWords, 383, 254, 175, 29, 6.3, 'center');
      hline(383, 558, 263); hline(383, 558, 273);
      text('(прописью)', 383, 282, 175, 5.3, { align: 'center' });
      text('В том числе', 383, 294, 55, 7.2);
      fitText('Без налога (НДС)', 440, 292, 118, 6.8);
      hline(438, 558, 306);
      fitText(`«${data.dateShort}» г.`, 383, 318, 175, 7.2, 'center');
      text('М.П. (штампа)', 383, 340, 175, 7.2, { align: 'center' });

      text('Главный бухгалтер', 383, 366, 78, 6.7);
      hline(463, 497, 374); hline(503, 558, 374);
      text('(подпись)', 463, 376, 34, 4.8, { align: 'center' });
      text('(расшифровка подписи)', 501, 376, 57, 4.5, { align: 'center' });
      fitText(shortDirector, 503, 363, 55, 5.8, 'center');
      text('Кассир', 383, 388, 38, 7);
      hline(422, 456, 396); hline(462, 558, 396);
      text('(подпись)', 422, 398, 34, 4.8, { align: 'center' });
      text('(расшифровка подписи)', 460, 398, 98, 4.8, { align: 'center' });

      doc.end();
    } catch (e) { reject(e); }
  });
}
