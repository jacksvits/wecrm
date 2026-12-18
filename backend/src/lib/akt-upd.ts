// Генераторы документов: АВР (акт выполненных работ) и УПД (универсальный передаточный документ).
// Текстовая типографика по паттерну lib/pko.ts (тот же шрифт и хелперы).
import PDFDocument from 'pdfkit';
import { toBuffer } from 'bwip-js';
import iconv from 'iconv-lite';
import { randomUUID } from 'crypto';
import { DEFAULT_LOGO_PNG_BASE64 } from './invoice-pdf.js';

const FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

export interface DocItem {
  name: string;
  qty: number;
  price: number;
  sum: number;
  unit?: string;
  article?: string;
  kind?: string;
}
export interface DocParty {
  fullName?: string;
  name?: string;
  inn?: string;
  ogrn?: string;
  kpp?: string;
  okpo?: string;
  legalAddress?: string;
  account?: string;
  corrAccount?: string;
  bankName?: string;
  bik?: string;
  phone?: string;
  email?: string;
  kind?: string;
  address?: string;
  phones?: string[];
  emails?: string[];
}
export interface DocData {
  number: string;
  date: string;
  organization: string;      // полное наименование организации-исполнителя
  customer: string;          // заказчик / покупатель
  basis: string;             // основание (заказ ...)
  basisName?: string;        // наименование документа-основания в XML УПД
  items: DocItem[];
  total: number;
  totalWords: string;        // итого прописью
  directorName: string;
  directorPosition: string;
  seller?: DocParty;
  buyer?: DocParty;
  // Для документов 1С передаются фактические итоги, без пересчёта НДС в CRM.
  subtotal?: number;
  vatSum?: number;
  vatRate?: string;
}

// Общая колонтитул-шапка: название документа и реквизиты сторон
function header(doc: any, title: string, data: DocData, secondPartyLabel: string) {
  doc.font(FONT).fontSize(9);
  doc.text(title, { align: 'center' });
  doc.moveDown(0.5);
  doc.fontSize(8);
  const partyLine = (label: string, fallbackName: string, party?: DocParty) => [
    `${label}: ${party?.fullName || party?.name || fallbackName}`,
    party?.inn ? `ИНН ${party.inn}` : '',
    party?.kpp ? `КПП ${party.kpp}` : '',
  ].filter(Boolean).join(', ');
  doc.text(partyLine('Исполнитель', data.organization, data.seller), { width: 495, align: 'left' });
  doc.text(partyLine(secondPartyLabel, data.customer, data.buyer), { width: 495, align: 'left' });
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

const money = (value: number) => value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = (value: number) => Number.isInteger(value) ? String(value) : String(value).replace('.', ',');

function dateTitle(value: string) {
  const match = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!match) return value;
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  return `${Number(match[1])} ${months[Number(match[2]) - 1]} ${match[3]}`;
}

function drawAktParty(doc: any, x: number, y: number, width: number, title: string, party?: DocParty, isBuyer = false) {
  const name = party?.fullName || party?.name || '—';
  const phone = party?.phone || party?.phones?.find(Boolean) || '';
  const email = party?.email || party?.emails?.find(Boolean) || '';
  doc.font(FONT_BOLD).fontSize(9).text(`${title}:`, x, y, { width, align: 'center' });
  y = doc.y + 3;

  const hasOrganizationRequisites = !!(party?.inn || party?.kpp || party?.ogrn || party?.legalAddress || party?.account);
  const isRetailBuyer = isBuyer && party?.kind !== 'organization' && (party?.kind === 'contact' || !hasOrganizationRequisites);
  if (isRetailBuyer) {
    doc.font(FONT_BOLD).fontSize(9).text('Розничный покупатель', x, y, { width });
    y = doc.y + 2;
    doc.font(FONT).fontSize(9).text(name, x, y, { width });
    y = doc.y + 2;
    doc.text(`Номер телефона: ${phone || '—'}`, x, y, { width });
    y = doc.y + 2;
    doc.text(`Адрес: ${party?.address || '—'}`, x, y, { width });
    return doc.y + 2;
  }

  doc.font(FONT).fontSize(9).text(name, x, y, { width });
  y = doc.y + 2;
  doc.text('Юридический адрес:', x, y, { width });
  y = doc.y + 2;
  doc.text(party?.legalAddress || '—', x, y, { width });
  y = doc.y + 2;
  doc.text(`ИНН${party?.kpp ? '/КПП' : ''}: ${party?.inn || '—'}${party?.kpp ? `/${party.kpp}` : ''}`, x, y, { width });
  y = doc.y + 2;
  if (party?.ogrn) {
    doc.text(`ОГРН: ${party.ogrn}`, x, y, { width });
    y = doc.y + 2;
  }
  if (party?.okpo) {
    doc.text(`ОКПО: ${party.okpo}`, x, y, { width });
    y = doc.y + 2;
  }
  if (party?.account) {
    doc.text(`Расчетный счет: ${party.account}`, x, y, { width });
    y = doc.y + 2;
  }
  if (party?.corrAccount) {
    doc.text(`Кор. счет: ${party.corrAccount}`, x, y, { width });
    y = doc.y + 2;
  }
  if (party?.bankName) {
    doc.text(`Банк: ${party.bankName}`, x, y, { width });
    y = doc.y + 2;
  }
  if (party?.bik) {
    doc.text(`БИК: ${party.bik}`, x, y, { width });
    y = doc.y + 2;
  }
  if (phone) {
    doc.text(`Телефон: ${phone}`, x, y, { width });
    y = doc.y + 2;
  }
  if (email) {
    doc.text(`E-mail: ${email}`, x, y, { width });
    y = doc.y + 2;
  }
  return y;
}

