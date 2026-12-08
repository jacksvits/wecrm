// Генераторы документов: АВР (акт выполненных работ) и УПД (универсальный передаточный документ).
// Текстовая типографика по паттерну lib/pko.ts (тот же шрифт и хелперы).
import PDFDocument from 'pdfkit';

const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';

export interface DocItem { name: string; qty: number; price: number; sum: number; }
export interface DocData {
  number: string;
  date: string;
  organization: string;      // полное наименование организации-исполнителя
  customer: string;          // заказчик / покупатель
  basis: string;             // основание (заказ ...)
  items: DocItem[];
  total: number;
  totalWords: string;        // итого прописью
  directorName: string;
  directorPosition: string;
}

// Общая колонтитул-шапка: название документа и реквизиты сторон
function header(doc: any, title: string, data: DocData, secondPartyLabel: string) {
  doc.font(FONT).fontSize(9);
  doc.text(title, { align: 'center' });
  doc.moveDown(0.5);
  doc.fontSize(8);
  doc.text(`Исполнитель: ${data.organization}`, { width: 495, align: 'left' });
  doc.text(`${secondPartyLabel}: ${data.customer}`, { width: 495, align: 'left' });
  doc.text(`Основание: ${data.basis}`, { width: 495, align: 'left' });
  doc.moveDown(0.5);
}

// Таблица позиций + итого
function itemsTable(doc: any, data: DocData) {
  const left = 50;
  const cols = { n: 25, name: 240, qty: 40, price: 85, sum: 85 };
  const y0 = doc.y;
  doc.fontSize(8);
  // шапка таблицы
  doc.rect(left, y0, 475, 14).stroke('#333');
  doc.text('№', left + 4, y0 + 3, { width: cols.n });
  doc.text('Наименование работ, услуг', left + cols.n + 4, y0 + 3, { width: cols.name });
  doc.text('Кол-во', left + cols.n + cols.name + 4, y0 + 3, { width: cols.qty });
  doc.text('Цена', left + cols.n + cols.name + cols.qty + 4, y0 + 3, { width: cols.price });
  doc.text('Сумма', left + cols.n + cols.name + cols.qty + cols.price + 4, y0 + 3, { width: cols.sum });
  let y = y0 + 14;
  data.items.forEach((it, i) => {
    const name = it.name.length > 58 ? it.name.slice(0, 55) + '...' : it.name;
    doc.rect(left, y, 475, 14).stroke('#999');
    doc.text(String(i + 1), left + 4, y + 3, { width: cols.n });
    doc.text(name, left + cols.n + 4, y + 3, { width: cols.name });
    doc.text(String(it.qty), left + cols.n + cols.name + 4, y + 3, { width: cols.qty });
    doc.text(it.price.toFixed(2), left + cols.n + cols.name + cols.qty + 4, y + 3, { width: cols.price });
    doc.text(it.sum.toFixed(2), left + cols.n + cols.name + cols.qty + cols.price + 4, y + 3, { width: cols.sum });
    y += 14;
  });
  doc.y = y + 6;
  doc.fontSize(9).text(`Итого: ${data.total.toFixed(2)}`, { align: 'right', width: 495 });
  doc.text(`Всего наименований ${data.items.length}, на сумму ${data.totalWords}`, { width: 495 });
  doc.moveDown(0.5);
}

function signatures(doc: any, data: DocData) {
  doc.fontSize(9);
  doc.moveDown(1);
  doc.text(`Выполнил: ${data.directorPosition || 'Директор'} ${data.directorName || '________________'}`, { width: 495 });
  doc.moveDown(0.4);
  doc.text(`Заказчик: ________________ / __________________ /`, { width: 495 });
}

// АВР — акт выполненных работ
export async function buildAktPdf(data: DocData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.font(FONT);
    header(doc, `Акт выполненных работ № ${data.number} от ${data.date}`, data, 'Заказчик');
    itemsTable(doc, data);
    doc.fontSize(9);
    doc.text(`Работы выполнены в полном объёме, стороны претензий не имеют.`, { width: 495 });
    doc.moveDown(0.5);
    signatures(doc, data);
    doc.end();
  });
}

// УПД (статус 1 — счёт-фактура и передаточный документ)
export async function buildUpdPdf(data: DocData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.font(FONT);
    header(doc, `Универсальный передаточный документ (статус 1) № ${data.number} от ${data.date}`, data, 'Покупатель');
    itemsTable(doc, data);
    signatures(doc, data);
    doc.end();
  });
}
