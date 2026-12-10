import { prisma } from './prisma.js';

// Зависимые виды цен: цена вычисляется от базового вида цен с наценкой.
// Вычисление выполняется при чтении — материализации нет,
// поэтому все места чтения цен (витрина, выгрузки, документы) используют эти хелперы.

interface DependentFields {
  id: string;
  kind: string;
  basePriceTypeId: string | null;
  markupPercent: unknown; // Decimal | null
  roundEnabled: boolean;
  roundTo: unknown; // Decimal | null
}

// Расчёт цены зависимого вида от базовой
export function computeDependentPrice(basePrice: number, pt: { markupPercent: unknown; roundEnabled: boolean; roundTo: unknown }): number {
  const markup = Number(pt.markupPercent ?? 0);
  let price = basePrice * (1 + markup / 100);
  if (pt.roundEnabled) {
    const to = Math.max(Number(pt.roundTo ?? 100), 0.01);
    price = Math.ceil(price / to) * to;
  }
  // Убираем float-артефакты, оставляем до 2 знаков
  return Math.round(price * 100) / 100;
}

// Цена товара по виду цен: fixed — из product_prices, dependent — вычисляется от базового вида
export async function getProductPrice(productId: string, priceTypeId: string): Promise<number | null> {
  const pt = await prisma.priceType.findUnique({ where: { id: priceTypeId } });
  if (!pt) return null;
  if (pt.kind !== 'dependent') {
    const row = await prisma.productPrice.findUnique({ where: { productId_priceTypeId: { productId, priceTypeId } } });
    return row ? Number(row.price) : null;
  }
  if (!pt.basePriceTypeId) return null;
  const base = await prisma.productPrice.findUnique({ where: { productId_priceTypeId: { productId, priceTypeId: pt.basePriceTypeId } } });
  if (!base) return null;
  return computeDependentPrice(Number(base.price), pt);
}

// Подмешивает вычисленные цены зависимых видов в массив prices товаров (например, после include: { prices: true }).
// Мутирует product.prices: зависимые виды заменяются вычисленными значениями, отсутствующие — добавляются.
export async function attachDependentPrices(products: { id: string; prices: any[] }[]): Promise<void> {
  if (!products.length) return;
  const depTypes = (await prisma.priceType.findMany({ where: { kind: 'dependent' } })) as DependentFields[];
  if (!depTypes.length) return;
  for (const product of products) {
    for (const dep of depTypes) {
      if (!dep.basePriceTypeId) continue;
      const base = product.prices.find((p: any) => p.priceTypeId === dep.basePriceTypeId);
      const idx = product.prices.findIndex((p: any) => p.priceTypeId === dep.id);
      if (!base) {
        if (idx >= 0) product.prices.splice(idx, 1);
        continue;
      }
      const computed = { productId: product.id, priceTypeId: dep.id, price: computeDependentPrice(Number(base.price), dep) };
      if (idx >= 0) product.prices[idx] = { ...product.prices[idx], price: computed.price };
      else product.prices.push(computed);
    }
  }
}