// АВР — печатная форма по приложенному образцу: штрихкод, таблица, реквизиты сторон и подписи.
export async function buildAktPdf(data: DocData, logoPng?: Buffer | null): Promise<Buffer> {
  const barcode = await toBuffer({ bcid: 'code128', text: data.number, scale: 2, height: 12, includetext: false } as any);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: `АВР ${data.number}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const L = 32;
    const R = 563;
    const W = R - L;
    doc.image(logoPng || Buffer.from(DEFAULT_LOGO_PNG_BASE64, 'base64'), L, 22, { fit: [155, 44] });
    doc.image(barcode, 375, 27, { fit: [170, 38] });
    doc.font(FONT_BOLD).fontSize(12).fillColor('#000').text(
      `Акт № ${data.number} от ${dateTitle(data.date)} г.\nо приемке выполненных работ\n(оказанных услуг)`,
      L, 86, { width: W, align: 'center', lineGap: 2 },
    );
    const introY = Math.max(146, doc.y + 10);
    doc.font(FONT).fontSize(8.5).text(
      'Мы, нижеподписавшиеся, представитель ИСПОЛНИТЕЛЯ, с одной стороны и представитель ЗАКАЗЧИКА с другой стороны, ' +
      'составили настоящий акт в том, что ИСПОЛНИТЕЛЬ выполнил, а ЗАКАЗЧИК принял следующие работы (услуги):',
      L, introY, { width: W, lineGap: 1 },
    );

    const widths = [28, 326, 72, 52, 53];
    const xs = widths.reduce<number[]>((acc, _w, i) => [...acc, L + widths.slice(0, i).reduce((a, b) => a + b, 0)], []);
    // Таблица начинается после фактического конца вводного текста, а не в фиксированной точке.
    const tableY = doc.y + 10;
    const headerH = 19;
    doc.font(FONT).fontSize(8);
    const rowHeights = data.items.map((item) => Math.max(14, doc.heightOfString(item.name, { width: widths[1] - 6 }) + 5));
    const tableH = headerH + rowHeights.reduce((a, b) => a + b, 0);
    doc.lineWidth(0.55).strokeColor('#000');
    for (let i = 0; i <= widths.length; i++) {
      const x = i === widths.length ? R : xs[i];
      doc.moveTo(x, tableY).lineTo(x, tableY + tableH).stroke();
    }
    let lineY = tableY;
    doc.moveTo(L, lineY).lineTo(R, lineY).stroke();
    lineY += headerH;
    doc.moveTo(L, lineY).lineTo(R, lineY).stroke();
    rowHeights.forEach((height) => {
      lineY += height;
      doc.moveTo(L, lineY).lineTo(R, lineY).stroke();
    });
    const headers = ['№', 'Наименование работ, услуг', 'Количество', 'Цена', 'Сумма'];
    doc.font(FONT_BOLD).fontSize(8.5);
    headers.forEach((label, i) => doc.text(label, xs[i] + 2, tableY + 5, { width: widths[i] - 4, align: i === 1 ? 'center' : 'center', lineGap: 0 }));
    let rowY = tableY + headerH;
    data.items.forEach((item, index) => {
      const height = rowHeights[index];
      doc.font(FONT).fontSize(8);
      doc.text(String(index + 1), xs[0] + 2, rowY + 3, { width: widths[0] - 4, align: 'center', lineGap: 0 });
      doc.text(item.name, xs[1] + 3, rowY + 3, { width: widths[1] - 6, lineGap: 0 });
      doc.text(`${quantity(item.qty)} ${item.unit || 'шт'}`, xs[2] + 2, rowY + 3, { width: widths[2] - 4, align: 'center', lineGap: 0 });
      doc.text(money(item.price), xs[3] + 2, rowY + 3, { width: widths[3] - 4, align: 'right', lineGap: 0 });
      doc.text(money(item.sum), xs[4] + 2, rowY + 3, { width: widths[4] - 4, align: 'right', lineGap: 0 });
      rowY += height;
    });

    let y = tableY + tableH + 6;
    const hasSourceTotals = data.subtotal !== undefined || data.vatSum !== undefined;
    const subtotal = data.subtotal ?? data.total;
    const vatSum = data.vatSum ?? 0;
    doc.font(FONT_BOLD).fontSize(9).text('Итого:', 405, y, { width: 95, align: 'right' });
    doc.text(money(subtotal), 505, y, { width: R - 505, align: 'right' });
    y += 14;
    if (hasSourceTotals && vatSum > 0) {
      doc.font(FONT).text(`В том числе НДС${data.vatRate ? ` ${data.vatRate}` : ''}:`, 320, y, { width: 180, align: 'right' });
      doc.text(money(vatSum), 505, y, { width: R - 505, align: 'right' });
      y += 14;
      doc.font(FONT_BOLD).text('Всего:', 405, y, { width: 95, align: 'right' });
      doc.text(money(data.total), 505, y, { width: R - 505, align: 'right' });
      y += 16;
    } else {
      doc.font(FONT).text('Без налога (НДС)', 360, y, { width: 140, align: 'right' });
      doc.text('-', 505, y, { width: R - 505, align: 'right' });
      y += 16;
    }
    doc.font(FONT).fontSize(8.5).text(`Всего выполнено работ (оказано услуг) ${data.items.length}, на сумму ${money(data.total)} RUB`, L, y, { width: W });
    y = doc.y + 3;
    doc.font(FONT_BOLD).fontSize(9).text(data.totalWords, L, y, { width: W });
    y = doc.y + 16;
    doc.font(FONT).fontSize(9).text(
      'Вышеперечисленные работы (услуги) выполнены полностью и в срок. Заказчик претензий по объему, качеству и срокам работ (услуг) не имеет.',
      L, y, { width: W, lineGap: 1 },
    );
    y = doc.y + 12;
    doc.lineWidth(0.8).moveTo(L, y).lineTo(R, y).stroke();
    y += 10;
    if (y + 190 > 812) {
      doc.addPage();
      y = 40;
    }
    const sellerEnd = drawAktParty(doc, L, y, 250, 'Исполнитель', data.seller || { fullName: data.organization });
    const buyerEnd = drawAktParty(doc, 345, y, 218, 'Заказчик', data.buyer || { name: data.customer }, true);
    const signY = Math.max(sellerEnd, buyerEnd) + 14;
    doc.font(FONT).fontSize(9).text('Сдал', L, signY, { width: 40 });
    doc.moveTo(58, signY + 12).lineTo(235, signY + 12).stroke();
    doc.text('Принял', 345, signY, { width: 45 });
    doc.moveTo(385, signY + 12).lineTo(R, signY + 12).stroke();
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


// Электронный УПД (функция ДОП), формат 5.03 — структура соответствует приложенному XML.
type XmlAttrs = Record<string, string | number | null | undefined>;
const xmlEscape = (value: unknown) => String(value ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const xmlAttrs = (attrs: XmlAttrs) => Object.entries(attrs)
  .filter(([, value]) => value !== undefined && value !== null && value !== '')
  .map(([key, value]) => ` ${key}="${xmlEscape(value)}"`).join('');
const xmlEmpty = (name: string, attrs: XmlAttrs = {}) => `<${name}${xmlAttrs(attrs)}/>`;
const xmlValue = (name: string, value: string) => `<${name}>${xmlEscape(value)}</${name}>`;
const xmlMoney = (value: number) => (Number.isFinite(value) ? value : 0).toFixed(2);
const xmlQty = (value: number) => String(Number.isFinite(value) ? value : 0);
const xmlDate = (date: Date) => `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
const xmlTime = (date: Date) => `${String(date.getHours()).padStart(2, '0')}.${String(date.getMinutes()).padStart(2, '0')}.${String(date.getSeconds()).padStart(2, '0')}`;
const fileDate = (date: Date) => `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
const filePart = (value: string | undefined) => (value || '').replace(/[^0-9A-Za-z]/g, '') || '0';

function fio(value: string | undefined, fallbackName: string) {
  const source = (value || fallbackName)
    .replace(/^ИП\s+/i, '')
    .replace(/^(Индивидуальный предприниматель)\s+/i, '')
    .trim();
  const parts = source.split(/\s+/).filter(Boolean);
  return {
    Фамилия: parts[0] || '-',
    Имя: parts[1] || '-',
    Отчество: parts.slice(2).join(' ') || undefined,
  };
}

function xmlParty(kind: 'СвПрод' | 'СвПокуп', party: DocParty, directorName: string): string[] {
  const name = party.fullName || party.name || '—';
  const isIp = party.inn?.trim().length === 12 || /^(ИП|Индивидуальный предприниматель)\s/i.test(name);
  const lines = [`<${kind}${xmlAttrs({ ОКПО: party.okpo })}>`, '<ИдСв>'];
  if (isIp) {
    lines.push(`<СвИП${xmlAttrs({ ИННФЛ: party.inn, ОГРНИП: party.ogrn })}>`);
    lines.push(xmlEmpty('ФИО', fio(directorName, name)));
    lines.push('</СвИП>');
  } else {
    lines.push(xmlEmpty('СвЮЛУч', { НаимОрг: name, ИННЮЛ: party.inn, КПП: party.kpp }));
  }
  lines.push('</ИдСв>');
  if (party.legalAddress) {
    lines.push('<Адрес>');
    lines.push(xmlEmpty('АдрИнф', { КодСтр: '643', НаимСтран: 'РОССИЯ', АдрТекст: party.legalAddress }));
    lines.push('</Адрес>');
  }
  if (party.account || party.bankName || party.bik || party.corrAccount) {
    lines.push(`<БанкРекв${xmlAttrs({ НомерСчета: party.account })}>`);
    if (party.bankName || party.bik || party.corrAccount) {
      lines.push(xmlEmpty('СвБанк', { НаимБанк: party.bankName, БИК: party.bik, КорСчет: party.corrAccount }));
    }
    lines.push('</БанкРекв>');
  }
  if (party.phone || party.email) {
    lines.push('<Контакт>');
    if (party.phone) lines.push(xmlValue('Тлф', party.phone));
    if (party.email) lines.push(xmlValue('ЭлПочта', party.email));
    lines.push('</Контакт>');
  }
  lines.push(`</${kind}>`);
  return lines;
}

export function buildUpdXml(data: DocData, generatedAt = new Date()): { content: Buffer; fileName: string } {
  const seller = data.seller || { fullName: data.organization };
  const buyer = data.buyer || { name: data.customer };
  const sellerInn = filePart(seller.inn);
  const buyerInn = filePart(buyer.inn);
  const recipient = buyer.kpp ? `${buyerInn}_${filePart(buyer.kpp)}` : buyerInn;
  const id = `ON_NSCHFDOPPR_${recipient}_${sellerInn}_${fileDate(generatedAt)}_${randomUUID()}_0_0_0_0_0_00`;
  const onlyServices = data.items.length > 0 && data.items.every((item) => item.kind === 'service');
  const lines: string[] = [
    '<?xml version="1.0" encoding="windows-1251"?>',
    `<Файл${xmlAttrs({ 'xmlns:xs': 'http://www.w3.org/2001/XMLSchema', 'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance', ИдФайл: id, ВерсФорм: '5.03', ВерсПрог: 'WeCRM' })}>`,
    `<Документ${xmlAttrs({ КНД: '1115131', Функция: 'ДОП', ПоФактХЖ: 'Документ об отгрузке товаров (выполнении работ), передаче имущественных прав (документ об оказании услуг)', НаимДокОпр: 'Документ об отгрузке товаров (выполнении работ), передаче имущественных прав (Документ об оказании услуг)', ДатаИнфПр: xmlDate(generatedAt), ВремИнфПр: xmlTime(generatedAt), НаимЭконСубСост: `${seller.fullName || seller.name || data.organization}${seller.inn ? `, ИНН ${seller.inn}` : ''}${seller.kpp ? `, КПП ${seller.kpp}` : ''}` })}>`,
    `<СвСчФакт${xmlAttrs({ НомерДок: data.number, ДатаДок: data.date })}>`,
  ];
  const add = (values: string[], depth: number) => values.forEach((value) => lines.push('\t'.repeat(depth) + value));
  add(xmlParty('СвПрод', seller, data.directorName), 2);
  add(xmlParty('СвПокуп', buyer, ''), 2);
  lines.push('\t\t' + xmlEmpty('ДенИзм', { КодОКВ: '643', НаимОКВ: 'Российский рубль' }));
  if (onlyServices) {
    lines.push('\t\t<ИнфПолФХЖ1>');
    lines.push('\t\t\t' + xmlEmpty('ТекстИнф', { Идентиф: 'ТолькоУслуги', Значен: 'true' }));
    lines.push('\t\t</ИнфПолФХЖ1>');
  }
  lines.push('\t</СвСчФакт>', '\t<ТаблСчФакт>');
  data.items.forEach((item, index) => {
    const attrs: XmlAttrs = {
      НомСтр: index + 1,
      НаимТов: item.name,
      ОКЕИ_Тов: '796',
      НаимЕдИзм: item.unit || 'шт',
      КолТов: xmlQty(item.qty),
      ЦенаТов: xmlMoney(item.price),
      СтТовБезНДС: xmlMoney(item.sum),
      НалСт: 'без НДС',
      СтТовУчНал: xmlMoney(item.sum),
    };
    lines.push('\t\t' + `<СведТов${xmlAttrs(attrs)}>`);
    lines.push('\t\t\t' + xmlEmpty('ДопСведТов', { ПрТовРаб: item.kind === 'service' ? '3' : '1', КодТов: item.article }));
    lines.push('\t\t\t<Акциз>', '\t\t\t\t<БезАкциз>без акциза</БезАкциз>', '\t\t\t</Акциз>');
    lines.push('\t\t\t<СумНал>', '\t\t\t\t<БезНДС>без НДС</БезНДС>', '\t\t\t</СумНал>');
    const extra = [
      { Идентиф: 'Для1С_Наименование', Значен: item.name },
      { Идентиф: 'Для1С_ЕдиницаИзмерения', Значен: item.unit || 'шт' },
      { Идентиф: 'Для1С_ЕдиницаИзмеренияКод', Значен: '796' },
      ...(item.article ? [{ Идентиф: 'Для1С_Артикул', Значен: item.article }] : []),
      { Идентиф: 'Для1С_СтавкаНДС', Значен: 'без НДС' },
    ];
    extra.forEach((attrs) => lines.push('\t\t\t' + xmlEmpty('ИнфПолФХЖ2', attrs)));
    lines.push('\t\t</СведТов>');
  });
  lines.push(`\t\t<ВсегоОпл${xmlAttrs({ СтТовБезНДСВсего: xmlMoney(data.total), СтТовУчНалВсего: xmlMoney(data.total), КолНеттоВс: xmlQty(data.items.reduce((sum, item) => sum + item.qty, 0)) })}>`);
  lines.push('\t\t\t<СумНалВсего>', '\t\t\t\t<БезНДС>без НДС</БезНДС>', '\t\t\t</СумНалВсего>', '\t\t</ВсегоОпл>', '\t</ТаблСчФакт>');
  lines.push('\t<СвПродПер>');
  lines.push(`\t\t<СвПер${xmlAttrs({ СодОпер: onlyServices ? 'Услуги оказаны в полном объеме.' : 'Товары переданы в полном объеме.', ВидОпер: 'Продажа', ДатаПер: data.date })}>`);
  lines.push('\t\t\t' + xmlEmpty('ОснПер', { РеквНаимДок: data.basisName || 'Заказ клиента', РеквНомерДок: data.number, РеквДатаДок: data.date }));
  lines.push('\t\t</СвПер>', '\t</СвПродПер>');
  lines.push(`\t<Подписант${xmlAttrs({ ТипПодпис: '2', СпосПодтПолном: '1' })}>`);
  lines.push('\t\t' + xmlEmpty('ФИО', fio(data.directorName, seller.fullName || seller.name || data.organization)));
  lines.push('\t</Подписант>', '</Документ>', '</Файл>');
  return { content: iconv.encode(lines.join('\r\n'), 'win1251'), fileName: `${id}.xml` };
}
