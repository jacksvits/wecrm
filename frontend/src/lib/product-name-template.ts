// Сборка предпросмотра названия номенклатуры по шаблону.
// Функция чистая: ничего не сохраняет и не меняет — название применяется в карточке только по кнопке пользователя.

export interface ProductNameTemplate {
  id: string;
  name: string;
  pattern: string;
  sortOrder?: number;
}

export interface NameTokenDef {
  token: string;
  label: string;
  key: string;
}

export const PRODUCT_NAME_TOKENS: NameTokenDef[] = [
  { token: '{brand}', label: 'Бренд', key: 'brand' },
  { token: '{category}', label: 'Категория', key: 'category' },
  { token: '{tags}', label: 'Теги', key: 'tags' },
  { token: '{width}', label: 'Ширина', key: 'width' },
  { token: '{height}', label: 'Высота', key: 'height' },
  { token: '{depth}', label: 'Глубина', key: 'depth' },
  { token: '{weight}', label: 'Вес', key: 'weight' },
  { token: '{sku}', label: 'Артикул', key: 'sku' },
];

const UNIT_PARENS_RE = /\(\s*(?:г|кг|мм|см|м|шт)\.?\s*\)/gi;
const EMPTY_PARENS_RE = /\(\s*[\/,·|:—–\s-]*\)/g;
const EMPTY_BRACKETS_RE = /\[\s*[\],\/·|:—–\s-]*\]/g;

export function buildNameByTemplate(pattern: string, values: Record<string, unknown>): string {
  let out = String(pattern || '');
  for (const def of PRODUCT_NAME_TOKENS) {
    const raw = values ? values[def.key] : '';
    const val = raw === null || raw === undefined ? '' : String(raw).trim();
    out = out.split(def.token).join(val);
  }

  // Убираем «двоения» разделителей, возникшие из-за пустых подстановок
  out = out
    .replace(/(?:\s*\/\s*){2,}/g, '/')
    .replace(/(?:\s*×\s*){2,}/g, '×')
    .replace(/(?:\s*,\s*){2,}/g, ', ')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(/(?:\s*\|\s*){2,}/g, ' | ');

  // Пустые скобки или скобки только с единицей измерения после пропущенного числа
  out = out.replace(UNIT_PARENS_RE, '').replace(EMPTY_PARENS_RE, '').replace(EMPTY_BRACKETS_RE, '');

  // Размеры вида 210 / 25 / 3 или 210/ 25 → 210/25/3; чистка пробелов перед запятой
  out = out
    .replace(/(\d)\s*\/\s*/g, '$1/')
    .replace(/\/\s+(\d)/g, '/$1')
    .replace(/(\d)\s*×\s*/g, '$1×')
    .replace(/×\s+(\d)/g, '×$1')
    // «×» перед единицей размера без числа — убираем сам знак умножения
    .replace(/\s*×\s*((?:мм|см|м)\b)/gi, ' $1')
    .replace(/(^|[\s(,])×\s*/g, '$1')
    .replace(/\s+,/g, ',')
    .replace(/,\s*/g, ', ')
    .replace(/[ \t]{2,}/g, ' ')
    // Висячая единица измерения после запятой (например, «(210×25 мм, г)» → «(210×25 мм)»)
    .replace(/,\s*(?:г|кг|мм|см|м|шт)\.?\s*\)/gi, ')')
    // Висячие запятые/тире перед закрывающей скобкой и после открывающей
    .replace(/[\s,;·—–-]+\)/g, ')')
    .replace(/\(\s*[-—–,:]/g, '(');

  // Повторный проход по скобкам после чистки разделителей и краевые разделители
  out = out
    .replace(UNIT_PARENS_RE, '')
    .replace(EMPTY_PARENS_RE, '')
    .replace(/^[\s,;/|·—–:]+/, '')
    .replace(/[\s,;/|·—–-]+$/, '')
    .replace(/\s+размер$/i, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return out;
}
