// === Рендер этикетки/ценника по шаблону ===
// HTML строится в миллиметрах — тот же код используется для предпросмотра
// (масштаб через CSS-transform) и для печати ( @page { size: Ш×В мм } ).
import type { LabelTemplate, LabelBlock, LabelPrintItem } from '../types';

export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(v));
}

export interface LabelRenderCtx {
  /** SVG штрихкодов по тексту (запрошены с токеном и встроены инлайн) */
  barcodes: Record<string, string>;
  logoUrl: string | null;
}

function blockStyle(b: LabelBlock): string {
  const align = b.align || 'left';
  return [
    `position:absolute;left:${b.x}mm;top:${b.y}mm;width:${b.w}mm;height:${b.h}mm;`,
    `font-size:${b.fontSize || 10}pt;line-height:1.15;overflow:hidden;`,
    `text-align:${align};font-weight:${b.bold ? 700 : 400};`,
    'display:flex;flex-direction:column;justify-content:flex-start;',
    'font-family:Arial,Helvetica,sans-serif;color:#000;',
  ].join('');
}

export function blockHtml(b: LabelBlock, item: LabelPrintItem, ctx: LabelRenderCtx): string {
  const style = blockStyle(b);
  switch (b.type) {
    case 'name':
      return `<div style="${style}">${esc(item.name)}</div>`;
    case 'article':
      return `<div style="${style}">Арт. ${esc(item.article || item.sku || '—')}</div>`;
    case 'price':
      return `<div style="${style}"><span>${fmtPrice(item.price)} ₽</span>${item.priceTypeName ? `<span style="font-size:60%;opacity:0.7">${esc(item.priceTypeName)}</span>` : ''}</div>`;
    case 'barcode': {
      const code = (item.barcode || item.article || '').trim();
      if (!code) return '';
      const svg = ctx.barcodes[code];
      if (!svg) return '';
      // SVG масштабируем на ширину блока, высота — пропорционально
      return `<div style="${style}align-items:center;justify-content:center;">${svg.replace('<svg ', `<svg style="width:100%;height:100%;" preserveAspectRatio="none" `)}</div>`;
    }
    case 'qrcode': {
      const url = (item.productUrl || '').trim();
      if (!url) return '';
      const svg = ctx.barcodes[`qr:${url}`];
      if (!svg) return '';
      return `<div style="${style}align-items:center;justify-content:center;">${svg.replace('<svg ', '<svg style="width:100%;height:100%;" preserveAspectRatio="none" ')}</div>`;
    }
    case 'text':
      return `<div style="${style}">${b.html || ''}</div>`;
    case 'logo': {
      const src = ctx.logoUrl || '/logo.png';
      return `<div style="${style}display:flex;align-items:center;justify-content:center;"><img src="${esc(src)}" style="max-width:100%;max-height:100%;object-fit:contain;" alt=""/></div>`;
    }
    case 'image': {
      if (!item.imageUrl) return '';
      return `<div style="${style}display:flex;align-items:center;justify-content:center;"><img src="${esc(item.imageUrl)}" style="max-width:100%;max-height:100%;object-fit:contain;" alt=""/></div>`;
    }
    default:
      return '';
  }
}

/** HTML одной этикетки (размеры в мм) */
export function labelHtml(tpl: LabelTemplate, item: LabelPrintItem, ctx: LabelRenderCtx): string {
  const blocks = (tpl.layout || []).map(b => blockHtml(b, item, ctx)).join('');
  return `<div class="label" style="position:relative;width:${tpl.widthMm}mm;height:${tpl.heightMm}mm;overflow:hidden;background:#fff;">${blocks}</div>`;
}

/** Ориентация листа при печати: auto — как в шаблоне, иначе бо́льшая сторона по нужной оси */
export type LabelOrientation = 'auto' | 'landscape' | 'portrait';

/** Полный HTML-документ для печати: каждая этикетка — отдельная страница */
export function printDocumentHtml(tpl: LabelTemplate, items: LabelPrintItem[], copies: number, ctx: LabelRenderCtx, orientation: LabelOrientation = 'auto'): string {
  const pages: string[] = [];
  for (const item of items) {
    for (let c = 0; c < copies; c++) pages.push(labelHtml(tpl, item, ctx));
  }
  // при выбранной ориентации бо́льшая сторона этикетки идёт по нужной оси листа,
  // чтобы диалог печати браузера сразу предлагал альбомную/книжную ориентацию
  const w = Number(tpl.widthMm) || 0;
  const h = Number(tpl.heightMm) || 0;
  const pw = orientation === 'landscape' ? Math.max(w, h) : orientation === 'portrait' ? Math.min(w, h) : w;
  const ph = orientation === 'landscape' ? Math.min(w, h) : orientation === 'portrait' ? Math.max(w, h) : h;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Этикетки</title><style>
@page { size: ${pw}mm ${ph}mm; margin: 0; }
html,body { margin:0; padding:0; }
.label { page-break-after: always; }
.label:last-child { page-break-after: auto; }
</style></head><body>${pages.join('\n')}</body></html>`;
}
