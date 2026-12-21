// Печатные формы складских документов: «Счёт-фактура» (оприходование) и «Акт списания».
// Типографика по паттерну lib/akt-upd.ts (тот же шрифт и стиль таблиц).
import PDFDocument from 'pdfkit';

const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

export interface StockDocPdfItem {
  name: string;
  article: string;
  unit: string;
  qty: number;
  price: number;
  sum: number;
}

export interface StockDocPdfData {
  kind: 'sf' | 'akt'; // sf = Счёт-фактура (оприходование), akt = Акт списания
  number: string;
  date: string;
  organization: string;
  warehouseName: string;
  basis: string; // основание / комментарий
  items: StockDocPdfItem[];
  total: number;
  totalWords: string;
  directorName?: string;
  directorPosition?: string;
  logoPng?: Buffer | null;
}

function money(n: number): string {
  return (Number(n) || 0).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function buildStockDocPdf(data: StockDocPdfData): Promise<Buffer> {
  const title = data.kind === 'sf' ? `Счёт-фактура № ${data.number} от ${data.date}` : `Акт списания № ${data.number} от ${data.date}`;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Логотип сверху слева, как в счёте/АВР
    let topY = 40;
    if (data.logoPng) {
      try { doc.image(data.logoPng, 40, 40, { width: 90 }); } catch { /* логотип недоступен — печатаем без него */ }
      topY = 40;
    }
    doc.font(FONT_BOLD).fontSize(11).text(title, { align: 'center' });
    doc.moveDown(0.3);
    doc.font(FONT).fontSize(9);
    doc.text(data.organization, { align: 'left' });
    doc.text(`Склад: ${data.warehouseName}`);
    if (data.basis) doc.text(`Основание: ${data.basis}`);
    doc.moveDown(0.5);

    // Таблица позиций
    const cols = [22, 250, 70, 40, 55, 70, 80]; // №, наименование, артикул, ед., кол-во, цена, сумма
    const x0 = 40;
    let y = doc.y;
    const drawRow = (cells: string[], bold: boolean, fill: string | null) => {
      let x = x0;
      if (fill) { doc.rect(x0, y - 2, cols.reduce((a, b) => a + b, 0), 14).fill(fill); }
      doc.font(bold ? FONT_BOLD : FONT).fontSize(8);
      cells.forEach((c, i) => {
        doc.fillColor('#000').text(c, x + 2, y, { width: cols[i] - 4, lineBreak: false });
        x += cols[i];
      });
      y += 14;
      doc.y = y;
    };
    drawRow(['№', 'Наименование', 'Артикул', 'Ед.', 'Кол-во', 'Цена', 'Сумма'], true, '#eeeeee');
    data.items.forEach((it, i) => {
      drawRow([String(i + 1), it.name, it.article, it.unit, String(it.qty), money(it.price), money(it.sum)], false, null);
    });
    // граница таблицы
    doc.moveTo(x0, y).lineTo(x0 + cols.reduce((a, b) => a + b, 0), y).lineWidth(0.5).strokeColor('#999999').stroke();
    y += 6;
    doc.y = y;
    doc.font(FONT_BOLD).fontSize(9).text(`Итого: ${money(data.total)} ₽`, { align: 'right' });
    doc.font(FONT).fontSize(8).text(data.totalWords, { align: 'left' });
    doc.moveDown(1.5);

    // Подписи
    const pos = data.directorPosition || 'Директор';
    const name = data.directorName || '_______________';
    doc.font(FONT).fontSize(9);
    doc.text(`${pos} _______________ ${name}`);
    doc.moveDown(0.4);
    doc.text('Бухгалтер _______________ _______________');
    doc.end();
  });
}
