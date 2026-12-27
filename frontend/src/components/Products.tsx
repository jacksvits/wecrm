import VitrineDiscountsPanel from './VitrineDiscountsPanel';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type DragEvent as ReactDragEvent } from 'react';
import ReactQuill from './LazyQuill' ;
import { format } from 'date-fns';
import { api } from '../api/client';
import { navItems } from '../lib/navItems';
import { useAuth } from '../hooks/useAuth';
import { Vitrine } from './Vitrine';
import { Product, ProductCategory, Warehouse, PriceType, StockMovement, TopSellerItem, MostActiveItem, PriceHistory, InventoryItem, AnalogGroupInfo } from '../types';
import { useBrandProductDefaultImage } from '../lib/branding';
import { LabelPrintDialog } from './LabelPrintDialog';
import StockDocuments from './StockDocuments';
import { useIsMobile } from '../hooks/useIsMobile';
import { buildNameByTemplate, PRODUCT_NAME_TOKENS, type ProductNameTemplate } from '../lib/product-name-template';
import { QrScanner } from './QrScanner';
import { primeAudio } from '../lib/sound';
import OzonOrdersPanel from './OzonOrdersPanel';
import WordpressOrdersPanel from './WordpressOrdersPanel';
import SupplierNomenclature from './SupplierNomenclature';

const quillModules = {
  toolbar: [
    ['bold', 'italic', 'underline', 'strike'],
    [{ list: 'ordered' }, { list: 'bullet' }],
    ['link'],
    ['clean'],
  ],
};
const quillFormats = ['bold', 'italic', 'underline', 'strike', 'list', 'bullet', 'link'];

const TABS = [
  { key: 'vitrine', label: 'Витрина' },
  { key: 'discounts', label: 'Скидки и акции' },
  { key: 'sales', label: 'Заказы' },
  { key: 'reserves', label: 'Резервы' },
  { key: 'subscriptions', label: 'Подписки' },
  { key: 'stockgroup', label: 'Складской учёт' },
];

// Верхний уровень «Складского учёта»: контуры + инвентаризация + статистика + OZON
const STOCK_DIVISION_TABS = [
  { key: 'sale', label: 'Реализация' },
  { key: 'production', label: 'Производство' },
  { key: 'inventory', label: 'Инвентаризация' },
  { key: 'suppliers', label: 'Номенклатура поставщика' },
  { key: 'stats', label: 'Статистика' },
];

// Под-вкладки внутри контура: своя номенклатура / склад / цены у каждого контура.
// «Сборки / Разборки» — только в контурe «Производство» (после «Цен»).
const STOCK_TABS = [
  { key: 'nomenclature', label: 'Номенклатура' },
  { key: 'stock', label: 'Склад' },
  { key: 'prices', label: 'Цены' },
  { key: 'assembly', label: 'Сборки / Разборки' },
];

const KIND_LABELS: Record<string, string> = { product: 'Товар', service: 'Услуга' };
const KIND_COLORS: Record<string, string> = { product: '#dbeafe', service: '#ede9fe' };

// ===== Префиксы номеров резервов и заказов =====
// Задаются администратором кнопкой-шестерёнкой справа от поиска на вкладках «Резервы» и «Заказы».
// Номер документа хранится как число — префикс применяется при отображении, поэтому смена
// префикса мгновенно действует и на уже созданные резервы и заказы.
const RESERVE_DEFAULT_PREFIX = '00We-';
const SALE_DEFAULT_PREFIX = 'WE-';
const fmtReserveNo = (prefix: string, n: number) => `${(prefix || '').trim() || RESERVE_DEFAULT_PREFIX}${String(n).padStart(6, '0')}`;
const fmtSaleNo = (prefix: string, n: number) => `${(prefix || '').trim() || SALE_DEFAULT_PREFIX}${String(n).padStart(9, '0')}`;

const fmtMoney = (v: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(v);
const inputStyle: React.CSSProperties = { padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', width: '100%', boxSizing: 'border-box' };
const btnPrimary: React.CSSProperties = { padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', fontSize: 14, fontWeight: 500, cursor: 'pointer' };
const btnGhost: React.CSSProperties = { padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 };
// Маленькие кнопки действий категории (✎ / ✕), видны при наведении на строку дерева
const catActionBtn: React.CSSProperties = { border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 12, color: 'var(--text-muted)', padding: '0 3px', lineHeight: '18px' };
// Подписи и подсказки единиц измерения для настраиваемых колонок таблицы номенклатуры
const colThLabel = (c: { id: string; label: string }) =>
  c.id === 'width' ? 'Ширина, мм' : c.id === 'depth' ? 'Глубина, мм' : c.id === 'height' ? 'Высота, мм' : c.id === 'weight' ? 'Вес, г' : c.label;
const colUnitTitle = (id: string) =>
  id === 'width' ? 'Ширина, мм' : id === 'depth' ? 'Глубина, мм' : id === 'height' ? 'Высота, мм' : id === 'weight' ? 'Вес, г' : '';
const fmtDimValue = (v?: number | null) => (v === undefined || v === null || Number.isNaN(v) ? '—' : Number(v).toLocaleString('ru-RU', { maximumFractionDigits: 3 }));

const thStyle: React.CSSProperties = { textAlign: 'left', padding: '10px 12px', fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, borderBottom: '1px solid var(--border-color)', whiteSpace: 'nowrap' };
const tdStyle: React.CSSProperties = { padding: '10px 12px', fontSize: 14, borderBottom: '1px solid var(--border-color)' };
const overlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 };

interface CategoryNode { key: string; name: string; children: CategoryNode[]; products: Product[]; }

export function Products() {
  const [tab, setTab] = useState('vitrine');
  // Активная под-вкладка внутри «Складского учёта».
  // Формат: '<контур>.<раздел>' для контуров (sale.nomenclature, production.stock, ...)
  // либо прямой ключ для «Инвентаризация» / «Статистика» / «OZON Заказы».
  const [stockTab, setStockTab] = useState('sale.nomenclature');
  // Последний открытый раздел у каждого контура (возвращаемся туда при переключении контура)
  const [divisionSubTab, setDivisionSubTab] = useState<Record<string, string>>({ sale: 'nomenclature', production: 'nomenclature' });
  // Модал «Сборка / Разборка» (контур «Производство»)
  const [assemblyOpen, setAssemblyOpen] = useState(false);
  // Предзаполнение модала сборки (повтор/изменение операции) и обновление виджета истории
  const [assemblyInitial, setAssemblyInitial] = useState<any | null>(null);
  const [assemblyEditId, setAssemblyEditId] = useState<string | null>(null);
  const [asmRefreshKey, setAsmRefreshKey] = useState(0);
  // Действия над операциями сборки/разборки (виджет под-вкладки «Сборки / Разборки»)
  const resolveCompId = (c: any) => c.productId || products.find(p => p.name === c.name)?.id || '';
  const openAssemblyRepeat = (op: any) => {
    setAssemblyInitial({ kind: op.kind, productId: op.productId, quantity: op.quantity, warehouseId: op.warehouseId, warehouseToId: op.warehouseToId || op.warehouseId, components: (op.components || []).map((c: any) => ({ productId: resolveCompId(c), quantity: c.qty })) });
    setAssemblyEditId(null);
    setAssemblyOpen(true);
  };
  const openAssemblyEdit = (op: any) => {
    setAssemblyInitial({ kind: op.kind, productId: op.productId, quantity: op.quantity, warehouseId: op.warehouseId, warehouseToId: op.warehouseToId || op.warehouseId, components: (op.components || []).map((c: any) => ({ productId: resolveCompId(c), quantity: c.qty })) });
    setAssemblyEditId(op.id);
    setAssemblyOpen(true);
  };
  const deleteAssemblyOperation = async (op: any) => {
    if (!confirm(`Удалить операцию «${op.kind === 'assemble' ? 'Сборка' : 'Разборка'}: ${op.productName} × ${op.quantity}»?
Движения по складу будут откачены.`)) return;
    try {
      await api.products.assembleDelete(op.id);
      setAsmRefreshKey(k => k + 1);
    } catch (e: any) { alert(e.message || 'Ошибка'); }
  };
  // Подсветка строк группы аналогов (клик по бейджу «N аналогов»)
  const [analogHighlight, setAnalogHighlight] = useState<string | null>(null);
  // Страница «Заказы»: под-вкладки Витрина | OZON Заказы (OZON — только при активном плагине)
  const [ordersTab, setOrdersTab] = useState<'vitrine' | 'ozon' | 'wordpress'>('vitrine');
  const [wpSiteInfo, setWpSiteInfo] = useState<{ enabled: boolean; domain: string }>({ enabled: false, domain: '' });
  const [ozonEnabled, setOzonEnabled] = useState(false);
  const [ozonReserves, setOzonReserves] = useState<any[]>([]);
  const [allWarehouses, setAllWarehouses] = useState<Warehouse[]>([]); // все склады обоих контуров (фильтр истории движений)
  // Активный контур склада: sale (реализация) | production (производство) | null (прочие вкладки)
  const stockDivision = stockTab.startsWith('sale.') ? 'sale' : stockTab.startsWith('production.') ? 'production' : null;
  // Фактически показываемая вкладка контента
  const effectiveTab = tab === 'stockgroup' ? (stockDivision ? stockTab.split('.')[1] : stockTab) : tab;
  const { user } = useAuth();
  const isAdmin = (user as any)?.role === 'admin';
  // Складской учёт: администратор, менеджер или пользователь с опцией «Доступ к складскому учёту»
  const isPrivileged = ['admin', 'manager'].includes((user as any)?.role) || !!(user as any)?.stockAccess;
  // Гостевой доступ: в каталоге доступна только вкладка «Витрина»
  const isGuest = (user as any)?.isGuest === true;
  const visibleTabs = TABS.filter((t) => {
    if (isGuest) return t.key === 'vitrine';
    if (t.key === 'stockgroup' || t.key === 'discounts') return isPrivileged;
    return true;
  });
  const [products, setProducts] = useState<Product[]>([]);
  // Все существующие теги (для автоподстановки в таблице и модалке позиции)
  const [allTags, setAllTags] = useState<string[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [priceTypes, setPriceTypes] = useState<PriceType[]>([]);
  const [importXlsOpen, setImportXlsOpen] = useState(false);
  const [q, setQ] = useState('');
  // Префиксы номеров резервов и заказов: настройка администратором (шестерёнка справа от поиска).
  // Пустое значение = префикс по умолчанию (00We- / WE-).
  const [prefixes, setPrefixes] = useState<{ reservePrefix: string; salePrefix: string }>({ reservePrefix: '', salePrefix: '' });
  useEffect(() => {
    api.numberPrefixes.get().then(setPrefixes).catch(() => { /* недоступно — остаются префиксы по умолчанию */ });
  }, []);
  // Открытая модалка настройки префикса: резервы или заказы
  const [prefixModal, setPrefixModal] = useState<'reserve' | 'sale' | null>(null);
  const [whFilter, setWhFilter] = useState('all');
  // Сортировка таблицы «Склад»: текст — А→Я/Я→А, числа — по убыванию/возрастанию
  const [stockSort, setStockSort] = useState<{ key: 'name' | 'warehouse' | 'quantity' | 'reserved' | 'available'; dir: 'asc' | 'desc' } | null>(null);
// Детализация резерва: товар + склад строки таблицы «Склад», по которым кликнули в колонке «Резерв»
const [reserveDetail, setReserveDetail] = useState<{ product: Product; warehouseId: string | null } | null>(null);
  // фильтр склада для виджета «История движений» на вкладке «Статистика»
  const [statsWhFilter, setStatsWhFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  // свёрнутые группы: ключ "cat:<id категории>"
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  // Категории из 1С (группы и виды номенклатуры) + выбранный узел дерева
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [selCat, setSelCat] = useState<string>('all'); // 'all' | 'none' | categoryId

  const [productModal, setProductModal] = useState<Product | 'new' | null>(null);
  const [movementModal, setMovementModal] = useState<{ product: Product; type: 'income' | 'outcome' } | null>(null);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [whManageModal, setWhManageModal] = useState(false);
  const [ptModal, setPtModal] = useState<PriceType | 'new' | null>(null);
  // Панель-фильтр видов цен: подсветка колонки в матрице и открытое меню чипа
  const [highlightedPtId, setHighlightedPtId] = useState<string | null>(null);
  const [ptMenuId, setPtMenuId] = useState<string | null>(null);
  // Управление категориями: модалка создания/редактирования и удаления с переносом
  const [catModal, setCatModal] = useState<{ category: ProductCategory | 'new'; parentId?: string | null } | null>(null);
  const [catDelete, setCatDelete] = useState<{ category: ProductCategory; products: number; children: number } | null>(null);
  // Строка дерева категорий под курсором (показываем кнопки ✎ / ✕)
  const [hoverCat, setHoverCat] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<{ productId: string; priceTypeId: string; value: string; priceFrom: boolean } | null>(null);
  // Массовый выбор позиций (удаление / перенос в категорию)
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [labelPrintIds, setLabelPrintIds] = useState<string[] | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  // Видимость колонок таблицы номенклатуры (шестерёнка в строке фильтров).
  // Новые колонки габаритов/веса по умолчанию выключены (и для тех, у кого уже сохранён список скрытых колонок).
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(() => {
    const dimIds = ['width', 'depth', 'height', 'weight'];
    try {
      const raw = localStorage.getItem('wecrm.nomenclature.hiddenCols');
      const set = new Set<string>(raw ? JSON.parse(raw) : []);
      if (localStorage.getItem('wecrm.nomenclature.dimColsInit') !== '1') dimIds.forEach(id => set.add(id));
      return set;
    } catch { return new Set(dimIds); }
  });
  // Пользовательский порядок колонок (id колонок слева направо; пустой массив = порядок по умолчанию)
  const [colOrder, setColOrder] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('wecrm.nomenclature.colOrder') || '[]');
      return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
    } catch { return []; }
  });
  const [dragColId, setDragColId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);
  const [colsMenuOpen, setColsMenuOpen] = useState(false);
  useEffect(() => {
    localStorage.setItem('wecrm.nomenclature.hiddenCols', JSON.stringify([...hiddenCols]));
    localStorage.setItem('wecrm.nomenclature.dimColsInit', '1');
  }, [hiddenCols]);
  useEffect(() => { localStorage.setItem('wecrm.nomenclature.colOrder', JSON.stringify(colOrder)); }, [colOrder]);
  const toggleCol = (id: string) => setHiddenCols(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [bulkCat, setBulkCat] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  // Массовое применение шаблона названия к выделенным позициям
  const [bulkNameTemplates, setBulkNameTemplates] = useState<ProductNameTemplate[]>([]);
  const [bulkNameTplLoaded, setBulkNameTplLoaded] = useState(false);
  const [bulkNameTplId, setBulkNameTplId] = useState('');
  const [renamePreview, setRenamePreview] = useState<{ tpl: ProductNameTemplate; rows: { id: string; oldName: string; newName: string; isEmpty: boolean; changed: boolean }[] } | null>(null);
  const [renameChecked, setRenameChecked] = useState<Record<string, boolean>>({});
  const [renameSearch, setRenameSearch] = useState('');
  const [renameApplying, setRenameApplying] = useState(false);
  // Массовое переключение флага (витрина / ВК / OZON) у выбранных товаров
  const [bulkFlag, setBulkFlag] = useState('');
  // Массовое переключение тега у выбранных товаров
  const [bulkTag, setBulkTag] = useState('');



  const syncToVk = async () => {
    if (!confirm('Выгрузить все позиции с отметкой «ВК» в маркет группы ВКонтакте?')) return;
    try {
      const r = await api.products.vkSync();
      alert(`Синхронизация завершена: создано ${r.created}, обновлено ${r.updated}, ошибок ${r.failed}${r.errors.length ? '\n' + r.errors.slice(0, 10).join('\n') : ''}`);
      await load();
    } catch (e: any) {
      alert(e.message || 'Ошибка синхронизации с ВК');
    }
  };

  const syncToOzon = async () => {
    if (!confirm('Выгрузить все позиции с отметкой «OZON Seller» в маркетплейс OZON?')) return;
    try {
      const r = await api.products.ozonSync();
      alert(`Синхронизация завершена: создано ${r.created}, обновлено ${r.updated}, ошибок ${r.failed}${r.errors.length ? '\n' + r.errors.slice(0, 10).join('\n') : ''}`);
      await load();
    } catch (e: any) {
      alert(e.message || 'Ошибка синхронизации с OZON');
    }
  };

  // Импорт из OZON: привязка товаров CRM к карточкам OZON по артикулу


  // Переключение опции «Показывать на витрине» у вида цены
  const toggleVitrine = async (t: PriceType) => {
    try {
      await api.products.priceTypes.update(t.id, { forVitrine: !t.forVitrine });
      await load();
    } catch (e: any) { alert(e.message || 'Ошибка'); }
  };

  // Переключение признаков «Розничная» и «Использовать для безнала» у вида цены
  const togglePriceFlag = async (t: PriceType, flag: 'isRetail' | 'forCashless') => {
    try {
      await api.products.priceTypes.update(t.id, { [flag]: !t[flag] });
      await load();
    } catch (e: any) { alert(e.message || 'Ошибка'); }
  };

  // Переключение активности вида цены (показывается ли колонка в матрице)
  const togglePriceActive = async (t: PriceType) => {
    try {
      await api.products.priceTypes.update(t.id, { isActive: !t.isActive });
      await load();
    } catch (e: any) { alert(e.message || 'Ошибка'); }
  };

  const load = async () => {
    try {
      const [p, w, t, c, tg, ozs, ozWp] = await Promise.all([
        api.products.list({ division: stockDivision ?? 'sale' }),
        api.products.warehouses.list(stockDivision ?? 'sale'),
        api.products.priceTypes.list(stockDivision ?? 'sale'),
        api.products.categories.list(stockDivision ?? 'sale'),
        api.products.tags(),
        api.ozonPlugin.get().catch(() => null),
        api.wordpressPlugin.get().catch(() => null),
      ]);
      setOzonEnabled(!!(ozs as any)?.isActive);
      const wpUrl = String((ozWp as any)?.siteUrl || '');
      const wpDomain = wpUrl.replace(/^https?:\/\//i, '').split('/')[0] || '';
      setWpSiteInfo({ enabled: !!(ozWp as any)?.isActive && !!wpDomain, domain: wpDomain });
      api.products.warehouses.list().then(setAllWarehouses).catch(() => setAllWarehouses([]));
      setProducts(p);
      setWarehouses(w);
      setPriceTypes(t);
      setCategories(c);
      setAllTags(tg);
    } catch (e: any) {
      alert(e.message || 'Ошибка загрузки');
    } finally {
      setLoading(false);
    }
  };
  // Перезагрузка каталога при смене контура: склад отдаёт товары только активного контура
  useEffect(() => { setSelected(new Set()); load(); }, [stockDivision]);

  // мобильная версия (паттерн как в Layout/ContactList): вкладки на всю ширину экрана
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Корзина витрины: счётчик из localStorage + события от Vitrine
  const [cartCount, setCartCount] = useState(0);
  useEffect(() => {
    const read = () => {
      try { setCartCount((JSON.parse(localStorage.getItem('wecrm_vitrine_cart') || '[]') as any[]).reduce((s, i) => s + i.quantity, 0)); } catch { setCartCount(0); }
    };
    read();
    window.addEventListener('wecrm:cart', read);
    return () => window.removeEventListener('wecrm:cart', read);
  }, []);
  const openCart = () => {
    setTab('vitrine');
    setTimeout(() => window.dispatchEvent(new CustomEvent('wecrm:open-cart')), 60);
  };

  // Резерв-лист витрины: счётчик из localStorage + события от Vitrine
  const [reserveCount, setReserveCount] = useState(0);
  useEffect(() => {
    const read = () => {
      try { setReserveCount((JSON.parse(localStorage.getItem('wecrm_vitrine_reserve') || '[]') as any[]).reduce((s, i) => s + i.quantity, 0)); } catch { setReserveCount(0); }
    };
    read();
    window.addEventListener('wecrm:reserve', read);
    return () => window.removeEventListener('wecrm:reserve', read);
  }, []);
  const openReserveList = () => {
    setTab('vitrine');
    setTimeout(() => window.dispatchEvent(new CustomEvent('wecrm:open-reserve')), 60);
  };

  // === Сканер товаров ===
  // QR этикетки / ручной ввод → товар из каталога (null — не найден)
  const resolveScan = (text: string): any | null => {
    const raw = text.trim();
    if (!raw) return null;
    let article = raw;
    if (/^https?:\/\//i.test(raw)) {
      try {
        const u = new URL(raw);
        article = (u.searchParams.get('p') || u.pathname.split('/').filter(Boolean).pop() || raw).trim();
      } catch { /* не URL — ищем как артикул */ }
    }
    return products.find(x =>
      String(x.article || '').toLowerCase() === article.toLowerCase() ||
      String(x.sku || '').toLowerCase() === article.toLowerCase()) || null;
  };

  // Режим «Одна позиция»: карточка товара как у покупателя на витрине; неизвестный URL — в новой вкладке
  const openSingleScanned = (p: any | null, raw: string) => {
    setScannerOpen(false);
    if (p) {
      setTab('vitrine');
      if (p.article) { try { localStorage.setItem('wecrm_open_product', p.article); } catch { /* ignore */ } }
      setTimeout(() => window.dispatchEvent(new CustomEvent('wecrm:open-product')), 120);
      return;
    }
    if (/^https?:\/\//i.test(raw)) { window.open(raw, '_blank'); return; }
    alert(`Товар с артикулом «${raw}» не найден в каталоге`);
  };

  // Минимальная ненулевая цена товара (для корзины/резерва витрины)
  const minPriceOf = (p: any): number => {
    const v = ((p?.prices || []).filter((x: any) => Number(x.price) > 0) as any[])
      .sort((a, b) => Number(a.price) - Number(b.price));
    return Number(v[0]?.price ?? 0);
  };

  // Режим «Несколько»: список → корзина витрины
  const addScannedToCart = (items: { product: any; qty: number }[]) => {
    try {
      let next = JSON.parse(localStorage.getItem('wecrm_vitrine_cart') || '[]');
      for (const { product: p, qty } of items) {
        const stockQty = (p.stocks || []).reduce((sum: number, x: any) => sum + Number(x.quantity || 0), 0);
        const maxQty = p.kind === 'service' ? Number.MAX_SAFE_INTEGER : Math.max(stockQty, 1);
        const ex = next.find((i: any) => i.productId === p.id);
        next = ex
          ? next.map((i: any) => (i.productId === p.id ? { ...i, quantity: Math.min(i.quantity + qty, i.maxQty ?? maxQty) } : i))
          : [...next, { productId: p.id, name: p.name, unit: p.unit, imageUrl: p.images?.[0]?.url || '', price: minPriceOf(p), quantity: Math.min(qty, maxQty), maxQty }];
      }
      localStorage.setItem('wecrm_vitrine_cart', JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('wecrm:cart'));
    } catch { /* ignore */ }
  };

  // Режим «Несколько»: список → резерв-лист витрины (контрагента выберет при оформлении)
  const reserveScanned = (items: { product: any; qty: number }[]) => {
    try {
      let next = JSON.parse(localStorage.getItem('wecrm_vitrine_reserve') || '[]');
      for (const { product: p, qty } of items) {
        const ex = next.find((i: any) => i.productId === p.id);
        next = ex
          ? next.map((i: any) => (i.productId === p.id ? { ...i, quantity: i.quantity + qty } : i))
          : [...next, { productId: p.id, name: p.name, unit: p.unit, imageUrl: p.images?.[0]?.url || '', price: minPriceOf(p), quantity: qty }];
      }
      localStorage.setItem('wecrm_vitrine_reserve', JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('wecrm:reserve'));
    } catch { /* ignore */ }
    setScannerOpen(false);
    setTab('vitrine');
    setTimeout(() => window.dispatchEvent(new CustomEvent('wecrm:open-reserve')), 120);
  };

  // Избранное витрины: счётчик с сервера (личное у каждого пользователя) + события от Vitrine
  const [favoritesCount, setFavoritesCount] = useState(0);
  useEffect(() => {
    const read = () => {
      api.favorites.list()
        .then((gs: any[]) => setFavoritesCount(gs.reduce((s, g) => s + g.items.length, 0)))
        .catch(() => {});
    };
    read();
    window.addEventListener('wecrm:favorites', read);
    return () => window.removeEventListener('wecrm:favorites', read);
  }, []);
  const openFavorites = () => {
    setTab('vitrine');
    setTimeout(() => window.dispatchEvent(new CustomEvent('wecrm:open-favorites')), 60);
  };

  // Фильтр по виду: все / товары / услуги
  const [kindFilter, setKindFilter] = useState<'all' | 'product' | 'service'>('all');
  // Фильтр «В наличии»: 'off' — без фильтра, 'all' — по всем складам, иначе id склада
  const [inStockWh, setInStockWh] = useState<'off' | 'all' | string>('off');
  // Постраничный вывод номенклатуры
  const [pageSize, setPageSize] = useState<'25' | '50' | '100' | '200' | 'all'>('50');
  const [page, setPage] = useState(1);
  // Модалка «Поиск дублей»
  const [dupOpen, setDupOpen] = useState(false);
  // Быстрый фильтр по бейджу маркетплейса/витрины
  const [badgeFilter, setBadgeFilter] = useState<'all' | 'vk' | 'ozon' | 'wb' | 'avito' | 'ym' | 'vitrine' | 'wordpress'>('all');
  // Фильтр по тегам ('all' — все теги) и отдельный фильтр «Без тегов»
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [withoutTags, setWithoutTags] = useState(false);
  // Фильтр «Без фото»: позиции без собственных фото в карточке (заглушка дизайна фото не считается)
  const [withoutPhoto, setWithoutPhoto] = useState(false);

  // Теги, реально встречающиеся в текущей загруженной номенклатуре контура (без пустых значений)
  const tagOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      for (const t of (p.tags || [])) {
        const s = String(t || '').trim();
        if (s) set.add(s);
      }
    }
    if (tagFilter !== 'all') set.add(tagFilter); // чтобы выбранный тег можно было сбросить из списка
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [products, tagFilter]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    let list = products;
    if (kindFilter !== 'all') list = list.filter(p => (p.kind || 'product') === kindFilter)
    if (badgeFilter === 'vk') list = list.filter(p => p.syncToVk);
    if (badgeFilter === 'ozon') list = list.filter(p => p.syncToOzon);
    if (badgeFilter === 'wb') list = list.filter((p: any) => p.syncToWb);
    if (badgeFilter === 'avito') list = list.filter((p: any) => p.syncToAvito);
    if (badgeFilter === 'ym') list = list.filter((p: any) => p.syncToYandexMarket);
    if (badgeFilter === 'vitrine') list = list.filter(p => p.onVitrine);;
    if (badgeFilter === 'wordpress') list = list.filter(p => (p as any).syncToWordpress || (p as any).source === 'wordpress');
    if (tagFilter !== 'all') list = list.filter(p => (p.tags || []).includes(tagFilter));
    if (withoutTags) list = list.filter(p => !(p.tags || []).some(t => String(t || '').trim()));
    if (withoutPhoto) list = list.filter(p => (p.images || []).filter(im => im && im.url).length === 0);
    if (inStockWh !== 'off') list = list.filter(p => (p.stocks || []).reduce((sum, x) => sum + ((inStockWh === 'all' || (x as any).warehouseId === inStockWh) ? x.quantity : 0), 0) >= 1);
    if (!s) return list;
    return list.filter(p =>
      p.name.toLowerCase().includes(s) ||
      (p.sku || '').toLowerCase().includes(s) ||
      (p.category || '').toLowerCase().includes(s) ||
      (p.subcategory || '').toLowerCase().includes(s));
  }, [products, q, kindFilter, inStockWh, badgeFilter, tagFilter, withoutTags, withoutPhoto]);

  const searching = q.trim().length > 0;

  // Дерево категорий 1С (группы и виды номенклатуры): дети по родителю, отсортировано
  const catChildren = useMemo(() => {
    const m = new Map<string | null, ProductCategory[]>();
    for (const c of categories) {
      const list = m.get(c.parentId ?? null) ?? [];
      list.push(c);
      m.set(c.parentId ?? null, list);
    }
    for (const list of m.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return m;
  }, [categories]);

  // Все id узла-потомки (выбранная категория + вложенные)
  const catDescendants = useMemo(() => {
    const m = new Map<string, string[]>();
    const walk = (id: string): string[] => {
      if (m.has(id)) return m.get(id)!;
      const ids = [id];
      for (const ch of catChildren.get(id) ?? []) ids.push(...walk(ch.id));
      m.set(id, ids);
      return ids;
    };
    for (const c of categories) walk(c.id);
    return m;
  }, [categories, catChildren]);

  // Товары выбранной категории (с вложенными)
  const visible = useMemo(() => {
    if (selCat === 'all') return filtered;
    if (selCat === 'none') return filtered.filter(p => !p.categoryId);
    const ids = new Set(catDescendants.get(selCat) ?? [selCat]);
    return filtered.filter(p => p.categoryId && ids.has(p.categoryId));
  }, [filtered, selCat, catDescendants]);

  // Сброс страницы при изменении фильтров/размера страницы
  useEffect(() => { setPage(1); }, [q, kindFilter, badgeFilter, inStockWh, selCat, pageSize, tagFilter, withoutTags, withoutPhoto]);
  const pageSizeNum = pageSize === 'all' ? null : Number(pageSize);
  const totalPages = pageSizeNum ? Math.max(1, Math.ceil(visible.length / pageSizeNum)) : 1;
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const pagedVisible = useMemo(() => {
    if (!pageSizeNum) return visible;
    return visible.slice((currentPage - 1) * pageSizeNum, currentPage * pageSizeNum);
  }, [visible, pageSizeNum, currentPage]);

  // Количество позиций по узлам дерева (с учётом поиска/фильтров вида и наличия)
  const countByCat = useMemo(() => {
    const m = new Map<string, number>();
    const byId = new Map(categories.map(c => [c.id, c]));
    for (const p of filtered) {
      let cur = p.categoryId ? byId.get(p.categoryId) : undefined;
      const guard = new Set<string>();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        m.set(cur.id, (m.get(cur.id) ?? 0) + 1);
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
    }
    return m;
  }, [filtered, categories]);

  const toggleGroup = (key: string) => setExpanded(c => ({ ...c, [key]: !c[key] }));
  const isCollapsed = (key: string) => !searching && !expanded[key];

  // Удаление категории: сразу, если она пустая; иначе бэкенд вернёт 409 —
  // показываем модалку с выбором категории для переноса товаров
  const removeCategory = async (c: ProductCategory) => {
    try {
      await api.products.categories.delete(c.id);
      if (selCat === c.id) setSelCat('all');
      await load();
    } catch (e: any) {
      if (e.status === 409) {
        setCatDelete({ category: c, products: e.data?.products ?? 0, children: e.data?.children ?? 0 });
      } else {
        alert(e.message || 'Ошибка удаления');
      }
    }
  };

  // Рендер узла дерева категорий (как в «Виды и свойства» 1С: папки + виды)
  const renderCatNode = (c: ProductCategory, depth: number): ReactNode => {
    // Каталог во вкладке «Номенклатура» всегда развёрнут
    const collapsed = false;
    const count = countByCat.get(c.id) ?? 0;
    const selected = selCat === c.id;
    return (
      <div key={c.id} onMouseEnter={() => setHoverCat(c.id)} onMouseLeave={() => setHoverCat(h => (h === c.id ? null : h))}>
        <div onClick={() => setSelCat(c.id)} style={{
          display: 'flex', alignItems: 'center', gap: 4,
          padding: `5px 8px 5px ${8 + depth * 18}px`, cursor: 'pointer', fontSize: 13,
          background: selected ? 'var(--bg-hover)' : 'transparent',
          fontWeight: c.isGroup ? 600 : 400,
          color: c.isGroup ? 'var(--text-primary)' : 'var(--text-muted)',
          borderLeft: selected ? '2px solid #007AFF' : '2px solid transparent',
        }}>
          {c.isGroup ? (
            <span style={{ width: 14, fontSize: 10, color: 'var(--text-muted)' }}>▾</span>
          ) : <span style={{ width: 14 }} />}
          <span>{c.name}</span>
          <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: 12 }}>{count || ''}</span>
          {hoverCat === c.id && (
            <span style={{ display: 'flex', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
              <button title="Добавить подкатегорию" onClick={() => setCatModal({ category: 'new', parentId: c.id })} style={catActionBtn}>＋</button>
              <button title="Переименовать / перенести" onClick={() => setCatModal({ category: c })} style={catActionBtn}>✎</button>
              <button title="Удалить" onClick={() => removeCategory(c)} style={{ ...catActionBtn, color: '#dc2626' }}>✕</button>
            </span>
          )}
        </div>
        {!collapsed && (catChildren.get(c.id) ?? []).map(ch => renderCatNode(ch, depth + 1))}
      </div>
    );
  };

  // Сайдбар дерева категорий — общий для вкладок «Номенклатура», «Склад» и «Цены»
  const categorySidebar = (
    <div style={{ width: 280, flexShrink: 0, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, padding: '8px 0', maxHeight: 'calc(100vh - 220px)', overflow: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 8px 8px', margin: '0 0 4px', borderBottom: '1px solid var(--border-color)' }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em' }}>Категории</span>
        <button onClick={() => setCatModal({ category: 'new', parentId: null })} style={{ ...btnGhost, padding: '2px 10px', fontSize: 12 }}>+ Категория</button>
      </div>
      <div onClick={() => setSelCat('all')} style={{ display: 'flex', padding: '6px 8px', cursor: 'pointer', fontSize: 13, fontWeight: 600, background: selCat === 'all' ? 'var(--bg-hover)' : 'transparent', borderLeft: selCat === 'all' ? '2px solid #007AFF' : '2px solid transparent' }}>
        Все позиции
        <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontWeight: 400, fontSize: 12 }}>{filtered.length}</span>
      </div>
      {(catChildren.get(null) ?? []).map(c => renderCatNode(c, 0))}
      <div onClick={() => setSelCat('none')} style={{ display: 'flex', padding: '6px 8px', cursor: 'pointer', fontSize: 13, color: 'var(--text-muted)', background: selCat === 'none' ? 'var(--bg-hover)' : 'transparent', borderLeft: selCat === 'none' ? '2px solid #007AFF' : '2px solid transparent' }}>
        Без категории
        <span style={{ marginLeft: 'auto', fontSize: 12 }}>{filtered.filter(p => !p.categoryId).length}</span>
      </div>
    </div>
  );

  const activePriceTypes = useMemo(() => priceTypes.filter(t => t.isActive), [priceTypes]);
  const columnList = useMemo(() => [
    { id: 'tags', label: 'Теги' },
    { id: 'kind', label: 'Вид' },
    { id: 'unit', label: 'Ед.' },
    { id: 'stock', label: 'Остаток' },
    { id: 'width', label: 'Ширина' },
    { id: 'depth', label: 'Глубина' },
    { id: 'height', label: 'Высота' },
    { id: 'weight', label: 'Вес' },
    ...activePriceTypes.map(t => ({ id: `price:${t.id}`, label: t.label })),
  ], [activePriceTypes]);
  // Все колонки в пользовательском порядке (новые/неучтённые колонки дописываются в конец)
  const orderedColumns = useMemo(() => {
    const byId = new Map(columnList.map(c => [c.id, c]));
    const out: { id: string; label: string }[] = [];
    for (const id of colOrder) {
      const found = byId.get(id);
      if (found) { out.push(found); byId.delete(id); }
    }
    for (const c of columnList) if (byId.has(c.id)) out.push(c);
    return out;
  }, [columnList, colOrder]);
  const visibleColumns = useMemo(() => orderedColumns.filter(c => !hiddenCols.has(c.id)), [orderedColumns, hiddenCols]);
  const columnsCount = visibleColumns.length + 3; // чекбокс + Позиция + видимые настраиваемые колонки + действия

  const moveColumn = (id: string, dir: -1 | 1) => {
    const ids = orderedColumns.map(c => c.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setColOrder(ids);
  };
  const dropColumnOn = (targetId: string) => {
    if (!dragColId || dragColId === targetId) return;
    const ids = orderedColumns.map(c => c.id);
    const from = ids.indexOf(dragColId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    setColOrder(ids);
  };

  const totalStock = (p: Product) => (p.stocks || []).reduce((sum, s) => sum + s.quantity, 0);
  const priceOf = (p: Product, ptId: string) => (p.prices || []).find(x => x.priceTypeId === ptId)?.price;

  const toggleSelect = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // Якорь последней обычно выбранной строки для выделения диапазона по Shift + клик
  const lastCheckedRowIdRef = useRef<string | null>(null);

  // Выделение строки галочкой; при зажатом Shift выделяется диапазон на текущей странице между якорем и целью
  const handleRowToggle = (id: string, shiftKey = false) => {
    if (shiftKey) {
      const anchorId = lastCheckedRowIdRef.current;
      const a = anchorId ? pagedVisible.findIndex(p => p.id === anchorId) : -1;
      const b = pagedVisible.findIndex(p => p.id === id);
      if (a !== -1 && b !== -1) {
        const from = Math.min(a, b);
        const to = Math.max(a, b);
        setSelected(prev => {
          const next = new Set(prev);
          for (const p of pagedVisible.slice(from, to + 1)) next.add(p.id);
          return next;
        });
        // Якорь оставляем на исходной строке, чтобы следующие Shift+клики расширяли/сужали диапазон
        return;
      }
    }
    lastCheckedRowIdRef.current = id;
    toggleSelect(id);
  };

  // Плоский список категорий с отступами по глубине (как в карточке товара)
  const categoryOptions = useMemo(() => {
    const out: { id: string; label: string }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const c of catChildren.get(parentId) ?? []) {
        out.push({ id: c.id, label: `${'— '.repeat(depth)}${c.name}` });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [catChildren]);

  // Массовое переключение флага: стоявший снимается, отсутствующий устанавливается
  const BULK_FLAG_LABELS: Record<string, string> = { vitrine: '«На витрине»', vk: '«Товары в ВК»', ozon: '«Ozon»', wb: '«WB»', avito: '«Авито»', yandexmarket: '«Яндекс Маркет»', wordpress: '«WordPress»' };
  const bulkToggleFlag = async (flag: string) => {
    if (!flag || selected.size === 0) return;
    if (!confirm(`Переключить флаг ${BULK_FLAG_LABELS[flag]} у ${selected.size} выбранных позиций?\nУ товаров, где флаг стоит, он будет снят; где не стоит — установлен.`)) { setBulkFlag(''); return; }
    setBulkBusy(true);
    try {
      const r: any = await api.products.bulkFlags([...selected], flag as 'vitrine' | 'vk' | 'ozon' | 'wb' | 'avito' | 'yandexmarket');
      setSelected(new Set());
      setBulkFlag('');
      await load();
      alert(`Готово: установлено ${r.set}, снято ${r.cleared}`);
    } catch (err: any) {
      alert(err.message || 'Ошибка');
    } finally {
      setBulkBusy(false);
    }
  };

  // Массовое переключение тега: стоявший снимается, отсутствующий добавляется
  const bulkToggleTag = async (tag: string) => {
    if (!tag || selected.size === 0) return;
    if (!confirm(`Переключить тег «${tag}» у ${selected.size} выбранных позиций?\nУ товаров, где тег стоит, он будет снят; где не стоит — добавлен.`)) { setBulkTag(''); return; }
    setBulkBusy(true);
    try {
      const r: any = await api.products.bulkTags([...selected], tag);
      setSelected(new Set());
      setBulkTag('');
      await load();
      alert(`Готово: добавлено ${r.attached}, снято ${r.detached}`);
    } catch (err: any) {
      alert(err.message || 'Ошибка');
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkDelete = async () => {
    if (!confirm(`Удалить выбранные позиции (${selected.size})?`)) return;
    setBulkBusy(true);
    try {
      await api.products.bulkDelete([...selected]);
      setSelected(new Set());
      await load();
    } catch (e: any) {
      alert(e.message || 'Ошибка удаления');
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkMove = async () => {
    setBulkBusy(true);
    try {
      await api.products.bulkCategory([...selected], bulkCat || null);
      setSelected(new Set());
      setBulkCat('');
      await load();
    } catch (e: any) {
      alert(e.message || 'Ошибка переноса');
    } finally {
      setBulkBusy(false);
    }
  };

  // Догружаем общие шаблоны названия организации, когда пользователь впервые выделил позиции
  useEffect(() => {
    if (selected.size === 0 || bulkNameTplLoaded) return;
    let cancelled = false;
    api.products.nameTemplates.list()
      .then(list => { if (!cancelled) { setBulkNameTemplates(list); setBulkNameTplLoaded(true); } })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [selected.size, bulkNameTplLoaded]);

  // Inline-сохранение габаритов/веса из ячейки таблицы: оптимистично обновляем список, при ошибке откатываем
  const saveDimInline = async (id: string, field: 'width' | 'depth' | 'height' | 'weight', value: number | null): Promise<void> => {
    const prevVal = products.find(x => x.id === id)?.[field] ?? null;
    setProducts(prev => prev.map(x => x.id === id ? { ...x, [field]: value } : x));
    try {
      await api.products.update(id, { [field]: value } as Partial<Product>);
    } catch (e) {
      setProducts(prev => prev.map(x => x.id === id ? { ...x, [field]: prevVal } : x));
      throw e;
    }
  };

  const computeBulkRenameRows = (tpl: ProductNameTemplate) => {
    return [...selected]
      .map(id => products.find(p => p.id === id))
      .filter((p): p is Product => !!p)
      .map(p => {
        const categoryName = categories.find(c => c.id === p.categoryId)?.name || p.category || '';
        const nextName = buildNameByTemplate(tpl.pattern, {
          brand: p.brand || '',
          category: categoryName,
          tags: (p.tags || []).filter(Boolean).join(', '),
          width: p.width ?? '',
          height: p.height ?? '',
          depth: p.depth ?? '',
          weight: p.weight ?? '',
          sku: p.sku || '',
        }).trim();
        const isEmpty = !nextName;
        const changed = !isEmpty && nextName !== p.name.trim();
        return { id: p.id, oldName: p.name, newName: nextName, isEmpty, changed };
      });
  };

  const openBulkRenamePreview = () => {
    const tpl = bulkNameTemplates.find(t => t.id === bulkNameTplId);
    if (!tpl || selected.size === 0) return;
    const rows = computeBulkRenameRows(tpl);
    setRenamePreview({ tpl, rows });
    setRenameChecked(Object.fromEntries(rows.filter(r => r.changed).map(r => [r.id, true])));
    setRenameSearch('');
  };

  const applyBulkRename = async () => {
    if (!renamePreview || renameApplying) return;
    const toApply = renamePreview.rows.filter(r => r.changed && renameChecked[r.id]);
    if (!toApply.length) return;
    setRenameApplying(true);
    try {
      let updated = 0;
      for (let i = 0; i < toApply.length; i += 500) {
        const res = await api.products.bulkRename(toApply.slice(i, i + 500).map(r => ({ id: r.id, name: r.newName })));
        updated += res.updated || 0;
      }
      const skippedEmpty = renamePreview.rows.filter(r => r.isEmpty).length;
      setRenamePreview(null);
      setSelected(new Set());
      await load();
      alert(`Названия обновлены у ${updated} позиций` + (skippedEmpty ? `.\nПропущено из-за пустого результата шаблона: ${skippedEmpty} (у них не заполнены поля шаблона).` : ''));
    } catch (e: any) {
      alert(e.message || 'Ошибка применения шаблона названия');
    } finally {
      setRenameApplying(false);
    }
  };

  // Рекурсивный рендер узла дерева категорий (свёрнут по умолчанию)
  const countNode = (n: CategoryNode): number => n.products.length + n.children.reduce((s, c) => s + countNode(c), 0);
  const renderNode = (node: CategoryNode, depth: number): ReactNode[] => {
    const key = `cat:${node.key}`;
    const collapsed = isCollapsed(key);
    const rows: ReactNode[] = [
      <tr key={key} style={{ background: depth === 0 ? 'var(--bg-hover)' : 'transparent', cursor: 'pointer' }} onClick={() => toggleGroup(key)}>
        <td colSpan={columnsCount} style={{
          ...tdStyle,
          fontWeight: depth === 0 ? 600 : 400,
          fontSize: depth === 0 ? 14 : 13,
          paddingLeft: 12 + depth * 24,
          color: depth === 0 ? 'var(--text-primary)' : 'var(--text-muted)',
        }}>
          <span style={{ display: 'inline-block', width: 20, transition: 'transform 0.15s', transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}>▾</span>
          {node.name}
          <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 12, marginLeft: 8 }}>{countNode(node)}</span>
        </td>
      </tr>,
    ];
    if (!collapsed) {
      for (const child of node.children) rows.push(...renderNode(child, depth + 1));
      rows.push(...node.products.map(p => (
        <ProductRow
          key={p.id}
          p={p}
          indent={12 + (depth + 1) * 24 + 8}
          columns={visibleColumns}
          onSaveDim={saveDimInline}
          totalStock={totalStock(p)}
          priceOf={priceOf}
          onOpen={() => setProductModal(p)}
          onDelete={async () => {
            if (!confirm(`Удалить «${p.name}»?`)) return;
            try { await api.products.delete(p.id); await load(); } catch (e: any) { alert(e.message); }
          }}
          selected={selected.has(p.id)}
          onToggle={(shiftKey) => handleRowToggle(p.id, shiftKey)}
          allTags={allTags}
          onSaveTags={async (tags) => {
            try { await api.products.update(p.id, { tags }); await load(); } catch (e: any) { alert(e.message || 'Ошибка сохранения тегов'); }
          }}
          analogHighlighted={!!p.analogGroupId && p.analogGroupId === analogHighlight}
          onPrint={() => setLabelPrintIds([p.id])}
          onToggleAnalog={(gid) => setAnalogHighlight(prev => (prev === gid ? null : gid))}
        />
      )));
    }
    return rows;
  };

  const saveCell = async () => {
    if (!editingCell) return;
    const v = Number(editingCell.value.replace(',', '.'));
    if (Number.isFinite(v) && v >= 0) {
      try {
        await api.products.setPrice(editingCell.productId, editingCell.priceTypeId, v, editingCell.priceFrom);
        await load();
      } catch (e: any) {
        alert(e.message || 'Ошибка сохранения цены');
      }
    }
    setEditingCell(null);
  };

  // ===== Виджеты вкладки «Статистика» =====
  // Журнал движений: серверная фильтрация (склад + период) и постраничная пагинация (по 10 записей)
  const [statsMovements, setStatsMovements] = useState<StockMovement[]>([]);
  const [statsTotal, setStatsTotal] = useState(0);
  const [statsPage, setStatsPage] = useState(0);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsDateFrom, setStatsDateFrom] = useState('');
  const [statsDateTo, setStatsDateTo] = useState('');
  // Топы «Самые продаваемые» / «Самые активные»: один запрос на максимум из двух выборов
  const [topSellers, setTopSellers] = useState<TopSellerItem[]>([]);
  const [mostActive, setMostActive] = useState<MostActiveItem[]>([]);
  const [topLimit, setTopLimit] = useState(10);
  const [activeLimit, setActiveLimit] = useState(10);

  // ===== Порядок виджетов вкладки «Статистика» (drag&drop, запоминается в localStorage) =====
  type StatsWidgetId = 'reserves' | 'stock' | 'value' | 'active' | 'sellers' | 'history';
  const DEFAULT_STATS_ORDER: StatsWidgetId[] = ['reserves', 'stock', 'value', 'active', 'sellers', 'history'];
  const [statsOrder, setStatsOrder] = useState<StatsWidgetId[]>(() => {
    try {
      const s = JSON.parse(localStorage.getItem('statsWidgetsOrder') || 'null');
      if (Array.isArray(s) && s.length && s.every((x: string) => (DEFAULT_STATS_ORDER as string[]).includes(x))) return s as StatsWidgetId[];
    } catch { /* ignore */ }
    return DEFAULT_STATS_ORDER;
  });
  const [dragId, setDragId] = useState<StatsWidgetId | null>(null);
  const moveStatsWidget = (target: StatsWidgetId) => {
    if (!dragId || dragId === target) return;
    setStatsOrder(prev => {
      const next = prev.filter(x => x !== dragId);
      next.splice(next.indexOf(target), 0, dragId);
      try { localStorage.setItem('statsWidgetsOrder', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const statsWidgetOrder = (id: StatsWidgetId) => ({ order: statsOrder.indexOf(id) * 10 });
  const statsDragProps = (id: StatsWidgetId) => ({
    onDragOver: (e: ReactDragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; },
    onDrop: () => moveStatsWidget(id),
  });
  const dragHandle = (id: StatsWidgetId) => (
    <span
      draggable
      onDragStart={e => { e.dataTransfer.setData('text/plain', ''); e.dataTransfer.effectAllowed = 'move'; setDragId(id); }}
      onDragEnd={() => setDragId(null)}
      title='Перетащить для изменения порядка виджетов'
      style={{ position: 'absolute', top: 10, right: 10, cursor: 'grab', color: 'var(--text-muted)', fontSize: 14, userSelect: 'none', zIndex: 2, lineHeight: 1 }}
    >&#x2807;</span>
  );
  // Данные виджетов «Складской остаток» и «Цена склада»
  const statsStockInfo = useMemo(() => {
    let inPos = 0, inUnits = 0, outPos = 0;
    for (const pr of products) {
      const q = totalStock(pr);
      if (q > 0) { inPos++; inUnits += q; } else outPos++;
    }
    return { inPos, inUnits, outPos };
  }, [products]);
  const [stockValue, setStockValue] = useState<{ buySum: number; retailSum: number; hasRetail: boolean } | null>(null);
  useEffect(() => {
    if (effectiveTab !== 'stats') return;
    let alive = true;
    api.products.stockValue()
      .then(v => { if (alive) setStockValue({ buySum: v.buySum, retailSum: v.retailSum, hasRetail: v.hasRetail }); })
      .catch(() => { if (alive) setStockValue(null); });
    return () => { alive = false; };
  }, [effectiveTab]);
  // периоды топов: независимые у каждого виджета, по умолчанию — текущая неделя
  type TopPeriod = 'today' | 'yesterday' | 'week' | 'month' | 'quarter' | 'year' | 'custom';
  const [sellPeriod, setSellPeriod] = useState<TopPeriod>('week');
  const [sellDateFrom, setSellDateFrom] = useState('');
  const [sellDateTo, setSellDateTo] = useState('');
  const [activePeriod, setActivePeriod] = useState<TopPeriod>('week');
  const [activeDateFrom, setActiveDateFrom] = useState('');
  const [activeDateTo, setActiveDateTo] = useState('');
  const topPeriodLabel: Record<TopPeriod, string> = {
    today: 'Сегодня', yesterday: 'Вчера', week: 'Неделя', month: 'Месяц',
    quarter: 'Квартал', year: 'Год', custom: 'Свой период',
  };
  const toLocalDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  // границы периода: неделя — с понедельника, квартал — с первого месяца квартала
  const getTopPeriodRange = (period: TopPeriod, customFrom: string, customTo: string): { dateFrom?: string; dateTo?: string; label: string } => {
    const now = new Date();
    const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
    if (period === 'custom') return { dateFrom: customFrom || undefined, dateTo: customTo || undefined, label: 'выбранный период' };
    let from: Date;
    switch (period) {
      case 'today': from = startOfDay(now); break;
      case 'yesterday': { const y = startOfDay(now); y.setDate(y.getDate() - 1); return { dateFrom: toLocalDate(y), dateTo: toLocalDate(y), label: 'вчера' }; }
      case 'month': from = new Date(now.getFullYear(), now.getMonth(), 1); break;
      case 'quarter': from = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1); break;
      case 'year': from = new Date(now.getFullYear(), 0, 1); break;
      default: { from = startOfDay(now); from.setDate(from.getDate() - ((from.getDay() + 6) % 7)); }
    }
    return { dateFrom: toLocalDate(from), dateTo: toLocalDate(now), label: topPeriodLabel[period].toLowerCase() };
  };
  const STATS_PAGE = 10;
  const statsTotalPages = Math.max(1, Math.ceil(statsTotal / STATS_PAGE));
  // окно номеров страниц: первая, последняя и ±2 вокруг текущей (остальное — многоточие)
  const statsPages: (number | '…')[] = [];
  for (let p = 0; p < statsTotalPages; p++) {
    if (p === 0 || p === statsTotalPages - 1 || Math.abs(p - statsPage) <= 2) statsPages.push(p);
  }
  for (let i = 1; i < statsPages.length; i++) {
    if (statsPages[i] !== '…' && statsPages[i - 1] !== '…' && (statsPages[i] as number) - (statsPages[i - 1] as number) > 1) {
      statsPages.splice(i, 0, '…');
      i++;
    }
  }

  const loadStatsMovements = async (page = 0) => {
    setStatsLoading(true);
    try {
      const data = await api.products.movements({
        warehouseId: statsWhFilter === 'all' ? undefined : statsWhFilter,
        dateFrom: statsDateFrom || undefined,
        dateTo: statsDateTo || undefined,
        limit: STATS_PAGE,
        offset: page * STATS_PAGE,
      });
      setStatsTotal(data.total);
      setStatsMovements(data.items);
      setStatsPage(page);
    } catch (e: any) {
      alert(e.message || 'Ошибка загрузки');
    } finally {
      setStatsLoading(false);
    }
  };

  // виджеты грузятся независимо: у каждого свой период (два параллельных запроса)
  const loadStatsTops = async () => {
    try {
      const [sellersData, activeData] = await Promise.all([
        api.products.statsTop(topLimit, getTopPeriodRange(sellPeriod, sellDateFrom, sellDateTo)),
        api.products.statsTop(activeLimit, getTopPeriodRange(activePeriod, activeDateFrom, activeDateTo)),
      ]);
      setTopSellers(sellersData.topSellers);
      setMostActive(activeData.mostActive);
    } catch (e: any) {
      alert(e.message || 'Ошибка загрузки');
    }
  };

  // журнал: первую страницу перезагружаем при смене склада или периода
  useEffect(() => {
    if (effectiveTab === 'stats') loadStatsMovements(0);
        if (ozonEnabled) api.ozonPlugin.postings(7).then(d => setOzonReserves(d.reserves || [])).catch(() => setOzonReserves([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, statsWhFilter, statsDateFrom, statsDateTo]);

  // топы: при открытии вкладки и при смене размера выборки
  useEffect(() => {
    if (effectiveTab === 'stats') loadStatsTops();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, topLimit, activeLimit, sellPeriod, sellDateFrom, sellDateTo, activePeriod, activeDateFrom, activeDateTo]);

  const visibleMovements = statsMovements;
  const shownSellers = topSellers.slice(0, topLimit);
  const topMaxQty = shownSellers[0]?.qty || 1;
  const shownActive = mostActive.slice(0, activeLimit);
  const topMaxOps = shownActive[0]?.ops || 1;
  const topSelectStyle: React.CSSProperties = { ...inputStyle, width: 'auto', padding: '4px 8px', fontSize: 13 };

  // товары (не услуги) для складского учёта
  const stockProducts = useMemo(() => visible.filter(p => p.kind !== 'service'), [visible]);

  // Кликабельный заголовок таблицы «Склад»: первый клик — А→Я (текст) или по убыванию (числа),
  // повторный — в обратную сторону; клик по другой колонке начинает с её направления по умолчанию
  const stockTh = (label: string, key: 'name' | 'warehouse' | 'quantity' | 'reserved' | 'available', numeric = false) => (
    <th
      style={{ ...thStyle, cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }}
      title="Нажмите для сортировки"
      onClick={() => setStockSort(prev => (prev && prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: numeric ? 'desc' : 'asc' }))}
    >
      {label}
      {stockSort?.key === key && <span style={{ marginLeft: 4, fontSize: 10 }}>{stockSort.dir === 'asc' ? '▲' : '▼'}</span>}
    </th>
  );

  // Строки таблицы «Склад» в плоском виде — сортировка применяется к ним после фильтров
  const stockRows = stockProducts.flatMap(p => {
    const list = (p.stocks || []).filter(s => whFilter === 'all' || s.warehouseId === whFilter);
    // товары без остатков тоже показываем с нулями — иначе часть каталога невидима в складской вкладке
    if (!list.length) {
      return [{ key: `${p.id}-empty`, p, wh: whFilter === 'all' ? null : warehouses.find(w => w.id === whFilter), qty: 0, res: 0, empty: true }];
    }
    return list.map(s => ({ key: s.id, p, wh: warehouses.find(w => w.id === s.warehouseId), qty: s.quantity, res: s.reserved, empty: false }));
  });
  if (stockSort) {
    const { key, dir } = stockSort;
    const mul = dir === 'asc' ? 1 : -1;
    stockRows.sort((a, b) => {
      let r = 0;
      if (key === 'name') r = (a.p.name || '').localeCompare(b.p.name || '', 'ru');
      else if (key === 'warehouse') r = (a.wh?.name || '').localeCompare(b.wh?.name || '', 'ru');
      else if (key === 'quantity') r = a.qty - b.qty;
      else if (key === 'reserved') r = a.res - b.res;
      else r = (a.qty - a.res) - (b.qty - b.res);
      return r * mul;
    });
  }

  if (loading) return <div style={{ padding: 24 }}>Загрузка...</div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Каталог</h2>
        {(user as any)?.stockAccess && (
          <button onClick={() => { primeAudio(); setScannerOpen(true); }} title="Сканер товаров"
            style={{ position: 'relative', marginLeft: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/>
              <line x1="7" y1="12" x2="17" y2="12"/>
            </svg>
          </button>
        )}
        <button onClick={openCart} title="Корзина"
          style={{ position: 'relative', marginLeft: (user as any)?.stockAccess ? 8 : 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 12, border: '1px solid rgba(120,180,255,0.40)', background: 'linear-gradient(135deg, #007aff 0%, #5856d6 50%, #af52de 100%)', color: '#fff', cursor: 'pointer', boxShadow: '0 4px 20px rgba(0,122,255,0.35), inset 0 1px 0 rgba(255,255,255,0.25)' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
          </svg>
          {cartCount > 0 && <span style={{ position: 'absolute', top: -6, right: -6, background: '#fff', color: '#007aff', border: '1px solid rgba(120,180,255,0.40)', borderRadius: 10, fontSize: 11, padding: '1px 6px', fontWeight: 700 }}>{cartCount}</span>}
        </button>
        <button onClick={openReserveList} title="В резерве"
          style={{ position: 'relative', marginLeft: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 12, border: '1px solid rgba(120,255,122,0.40)', background: 'linear-gradient(135deg, rgb(10,136,0) 0%, rgb(51,194,120) 50%, rgb(4,110,0) 100%)', color: '#fff', cursor: 'pointer', boxShadow: 'rgba(8,255,0,0.35) 0 4px 20px, inset 0 1px 0 rgba(255,255,255,0.25)' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path fillRule="evenodd" clipRule="evenodd" d="M17 3.8H7C5.78497 3.8 4.8 4.78497 4.8 6V15.7647C4.8 16.574 5.24438 17.318 5.95698 17.7017L10.957 20.394C11.6081 20.7446 12.3919 20.7446 13.043 20.394L18.043 17.7017C18.7556 17.318 19.2 16.574 19.2 15.7647V6C19.2 4.78497 18.215 3.8 17 3.8ZM7 2C4.79086 2 3 3.79086 3 6V15.7647C3 17.2362 3.80796 18.5889 5.1036 19.2866L10.1036 21.9789C11.2875 22.6164 12.7125 22.6164 13.8964 21.9789L18.8964 19.2866C20.192 18.5889 21 17.2362 21 15.7647V6C21 3.79086 19.2091 2 17 2H7Z" fill="currentColor"/>
            <path fillRule="evenodd" clipRule="evenodd" d="M16.7248 8.63051C17.0763 8.98198 17.0763 9.55183 16.7248 9.9033L11.7627 14.8654C11.4113 15.2169 10.8414 15.2169 10.4899 14.8654L7.81839 12.1939C7.46692 11.8424 7.46691 11.2726 7.81839 10.9211C8.16986 10.5696 8.7397 10.5696 9.09118 10.9211L11.1263 12.9562L15.4521 8.63051C15.8035 8.27904 16.3734 8.27904 16.7248 8.63051Z" fill="currentColor"/>
          </svg>
          {reserveCount > 0 && <span style={{ position: 'absolute', top: -6, right: -6, background: '#fff', color: 'rgb(10,136,0)', border: '1px solid rgba(120,255,122,0.40)', borderRadius: 10, fontSize: 11, padding: '1px 6px', fontWeight: 700 }}>{reserveCount}</span>}
        </button>
        <button onClick={openFavorites} title="Избранное"
          style={{ position: 'relative', marginLeft: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 12, border: '1px solid rgba(255,193,7,0.40)', background: 'linear-gradient(135deg, #f59e0b 0%, #fbbf24 50%, #d97706 100%)', color: '#fff', cursor: 'pointer', boxShadow: 'rgba(245,158,11,0.35) 0 4px 20px, inset 0 1px 0 rgba(255,255,255,0.25)' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
          {favoritesCount > 0 && <span style={{ position: 'absolute', top: -6, right: -6, background: '#fff', color: '#d97706', border: '1px solid rgba(255,193,7,0.40)', borderRadius: 10, fontSize: 11, padding: '1px 6px', fontWeight: 700 }}>{favoritesCount}</span>}
        </button>
        {effectiveTab === 'nomenclature' && (
          <button onClick={() => setProductModal('new')} style={btnPrimary}>+ Позиция</button>
        )}
        {effectiveTab === 'stock' && (
          <button onClick={() => setWhManageModal(true)} style={btnPrimary}>+ Склад</button>
        )}
        {effectiveTab === 'prices' && (
          <button onClick={() => setPtModal('new')} style={btnPrimary}>+ Вид цены</button>
        )}
      </div>

      <div style={{
        display: 'flex', gap: 8,
        borderBottom: '1px solid var(--border-color)',
        marginBottom: 16,
        ...(isMobile ? { margin: '0 -8px 16px', overflowX: 'auto', scrollbarWidth: 'none' } : {}),
      }}>
        {visibleTabs.map((t) => (
          <Fragment key={t.key}>
            <button
              onClick={() => setTab(t.key)}
              style={{
                padding: '10px 16px', border: 'none',
                background: tab === t.key ? 'var(--bg-hover)' : 'transparent',
                color: tab === t.key ? '#007AFF' : 'var(--text-primary)',
                borderBottom: tab === t.key ? '2px solid #007AFF' : '2px solid transparent',
                cursor: 'pointer', fontSize: 14, fontWeight: 500, borderRadius: '8px 8px 0 0',
                ...(isMobile ? { flexShrink: 0, padding: '10px 12px', whiteSpace: 'nowrap' } : {}),
              }}
            >
              {t.label}
            </button>
          </Fragment>
        ))}
      </div>

      {/* Верхний уровень «Складского учёта»: контуры + инвентаризация + статистика + OZON */}
      {tab === 'discounts' && <VitrineDiscountsPanel />}
      {tab === 'stockgroup' && (
        <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border-color)', marginBottom: 8, flexWrap: 'wrap' }}>
          {STOCK_DIVISION_TABS.map(st => {
            const active = st.key === 'sale' || st.key === 'production' ? stockDivision === st.key : stockTab === st.key;
            return (
              <button
                key={st.key}
                onClick={() => setStockTab(st.key === 'sale' || st.key === 'production' ? `${st.key}.${divisionSubTab[st.key] ?? 'nomenclature'}` : st.key)}
                style={{
                  padding: '10px 16px', border: 'none',
                  background: active ? 'var(--bg-hover)' : 'transparent',
                  color: active ? '#007AFF' : 'var(--text-primary)',
                  borderBottom: active ? '2px solid #007AFF' : '2px solid transparent',
                  cursor: 'pointer', fontSize: 14, fontWeight: 500, borderRadius: '8px 8px 0 0',
                }}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Под-вкладки активного контура: Номенклатура | Склад | Цены */}
      {tab === 'stockgroup' && stockDivision && (
        <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border-color)', marginBottom: 12, flexWrap: 'wrap' }}>
          {STOCK_TABS.filter(st => st.key !== 'assembly' || stockDivision === 'production').map(st => (
            <button
              key={st.key}
              onClick={() => { setDivisionSubTab(prev => ({ ...prev, [stockDivision]: st.key })); setStockTab(`${stockDivision}.${st.key}`); }}
              style={{
                padding: '8px 14px', border: 'none',
                background: effectiveTab === st.key ? 'var(--bg-hover)' : 'transparent',
                color: effectiveTab === st.key ? '#007AFF' : 'var(--text-muted)',
                borderBottom: effectiveTab === st.key ? '2px solid #007AFF' : '2px solid transparent',
                cursor: 'pointer', fontSize: 13, fontWeight: 500, borderRadius: '8px 8px 0 0',
              }}
            >
              {st.label}
            </button>
          ))}
        </div>
      )}

      {/* Поиск по каталогу */}
      <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          placeholder="Поиск: название, артикул, категория"
          style={{
            flex: 1,
            minWidth: 0,
            padding: '8px 14px',
            borderRadius: 12,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-color)',
            color: 'var(--text-color)',
            fontSize: 14,
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
        {/* Кнопка «Сборка / Разборка» — на вкладке сборок справа от поиска */}
        {effectiveTab === 'assembly' && (
          <button
            onClick={() => { setAssemblyInitial(null); setAssemblyEditId(null); setAssemblyOpen(true); }}
            style={{ padding: '8px 16px', flexShrink: 0, borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', fontSize: 14, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap' }}
          >
            Сборка / Разборка
          </button>
        )}
        {/* Настройка префикса номеров резервов/заказов — только администратор */}
        {isAdmin && (effectiveTab === 'reserves' || effectiveTab === 'sales') && (
          <button
            onClick={() => setPrefixModal(effectiveTab === 'reserves' ? 'reserve' : 'sale')}
            title={effectiveTab === 'reserves' ? 'Префикс номеров резервов' : 'Префикс номеров заказов'}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, flexShrink: 0, borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-muted)', cursor: 'pointer' }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </button>
        )}
      </div>

      {/* Модалка настройки префикса номеров (только администратор) */}
      {prefixModal && (
        <NumberPrefixModal
          type={prefixModal}
          initial={prefixModal === 'reserve' ? prefixes.reservePrefix : prefixes.salePrefix}
          onClose={() => setPrefixModal(null)}
          onSaved={setPrefixes}
        />
      )}

      {/* ===== Витрина ===== */}
      {tab === 'vitrine' && <Vitrine search={q} />}

      {/* ===== Резервы ===== */}
      {tab === 'reserves' && <ReservesTab prefixes={prefixes} />}
      {tab === 'sales' && (
        <div>
          {/* Под-вкладки: Витрина | OZON Заказы (OZON — только при активном плагине OZON Seller) */}
          <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border-color)', marginBottom: 12, flexWrap: 'wrap' }}>
            <button
              onClick={() => setOrdersTab('vitrine')}
              style={{
                padding: '10px 16px', border: 'none',
                background: ordersTab === 'vitrine' ? 'var(--bg-hover)' : 'transparent',
                color: ordersTab === 'vitrine' ? '#007AFF' : 'var(--text-primary)',
                borderBottom: ordersTab === 'vitrine' ? '2px solid #007AFF' : '2px solid transparent',
                cursor: 'pointer', fontSize: 14, fontWeight: 500, borderRadius: '8px 8px 0 0',
              }}>
              Витрина
            </button>
            {wpSiteInfo.enabled && (
              <button
                onClick={() => setOrdersTab('wordpress')}
                style={{
                  padding: '10px 16px', border: 'none',
                  background: ordersTab === 'wordpress' ? 'var(--bg-hover)' : 'transparent',
                  color: ordersTab === 'wordpress' ? '#007AFF' : 'var(--text-primary)',
                  borderBottom: ordersTab === 'wordpress' ? '2px solid #007AFF' : '2px solid transparent',
                  cursor: 'pointer', fontSize: 14, fontWeight: 500, borderRadius: '8px 8px 0 0',
                }}>
                Заказы - {wpSiteInfo.domain}
              </button>
            )}
            {ozonEnabled && (
              <button
                onClick={() => setOrdersTab('ozon')}
                style={{
                  padding: '10px 16px', border: 'none',
                  background: ordersTab === 'ozon' ? 'var(--bg-hover)' : 'transparent',
                  color: ordersTab === 'ozon' ? '#007AFF' : 'var(--text-primary)',
                  borderBottom: ordersTab === 'ozon' ? '2px solid #007AFF' : '2px solid transparent',
                  cursor: 'pointer', fontSize: 14, fontWeight: 500, borderRadius: '8px 8px 0 0',
                }}>
                OZON Заказы
              </button>
            )}
          </div>
          {ordersTab === 'vitrine' && <SalesTab prefixes={prefixes} />}
          {ordersTab === 'ozon' && ozonEnabled && <OzonOrdersPanel />}
          {ordersTab === 'wordpress' && wpSiteInfo.enabled && <WordpressOrdersPanel domain={wpSiteInfo.domain} />}
        </div>
      )}

      {/* ===== Подписки ===== */}
      {tab === 'subscriptions' && <SubscriptionsTab />}

      {/* ===== Номенклатура ===== */}
      {effectiveTab === 'nomenclature' && (
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          {categorySidebar}
          <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
  
            {/* Фильтр: все / товары / услуги */}
            <div style={{ display: 'flex', border: '1px solid var(--border-color)', borderRadius: 10, overflow: 'hidden' }}>
              {([['all', 'Все'], ['product', 'Товары'], ['service', 'Услуги']] as const).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setKindFilter(val)}
                  style={{
                    padding: '8px 16px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 13,
                    background: kindFilter === val ? 'var(--accent, #007AFF)' : 'transparent',
                    color: kindFilter === val ? '#fff' : 'var(--text-primary)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <select
              value={inStockWh}
              onChange={e => setInStockWh(e.target.value)}
              title="Показывать позиции с остатком: на всех складах или на выбранном"
              style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 13, background: inStockWh === 'off' ? '#fff' : 'var(--accent, #007AFF)', color: inStockWh === 'off' ? 'var(--text-primary)' : '#fff', cursor: 'pointer', maxWidth: 220 }}
            >
              <option value="off">— Наличие —</option>
              <option value="all">В наличии: все склады</option>
              {warehouses.filter(w => w.isActive).map(w => (
                <option key={w.id} value={w.id}>В наличии: {w.name}</option>
              ))}
            </select>
            <select
              value={badgeFilter}
              onChange={e => setBadgeFilter(e.target.value as any)}
              style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 13, background: '#fff', cursor: 'pointer' }}
            >
              <option value="all">— Бейджи —</option>
              <option value="ozon">OZON Seller</option>
              <option value="wb">WB Seller</option>
              <option value="avito">Авито</option>
              <option value="ym">Яндекс Маркет</option>
              <option value="vk">ВКонтакте</option>
              <option value="wordpress">WordPress</option>
              <option value="vitrine">На витрине</option>
            </select>
            <select
              value={tagFilter}
              onChange={e => {
                const v = e.target.value;
                setTagFilter(v);
                if (v !== 'all') setWithoutTags(false);
              }}
              title="Фильтр по тегу позиции"
              style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 13, background: tagFilter === 'all' ? '#fff' : 'var(--accent, #007AFF)', color: tagFilter === 'all' ? 'var(--text-primary)' : '#fff', cursor: 'pointer', maxWidth: 220 }}
            >
              <option value="all">— Теги —</option>
              {tagOptions.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <button
              onClick={() => {
                const next = !withoutTags;
                setWithoutTags(next);
                if (next) setTagFilter('all');
              }}
              title="Показать только позиции без тегов (повторное нажатие сбрасывает фильтр)"
              style={{ ...btnGhost, padding: '8px 12px', borderRadius: 10, fontSize: 13, whiteSpace: 'nowrap', background: withoutTags ? 'var(--accent, #007AFF)' : 'var(--bg-card)', color: withoutTags ? '#fff' : 'var(--text-primary)', borderColor: withoutTags ? 'var(--accent, #007AFF)' : 'var(--border-color)' }}
            >
              Без тегов
            </button>
            <button
              data-testid="without-photo-filter"
              onClick={() => setWithoutPhoto(v => !v)}
              title="Показать только позиции без фото (повторное нажатие сбрасывает фильтр)"
              style={{ ...btnGhost, padding: '8px 12px', borderRadius: 10, fontSize: 13, whiteSpace: 'nowrap', background: withoutPhoto ? 'var(--accent, #007AFF)' : 'var(--bg-card)', color: withoutPhoto ? '#fff' : 'var(--text-primary)', borderColor: withoutPhoto ? 'var(--accent, #007AFF)' : 'var(--border-color)' }}
            >
              Без фото
            </button>
            <button
              onClick={() => setDupOpen(true)}
              style={{ ...btnGhost, marginLeft: 'auto', padding: '8px 12px', fontSize: 13 }}
            >
              Поиск дублей
            </button>
            {/* Настройка видимых колонок таблицы */}
            <div style={{ position: 'relative' }}>
              <button
                onClick={() => setColsMenuOpen(v => !v)}
                title="Колонки таблицы"
                style={{ ...btnGhost, padding: '8px 10px', display: 'flex', alignItems: 'center', color: colsMenuOpen ? 'var(--accent, #007AFF)' : undefined }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
              </button>
              {colsMenuOpen && (
                <>
                  <div onClick={() => setColsMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                  <div style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 50, minWidth: 300, maxWidth: '92vw', maxHeight: '82vh', overflowY: 'auto', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, boxShadow: '0 8px 24px rgba(0,0,0,.15)', padding: '8px 0' }}>
                    <div style={{ padding: '2px 14px 6px', fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Строк на странице</div>
                    <div style={{ display: 'flex', gap: 6, padding: '0 12px 8px', flexWrap: 'wrap' }}>
                      {(['25', '50', '100', '200', 'all'] as const).map(sz => (
                        <button
                          key={sz}
                          onClick={() => setPageSize(sz)}
                          style={{ ...btnGhost, padding: '4px 10px', background: pageSize === sz ? 'var(--accent, #007AFF)' : 'var(--bg-card)', color: pageSize === sz ? '#fff' : 'var(--text-primary)' }}
                        >
                          {sz === 'all' ? 'Все' : sz}
                        </button>
                      ))}
                    </div>
                    <div style={{ borderTop: '1px solid var(--border-color)', margin: '4px 0 6px' }} />
                    <div style={{ padding: '2px 14px 4px', fontSize: 12, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Колонки таблицы</div>
                    <div style={{ padding: '0 14px 8px', fontSize: 11, color: 'var(--text-muted)' }}>Перетащите строку мышью или нажимайте ↑ / ↓, чтобы изменить порядок колонок</div>
                    {orderedColumns.map((c, idx) => (
                      <div
                        key={c.id}
                        draggable
                        onDragStart={e => { setDragColId(c.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.id); }}
                        onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dragOverColId !== c.id) setDragOverColId(c.id); }}
                        onDragLeave={() => setDragOverColId(prev => (prev === c.id ? null : prev))}
                        onDrop={e => { e.preventDefault(); dropColumnOn(c.id); setDragColId(null); setDragOverColId(null); }}
                        onDragEnd={() => { setDragColId(null); setDragOverColId(null); }}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px 4px 8px', fontSize: 13,
                          borderTop: dragOverColId === c.id && dragColId !== c.id ? '2px solid var(--accent, #007AFF)' : '2px solid transparent',
                          background: dragOverColId === c.id && dragColId !== c.id ? 'var(--bg-hover)' : 'transparent',
                          opacity: dragColId === c.id ? 0.5 : 1, cursor: 'grab',
                        }}
                      >
                        <span title="Перетащить колонку" style={{ cursor: 'grab', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', padding: '0 2px' }}>
                          <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor"><circle cx="3" cy="3" r="1.5"/><circle cx="9" cy="3" r="1.5"/><circle cx="3" cy="8" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="3" cy="13" r="1.5"/><circle cx="9" cy="13" r="1.5"/></svg>
                        </span>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, cursor: 'pointer', color: 'var(--text-primary)' }} title={colUnitTitle(c.id) || c.label}>
                          <input type="checkbox" style={{ width: 15, height: 15, cursor: 'pointer', flexShrink: 0 }} checked={!hiddenCols.has(c.id)} onChange={() => toggleCol(c.id)} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.label}</span>
                        </label>
                        <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                          <button
                            type="button"
                            title="Переместить колонку выше"
                            disabled={idx === 0}
                            onClick={() => moveColumn(c.id, -1)}
                            style={{ width: 26, height: 26, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: idx === 0 ? 'default' : 'pointer', opacity: idx === 0 ? 0.4 : 1, fontSize: 14, lineHeight: 1 }}
                          >↑</button>
                          <button
                            type="button"
                            title="Переместить колонку ниже"
                            disabled={idx === orderedColumns.length - 1}
                            onClick={() => moveColumn(c.id, 1)}
                            style={{ width: 26, height: 26, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: idx === orderedColumns.length - 1 ? 'default' : 'pointer', opacity: idx === orderedColumns.length - 1 ? 0.4 : 1, fontSize: 14, lineHeight: 1 }}
                          >↓</button>
                        </div>
                      </div>
                    ))}
                    <div style={{ borderTop: '1px solid var(--border-color)', margin: '6px 0' }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 8px' }}>
                      <button onClick={() => setHiddenCols(new Set())} style={{ ...btnGhost, width: '100%', textAlign: 'center' }}>Показать все</button>
                      {colOrder.length > 0 && (
                        <button onClick={() => setColOrder([])} style={{ ...btnGhost, width: '100%', textAlign: 'center' }}>Порядок по умолчанию</button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Панель массовых действий */}
          {selected.size > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, padding: '8px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>Выбрано: {selected.size}</span>
              {/* Объединение в аналоги: общий остаток = наибольший из выбранных */}
              {selected.size >= 2 && (
                <button onClick={async () => {
                  if (!confirm(`Объединить ${selected.size} выбранных позиций в группу аналогов?\nОстанется общий остаток — наибольший из выбранных; собственные остатки остальных спишутся.`)) return;
                  setBulkBusy(true);
                  try {
                    const res = await api.products.analogs.merge([...selected]);
                    alert(`Объединено. Общий остаток группы: ${res.keptQty} шт.`);
                    setSelected(new Set()); load();
                  } catch (e: any) { alert(e.message || 'Ошибка'); }
                  finally { setBulkBusy(false); }
                }} disabled={bulkBusy} style={btnPrimary}>Объединить</button>
              )}
              <button onClick={() => setLabelPrintIds([...selected])} title="Печать этикеток/ценников по выбранным позициям" style={btnGhost}>🖨️ Этикетки</button>
              <select value={bulkCat} onChange={e => setBulkCat(e.target.value)} style={{ ...inputStyle, maxWidth: 280 }}>
                <option value="">— Без категории —</option>
                {categoryOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              <select
                value={bulkFlag}
                onChange={e => { setBulkFlag(e.target.value); bulkToggleFlag(e.target.value); }}
                disabled={bulkBusy}
                style={{ ...inputStyle, maxWidth: 170, opacity: bulkBusy ? 0.6 : 1, cursor: 'pointer' }}
              >
                <option value="">— Флаги —</option>
                <option value="vitrine">На витрине</option>
                <option value="vk">Товары в ВК</option>
                <option value="ozon">Ozon</option>
                <option value="wb">WB</option>
                <option value="avito">Авито</option>
                <option value="yandexmarket">Яндекс Маркет</option>
                <option value="wordpress">WordPress</option>
              </select>
              <select
                value={bulkTag}
                onChange={e => { setBulkTag(e.target.value); bulkToggleTag(e.target.value); }}
                disabled={bulkBusy}
                style={{ ...inputStyle, maxWidth: 170, opacity: bulkBusy ? 0.6 : 1, cursor: 'pointer' }}
              >
                <option value="">— Теги —</option>
                {(allTags || []).map((t: string) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <select
                value={bulkNameTplId}
                onChange={e => setBulkNameTplId(e.target.value)}
                disabled={bulkBusy || bulkNameTemplates.length === 0}
                title={bulkNameTemplates.length === 0 ? 'Шаблоны названия не созданы — создайте их в карточке товара (Основное → Сборка названия по шаблону)' : 'Шаблон для массовой смены названия выбранных позиций'}
                style={{ ...inputStyle, maxWidth: 210, opacity: bulkNameTemplates.length === 0 ? 0.6 : 1, cursor: 'pointer' }}
              >
                <option value="">{bulkNameTemplates.length === 0 ? '— Нет шаблонов названия —' : '— Шаблон названия —'}</option>
                {bulkNameTemplates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <button
                onClick={openBulkRenamePreview}
                disabled={!bulkNameTplId || bulkBusy}
                title="Применить выбранный шаблон к названиям выделенных позиций (с предпросмотром)"
                style={{ ...btnGhost, fontWeight: 600, opacity: (!bulkNameTplId || bulkBusy) ? 0.55 : 1, whiteSpace: 'nowrap' }}
              >Применить название</button>
              <button onClick={bulkMove} disabled={bulkBusy} style={{ ...btnPrimary, opacity: bulkBusy ? 0.6 : 1 }}>Перенести</button>
              <button onClick={bulkDelete} disabled={bulkBusy} style={{ ...btnPrimary, background: '#dc2626', opacity: bulkBusy ? 0.6 : 1 }}>Удалить</button>
              <button onClick={() => { setSelected(new Set()); setBulkCat(''); }} style={btnGhost}>Снять выбор</button>
            </div>
          )}
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>
                    <input
                      type="checkbox"
                      title="Выбрать все на странице; на строках: Shift + клик — выбрать диапазон"
                      style={{ width: 15, height: 15, cursor: 'pointer' }}
                      checked={pagedVisible.length > 0 && pagedVisible.every(p => selected.has(p.id))}
                      onChange={e => { lastCheckedRowIdRef.current = null; setSelected(e.target.checked ? new Set(pagedVisible.map(p => p.id)) : new Set()); }}
                    />
                  </th>
                  <th style={thStyle}>Позиция</th>
                  {visibleColumns.map(c => <th key={c.id} style={thStyle} title={colUnitTitle(c.id) || c.label}>{colThLabel(c)}</th>)}
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {pagedVisible.map(p => (
                  <ProductRow
                    key={p.id}
                    p={p}
                    indent={12}
                    columns={visibleColumns}
                    onSaveDim={saveDimInline}
                    totalStock={totalStock(p)}
                    priceOf={priceOf}
                    onOpen={() => setProductModal(p)}
                    onDelete={async () => {
                      if (!confirm(`Удалить «${p.name}»?`)) return;
                      try { await api.products.delete(p.id); await load(); } catch (e: any) { alert(e.message); }
                    }}
                    selected={selected.has(p.id)}
                    onToggle={(shiftKey) => handleRowToggle(p.id, shiftKey)}
                    allTags={allTags}
                    onSaveTags={async (tags) => {
                      try { await api.products.update(p.id, { tags }); await load(); } catch (e: any) { alert(e.message || 'Ошибка сохранения тегов'); }
                    }}
                    analogHighlighted={!!p.analogGroupId && p.analogGroupId === analogHighlight}
          onPrint={() => setLabelPrintIds([p.id])}
                    onToggleAnalog={(gid) => setAnalogHighlight(prev => (prev === gid ? null : gid))}
                  />
                ))}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={columnsCount} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)' }}>
                      Позиции не найдены
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Пагинация номенклатуры */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Показано {pageSizeNum ? (pagedVisible.length ? `${(currentPage - 1) * pageSizeNum + 1}–${(currentPage - 1) * pageSizeNum + pagedVisible.length}` : '0') : visible.length} из {visible.length}
              </span>
              {pageSizeNum && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
                  <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={currentPage <= 1} style={btnGhost}>Назад</button>
                  {dupPageButtons(totalPages, currentPage).map((pg, idx) => pg === '…'
                    ? <span key={`e${idx}`} style={{ padding: '0 4px', color: 'var(--text-muted)' }}>…</span>
                    : <button key={pg} onClick={() => setPage(pg)} style={{ ...btnGhost, fontWeight: pg === currentPage ? 700 : 400, background: pg === currentPage ? 'var(--accent, #007AFF)' : 'var(--bg-card)', color: pg === currentPage ? '#fff' : 'var(--text-primary)' }}>{pg}</button>
                  )}
                  <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={currentPage >= totalPages} style={btnGhost}>Вперёд</button>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Стр. {currentPage} из {totalPages}</span>
                </div>
              )}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* ===== Склад ===== */}
      {effectiveTab === 'stock' && (
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          {categorySidebar}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              onClick={() => setWhFilter('all')}
              style={{ ...btnGhost, background: whFilter === 'all' ? 'var(--bg-hover)' : 'var(--bg-card)', fontWeight: whFilter === 'all' ? 600 : 400 }}
            >
              Все склады
            </button>
            {warehouses.map(w => (
              <button
                key={w.id}
                onClick={() => setWhFilter(w.id)}
                {...(w.isActive ? {} : { title: 'Неактивен — на витрине не показывается' })}
                style={{ ...btnGhost, background: whFilter === w.id ? 'var(--bg-hover)' : 'var(--bg-card)', fontWeight: whFilter === w.id ? 600 : 400, ...(w.isActive ? {} : { opacity: 0.55 }) }}
              >
                {w.name}
              </button>
            ))}
            <span style={{ flex: 1 }} />
            {/* Сборка/разборка — только контур «Производство» */}
            {stockDivision === 'production' && (
              <button onClick={() => setAssemblyOpen(true)} style={{ ...btnGhost, fontWeight: 600 }}>
                Сборка / Разборка
              </button>
            )}
            <button onClick={() => setWhManageModal(true)} style={btnGhost}>
              Управление складами
            </button>
          </div>

          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {stockTh('Товар', 'name')}
                  {stockTh('Склад', 'warehouse')}
                  {stockTh('Остаток', 'quantity', true)}
                  {stockTh('Резерв', 'reserved', true)}
                  {stockTh('Доступно', 'available', true)}
                  <th style={thStyle}>Действия</th>
                </tr>
              </thead>
              <tbody>
                {stockRows.map(r => (
                  <tr key={r.key}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 500 }}>{r.p.name}</div>
                      {r.p.sku && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.p.sku}</div>}
                    </td>
                    <td style={tdStyle}>{r.wh?.name || '—'}</td>
                    <td style={tdStyle}>{fmtMoney(r.qty)} {r.p.unit}</td>
                    <td
                      style={{
                        ...tdStyle,
                        ...(r.res !== 0 && !r.empty ? { cursor: 'pointer', color: r.res < 0 ? '#dc2626' : '#d97706', fontWeight: 500 } : {}),
                      }}
                      {...(r.res !== 0 && !r.empty ? {
                        title: 'Нажмите, чтобы увидеть, кем и под каким номером зарезервировано',
                        onClick: () => setReserveDetail({ product: r.p, warehouseId: r.wh?.id || null }),
                      } : {})}
                    >
                      {fmtMoney(r.res)} {r.p.unit}
                    </td>
                    {/* Отрицательное «Доступно» = резерв превышает остаток: тоже показываем детализацию резерва */}
                    <td
                      style={{
                        ...tdStyle,
                        fontWeight: 600,
                        ...(r.qty - r.res < 0 && !r.empty ? { cursor: 'pointer', color: '#dc2626' } : {}),
                      }}
                      {...(r.qty - r.res < 0 && !r.empty ? {
                        title: 'Резерв превышает остаток — нажмите, чтобы увидеть детализацию',
                        onClick: () => setReserveDetail({ product: r.p, warehouseId: r.wh?.id || null }),
                      } : {})}
                    >
                      {fmtMoney(r.qty - r.res)} {r.p.unit}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                      <button
                        style={{ ...btnGhost, marginRight: 8, color: '#059669' }}
                        onClick={() => setMovementModal({ product: r.p, type: 'income' })}
                      >
                        Приход
                      </button>
                      <button
                        style={{ ...btnGhost, color: '#dc2626', ...(r.empty ? { opacity: 0.5, cursor: 'not-allowed' } : {}) }}
                        disabled={r.empty}
                        {...(r.empty ? { title: 'Нет остатка для списания' } : {})}
                        onClick={() => setMovementModal({ product: r.p, type: 'outcome' })}
                      >
                        Расход
                      </button>
                    </td>
                  </tr>
                ))}
                {stockRows.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)' }}>
                      Остатков нет — добавьте приход
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* Модал детализации резерва по клику из колонки «Резерв» таблицы «Склад» */}
      {reserveDetail && (
        <ReserveDetailModal
          product={reserveDetail.product}
          warehouseId={reserveDetail.warehouseId}
          prefixes={prefixes}
          onClose={() => setReserveDetail(null)}
        />
      )}

      {/* ===== Номенклатура поставщика ===== */}
      {effectiveTab === 'suppliers' && <SupplierNomenclature />}

      {/* ===== Инвентаризация ===== */}
      {effectiveTab === 'inventory' && (
        <>
          <StockDocuments />
          <InventoryTab />
        </>
      )}
      {effectiveTab === 'assembly' && (
        <AssemblyHistoryWidget
          asmRefreshKey={asmRefreshKey}
          onRepeatOperation={openAssemblyRepeat}
          onEditOperation={openAssemblyEdit}
          onDeleteOperation={deleteAssemblyOperation}
        />
      )}

      {/* ===== Статистика ===== */}
      {effectiveTab === 'stats' && (
        <div className='mobile-grid-1' style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(520px, 1fr))', gap: 16, alignItems: 'start' }}>
          {/* Виджет «Складской остаток»: сколько позиций в наличии / нет в наличии */}
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden', position: 'relative', ...statsWidgetOrder('stock') }} {...statsDragProps('stock')}>
            {dragHandle('stock')}
            <div style={{ padding: '12px 12px 8px' }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Складской остаток</h3>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>по позициям каталога</div>
            </div>
            <div style={{ padding: '0 12px 12px', display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 14 }}>
                <span style={{ color: 'var(--text-secondary)' }}>В наличии</span>
                <b style={{ whiteSpace: 'nowrap' }}>{statsStockInfo.inPos} поз. · {fmtMoney(statsStockInfo.inUnits)} шт</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 14 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Нет в наличии</span>
                <b style={{ whiteSpace: 'nowrap' }}>{statsStockInfo.outPos} поз.</b>
              </div>
            </div>
          </div>
          {/* Виджет «Цена склада»: закупочная и розничная сумма остатка */}
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden', position: 'relative', ...statsWidgetOrder('value') }} {...statsDragProps('value')}>
            {dragHandle('value')}
            <div style={{ padding: '12px 12px 8px' }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Цена склада</h3>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>оценка текущего остатка</div>
            </div>
            <div style={{ padding: '0 12px 12px', display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 14 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Закупочная</span>
                <b style={{ whiteSpace: 'nowrap' }}>{stockValue ? `${fmtMoney(stockValue.buySum)} ₽` : '—'}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 14 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Розничная</span>
                <b style={{ whiteSpace: 'nowrap' }}>{!stockValue ? '—' : stockValue.hasRetail ? `${fmtMoney(stockValue.retailSum)} ₽` : 'не задан розничный вид цен'}</b>
              </div>
            </div>
          </div>
          {/* Виджет «Резервы по новым заказам» (перенесён из OZON Заказы) — на всю ширину сетки */}
          {ozonEnabled && (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden', gridColumn: '1 / -1', position: 'relative', ...statsWidgetOrder('reserves') }} {...statsDragProps('reserves')}>
              {dragHandle('reserves')}
              <div style={{ padding: '12px 12px 8px' }}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Резервы по новым заказам ({ozonReserves.reduce((sum, r) => sum + (r.quantity || 0), 0)} шт)</h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>неотгруженные заказы OZON за 7 дней</div>
              </div>
              <div style={{ overflowX: 'auto', maxHeight: 420, overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Артикул</th>
                      <th style={thStyle}>Название</th>
                      <th style={thStyle}>Зарезерв.</th>
                      <th style={thStyle}>Заказы</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ozonReserves.map((r: any) => (
                      <tr key={r.offer_id}>
                        <td style={{ ...tdStyle, fontFamily: 'monospace', fontSize: 12 }}>{r.offer_id}</td>
                        <td style={{ ...tdStyle, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.name}>{r.name}</td>
                        <td style={{ ...tdStyle, fontWeight: 700 }}>{r.quantity}</td>
                        <td style={{ ...tdStyle, fontSize: 11, fontFamily: 'monospace', wordBreak: 'break-all' }}>{(r.postings || []).join(', ')}</td>
                      </tr>
                    ))}
                    {!ozonReserves.length && (
                      <tr><td colSpan={4} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)' }}>Незавершённых заказов нет — резервы отсутствуют</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Виджет «Самые активные»: позиции с самым частым изменением остатка */}
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden', position: 'relative', ...statsWidgetOrder('active') }} {...statsDragProps('active')}>
            {dragHandle('active')}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', padding: '12px 12px 8px', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Самые активные</h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>самое частое изменение остатка за {getTopPeriodRange(activePeriod, activeDateFrom, activeDateTo).label}</div>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <select value={activePeriod} onChange={e => setActivePeriod(e.target.value as TopPeriod)} title='Период' style={topSelectStyle}>
                  {(Object.keys(topPeriodLabel) as TopPeriod[]).map(k => <option key={k} value={k}>{topPeriodLabel[k]}</option>)}
                </select>
                {activePeriod === 'custom' && (
                  <>
                    <input type='date' value={activeDateFrom} onChange={e => setActiveDateFrom(e.target.value)} title='Дата от' style={topSelectStyle} />
                    <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>—</span>
                    <input type='date' value={activeDateTo} onChange={e => setActiveDateTo(e.target.value)} title='Дата до' style={topSelectStyle} />
                  </>
                )}
                <select value={activeLimit} onChange={e => setActiveLimit(Number(e.target.value))} title='Размер топа' style={topSelectStyle}>
                  {[5, 10, 25, 50].map(n => <option key={n} value={n}>ТОП {n}</option>)}
                </select>
              </div>
            </div>
            <div style={{ padding: '4px 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {shownActive.map((t, i) => (
                <div key={t.name} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 13 }}>
                    <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i + 1}. {t.name}</span>
                    <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{t.ops} движ. · {fmtMoney(t.volume)} {t.unit}</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 4, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${Math.round((t.ops / topMaxOps) * 100)}%`, borderRadius: 4, background: i === 0 ? '#d97706' : '#8b5cf6' }} />
                  </div>
                </div>
              ))}
              {shownActive.length === 0 && (
                <div style={{ fontSize: 14, color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' }}>
                  Движений пока нет
                </div>
              )}
            </div>
          </div>
          {/* Виджет «Самые продаваемые»: расход склада + заказы OZON, выбор размера ТОПа */}
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden', position: 'relative', ...statsWidgetOrder('sellers') }} {...statsDragProps('sellers')}>
            {dragHandle('sellers')}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', padding: '12px 12px 8px', flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Самые продаваемые</h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>по расходу склада и заказам OZON за {getTopPeriodRange(sellPeriod, sellDateFrom, sellDateTo).label}</div>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <select value={sellPeriod} onChange={e => setSellPeriod(e.target.value as TopPeriod)} title='Период' style={topSelectStyle}>
                  {(Object.keys(topPeriodLabel) as TopPeriod[]).map(k => <option key={k} value={k}>{topPeriodLabel[k]}</option>)}
                </select>
                {sellPeriod === 'custom' && (
                  <>
                    <input type='date' value={sellDateFrom} onChange={e => setSellDateFrom(e.target.value)} title='Дата от' style={topSelectStyle} />
                    <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>—</span>
                    <input type='date' value={sellDateTo} onChange={e => setSellDateTo(e.target.value)} title='Дата до' style={topSelectStyle} />
                  </>
                )}
                <select value={topLimit} onChange={e => setTopLimit(Number(e.target.value))} title='Размер топа' style={topSelectStyle}>
                  {[5, 10, 25, 50].map(n => <option key={n} value={n}>ТОП {n}</option>)}
                </select>
              </div>
            </div>
            <div style={{ padding: '4px 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {shownSellers.map((t, i) => (
                <div key={t.name} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 13 }}>
                    <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={t.sources.includes('stock') && t.sources.includes('ozon') ? 'Склад + OZON' : t.sources.includes('ozon') ? 'OZON' : 'Склад'}>{i + 1}. {t.name}</span>
                    <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{fmtMoney(t.qty)} {t.unit} · {t.ops} оп.</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 4, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${Math.round((t.qty / topMaxQty) * 100)}%`, borderRadius: 4, background: i === 0 ? '#059669' : '#3b82f6' }} />
                  </div>
                </div>
              ))}
              {shownSellers.length === 0 && (
                <div style={{ fontSize: 14, color: 'var(--text-muted)', textAlign: 'center', padding: '16px 0' }}>
                  Расходных движений и заказов пока нет
                </div>
              )}
            </div>
          </div>
          {/* Виджет журнала: фильтры (склад + период) и постраничная пагинация (по 10 записей) */}
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden', gridColumn: '1 / -1', position: 'relative', ...statsWidgetOrder('history') }} {...statsDragProps('history')}>
            {dragHandle('history')}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: '12px 12px 8px' }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, marginRight: 8 }}>История движений</h3>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>период:</span>
              <input
                type='date'
                value={statsDateFrom}
                onChange={e => setStatsDateFrom(e.target.value)}
                title='Дата от'
                style={{ ...inputStyle, width: 'auto', padding: '4px 8px', fontSize: 13 }}
              />
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>—</span>
              <input
                type='date'
                value={statsDateTo}
                onChange={e => setStatsDateTo(e.target.value)}
                title='Дата до'
                style={{ ...inputStyle, width: 'auto', padding: '4px 8px', fontSize: 13 }}
              />
              {(statsDateFrom || statsDateTo) && (
                <button onClick={() => { setStatsDateFrom(''); setStatsDateTo(''); }} style={{ ...btnGhost, fontSize: 12, padding: '4px 10px' }}>
                  Сбросить период
                </button>
              )}
              <button
                onClick={() => setStatsWhFilter('all')}
                style={{ ...btnGhost, background: statsWhFilter === 'all' ? 'var(--bg-hover)' : 'var(--bg-card)', fontWeight: statsWhFilter === 'all' ? 600 : 400 }}
              >
                Все склады
              </button>
              {(allWarehouses.length ? allWarehouses : warehouses).map(w => (
                <button
                  key={w.id}
                  onClick={() => setStatsWhFilter(w.id)}
                  style={{ ...btnGhost, background: statsWhFilter === w.id ? 'var(--bg-hover)' : 'var(--bg-card)', fontWeight: statsWhFilter === w.id ? 600 : 400 }}
                >
                  {w.name}
                </button>
              ))}
            </div>
            <div style={{ overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={thStyle}>Дата</th>
                    <th style={thStyle}>Товар</th>
                    <th style={thStyle}>Склад</th>
                    <th style={thStyle}>Операция</th>
                    <th style={thStyle}>Кол-во</th>
                    <th style={thStyle}>Цена</th>
                    <th style={thStyle}>Комментарий</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleMovements.map(m => (
                    <tr key={m.id}>
                      <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{format(new Date(m.date), 'dd.MM.yyyy HH:mm')}</td>
                      <td style={tdStyle}>{m.product?.name}</td>
                      <td style={tdStyle}>{m.warehouse?.name}</td>
                      <td style={{
                        ...tdStyle,
                        color: m.type === 'income' ? '#059669' : m.type === 'outcome' ? '#dc2626' : '#d97706',
                        fontWeight: 500,
                      }}>
                        {m.type === 'income' ? 'Приход' : m.type === 'outcome' ? 'Расход' : 'Установка'}
                      </td>
                      <td style={tdStyle}>{m.type === 'outcome' ? '−' : '+'}{fmtMoney(m.quantity)}</td>
                      <td style={tdStyle}>{m.price != null ? fmtMoney(m.price) : '—'}</td>
                      <td style={tdStyle}>{m.comment || '—'}</td>
                    </tr>
                  ))}
                  {visibleMovements.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)' }}>
                        Движений нет
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {statsTotal > 0 && (
              <div style={{ padding: '10px 12px', borderTop: '1px solid var(--border-color)', display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 4 }}>
                  {statsTotal} записей · стр. {statsPage + 1} из {statsTotalPages}
                </span>
                <button onClick={() => loadStatsMovements(statsPage - 1)} disabled={statsLoading || statsPage === 0} style={{ ...btnGhost, padding: '4px 10px', opacity: statsPage === 0 ? 0.5 : 1 }} title='Предыдущая страница'>‹</button>
                {statsPages.map((p, i) => p === '…'
                  ? <span key={`e${i}`} style={{ color: 'var(--text-muted)', fontSize: 13 }}>…</span>
                  : (
                    <button
                      key={p}
                      onClick={() => loadStatsMovements(p)}
                      disabled={statsLoading}
                      style={{ ...btnGhost, padding: '4px 10px', fontWeight: p === statsPage ? 700 : 400, background: p === statsPage ? 'var(--bg-hover)' : 'var(--bg-card)' }}
                    >
                      {p + 1}
                    </button>
                  ))}
                <button onClick={() => loadStatsMovements(statsPage + 1)} disabled={statsLoading || statsPage >= statsTotalPages - 1} style={{ ...btnGhost, padding: '4px 10px', opacity: statsPage >= statsTotalPages - 1 ? 0.5 : 1 }} title='Следующая страница'>›</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== Цены ===== */}
      {effectiveTab === 'prices' && (
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          {categorySidebar}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minWidth: 0 }}>
          {/* Панель-фильтр видов цен: клик по чипу подсвечивает колонку в матрице,
              настройки вида цены — в меню чипа (▾), добавление — «+ Вид цены» */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button onClick={() => setImportXlsOpen(true)} title='Импорт цен из XLS-файла' style={{ ...btnGhost, color: '#2563eb', borderColor: '#bfdbfe', fontWeight: 600 }}>⇪ Цены XLS</button>
            {priceTypes.map(t => {
              const highlighted = highlightedPtId === t.id;
              const menuOpen = ptMenuId === t.id;
              const flagDots = (
                <span style={{ display: 'inline-flex', gap: 3, marginLeft: 2 }} title='Состав вида цены: зелёный — витрина, синий — розничная, фиолетовый — безнал'>
                  {t.forVitrine && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#16a34a' }} />}
                  {t.isRetail && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#2563eb' }} />}
                  {t.forCashless && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#7c3aed' }} />}
                </span>
              );
              const menuItem = (onClick: () => void, checked: boolean | undefined, label: string, hint?: string) => (
                <div key={label} onClick={() => { setPtMenuId(null); onClick(); }}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', cursor: 'pointer', fontSize: 13 }}
                  onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                  <span style={{ width: 16, textAlign: 'center', color: '#16a34a', fontWeight: 700 }}>{checked ? '✓' : ''}</span>
                  <span>{label}</span>
                  {hint && <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: 12 }}>{hint}</span>}
                </div>
              );
              return (
                <div key={t.id} style={{ position: 'relative', opacity: t.isActive ? 1 : 0.55 }}>
                  <div
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 7, padding: '7px 6px 7px 12px',
                      borderRadius: 22, fontSize: 13, fontWeight: 600, cursor: 'pointer', userSelect: 'none',
                      border: `1.5px solid ${highlighted ? '#2563eb' : 'var(--border-color)'}`,
                      background: highlighted ? '#eff6ff' : 'var(--bg-card)',
                      color: highlighted ? '#1d4ed8' : 'var(--text-primary)',
                    }}
                    title='Настройки вида цены — нажмите'
                    onClick={() => setPtMenuId(menuOpen ? null : t.id)}
                  >
                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: t.color, flexShrink: 0 }} />
                    {t.label}
                    {flagDots}
                  </div>
                  <span
                    style={{ marginLeft: -14, padding: '2px 6px', borderRadius: '50%', fontSize: 11, color: 'var(--text-muted)', verticalAlign: 'middle', background: menuOpen ? 'var(--bg-hover)' : 'transparent' }}
                  >▾</span>
                  {menuOpen && (
                    <>
                      <div onClick={() => setPtMenuId(null)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                      <div style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, zIndex: 50, minWidth: 250, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, boxShadow: '0 8px 24px rgba(0,0,0,.15)', padding: '6px 0' }}>
                        {menuItem(() => toggleVitrine(t), t.forVitrine, 'Показывать на витрине')}
                        {menuItem(() => togglePriceFlag(t, 'isRetail'), t.isRetail, 'Розничная цена')}
                        {menuItem(() => togglePriceFlag(t, 'forCashless'), t.forCashless, 'Для безнала', 'счёт на организацию')}
                        {menuItem(() => togglePriceActive(t), t.isActive, 'Активен', 'колонка в таблице')}
                        <div style={{ borderTop: '1px solid var(--border-color)', margin: '6px 0' }} />
                        {menuItem(() => setPtModal(t), undefined, 'Изменить…')}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
            <button onClick={() => setPtModal('new')} title='Добавить вид цены' style={{ ...btnGhost, borderStyle: 'dashed', color: 'var(--text-muted)', fontWeight: 600 }}>+ Вид цены</button>
          </div>

          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>Позиция</th>
                  {activePriceTypes.map(t => (
                    <th key={t.id}
                      title={highlightedPtId === t.id ? 'Снять подсветку колонки' : 'Подсветить колонку'}
                      onClick={() => setHighlightedPtId(highlightedPtId === t.id ? null : t.id)}
                      style={{
                        ...thStyle,
                        cursor: 'pointer',
                        background: highlightedPtId === t.id ? '#eff6ff' : undefined,
                        color: highlightedPtId === t.id ? '#1d4ed8' : undefined,
                        boxShadow: highlightedPtId === t.id ? 'inset 0 -2px 0 #2563eb' : undefined,
                      }}>{t.label}</th>
                  ))}
                  <th style={thStyle}>История</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(p => (
                  <tr key={p.id}>
                    <td style={tdStyle}>
                      <div style={{ fontWeight: 500 }}>{p.name}</div>
                      {p.sku && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.sku}</div>}
                    </td>
                    {activePriceTypes.map(t => {
                      const isEditing = editingCell?.productId === p.id && editingCell?.priceTypeId === t.id;
                      const current = priceOf(p, t.id);
                      return (
                        <td key={t.id} style={{ ...tdStyle, background: highlightedPtId === t.id ? '#f6faff' : undefined }}>
                          {isEditing ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <input
                                autoFocus
                                value={editingCell!.value}
                                onChange={e => setEditingCell({ ...editingCell!, value: e.target.value })}
                                onBlur={saveCell}
                                onKeyDown={e => { if (e.key === 'Enter') saveCell(); if (e.key === 'Escape') setEditingCell(null); }}
                                style={{ ...inputStyle, width: 110 }}
                              />
                              <label style={{ fontSize: 12, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 3, whiteSpace: 'nowrap' }}>
                                <input
                                  type="checkbox"
                                  checked={editingCell!.priceFrom}
                                  // preventDefault на mousedown: иначе фокус уходит с поля цены,
                                  // срабатывает blur -> saveCell и редактор закрывается ДО переключения
                                  onMouseDown={e => e.preventDefault()}
                                  onChange={e => setEditingCell({ ...editingCell!, priceFrom: e.target.checked })}
                                />
                                от
                              </label>
                            </span>
                          ) : (
                            <span
                              style={{ cursor: t.kind === 'dependent' ? 'default' : 'pointer' }}
                              title={t.kind === 'dependent' ? 'Вычисляется автоматически: базовый вид цен + наценка' : 'Нажмите для редактирования'}
                              onClick={() => {
                                if (t.kind === 'dependent') return;
                                setEditingCell({
                                  productId: p.id,
                                  priceTypeId: t.id,
                                  value: String(current ?? ''),
                                  priceFrom: (p.prices || []).find((pr: any) => pr.priceTypeId === t.id)?.priceFrom ?? false,
                                });
                              }}
                            >
                              {current !== undefined ? `${(p.prices || []).find((pr: any) => pr.priceTypeId === t.id)?.priceFrom ? 'от ' : ''}${fmtMoney(current)}` : '—'}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td style={tdStyle}>
                      <button style={btnGhost} onClick={() => setHistoryProduct(p)}>История</button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={2 + activePriceTypes.length} style={{ ...tdStyle, textAlign: 'center', color: 'var(--text-muted)' }}>
                      Позиции не найдены
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* ===== Модалки ===== */}
      {labelPrintIds && <LabelPrintDialog productIds={labelPrintIds} onClose={() => setLabelPrintIds(null)} />}
      {scannerOpen && (
        <QrScanner
          onClose={() => setScannerOpen(false)}
          findProduct={resolveScan}
          onSingle={openSingleScanned}
          onAddToCart={addScannedToCart}
          onReserve={reserveScanned}
        />
      )}
      {dupOpen && (
        <DuplicatesModal products={products} onClose={() => setDupOpen(false)} onDone={async () => { await load(); }} />
      )}
      {renamePreview && (
        <div style={{ ...overlayStyle, zIndex: 1200, padding: '16px' }} onClick={() => { if (!renameApplying) setRenamePreview(null); }}>
          <div
            onClick={e => e.stopPropagation()}
            style={{ background: 'var(--bg-card)', color: 'var(--text-primary)', borderRadius: 16, width: '100%', maxWidth: 920, maxHeight: '90vh', display: 'flex', flexDirection: 'column', border: '1px solid var(--border-color)', boxShadow: '0 20px 50px rgba(0,0,0,0.2)' }}
          >
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontSize: 17, fontWeight: 600 }}>Названия по шаблону «{renamePreview.tpl.name}»</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Структура: <span style={{ fontFamily: 'monospace' }}>{renamePreview.tpl.pattern}</span></div>
              </div>
              <button onClick={() => { if (!renameApplying) setRenamePreview(null); }} style={{ ...btnGhost, border: 'none', fontSize: 20, lineHeight: 1, padding: '2px 8px' }} title="Закрыть">✕</button>
            </div>

            <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--border-color)', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
              <span style={{ padding: '3px 10px', borderRadius: 999, background: 'rgba(22,163,74,0.12)', color: '#15803d', fontWeight: 600 }}>Изменится: {renamePreview.rows.filter(r => r.changed).length}</span>
              <span style={{ padding: '3px 10px', borderRadius: 999, background: 'var(--bg-hover)', color: 'var(--text-muted)' }}>Без изменений: {renamePreview.rows.filter(r => !r.isEmpty && !r.changed).length}</span>
              {renamePreview.rows.some(r => r.isEmpty) && (
                <span style={{ padding: '3px 10px', borderRadius: 999, background: 'rgba(234,88,12,0.12)', color: '#c2410c', fontWeight: 600 }}>Пустой результат (не меняем): {renamePreview.rows.filter(r => r.isEmpty).length}</span>
              )}
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  value={renameSearch}
                  onChange={e => setRenameSearch(e.target.value)}
                  placeholder="Поиск в списке…"
                  style={{ ...inputStyle, width: 190, padding: '5px 10px', fontSize: 12 }}
                />
                <button
                  onClick={() => {
                    const next = { ...renameChecked };
                    for (const r of renamePreview.rows) if (r.changed) next[r.id] = true;
                    setRenameChecked(next);
                  }}
                  style={{ ...btnGhost, padding: '4px 9px', fontSize: 12 }}
                >Все изменения</button>
                <button onClick={() => setRenameChecked({})} style={{ ...btnGhost, padding: '4px 9px', fontSize: 12 }}>Снять все</button>
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
              {(() => {
                const q = renameSearch.trim().toLowerCase();
                const visibleRows = renamePreview.rows.filter(r => !q || r.oldName.toLowerCase().includes(q) || r.newName.toLowerCase().includes(q));
                if (!visibleRows.length) return <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Позиций не найдено</div>;
                return visibleRows.map(r => {
                  const disabled = !r.changed || renameApplying;
                  return (
                    <label
                      key={r.id}
                      style={{ display: 'grid', gridTemplateColumns: '24px 1fr 1fr', gap: 12, alignItems: 'center', padding: '10px 20px', borderBottom: '1px solid var(--border-color)', cursor: disabled ? 'default' : 'pointer', background: renameChecked[r.id] && r.changed ? 'rgba(34,197,94,0.06)' : 'transparent', opacity: r.changed ? 1 : 0.65 }}
                    >
                      <input
                        type="checkbox"
                        checked={!!renameChecked[r.id] && r.changed}
                        disabled={disabled}
                        onChange={e => setRenameChecked(prev => ({ ...prev, [r.id]: e.target.checked }))}
                        style={{ width: 16, height: 16, cursor: disabled ? 'default' : 'pointer' }}
                      />
                      <div style={{ fontSize: 13, color: 'var(--text-muted)', wordBreak: 'break-word' }}>{r.oldName}</div>
                      <div style={{ fontSize: 13, fontWeight: 500, color: r.isEmpty ? '#c2410c' : r.changed ? 'var(--text-primary)' : 'var(--text-muted)', wordBreak: 'break-word' }}>
                        {r.isEmpty ? '⚠ Поля шаблона пустые — позиция пропускается' : r.changed ? r.newName : 'Без изменений (совпадает)'}
                      </div>
                    </label>
                  );
                });
              })()}
            </div>

            <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Отмечено к изменению: {renamePreview.rows.filter(r => r.changed && renameChecked[r.id]).length}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setRenamePreview(null)} disabled={renameApplying} style={btnGhost}>Отмена</button>
                <button
                  onClick={applyBulkRename}
                  disabled={renameApplying || !renamePreview.rows.some(r => r.changed && renameChecked[r.id])}
                  style={{ ...btnPrimary, background: 'var(--accent, #007AFF)', opacity: (renameApplying || !renamePreview.rows.some(r => r.changed && renameChecked[r.id])) ? 0.55 : 1 }}
                >{renameApplying ? 'Применяем…' : `Применить название (${renamePreview.rows.filter(r => r.changed && renameChecked[r.id]).length})`}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {productModal && (
        <ProductModal product={productModal} categories={categories} division={stockDivision ?? 'sale'}
          onClose={() => setProductModal(null)} onSaved={() => { setProductModal(null); load(); }} />
      )}
      {movementModal && (
        <MovementModal product={movementModal.product} type={movementModal.type} warehouses={warehouses}
          onClose={() => setMovementModal(null)} onSaved={() => { setMovementModal(null); load(); }} />
      )}
      {historyProduct && (
        <HistoryModal product={historyProduct} priceTypes={priceTypes} onClose={() => setHistoryProduct(null)} />
      )}
      {importXlsOpen && (
        <ImportXlsModal categories={categories} priceTypes={priceTypes} onClose={() => setImportXlsOpen(false)} onDone={() => { setImportXlsOpen(false); load(); }} />
      )}
      {whManageModal && (
        <WarehousesManageModal warehouses={warehouses} division={stockDivision ?? 'sale'}
          onClose={() => setWhManageModal(false)} onSaved={() => { setWhManageModal(false); load(); }} onChanged={load} />
      )}
      {/* Сборка / Разборка (контур «Производство») */}
        {assemblyOpen && (
          <AssemblyModal products={products} warehouses={warehouses}
            initial={assemblyInitial} editId={assemblyEditId}
            onClose={() => { setAssemblyOpen(false); setAssemblyInitial(null); setAssemblyEditId(null); }}
            onSaved={() => { setAssemblyOpen(false); setAssemblyInitial(null); setAssemblyEditId(null); load(); setAsmRefreshKey(k => k + 1); }} />
        )}
      {ptModal && (
        <PriceTypeModal priceType={ptModal} division={stockDivision ?? 'sale'}
          onClose={() => setPtModal(null)} onSaved={() => { setPtModal(null); load(); }} />
      )}
      {catModal && (
        <CategoryModal modal={catModal} categories={categories} division={stockDivision ?? 'sale'}
          onClose={() => setCatModal(null)} onSaved={() => { setCatModal(null); load(); }} />
      )}
      {catDelete && (
        <CategoryDeleteModal info={catDelete} categories={categories}
          onClose={() => setCatDelete(null)} onDeleted={(id) => { if (selCat === id) setSelCat('all'); setCatDelete(null); load(); }} />
      )}
    </div>
  );
}

/* ---------- Строка позиции в номенклатуре ---------- */
function ProductRow({ p, indent, columns, onSaveDim, totalStock, priceOf, onOpen, onDelete, selected, onToggle, allTags, onSaveTags, analogHighlighted, onToggleAnalog, onPrint }: {
  p: Product; indent: number; columns: { id: string; label: string }[];
  onSaveDim: (id: string, field: 'width' | 'depth' | 'height' | 'weight', value: number | null) => Promise<void>;
  totalStock: number;
  priceOf: (p: Product, ptId: string) => number | undefined;
  onOpen: () => void; onDelete: () => void;
  selected: boolean; onToggle: (shiftKey?: boolean) => void;
  allTags: string[]; onSaveTags: (tags: string[]) => void;
  analogHighlighted: boolean; onToggleAnalog: (groupId: string) => void;
  onPrint: () => void;
}) {
  // Inline-редактирование числовых колонок габаритов/веса прямо в ячейке таблицы
  const [dimEdit, setDimEdit] = useState<{ field: 'width' | 'depth' | 'height' | 'weight'; draft: string } | null>(null);
  const [dimSaving, setDimSaving] = useState(false);
  const dimActiveRef = useRef(false);
  const dimBusyRef = useRef(false);

  const commitDimEdit = async (field: 'width' | 'depth' | 'height' | 'weight') => {
    if (!dimActiveRef.current || dimBusyRef.current || !dimEdit || dimEdit.field !== field) return;
    const raw = dimEdit.draft.trim();
    const origVal = p[field] ?? null;
    let next: number | null = null;
    if (raw !== '') {
      const n = Number(raw.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) {
        alert('Введите число не меньше 0 (например 2,5) или оставьте поле пустым для очистки');
        return;
      }
      next = n;
    }
    if (next === origVal) {
      dimActiveRef.current = false;
      setDimEdit(null);
      return;
    }
    dimBusyRef.current = true;
    setDimSaving(true);
    try {
      await onSaveDim(p.id, field, next);
      dimActiveRef.current = false;
      setDimEdit(null);
    } catch (e: any) {
      alert(e?.message || 'Ошибка сохранения значения');
    } finally {
      dimBusyRef.current = false;
      setDimSaving(false);
    }
  };
  const origin = window.location.origin;
  // Товар без фото показываем с изображением по умолчанию из настроек дизайна
  const defaultProductImage = useBrandProductDefaultImage();
  const mainImage = (p.images || [])[0] || (defaultProductImage ? { url: defaultProductImage } : undefined);
  return (
    <tr style={{ opacity: p.isActive ? 1 : 0.5, cursor: 'pointer', background: analogHighlighted ? '#eef4ff' : undefined, transition: 'background 0.15s' }} onClick={onOpen}>
      <td style={{ ...tdStyle, width: 1, whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
        <input
          type="checkbox"
          title="Галочка — выбрать позицию; Shift + клик — выбрать диапазон строк"
          style={{ width: 15, height: 15, cursor: 'pointer' }}
          checked={selected}
          onMouseDown={e => { if (e.shiftKey) e.preventDefault(); }}
          onChange={e => {
            const native = e.nativeEvent as MouseEvent;
            onToggle(!!(native && native.shiftKey));
          }}
        />
      </td>
      <td style={{ ...tdStyle, paddingLeft: indent }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {mainImage ? (
            <img
              src={`${origin}${mainImage.url}`}
              alt={p.name}
              style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border-color)', flexShrink: 0 }}
            />
          ) : (
            <div style={{ width: 40, height: 40, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)', flexShrink: 0 }} />
          )}
          <div>
            <div style={{ fontWeight: 500 }}>{p.name}</div>
            {p.sku && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.sku}</div>}
          </div>
          {/* Бейдж группы аналогов: количество карточек с единым остатком; клик — подсветить группу */}
          {p.sharedStock && p.analogGroupId && (
            <span
              onClick={(e) => { e.stopPropagation(); onToggleAnalog(p.analogGroupId!); }}
              title="Карточка входит в группу аналогов с единым остатком — клик: подсветить строки группы"
              style={{
                marginLeft: 'auto', padding: '3px 10px', borderRadius: 8, fontSize: 12, fontWeight: 500,
                background: analogHighlighted ? '#007AFF' : '#eef4ff', color: analogHighlighted ? '#fff' : '#007AFF',
                border: '1px solid #bcd6ff', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0, userSelect: 'none',
              }}>
              🔗 {p.analogCount} {(p.analogCount || 0) === 1 ? 'аналог' : (p.analogCount || 0) < 5 ? 'аналога' : 'аналогов'}
            </span>
          )}
        </div>
      </td>
      {columns.map(c => {
        if (c.id === 'tags') {
          return (
            <td key={c.id} style={{ ...tdStyle, minWidth: 140 }} onClick={e => e.stopPropagation()}>
              <TagsCell tags={p.tags || []} suggestions={allTags} brand={p.brand} onSave={onSaveTags} />
            </td>
          );
        }
        if (c.id === 'kind') {
          return (
      <td key={c.id} style={tdStyle}>
        <span style={{ padding: '2px 10px', borderRadius: 8, fontSize: 12, fontWeight: 500, background: KIND_COLORS[p.kind] || '#f0f0f0' }}>
          {KIND_LABELS[p.kind] || p.kind}
        </span>
        {p.syncToVk && (
          <span title="Синхронизируется с ВКонтакте"
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#0077FF', color: '#fff' }}>
            ВК
          </span>
        )}
        {p.syncToOzon && (p.ozonProductId ? (
          <a href={`https://seller.ozon.ru/app/products/product/${p.ozonProductId}/`} target="_blank" rel="noreferrer"
            title={`Карточка в кабинете OZON Seller (product_id: ${p.ozonProductId}) — откроется карточка товара, откуда можно скопировать ссылку на картинку`}
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#005BFF', color: '#fff', textDecoration: 'none' }}>
            OZON ↗
          </a>
        ) : (
          <span title="Будет выгружен в OZON Seller при синхронизации"
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#005BFF', color: '#fff' }}>
            OZON
          </span>
        ))}
        {p.syncToWb && ((p as any).wbProductId ? (
          <a href={`https://www.wildberries.ru/catalog/${(p as any).wbProductId}/detail.aspx`} target="_blank" rel="noreferrer"
            title={`Карточка товара на Wildberries (nmID: ${(p as any).wbProductId})`}
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#CB11AB', color: '#fff', textDecoration: 'none' }}>
            WB ↗
          </a>
        ) : (
          <span title="Синхронизируется с WB Seller (Wildberries)"
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#CB11AB', color: '#fff' }}>
            WB
          </span>
        ))}
        {((p as any).syncToWordpress || (p as any).source === 'wordpress') && (
          <span
            title={(p as any).syncToWordpress ? 'Выгружается на сайт WordPress (WooCommerce)' : 'Загружен из магазина WordPress'}
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#21759B', color: '#fff' }}
          >
            WP{(p as any).source === 'wordpress' ? ' ↓' : ''}
          </span>
        )}
        {(p as any).syncToAvito && ((p as any).avitoItemId ? (
          <span title={`Выгружено на Авито (объявление: ${(p as any).avitoItemId})`}
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#0AB00A', color: '#fff' }}>
            Авито
          </span>
        ) : (
          <span title="Синхронизируется с Авито"
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#0AB00A', color: '#fff' }}>
            Авито
          </span>
        ))}
        {(p as any).syncToYandexMarket && ((p as any).yandexMarketOfferId ? (
          <span title={`Выгружен на Яндекс Маркет (offerId: ${(p as any).yandexMarketOfferId})`}
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#FC3F1D', color: '#fff' }}>
            Яндекс Маркет
          </span>
        ) : (
          <span title="Синхронизируется с Яндекс Маркетом"
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#FC3F1D', color: '#fff' }}>
            Яндекс Маркет
          </span>
        ))}
        {p.onVitrine && (
          <span title="Показывается на витрине магазина"
            style={{ marginLeft: 6, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 600, background: '#16a34a', color: '#fff' }}>
            Витрина
          </span>
        )}
      </td>
          );
        }
        if (c.id === 'unit') return <td key={c.id} style={tdStyle}>{p.unit}</td>;
        if (c.id === 'stock') return <td key={c.id} style={tdStyle}>{p.kind === 'service' ? '—' : fmtMoney(totalStock)}</td>;
        if (c.id === 'width' || c.id === 'depth' || c.id === 'height' || c.id === 'weight') {
          const field = c.id as 'width' | 'depth' | 'height' | 'weight';
          const val = p[field];
          const formatted = fmtDimValue(val);
          const isEd = dimEdit?.field === field;
          return (
            <td
              key={c.id}
              onClick={e => {
                e.stopPropagation();
                if (!isEd && !dimSaving && !dimEdit) {
                  dimActiveRef.current = true;
                  setDimEdit({ field, draft: val === null || val === undefined ? '' : String(val).replace('.', ',') });
                }
              }}
              style={isEd ? { ...tdStyle, padding: '5px 6px' } : { ...tdStyle, whiteSpace: 'nowrap', cursor: 'pointer' }}
              title={isEd ? undefined : `${colUnitTitle(field)} — нажмите, чтобы изменить прямо в таблице`}
            >
              {isEd ? (
                <input
                  autoFocus
                  type="text"
                  inputMode="decimal"
                  disabled={dimSaving}
                  value={dimEdit.draft}
                  placeholder="—"
                  onClick={e => e.stopPropagation()}
                  onChange={e => setDimEdit({ field, draft: e.target.value })}
                  onBlur={() => { void commitDimEdit(field); }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); void commitDimEdit(field); }
                    if (e.key === 'Escape') { e.preventDefault(); dimActiveRef.current = false; setDimEdit(null); }
                  }}
                  style={{ ...inputStyle, padding: '5px 7px', fontSize: 13, width: '100%', minWidth: 68, opacity: dimSaving ? 0.6 : 1 }}
                />
              ) : formatted}
            </td>
          );
        }
        if (c.id.startsWith('price:')) {
          const v = priceOf(p, c.id.slice(6));
          return <td key={c.id} style={tdStyle}>{v !== undefined ? fmtMoney(v) : '—'}</td>;
        }
        return null;
      })}
      <td style={tdStyle} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button title="Печать этикетки/ценника" onClick={(e) => { e.stopPropagation(); onPrint(); }}
            style={{ width: 30, height: 30, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
          </button>
          <button title="Удалить" onClick={onDelete}
            style={{ width: 30, height: 30, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: '#dc2626', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        </div>
      </td>
    </tr>
  );
}

/* ---------- Ячейка «Теги» таблицы номенклатуры: просмотр + быстрое добавление ---------- */
function TagsCell({ tags, suggestions, brand, onSave }: { tags: string[]; suggestions: string[]; brand?: string | null; onSave: (tags: string[]) => void }) {
  const [editing, setEditing] = useState(false);
  const chipStyle: React.CSSProperties = { padding: '1px 8px', borderRadius: 10, fontSize: 11, background: 'var(--bg-hover)', color: 'var(--text-muted)', border: 'none' };
  // Все теги позиции доступны по наведению на «+N»
  const overflowTitle = tags.join(', ');
  if (editing) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 220 }}>
        <TagInput value={tags} onChange={onSave} suggestions={suggestions} />
        <button type="button" onClick={() => setEditing(false)} style={{ ...btnGhost, alignSelf: 'flex-start', fontSize: 12, padding: '3px 10px' }}>Готово</button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
      {brand && (
        <span title="Бренд" style={{ ...chipStyle, fontWeight: 700, background: 'var(--accent)', color: '#fff' }}>{brand}</span>
      )}
      {tags.slice(0, 3).map(t => <span key={t} style={chipStyle}>{t}</span>)}
      {tags.length > 3 && (
        <span title={overflowTitle} style={{ ...chipStyle, cursor: 'help' }}>+{tags.length - 3}</span>
      )}
      <button type="button" onClick={() => setEditing(true)} title="Добавить тег"
        style={{ width: 20, height: 20, borderRadius: 6, border: '1px dashed var(--border-color)', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 13, lineHeight: 1, flexShrink: 0 }}>
        +
      </button>
    </div>
  );
}

/* ---------- Ввод тегов: свободный ввод + автоподстановка существующих ---------- */
function TagInput({ value, onChange, suggestions }: { value: string[]; onChange: (tags: string[]) => void; suggestions: string[] }) {
  const [input, setInput] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const s = input.trim().toLowerCase();
  // Автоподстановка: существующие теги, ещё не добавленные в карточку, фильтр по вводу
  const matches = useMemo(
    () => suggestions.filter(t => !value.includes(t) && (!s || t.toLowerCase().includes(s))).slice(0, 8),
    [suggestions, value, s]
  );
  // Закрытие выпадающего списка по клику вне поля
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const add = (tag: string) => {
    const t = tag.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setInput('');
    setOpen(false);
  };
  const remove = (tag: string) => onChange(value.filter(t => t !== tag));
  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <div style={{ ...inputStyle, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', cursor: 'text', minHeight: 40, height: 'auto' }}
        onClick={() => { setOpen(true); (wrapRef.current?.querySelector('input') as HTMLInputElement | null)?.focus(); }}>
        {value.map(t => (
          <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 8, fontSize: 12, fontWeight: 500, background: 'var(--bg-hover)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}>
            {t}
            <button type="button" onClick={(e) => { e.stopPropagation(); remove(t); }} title="Убрать тег"
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 13, color: 'var(--text-muted)', padding: 0, lineHeight: 1 }}>×</button>
          </span>
        ))}
        <input value={input} style={{ border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, flex: 1, minWidth: 140, padding: '4px 0' }}
          placeholder={value.length ? '' : 'Введите тег и нажмите Enter'}
          onChange={e => { setInput(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(input); }
            else if (e.key === 'Backspace' && !input && value.length) remove(value[value.length - 1]);
          }} />
      </div>
      {open && matches.length > 0 && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 8, marginTop: 4, boxShadow: '0 6px 18px rgba(0,0,0,.12)', maxHeight: 180, overflowY: 'auto' }}>
          {matches.map(t => (
            <button key={t} type="button" onClick={() => add(t)}
              style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', background: 'transparent', padding: '8px 12px', cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)' }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- Модалка позиции (WYSIWYG-описание + галерея) ---------- */
// Фолбэк-реестр плагинов: показывается, пока не загружен актуальный список
// с /api/integrations/registry (должен совпадать с backend/src/lib/plugins.ts)
const CRM_PLUGIN_FALLBACK: { key: string; label: string }[] = [
  { key: 'email', label: 'Почта' },
  { key: 'telephony', label: 'Телефония' },
  { key: 'sms', label: 'SMS журнал' },
  { key: 'max', label: 'MAX' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'vkCommunity', label: 'ВК сообщество' },
  { key: 'vkMarket', label: 'ВК товары' },
  { key: 'vkAuth', label: 'ВК авторизация' },
  { key: 'yandex', label: 'Яндекс' },
  { key: 'dgis', label: '2ГИС' },
  { key: 'beget', label: 'Beget' },
  { key: 'pskovline', label: 'Псковлайн' },
  { key: 'onec', label: '1С УТ 8.3' },
  { key: 'tochka', label: 'Точка Банк' },
  { key: 'tochkaAcquiring', label: 'Эквайринг от Точки' },
  { key: 'vpn', label: 'Прокси через VPN' },
  { key: 'diadoc', label: 'Контур.Диадок' },
  { key: 'ozon', label: 'OZON Seller' },
  { key: 'wb', label: 'WB Seller' },
  { key: 'avito', label: 'Авито' },
  { key: 'avitoMessages', label: 'Авито сообщения' },
  { key: 'hikvision', label: 'Камеры Hik-Connect' },
  { key: 'cdek', label: 'CDEK' },
  { key: 'tapo', label: 'Камеры Tapo' },
  { key: 'rss', label: 'Парсинг RSS' },
  { key: 'yandexMetrika', label: 'Яндекс.Метрика' },
];

function ProductModal({ product, categories, division, onClose, onSaved }: { product: Product | 'new'; categories: ProductCategory[]; division: 'sale' | 'production'; onClose: () => void; onSaved: () => void }) {
  const isNew = product === 'new';
  const [cartAdded, setCartAdded] = useState(false);

  // «В корзину»: та же корзина витрины (wecrm_vitrine_cart), что и на витрине
  const addToVitrineCart = () => {
    if (isNew) return;
    try {
      const visiblePrices = ((product as Product).prices || []).filter(x => Number(x.price) > 0).sort((a, b) => Number(a.price) - Number(b.price));
      const price = Number(visiblePrices[0]?.price ?? 0);
      const cart = JSON.parse(localStorage.getItem('wecrm_vitrine_cart') || '[]');
      const ex = cart.find((i: any) => i.productId === product.id);
      const stockQty = ((product as Product).stocks || []).reduce((sum: number, x: any) => sum + Number(x.quantity || 0), 0);
      const maxQty = (product as Product).kind === 'service' ? Number.MAX_SAFE_INTEGER : Math.max(stockQty, 1);
      const item = { productId: product.id, name: product.name, unit: product.unit, imageUrl: (product as Product).images?.[0]?.url || '', price, quantity: 1, maxQty };
      const next = ex
        ? cart.map((i: any) => (i.productId === product.id ? { ...i, quantity: Math.min(i.quantity + 1, i.maxQty ?? maxQty) } : i))
        : [...cart, item];
      localStorage.setItem('wecrm_vitrine_cart', JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('wecrm:cart'));
      setCartAdded(true); setTimeout(() => setCartAdded(false), 2000);
    } catch { /* ignore */ }
  };

  // «В резерв»: открываем карточку на витрине — там готовый флоу резерва с выбором контрагента
  const reserveViaVitrine = () => {
    if (isNew || !product.article) return;
    try { localStorage.setItem('wecrm_open_product', product.article); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('wecrm:open-product'));
  };
  const [form, setForm] = useState<{ name: string; kind: 'product' | 'service' | 'crm_subscription'; crmAllowedPages: string[]; payLink: string; payLinkYear: string; crmRenewMonths: string; crmCameras: boolean; crmSubscriptions: boolean; crmAccounting: boolean; crmVideoNotes: boolean; crmCalls: boolean; crmIntegrations: string[]; sku: string; unit: string; barcode: string; weight: string; width: string; height: string; depth: string; brand: string; tnved: string; syncToVk: boolean; syncToOzon: boolean; syncToWb: boolean; syncToAvito: boolean; syncToWordpress: boolean; onVitrine: boolean; ownProduction: boolean; isSubscription: boolean; description: string; tags: string[] }>({
    name: isNew ? '' : product.name,
    kind: isNew ? 'product' : (product.kind as any) || 'product',
    crmAllowedPages: isNew ? [] : (Array.isArray((product as any).crmAllowedPages) ? (product as any).crmAllowedPages : []),
    payLink: isNew ? '' : ((product as any).payLink || ''),
    payLinkYear: isNew ? '' : ((product as any).payLinkYear || ''),
    crmRenewMonths: isNew ? '' : ((product as any).crmRenewMonths != null ? String((product as any).crmRenewMonths) : ''),
    crmCameras: isNew ? false : ((product as any).crmCameras === true),    sku: isNew ? '' : product.sku || '',
    crmSubscriptions: isNew ? false : ((product as any).crmSubscriptions === true),
    crmAccounting: isNew ? false : ((product as any).crmAccounting === true),
    crmVideoNotes: isNew ? false : ((product as any).crmVideoNotes === true),    unit: isNew ? 'шт' : product.unit,
    crmCalls: isNew ? false : ((product as any).crmCalls === true),    barcode: isNew ? '' : product.barcode || '',
    crmIntegrations: isNew ? [] : (Array.isArray((product as any).crmIntegrations) ? (product as any).crmIntegrations : []),    brand: isNew ? '' : product.brand || '',
    tnved: isNew ? '' : product.tnved || '',
    weight: isNew ? '' : (product.weight != null ? String(product.weight) : ''),
    width: isNew ? '' : (product.width != null ? String(product.width) : ''),
    height: isNew ? '' : (product.height != null ? String(product.height) : ''),
    depth: isNew ? '' : (product.depth != null ? String(product.depth) : ''),
    syncToVk: isNew ? false : product.syncToVk,
    syncToOzon: isNew ? false : product.syncToOzon,
    syncToWb: isNew ? false : (product as any).syncToWb,
    syncToAvito: isNew ? false : ((product as any).syncToAvito ?? false),
    syncToWordpress: isNew ? false : ((product as any).syncToWordpress ?? false),
    onVitrine: isNew ? false : product.onVitrine,
    ownProduction: isNew ? false : !!product.ownProduction,
    isSubscription: isNew ? false : product.isSubscription,
    description: isNew ? '' : product.description || '',
    tags: isNew ? [] : (product.tags || []),
  });

  // ===== Аналоги: карточки с единым складским остатком =====
  const isNewProduct = product === 'new';
  const analogSelfId = product !== 'new' ? product.id : '';
  const [analogInfo, setAnalogInfo] = useState<AnalogGroupInfo | null>(null);
  const [analogCandidates, setAnalogCandidates] = useState<Product[]>([]);
  const [analogSel, setAnalogSel] = useState('');
  const [analogQuery, setAnalogQuery] = useState('');
  const [analogBusy, setAnalogBusy] = useState(false);
  const [analogErr, setAnalogErr] = useState('');
  // ===== Вариативность: группа карточек по полю (ширина, бренд и т.п.) =====
  const [variantInfo, setVariantInfo] = useState<any>(null);
  const [variantBusy, setVariantBusy] = useState(false);
  const [variantErr, setVariantErr] = useState('');
  const [variantKeyFields, setVariantKeyFields] = useState<string[]>(['width']);
  const [variantFields, setVariantFields] = useState<{ key: string; label: string }[]>([]);
  const [variantQuery, setVariantQuery] = useState('');
  const [variantSel, setVariantSel] = useState('');
  const [variantCandidates, setVariantCandidates] = useState<Product[]>([]);
  const [vPriceTypes, setVPriceTypes] = useState<PriceType[]>([]);
  const [variantPriceTypeId, setVariantPriceTypeId] = useState('');
  const [variantPriceMode, setVariantPriceMode] = useState<'percent' | 'fixed'>('percent');
  const [variantPriceValue, setVariantPriceValue] = useState('');
  const [variantHistory, setVariantHistory] = useState<any[]>([]);
  const refreshVariants = async () => {
    if (product === 'new') return;
    const selfId = product.id;
    try {
      const info = await api.products.variantGroupFor(selfId);
      setVariantInfo(info);
      if (info) {
        try { setVariantHistory(await api.products.variantGroupPriceHistory(info.id)); } catch { setVariantHistory([]); }
      } else {
        setVariantHistory([]);
      }
      const list = await api.products.list({ division });
      const memberIds = new Set((info?.products || []).map((m: any) => m.id));
      setVariantCandidates(list.filter(x => x.id !== selfId && !(x as any).variantGroupId && !memberIds.has(x.id)));
    } catch { setVariantInfo(null); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refreshVariants(); }, []);
  useEffect(() => {
    api.products.variantFields().then(setVariantFields).catch(() => {});
    api.products.priceTypes.list().then((l: PriceType[]) => setVPriceTypes(l.filter(t => t.isActive && (t as any).kind !== 'dependent'))).catch(() => {});
  }, []);
  const variantFiltered = useMemo(() => {
    const q = variantQuery.trim().toLowerCase();
    if (variantSel) return [];
    return variantCandidates
      .filter(p => !q || p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q) || ((p as any).article || '').toLowerCase().includes(q))
      .slice(0, 20);
  }, [variantQuery, variantSel, variantCandidates]);
  const refreshAnalogs = () => {
    if (product === 'new') return;
    const selfId = product.id;
    api.products.analogs.get(selfId).then(info => {
      setAnalogInfo(info);
      api.products.list({ division }).then(list => {
        const memberIds = new Set(info.members.map(m => m.id));
        setAnalogCandidates(list.filter(x => x.id !== selfId && !x.analogGroupId && !memberIds.has(x.id)));
      }).catch(() => setAnalogCandidates([]));
    }).catch(() => setAnalogInfo(null));
  };
  useEffect(() => { refreshAnalogs(); }, [analogSelfId]);
  // Реестр плагинов с бэкенда — список «Доступные интеграции» строится по нему,
  // поэтому новые плагины появляются в форме автоматически
  const [pluginRegistry, setPluginRegistry] = useState<{ key: string; label: string }[]>(CRM_PLUGIN_FALLBACK);
  useEffect(() => {
    const token = localStorage.getItem('token');
    fetch('/api/integrations/registry', { headers: token ? { 'X-Auth-Token': token } : undefined })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (Array.isArray(d) && d.length) setPluginRegistry(d); })
      .catch(() => {});
  }, []);
  // Существующие теги всех карточек — для автоподстановки при вводе
  const [tagSuggestions, setTagSuggestions] = useState<string[]>([]);
  useEffect(() => {
    api.products.tags().then(setTagSuggestions).catch(() => {});
  }, []);
  // Автоподстановка существующих брендов (как у тегов)
  const [brandSuggestions, setBrandSuggestions] = useState<string[]>([]);
  useEffect(() => {
    api.products.brands().then(setBrandSuggestions).catch(() => {});
  }, []);
  const [categoryId, setCategoryId] = useState(isNew ? '' : product.categoryId || '');
  // Опции селекта категории: группы и виды номенклатуры с отступами по глубине
  const categoryOptions = useMemo(() => {
    const byParent = new Map<string | null, ProductCategory[]>();
    for (const c of categories) {
      const list = byParent.get(c.parentId ?? null) ?? [];
      list.push(c);
      byParent.set(c.parentId ?? null, list);
    }
    for (const l of byParent.values()) l.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const out: { id: string; label: string }[] = [];
    const walk = (parentId: string | null, depth: number) => {
      for (const c of byParent.get(parentId) ?? []) {
        out.push({ id: c.id, label: `${'— '.repeat(depth)}${c.name}` });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [categories]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  // Загрузка изображения по внешней ссылке (например, из кабинета OZON)
  const [imageUrl, setImageUrl] = useState('');
  const [urlBusy, setUrlBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const origin = window.location.origin;

  // ===== Новый интерфейс карточки: вкладки (Вариант А) и адаптация под мобильный экран =====
  type PmTabKey = 'main' | 'codes' | 'channels' | 'media' | 'links';
  const isMobile = useIsMobile();
  const [pmTab, setPmTab] = useState<PmTabKey>('main');

  // ===== Шаблоны названий: общие для организации, только подсказка (без автоподмены) =====
  const [ntTemplates, setNtTemplates] = useState<ProductNameTemplate[]>([]);
  const [ntActiveId, setNtActiveId] = useState('');
  const [ntPattern, setNtPattern] = useState('');
  const [ntManagerOpen, setNtManagerOpen] = useState(false);
  const [ntDraft, setNtDraft] = useState<{ id?: string; name: string; pattern: string }[]>([]);
  const [ntSaving, setNtSaving] = useState(false);
  const [ntError, setNtError] = useState('');
  const ntPatternRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    api.products.nameTemplates.list().then(list => {
      if (!alive) return;
      const arr = Array.isArray(list) ? list : [];
      setNtTemplates(arr);
      let lastId = '';
      try { lastId = localStorage.getItem('wecrm_last_name_tpl') || ''; } catch { /* ignore */ }
      const chosen = arr.find(t => t.id === lastId) || arr[0];
      if (chosen) {
        setNtActiveId(chosen.id);
        setNtPattern(chosen.pattern);
      }
    }).catch(() => { if (alive) setNtTemplates([]); });
    return () => { alive = false; };
  }, []);

  const selectNameTemplate = (id: string) => {
    setNtActiveId(id);
    const t = ntTemplates.find(x => x.id === id);
    setNtPattern(t ? t.pattern : '');
    try { localStorage.setItem('wecrm_last_name_tpl', id); } catch { /* ignore */ }
  };

  const ntCategoryName = useMemo(() => categories.find(c => c.id === categoryId)?.name || '', [categories, categoryId]);
  const ntValues = useMemo<Record<string, string>>(() => ({
    brand: form.brand,
    category: ntCategoryName,
    tags: (form.tags || []).filter(Boolean).join(', '),
    width: form.width,
    height: form.height,
    depth: form.depth,
    weight: form.weight,
    sku: form.sku,
  }), [form.brand, form.tags, form.width, form.height, form.depth, form.weight, form.sku, ntCategoryName]);

  const ntPreview = useMemo(() => buildNameByTemplate(ntPattern, ntValues), [ntPattern, ntValues]);
  const ntMatches = form.name.trim() === ntPreview && ntPreview !== '';
  const ntSelectedTpl = ntTemplates.find(t => t.id === ntActiveId);
  const ntPatternDirty = !!ntSelectedTpl && ntPattern.trim() !== ntSelectedTpl.pattern;

  const insertNtToken = (tok: string) => {
    const el = ntPatternRef.current;
    const start = el ? el.selectionStart : null;
    const end = el ? el.selectionEnd : null;
    if (start !== null && end !== null) {
      const next = ntPattern.slice(0, start) + tok + ntPattern.slice(end);
      setNtPattern(next);
      setTimeout(() => {
        try { el?.focus(); el?.setSelectionRange(start + tok.length, start + tok.length); } catch { /* ignore */ }
      }, 0);
    } else {
      setNtPattern((ntPattern + ' ' + tok).replace(/\s+/g, ' ').trim());
    }
  };

  const applyNameTemplate = () => {
    if (!ntPreview) return;
    setForm(prev => ({ ...prev, name: ntPreview }));
  };

  const saveSingleTemplatePattern = async () => {
    if (!ntSelectedTpl || !ntPattern.trim()) return;
    try {
      const payload = ntTemplates.map(t => ({ id: t.id, name: t.name, pattern: t.id === ntSelectedTpl.id ? ntPattern.trim() : t.pattern }));
      const saved = await api.products.nameTemplates.save(payload);
      setNtTemplates(saved);
      const fresh = saved.find(t => t.id === ntSelectedTpl.id);
      if (fresh) setNtPattern(fresh.pattern);
    } catch (e: any) {
      setError(e?.message || 'Ошибка сохранения шаблона');
    }
  };

  const openTemplateManager = () => {
    setNtError('');
    if (ntTemplates.length) {
      setNtDraft(ntTemplates.map(t => ({ id: t.id, name: t.name, pattern: t.pattern })));
    } else {
      setNtDraft([{ name: 'Бренд и теги', pattern: '{brand} {tags}' }]);
    }
    setNtManagerOpen(true);
  };

  const updateNtDraftRow = (idx: number, patch: Partial<{ name: string; pattern: string }>) =>
    setNtDraft(prev => prev.map((r, i) => i === idx ? { ...r, ...patch } : r));

  const addNtDraftRow = () =>
    setNtDraft(prev => [...prev, { name: '', pattern: '' }]);

  const removeNtDraftRow = (idx: number) =>
    setNtDraft(prev => prev.filter((_, i) => i !== idx));

  const saveTemplateManager = async () => {
    setNtError('');
    for (const r of ntDraft) {
      if (!r.name.trim()) { setNtError('Укажите название для каждого шаблона'); return; }
      if (!r.pattern.trim()) { setNtError(`У шаблона «${r.name}» пустая структура названия`); return; }
    }
    setNtSaving(true);
    try {
      const saved = await api.products.nameTemplates.save(ntDraft.map(r => ({ id: r.id, name: r.name.trim(), pattern: r.pattern.trim() })));
      setNtTemplates(saved);
      const still = saved.find(t => t.id === ntActiveId) || saved[0];
      if (still) {
        setNtActiveId(still.id);
        setNtPattern(still.pattern);
        try { localStorage.setItem('wecrm_last_name_tpl', still.id); } catch { /* ignore */ }
      } else {
        setNtActiveId('');
        setNtPattern('');
      }
      setNtManagerOpen(false);
    } catch (e: any) {
      setNtError(e?.message || 'Ошибка сохранения шаблонов');
    } finally {
      setNtSaving(false);
    }
  };

  // Перенесённые без изменения логики блоки карточки
  const crmSubscriptionBlocks = (
            <>
{form.kind === 'crm_subscription' && (
  <div style={{ marginTop: 8, padding: 10, border: '1px solid var(--border-color)', borderRadius: 8 }}>
    <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Разрешённые страницы для поддоменов организаций</div>
    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
      Отметьте, какие разделы CRM будут доступны организациям с этой подпиской.
    </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 6 }}>
        {pluginRegistry.map(p => {
          // legacy-значение 'vk' в старых подписках отмечает все три vk-плагина
          const checked = form.crmIntegrations.includes(p.key) || (p.key.startsWith('vk') && form.crmIntegrations.includes('vk'));
          return (
            <label key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13 }}>
              <input type='checkbox' checked={checked} onChange={() => setForm({ ...form, crmIntegrations: form.crmIntegrations.includes(p.key) ? form.crmIntegrations.filter(x => x !== p.key) : [...form.crmIntegrations, p.key] })} style={{ width: 15, height: 15 }} />
              {p.label}
            </label>
          );
        })}
      </div>
  </div>
)}
{form.kind === 'crm_subscription' && (
  <div style={{ marginTop: 8 }}>
    <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 4 }}>Ссылка на оплату</label>
    <input
      type='text'
      value={form.payLink}
      onChange={(e) => setForm({ ...form, payLink: e.target.value })}
      placeholder='https://... (виджет эквайринга: ЮKassa, CloudPayments, Prodamus)'
      style={{ width: '100%', padding: '9px 11px', borderRadius: 8, fontSize: 13, boxSizing: 'border-box', border: '1px solid var(--border-color)', background: 'var(--bg-input, var(--bg-secondary))', color: 'var(--text-primary)' }}
    />
    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
      Если пусто — при оплате покажутся реквизиты из карточки организации (раздел Платформа).
    </div>
  </div>
)}
{form.kind === 'crm_subscription' && (
  <div style={{ marginTop: 8 }}>
    <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 4 }}>Оплата 1 год</label>
    <input
      type='text'
      value={form.payLinkYear}
      onChange={(e) => setForm({ ...form, payLinkYear: e.target.value })}
      placeholder='https://... (платёжная страница на 12 месяцев со скидкой 15%)'
      style={{ width: '100%', padding: '9px 11px', borderRadius: 8, fontSize: 13, boxSizing: 'border-box', border: '1px solid var(--border-color)', background: 'var(--bg-input, var(--bg-secondary))', color: 'var(--text-primary)' }}
    />
    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
      Используется, если клиент на странице тарифов выбрал оплату «На год −15%». Если пусто — год оплачивается по месячной ссылке.
    </div>
  </div>
)}
{form.kind === 'crm_subscription' && (
  <div style={{ marginTop: 8 }}>
    <label style={{ display: 'block', fontSize: 13, fontWeight: 500, marginBottom: 4 }}>Срок продления</label>
    <select
      value={form.crmRenewMonths}
      onChange={(e) => setForm({ ...form, crmRenewMonths: e.target.value })}
      style={{ width: '100%', padding: '9px 11px', borderRadius: 8, fontSize: 13, boxSizing: 'border-box', border: '1px solid var(--border-color)', background: 'var(--bg-input, var(--bg-secondary))', color: 'var(--text-primary)' }}
    >
      <option value=''>— Не указан —</option>
      <option value='1'>1 месяц</option>
      <option value='2'>2 месяца</option>
      <option value='3'>3 месяца</option>
    </select>
    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
      Если ссылка на оплату пустая и срок указан — организация активируется сразу после регистрации на этот срок.
    </div>
  </div>
)}

            </>
          );

  const tagsBrandInputs = (
    <div>
          <label style={{ fontSize: 14, fontWeight: 500 }}>Теги</label>
          <TagInput value={form.tags} onChange={tags => setForm({ ...form, tags })} suggestions={tagSuggestions} />
          <label style={{ fontSize: 14, fontWeight: 500 }}>Бренд</label>
          <input
            list="product-brand-suggestions"
            value={form.brand}
            onChange={e => setForm({ ...form, brand: e.target.value })}
            placeholder="Начните вводить бренд — будет подсказка из существующих"
            style={inputStyle}
          />
          <datalist id="product-brand-suggestions">
            {brandSuggestions.map(b => <option key={b} value={b} />)}
          </datalist>
    </div>
  );

const analogsBlock = (() => {
            const q = analogQuery.trim().toLowerCase();
            const analogFiltered = analogSel
              ? []
              : analogCandidates
                  .filter(p => !q || p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)
                    || (p.article || '').toLowerCase().includes(q) || (p.brand || '').toLowerCase().includes(q))
                  .slice(0, 20);
            // Собственный остаток выбранной карточки — при привязке он будет сброшен списанием
            const selCand = analogCandidates.find(c => c.id === analogSel);
            const selQty = (selCand?.stocks || []).reduce((a, b) => a + b.quantity, 0);
            return (<>
          {/* ===== Аналоги: карточки с единым складским остатком ===== */}
          {!isNewProduct && (
            <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: '12px 14px', marginTop: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                Аналоги · общий остаток: {analogInfo?.groupId ? `${analogInfo.sharedQty} шт · ${analogInfo.members.length} карточки` : 'не в группе'}
              </div>
              {analogInfo?.groupId && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
                  Остаток единый: продажа любой карточки списывает его у всех. Цены, бренд и маркетплейсы у каждой карточки свои.
                </div>
              )}
              {analogInfo?.groupId && analogInfo.members.map(m => (
                <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '3px 0' }}>
                  <span style={{ flex: 1 }}>{m.name}{m.brand ? ` · ${m.brand}` : ''}{m.sku ? ` (${m.sku})` : ''}</span>
                  <button type="button" disabled={analogBusy} onClick={async () => {
                    setAnalogBusy(true); setAnalogErr('');
                    try { await api.products.analogs.unlink(m.id); refreshAnalogs(); }
                    catch (e: any) { setAnalogErr(e.message || 'Ошибка'); }
                    finally { setAnalogBusy(false); }
                  }} style={btnGhost}>Отвязать</button>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    value={analogQuery}
                    onChange={e => { setAnalogQuery(e.target.value); setAnalogSel(''); }}
                    placeholder="Поиск карточки по названию, артикулу, бренду…"
                    style={{ ...inputStyle, width: '100%' }}
                  />
                  {analogQuery.trim() && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, maxHeight: 220, overflowY: 'auto', zIndex: 20, boxShadow: '0 4px 16px rgba(0,0,0,0.12)' }}>
                      {!analogFiltered.length && <div style={{ padding: '10px 12px', color: 'var(--text-muted)', fontSize: 13 }}>Ничего не найдено</div>}
                      {analogFiltered.map(p => (
                        <div key={p.id}
                          onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                          onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                          onClick={() => { setAnalogSel(p.id); setAnalogQuery(`${p.name}${p.brand ? ' · ' + p.brand : ''}${p.sku ? ' (' + p.sku + ')' : ''}`); }}
                          style={{ padding: '9px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}>
                          {p.name}{p.brand ? ` · ${p.brand}` : ''}{p.sku ? ` (${p.sku})` : ''}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <button type="button" disabled={!analogSel || analogBusy} onClick={async () => {
                  setAnalogBusy(true); setAnalogErr('');
                  try { await api.products.analogs.link(analogSelfId, analogSel, selQty > 0); setAnalogSel(''); setAnalogQuery(''); refreshAnalogs(); }
                  catch (e: any) { setAnalogErr(e.message || 'Ошибка'); }
                  finally { setAnalogBusy(false); }
                }} style={btnPrimary}>{selQty > 0 ? `Сбросить ${selQty} шт и привязать` : 'Привязать'}</button>
              </div>
              <button type="button" disabled={analogBusy} style={{ ...btnGhost, marginTop: 8 }} onClick={async () => {
                // Создать карточку-аналог из текущей и сразу привязать к группе
                setAnalogBusy(true); setAnalogErr('');
                try {
                  const created = await api.products.create({
                    name: form.name + ' (копия)', sku: '', article: '',
                    description: form.description,
                    unit: form.unit, barcode: form.barcode,
                    weight: form.weight ? Number(form.weight) : null,
                    width: form.width ? Number(form.width) : null,
                    height: form.height ? Number(form.height) : null,
                    depth: form.depth ? Number(form.depth) : null,
                    brand: form.brand, tnved: form.tnved, kind: form.kind,
                    categoryId: categoryId || null, division,
                    syncToVk: false, syncToOzon: false, syncToWb: false, onVitrine: false,
                    ownProduction: form.ownProduction,
                  } as any);
                  await api.products.analogs.link(analogSelfId, created.id);
                  refreshAnalogs();
                } catch (e: any) { setAnalogErr(e.message || 'Ошибка'); }
                finally { setAnalogBusy(false); }
              }}>+ Создать аналог из этой карточки</button>
              {analogErr && <div style={{ color: '#ff3b30', fontSize: 12, marginTop: 6 }}>{analogErr}</div>}
            </div>
          )}
            </>);
          })();

const variantsBlock = !isNew && (
            <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: '12px 14px', marginTop: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                Вариативность{variantInfo ? ` · поле «${variantInfo.keyLabel}» · ${variantInfo.products.length} карточки` : ' · не в группе'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
                Карточки группы объединяются по значению поля. На витрине видна только главная карточка — выбор варианта меняет цену и остаток.
              </div>
              {variantInfo && (
                <>
                  {variantInfo.products.map((m: any) => (
                    <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '3px 0', flexWrap: 'wrap' }}>
                      <span style={{ flex: 1, minWidth: 200 }}>
                        <b>{m.variantValue}</b> · {m.name}
                        {m.id === variantInfo.mainProductId && <span style={{ color: '#16a34a', marginLeft: 6 }}>← главная</span>}
                        <span style={{ color: 'var(--text-muted)', marginLeft: 6 }}>остаток {m.stockTotal} {m.unit}</span>
                      </span>
                      {m.id !== variantInfo.mainProductId && (
                        <button type="button" disabled={variantBusy} style={btnGhost} onClick={async () => {
                          setVariantBusy(true); setVariantErr('');
                          try { await api.products.variantGroupUpdate(variantInfo.id, { mainProductId: m.id }); await refreshVariants(); }
                          catch (e: any) { setVariantErr(e.message || 'Ошибка'); } finally { setVariantBusy(false); }
                        }}>Сделать главной</button>
                      )}
                      <button type="button" disabled={variantBusy} style={btnGhost} onClick={async () => {
                        setVariantBusy(true); setVariantErr('');
                        try { await api.products.variantGroupRemoveMember(variantInfo.id, m.id); await refreshVariants(); }
                        catch (e: any) { setVariantErr(e.message || 'Ошибка'); } finally { setVariantBusy(false); }
                      }}>Отвязать</button>
                    </div>
                  ))}
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.05em', borderBottom: '1px solid var(--border-color)', paddingBottom: 6, margin: '12px 0 8px' }}>Цена для всех вариантов</div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <select value={variantPriceTypeId} onChange={e => setVariantPriceTypeId(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
                      <option value="">Вид цены…</option>
                      {vPriceTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                    <select value={variantPriceMode} onChange={e => setVariantPriceMode(e.target.value as any)} style={{ ...inputStyle, width: 'auto' }}>
                      <option value="percent">Изменить на %</option>
                      <option value="fixed">Изменить на ₽</option>
                    </select>
                    <input type="number" value={variantPriceValue} onChange={e => setVariantPriceValue(e.target.value)} placeholder="Значение" style={{ ...inputStyle, width: 110 }} />
                    <button type="button" disabled={variantBusy || !variantPriceTypeId || variantPriceValue === ''} style={{ ...btnPrimary, opacity: variantBusy || !variantPriceTypeId || variantPriceValue === '' ? 0.6 : 1 }} onClick={async () => {
                      setVariantBusy(true); setVariantErr('');
                      try {
                        await api.products.variantGroupSetPrice(variantInfo.id, { priceTypeId: variantPriceTypeId, mode: variantPriceMode, value: Number(variantPriceValue) });
                        setVariantPriceValue('');
                        await refreshVariants(); onSaved();
                      } catch (e: any) { setVariantErr(e.message || 'Ошибка'); } finally { setVariantBusy(false); }
                    }}>Применить ко всем</button>
                  </div>
                  {variantHistory.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.05em', borderBottom: '1px solid var(--border-color)', paddingBottom: 6, marginBottom: 6 }}>История цен группы</div>
                      <div style={{ maxHeight: 140, overflowY: 'auto' }}>
                        {variantHistory.slice(0, 15).map((h: any) => (
                          <div key={h.id} style={{ fontSize: 12, padding: '2px 0', color: 'var(--text-primary)' }}>
                            {new Date(h.createdAt).toLocaleString('ru-RU')} · {h.productName} · {h.priceType?.label}: {h.oldPrice} → {h.newPrice} ₽
                            <span style={{ color: 'var(--text-muted)' }}> ({h.user?.name || (h.source === 'bulk-variant' ? 'групповое изменение' : h.source || 'система')})</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div style={{ marginTop: 10 }}>
                    <button type="button" disabled={variantBusy} style={{ ...btnGhost, color: '#dc2626' }} onClick={async () => {
                      if (!confirm('Разгруппировать? Все карточки станут самостоятельными и вернутся на витрину.')) return;
                      setVariantBusy(true); setVariantErr('');
                      try { await api.products.variantGroupDelete(variantInfo.id); setVariantInfo(null); setVariantHistory([]); onSaved(); }
                      catch (e: any) { setVariantErr(e.message || 'Ошибка'); } finally { setVariantBusy(false); }
                    }}>Разгруппировать</button>
                  </div>
                </>
              )}
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.05em', borderBottom: '1px solid var(--border-color)', paddingBottom: 6, margin: '12px 0 8px' }}>
                {variantInfo ? 'Добавить карточку в группу' : 'Создать группу вариантов'}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {!variantInfo && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }} title="Поля объединения — можно выбрать несколько">
                    {variantFields.map(f => {
                      const on = variantKeyFields.includes(f.key);
                      return (
                        <button key={f.key} type="button"
                          onClick={() => setVariantKeyFields(prev => on ? prev.filter(k => k !== f.key) : [...prev, f.key])}
                          style={{
                            padding: '5px 11px', borderRadius: 9, fontSize: 12, cursor: 'pointer', fontWeight: on ? 600 : 400,
                            border: on ? '2px solid #007AFF' : '1px solid var(--border-color)',
                            background: on ? '#007AFF' : 'var(--bg-card)', color: on ? '#fff' : 'var(--text-primary)',
                          }}>{f.label}</button>
                      );
                    })}
                  </div>
                )}
                <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
                  <input value={variantQuery} onChange={e => { setVariantQuery(e.target.value); setVariantSel(''); }} placeholder="Найти карточку по названию или артикулу…" style={{ ...inputStyle, width: '100%' }} />
                  {variantQuery.trim() && !variantSel && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, maxHeight: 200, overflowY: 'auto', zIndex: 20, boxShadow: '0 4px 16px rgba(0,0,0,0.12)' }}>
                      {variantFiltered.map(p => (
                        <div key={p.id} onClick={() => { setVariantSel(p.id); setVariantQuery(`${p.name}${p.sku ? ' (' + p.sku + ')' : ''}`); }}
                          onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                          onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                          style={{ padding: '9px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}>
                          {p.name}{p.sku ? ` (${p.sku})` : ''}
                        </div>
                      ))}
                      {!variantFiltered.length && <div style={{ padding: '10px 12px', color: 'var(--text-muted)', fontSize: 13 }}>Ничего не найдено</div>}
                    </div>
                  )}
                </div>
                {variantInfo ? (
                  <button type="button" disabled={!variantSel || variantBusy} style={{ ...btnPrimary, opacity: !variantSel || variantBusy ? 0.6 : 1 }} onClick={async () => {
                    setVariantBusy(true); setVariantErr('');
                    try { await api.products.variantGroupAddMembers(variantInfo.id, [variantSel]); setVariantSel(''); setVariantQuery(''); await refreshVariants(); }
                    catch (e: any) { setVariantErr(e.message || 'Ошибка'); } finally { setVariantBusy(false); }
                  }}>Добавить</button>
                ) : (
                  <button type="button" disabled={!variantSel || variantBusy || variantKeyFields.length === 0} style={{ ...btnPrimary, opacity: !variantSel || variantBusy || variantKeyFields.length === 0 ? 0.6 : 1 }} onClick={async () => {
                    setVariantBusy(true); setVariantErr('');
                    try {
                      await api.products.variantGroupCreate({ keyFields: variantKeyFields, productIds: [(product as Product).id, variantSel], mainProductId: (product as Product).id });
                      setVariantSel(''); setVariantQuery(''); await refreshVariants();
                    } catch (e: any) { setVariantErr(e.message || 'Ошибка'); } finally { setVariantBusy(false); }
                  }}>Создать группу</button>
                )}
              </div>
              {variantErr && <div style={{ color: '#ff3b30', fontSize: 12, marginTop: 6 }}>{variantErr}</div>}
            </div>
          );

  const renderNtTemplateBlock = () => {
    if (form.kind === 'crm_subscription') return null;
    return (
      <div style={{ marginTop: 12, padding: isMobile ? '12px' : '14px', borderRadius: 12, background: 'rgba(0,122,255,0.06)', border: '1px solid rgba(0,122,255,0.22)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: ntTemplates.length ? 10 : 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <b style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>Сборка названия по шаблону</b>
            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 20, background: 'rgba(0,122,255,0.12)', color: 'var(--accent-color, #007AFF)' }}>Подсказка · само не меняет название</span>
          </div>
          <button type="button" onClick={openTemplateManager} style={{ ...btnGhost, padding: '5px 10px', fontSize: 12 }}>
            ⚙ Шаблоны ({ntTemplates.length})
          </button>
        </div>

        {ntTemplates.length === 0 ? (
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 8 }}>
              Шаблонов пока нет. Создайте свой первый шаблон из полей карточки — он будет подсказывать правильное название.
            </div>
            <button type="button" onClick={openTemplateManager} style={{ ...btnPrimary, background: 'var(--accent-color, #007AFF)', borderRadius: 10, fontSize: 13 }}>
              + Создать шаблон названия
            </button>
          </div>
        ) : (
          <>
            <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 5 }}>Шаблон</label>
            <select value={ntActiveId} onChange={e => selectNameTemplate(e.target.value)} style={{ ...inputStyle, background: 'var(--bg-card)', fontSize: isMobile ? 15 : 14 }}>
              {ntTemplates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>

            <div style={{ marginTop: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 5 }}>
                <label style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>Структура для предпросмотра</label>
                {ntPatternDirty && (
                  <button type="button" onClick={saveSingleTemplatePattern} style={{ ...btnGhost, padding: '3px 9px', fontSize: 11.5, color: 'var(--accent-color, #007AFF)' }}>
                    Сохранить изменение в шаблон
                  </button>
                )}
              </div>
              <input
                ref={ntPatternRef}
                value={ntPattern}
                onChange={e => setNtPattern(e.target.value)}
                style={{ ...inputStyle, background: 'var(--bg-card)', fontSize: isMobile ? 15 : 13.5, padding: '8px 10px' }}
                placeholder="Например: {brand} {tags} размер {width}/{depth}/{height}"
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                {PRODUCT_NAME_TOKENS.map(tk => (
                  <button
                    key={tk.token}
                    type="button"
                    title={`Добавить «${tk.label}» в шаблон (${tk.token})`}
                    onClick={() => insertNtToken(tk.token)}
                    style={{ border: '1px solid rgba(0,122,255,0.25)', background: 'var(--bg-card)', color: 'var(--accent-color, #007AFF)', borderRadius: 7, padding: '3px 8px', fontSize: 11.5, cursor: 'pointer' }}
                  >
                    {tk.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginTop: 10, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)', marginBottom: 4 }}>Получится по шаблону</div>
              <div style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4, wordBreak: 'break-word' }}>{ntPreview || '— заполните поля карточки —'}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 9 }}>
                <span style={{ fontSize: 11.5, padding: '3px 9px', borderRadius: 20, background: ntMatches ? '#e9f5ea' : '#fff6e5', color: ntMatches ? '#1f8a3c' : '#a85d00' }}>
                  {ntMatches ? '✓ Совпадает с названием' : 'Название отличается от шаблона'}
                </span>
                <button
                  type="button"
                  disabled={!ntPreview}
                  onClick={applyNameTemplate}
                  style={{ ...btnPrimary, background: 'var(--accent-color, #007AFF)', borderRadius: 10, fontSize: 13, padding: '8px 13px', opacity: ntPreview ? 1 : 0.5 }}
                >
                  Применить название по шаблону
                </button>
              </div>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 7 }}>
              Поле «Название» меняется только по этой кнопке. В базу название сохраняется после кнопки «Сохранить».
            </div>
          </>
        )}
      </div>
    );
  };

  const pmCardStyle: React.CSSProperties = { border: '1px solid var(--border-color)', borderRadius: 14, padding: isMobile ? 13 : 16, marginBottom: 14, background: 'var(--bg-card)' };
  const pmLabel: React.CSSProperties = { display: 'block', fontSize: 12.5, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 6 };
  const pmInput: React.CSSProperties = { ...inputStyle, fontSize: isMobile ? 15 : 14, padding: isMobile ? '9px 11px' : '9px 12px' };
  const pmGrid2: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isMobile ? 10 : 12 };

  const flagRow = (title: string, checked: boolean, onToggle: (v: boolean) => void, extra?: any, hint?: string) => (
    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '11px 12px', borderRadius: 11, border: '1px solid var(--border-color)', background: 'var(--bg-input)', cursor: 'pointer', marginBottom: 8 }}>
      <span style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-primary)' }}>
        {title}
        {hint && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 400, marginTop: 2 }}>{hint}</div>}
        {extra && <div style={{ marginTop: 3 }}>{extra}</div>}
      </span>
      <input type="checkbox" checked={checked} onChange={e => onToggle(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--accent-color, #007AFF)', flexShrink: 0 }} />
    </label>
  );

  const pmTabs: { key: PmTabKey; label: string; icon: string }[] = [
    { key: 'main', label: 'Основное', icon: '📝' },
    { key: 'codes', label: 'Коды и габариты', icon: '🔢' },
    { key: 'channels', label: 'Каналы продаж', icon: '📣' },
    { key: 'media', label: 'Описание и фото', icon: '🖼' },
    { key: 'links', label: 'Аналоги и варианты', icon: '🔗' },
  ];

  const categorySelect = (
    <div>
      <label style={pmLabel}>Категория (виды номенклатуры 1С)</label>
      <select value={categoryId} onChange={e => setCategoryId(e.target.value)} style={pmInput}>
        <option value="">— Без категории —</option>
        {categoryOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </div>
  );

  const renderTabContent = () => {
    if (pmTab === 'main') {
      return (
        <>
          <div style={pmCardStyle}>
            <label style={{ ...pmLabel, fontSize: 13 }}>Название номенклатуры *</label>
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} style={{ ...pmInput, fontWeight: 500, fontSize: isMobile ? 15 : 15 }} placeholder="Введите название вручную или соберите по шаблону ниже" />
            {renderNtTemplateBlock()}
          </div>

          <div style={pmCardStyle}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>Основные параметры</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={pmGrid2}>
                <div>
                  <label style={pmLabel}>Вид</label>
                  <select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as 'product' | 'service' })} style={pmInput}>
                    <option value="product">Товар</option>
                    <option value="service">Услуга</option>
                    {['welans.cc', 'www.welans.cc'].includes(window.location.hostname) && (<option value="crm_subscription">Подписка CRM</option>)}
                  </select>
                </div>
                {form.kind !== 'crm_subscription' && (
                  <div>
                    <label style={pmLabel}>Единица измерения</label>
                    <input value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} style={pmInput} />
                  </div>
                )}
              </div>
              {categorySelect}
              {tagsBrandInputs}
              {form.kind === 'service' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.isSubscription} onChange={e => setForm({ ...form, isSubscription: e.target.checked })} style={{ width: 16, height: 16 }} />
                  Подписка
                </label>
              )}
            </div>
          </div>

          {form.kind === 'crm_subscription' && (
            <div style={pmCardStyle}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>Настройки подписки CRM</div>
              {crmSubscriptionBlocks}
            </div>
          )}
        </>
      );
    }

    if (pmTab === 'codes') {
      return (
        <>
          <div style={pmCardStyle}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>Артикулы и коды</div>
            <div style={pmGrid2}>
              {!isNew && product.article && form.kind !== 'crm_subscription' && (
                <div>
                  <label style={pmLabel}>Внутренний артикул</label>
                  <div style={{ ...pmInput, background: 'var(--bg-hover)', color: 'var(--text-muted)' }}>{product.article}</div>
                </div>
              )}
              {form.kind !== 'crm_subscription' && (
                <div>
                  <label style={pmLabel}>Артикул (SKU)</label>
                  <input value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })} style={pmInput} />
                </div>
              )}
              {form.kind !== 'crm_subscription' && (
                <div>
                  <label style={pmLabel}>Штрихкод</label>
                  <input value={form.barcode} onChange={e => setForm({ ...form, barcode: e.target.value })} style={pmInput} />
                </div>
              )}
              {form.kind !== 'crm_subscription' && (
                <div style={{ gridColumn: isMobile ? '1 / -1' : undefined }}>
                  <label style={pmLabel}>Код ТН ВЭД</label>
                  <input value={form.tnved} onChange={e => setForm({ ...form, tnved: e.target.value })} placeholder="Например: 7009100009 (подтягивается из OZON при импорте)" style={pmInput} />
                </div>
              )}
            </div>
            {form.kind === 'crm_subscription' && <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Для подписки CRM складские коды не используются.</div>}
          </div>

          {form.kind === 'product' && (
            <div style={pmCardStyle}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>Вес и габариты</div>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: 10 }}>
                <div><label style={pmLabel}>Вес, г</label><input type="number" step="0.001" min="0" value={form.weight} onChange={e => setForm({ ...form, weight: e.target.value })} style={pmInput} /></div>
                <div><label style={pmLabel}>Ширина, мм</label><input type="number" step="0.1" min="0" value={form.width} onChange={e => setForm({ ...form, width: e.target.value })} style={pmInput} /></div>
                <div><label style={pmLabel}>Высота, мм</label><input type="number" step="0.1" min="0" value={form.height} onChange={e => setForm({ ...form, height: e.target.value })} style={pmInput} /></div>
                <div><label style={pmLabel}>Глубина, мм</label><input type="number" step="0.1" min="0" value={form.depth} onChange={e => setForm({ ...form, depth: e.target.value })} style={pmInput} /></div>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 8 }}>Эти значения подставляются в шаблон названия на вкладке «Основное».</div>
            </div>
          )}
        </>
      );
    }

    if (pmTab === 'channels') {
      return (
        <div style={pmCardStyle}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>Публикация и выгрузка в каналы</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>Настройки применяются к карточке после сохранения.</div>
          {division === 'sale' && form.kind !== 'crm_subscription' && flagRow('На витрине', form.onVitrine, v => setForm({ ...form, onVitrine: v }))}
          {division === 'sale' && form.kind === 'product' && flagRow('OZON Seller', form.syncToOzon, v => setForm({ ...form, syncToOzon: v }),
            !isNew && product.ozonProductId ? (
              <a href={`https://seller.ozon.ru/app/products/product/${product.ozonProductId}/`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontSize: 12, color: '#005BFF', textDecoration: 'none', fontWeight: 600 }}>Открыть в OZON ↗</a>
            ) : undefined, 'Синхронизация с карточкой маркетплейса')}
          {division === 'sale' && form.kind === 'product' && flagRow('WB Seller', form.syncToWb, v => setForm({ ...form, syncToWb: v }),
            !isNew && (product as any).wbProductId ? (
              <a href={`https://www.wildberries.ru/catalog/${(product as any).wbProductId}/detail.aspx`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ fontSize: 12, color: '#7b2cbf', textDecoration: 'none', fontWeight: 600 }}>Открыть в Wildberries ↗</a>
            ) : undefined)}
          {division === 'sale' && form.kind === 'product' && flagRow('Авито', !!form.syncToAvito, v => setForm({ ...form, syncToAvito: v }),
            !isNew && (product as any).avitoItemId ? (
              <span title="Выгружено на Авито" style={{ fontSize: 12, color: '#0AB00A', fontWeight: 600 }}>Объявление: {(product as any).avitoItemId}</span>
            ) : undefined)}
          {division === 'sale' && form.kind !== 'crm_subscription' && flagRow('ВКонтакте', form.syncToVk, v => setForm({ ...form, syncToVk: v }), undefined, 'Синхронизировать с товарами сообщества')}
          {division === 'sale' && form.kind === 'product' && flagRow('WordPress (WooCommerce)', !!form.syncToWordpress, v => setForm({ ...form, syncToWordpress: v }), undefined, 'Выгружать на сайт')}
          {division === 'sale' && form.kind !== 'crm_subscription' && flagRow('Собственное производство', form.ownProduction, v => setForm({ ...form, ownProduction: v }), undefined, 'Товар реализации дополнительно виден в контуре производства')}
          {(division !== 'sale' || form.kind === 'crm_subscription') && (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Для выбранного контура или типа подписки каналы маркетплейсов не применяются.</div>
          )}
        </div>
      );
    }

    if (pmTab === 'media') {
      return (
        <>
          <div style={pmCardStyle}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}>Описание</div>
            <ReactQuill theme="snow" value={form.description} onChange={v => setForm({ ...form, description: v })}
              modules={quillModules} formats={quillFormats} />
          </div>
          <div style={pmCardStyle}>
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}>Изображения</div>
{ isNew ? (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Сохраните позицию, чтобы добавить изображения</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {images.length > 0 && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {images.map((img, idx) => (
                    <div key={img.id} style={{ position: 'relative' }}>
                      <img
                        src={`${origin}${img.url}`}
                        alt=""
                        style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8, border: idx === 0 ? '2px solid #007AFF' : '1px solid var(--border-color)' }}
                      />
                      {idx === 0 && <div style={{ position: 'absolute', bottom: 2, left: 2, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 10, padding: '1px 6px', borderRadius: 6 }}>главная</div>}
                      <button
                        onClick={() => removeImage(img.id)}
                        title="Удалить"
                        style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', border: 'none', background: '#dc2626', color: '#fff', fontSize: 12, cursor: 'pointer', lineHeight: 1 }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={e => uploadImages(e.target.files)}
              />
              <button onClick={() => fileInputRef.current?.click()} disabled={uploading} style={{ ...btnGhost, alignSelf: 'flex-start' }}>
                {uploading ? 'Загрузка...' : '+ Добавить изображения'}
              </button>
              {!isNew && (
                <span style={{ display: 'flex', gap: 8, alignItems: 'center', alignSelf: 'flex-start', flexWrap: 'wrap' }}>
                  <input
                    value={imageUrl}
                    onChange={e => setImageUrl(e.target.value)}
                    placeholder="или URL картинки (например, из OZON)"
                    style={{ ...inputStyle, width: 280, padding: '6px 10px', fontSize: 13 }}
                  />
                  <button type="button" onClick={addImageByUrl} disabled={urlBusy || !imageUrl.trim()} style={{ ...btnGhost, opacity: (urlBusy || !imageUrl.trim()) ? 0.5 : 1 }}>
                    {urlBusy ? 'Загрузка...' : 'По ссылке'}
                  </button>
                </span>
              )}
            </div>
          ) }
          </div>
        </>
      );
    }

    return (
      <>
        {isNew && (
          <div style={{ ...pmCardStyle, fontSize: 13, color: 'var(--text-muted)' }}>
            Аналоги и вариативные группы можно настроить после первого сохранения карточки товара.
          </div>
        )}
        {analogsBlock}
        {variantsBlock}
      </>
    );
  };


  const save = async () => {
    if (!form.name.trim()) { setPmTab('main'); setError('Название обязательно'); return; }
    setSaving(true); setError('');
    try {
      const num = (v: string) => (v === '' ? null : Number(v));
      const payload = { ...form, division, categoryId: categoryId || null, weight: num(form.weight), width: num(form.width), height: num(form.height), depth: num(form.depth), brand: form.brand.trim() || null, tnved: form.tnved.trim() || null, crmRenewMonths: form.crmRenewMonths === '' ? null : Number(form.crmRenewMonths) };
      if (isNew) await api.products.create(payload);
      else await api.products.update(product.id, payload);
      onSaved();
    } catch (e: any) { setError(e.message || 'Ошибка сохранения'); }
    finally { setSaving(false); }
  };

  const remove = async () => {
    if (isNew || !confirm('Удалить позицию?')) return;
    try { await api.products.delete(product.id); onSaved(); }
    catch (e: any) { setError(e.message || 'Ошибка удаления'); }
  };

  const uploadImages = async (files: FileList | null) => {
    if (!files || isNew) return;
    setUploading(true); setError('');
    try {
      for (const file of Array.from(files)) {
        const att = await api.uploads.upload(file, 'product', product.id);
        await api.products.addImage(product.id, att.id);
      }
      onSaved();
    } catch (e: any) { setError(e.message || 'Ошибка загрузки изображений'); }
    finally { setUploading(false); if (fileInputRef.current) fileInputRef.current.value = ''; }
  };

  const removeImage = async (imageId: string) => {
    if (isNew) return;
    try { await api.products.deleteImage(product.id, imageId); onSaved(); }
    catch (e: any) { setError(e.message || 'Ошибка удаления изображения'); }
  };

  // Скачать изображение по ссылке (например, из кабинета OZON) и прикрепить к товару
  const addImageByUrl = async () => {
    if (isNew || !imageUrl.trim()) return;
    setUrlBusy(true); setError('');
    try {
      await api.products.addImageByUrl(product.id, imageUrl.trim());
      setImageUrl('');
      onSaved();
    } catch (e: any) { setError(e.message || 'Ошибка загрузки по ссылке'); }
    finally { setUrlBusy(false); }
  };

  const images = isNew ? [] : (product.images || []);

  const ntDraftPreviewOf = (pattern: string) => buildNameByTemplate(pattern, ntValues);

  const templateManagerModal = ntManagerOpen ? (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: isMobile ? 8 : 16 }}>
      <div style={{ background: 'var(--bg-card)', color: 'var(--text-primary)', borderRadius: isMobile ? 14 : 18, width: '100%', maxWidth: 720, maxHeight: isMobile ? '94dvh' : '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: 'var(--shadow)', border: '1px solid var(--border-color)' }}>
        <div style={{ padding: isMobile ? '12px 14px' : '15px 20px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 15 }}>Шаблоны названий номенклатуры</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Общие для организации. Меняют название только при нажатии «Применить» в карточке.</div>
          </div>
          <button type="button" onClick={() => setNtManagerOpen(false)} style={{ ...btnGhost, padding: '4px 10px' }}>✕</button>
        </div>

        <div style={{ padding: isMobile ? 12 : 16, overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {ntDraft.map((r, idx) => (
            <div key={r.id || `new-${idx}`} style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 12, marginBottom: 10, background: 'var(--bg-input)' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <input value={r.name} onChange={e => updateNtDraftRow(idx, { name: e.target.value })} placeholder="Название шаблона" style={{ ...inputStyle, fontWeight: 600, fontSize: 13.5 }} />
                <button type="button" onClick={() => removeNtDraftRow(idx)} title="Удалить шаблон" style={{ ...btnGhost, color: '#dc2626', padding: '7px 10px', whiteSpace: 'nowrap' }}>Удалить</button>
              </div>
              <input value={r.pattern} onChange={e => updateNtDraftRow(idx, { pattern: e.target.value })} placeholder="Структура названия, например: {brand} {tags} размер {width}/{depth}/{height}" style={{ ...inputStyle, fontSize: 13 }} />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                {PRODUCT_NAME_TOKENS.map(tk => (
                  <button key={tk.token} type="button" onClick={() => updateNtDraftRow(idx, { pattern: (r.pattern + ' ' + tk.token).replace(/\s+/g, ' ').trim() })}
                    style={{ border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', borderRadius: 6, padding: '2px 7px', fontSize: 11, cursor: 'pointer' }}>
                    + {tk.label}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 7 }}>
                Пример: <b style={{ color: 'var(--text-primary)' }}>{ntDraftPreviewOf(r.pattern) || '—'}</b>
              </div>
            </div>
          ))}
          <button type="button" onClick={addNtDraftRow} style={{ ...btnGhost, width: '100%', padding: '9px 12px' }}>+ Добавить шаблон</button>
          {ntError && <div style={{ color: '#dc2626', fontSize: 12.5, marginTop: 10 }}>{ntError}</div>}
        </div>

        <div style={{ padding: isMobile ? '10px 12px' : '12px 20px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: 8, flexShrink: 0 }}>
          <button type="button" onClick={() => setNtManagerOpen(false)} style={btnGhost} disabled={ntSaving}>Отмена</button>
          <button type="button" onClick={saveTemplateManager} style={{ ...btnPrimary, background: 'var(--accent-color, #007AFF)', borderRadius: 10 }} disabled={ntSaving}>
            {ntSaving ? 'Сохранение...' : 'Сохранить шаблоны'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <div style={{ ...overlayStyle, padding: isMobile ? 0 : 16, alignItems: isMobile ? 'stretch' : 'center', zIndex: 1000 }}>
        <div
          role="dialog"
          aria-label="Карточка номенклатуры"
          data-testid="product-card-modal"
          style={{
            background: 'var(--bg-card)', color: 'var(--text-primary)',
            borderRadius: isMobile ? 0 : 20, width: '100%', maxWidth: isMobile ? '100%' : 980,
            height: isMobile ? '100dvh' : 'auto', maxHeight: isMobile ? '100dvh' : '92vh',
            display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: 'var(--shadow)',
            border: isMobile ? 'none' : '1px solid var(--border-color)',
          }}
        >
          {/* Закреплённая шапка */}
          <div style={{ padding: isMobile ? '11px 12px' : '15px 22px', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexShrink: 0, background: 'var(--bg-card)' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: isMobile ? 15.5 : 17, fontWeight: 600 }}>{isNew ? 'Новая позиция' : 'Изменение позиции'}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: isMobile ? 'normal' : 'nowrap' }}>
                {ntCategoryName || 'Без категории'}{!isNew && product.article ? ` · арт. ${product.article}` : ''}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {!isNew && !isMobile && (
                <>
                  <button type="button" onClick={addToVitrineCart} style={{ ...btnGhost, fontSize: 12.5, padding: '6px 11px' }}>{cartAdded ? 'Добавлено ✓' : '🛒 В корзину'}</button>
                  {!!product.article && (
                    <button type="button" onClick={reserveViaVitrine} title="Открыть карточку на витрине с оформлением резерва" style={{ ...btnGhost, fontSize: 12.5, padding: '6px 11px', color: 'rgb(10,136,0)' }}>📦 В резерв</button>
                  )}
                </>
              )}
              {!isNew && isMobile && (
                <>
                  <button type="button" title="В корзину (через витрину)" onClick={addToVitrineCart} style={{ ...btnGhost, padding: '6px 9px' }}>{cartAdded ? '✓' : '🛒'}</button>
                  {!!product.article && (
                    <button type="button" title="В резерв (через витрину)" onClick={reserveViaVitrine} style={{ ...btnGhost, padding: '6px 9px' }}>📦</button>
                  )}
                </>
              )}
              <button type="button" onClick={onClose} aria-label="Закрыть" style={{ ...btnGhost, padding: isMobile ? '6px 11px' : '6px 11px' }}>✕</button>
            </div>
          </div>

          {/* Тело: левая колонка вкладок на ПК / горизонтальная лента на телефоне */}
          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <div
              role="tablist"
              style={isMobile ? {
                display: 'flex', gap: 6, overflowX: 'auto', padding: '8px 10px', background: 'var(--bg-hover)',
                borderBottom: '1px solid var(--border-color)', flexShrink: 0,
              } : {
                width: 206, background: 'var(--bg-hover)', borderRight: '1px solid var(--border-color)',
                padding: '12px 10px', overflowY: 'auto', flexShrink: 0,
              }}
            >
              {pmTabs.map(t => {
                const active = pmTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPmTab(t.key)}
                    style={isMobile ? {
                      whiteSpace: 'nowrap', flexShrink: 0, padding: '8px 11px', borderRadius: 9, fontSize: 12.5, fontWeight: active ? 600 : 500, cursor: 'pointer',
                      border: active ? '1px solid rgba(0,122,255,0.35)' : '1px solid var(--border-color)',
                      background: active ? 'var(--bg-card)' : 'var(--bg-card)', color: active ? 'var(--accent-color, #007AFF)' : 'var(--text-primary)',
                    } : {
                      width: '100%', display: 'flex', alignItems: 'center', gap: 9, textAlign: 'left', marginBottom: 4,
                      padding: '10px 12px', borderRadius: 10, fontSize: 13.5, fontWeight: active ? 600 : 500, cursor: 'pointer',
                      border: 'none', background: active ? 'var(--bg-card)' : 'transparent', color: active ? 'var(--accent-color, #007AFF)' : 'var(--text-primary)',
                      boxShadow: active ? '0 1px 4px rgba(0,0,0,0.07)' : 'none',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>{t.icon}</span>
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: isMobile ? '12px' : '18px 20px', WebkitOverflowScrolling: 'touch' }}>
              {renderTabContent()}
            </div>
          </div>

          {/* Ошибка всегда видна над нижней панелью, с какой бы вкладки ни сохраняли */}
          {error && (
            <div style={{ padding: '8px 16px', background: '#fdecea', color: '#c62828', fontSize: 12.5, borderTop: '1px solid #f5c2c0', flexShrink: 0 }}>
              {error}
            </div>
          )}

          {/* Закреплённая нижняя панель действий */}
          <div style={{ padding: isMobile ? '10px 12px' : '12px 22px', borderTop: '1px solid var(--border-color)', background: 'var(--bg-card)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', flexShrink: 0 }}>
            <div>
              {!isNew && (
                <button type="button" onClick={remove} style={{ ...btnGhost, color: '#dc2626', borderColor: '#f1cfcb' }}>Удалить</button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
              <button type="button" onClick={onClose} style={btnGhost}>Отмена</button>
              <button type="button" onClick={save} disabled={saving} style={{ ...btnPrimary, background: 'var(--accent-color, #007AFF)', borderRadius: 10, minWidth: isMobile ? 120 : 130 }}>
                {saving ? 'Сохранение...' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      </div>
      {templateManagerModal}
    </>
  );
}
/* ---------- Модалка прихода/расхода ---------- */
function MovementModal({ product, type, warehouses, onClose, onSaved }: { product: Product; type: 'income' | 'outcome'; warehouses: Warehouse[]; onClose: () => void; onSaved: () => void }) {
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id || '');
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true); setError('');
    try {
      await api.products.createMovement(product.id, {
        type, warehouseId, quantity: Number(quantity),
        price: price ? Number(price) : undefined, comment,
      });
      onSaved();
    } catch (e: any) { setError(e.message || 'Ошибка'); }
    finally { setSaving(false); }
  };

  return (
    <div style={overlayStyle}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 420 }}>
        <h3 style={{ margin: '0 0 16px' }}>{type === 'income' ? 'Приход' : 'Расход'}: {product.name}</h3>
        {error && <div style={{ color: '#dc2626', marginBottom: 12, fontSize: 14 }}>{error}</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ fontSize: 14, fontWeight: 500 }}>Склад</label>
          <select value={warehouseId} onChange={e => setWarehouseId(e.target.value)} style={inputStyle}>
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <label style={{ fontSize: 14, fontWeight: 500 }}>Количество, {product.unit}</label>
          <input type="number" min="0" step="any" value={quantity} onChange={e => setQuantity(e.target.value)} style={inputStyle} />
          <label style={{ fontSize: 14, fontWeight: 500 }}>Цена операции (необязательно)</label>
          <input type="number" min="0" step="any" value={price} onChange={e => setPrice(e.target.value)} style={inputStyle} />
          <label style={{ fontSize: 14, fontWeight: 500 }}>Комментарий</label>
          <input value={comment} onChange={e => setComment(e.target.value)} style={inputStyle} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={save} disabled={saving} style={btnPrimary}>{saving ? 'Сохранение...' : 'Сохранить'}</button>
            <button onClick={onClose} style={btnGhost}>Отмена</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Модалка истории цен ---------- */
function HistoryModal({ product, priceTypes, onClose }: { product: Product; priceTypes: PriceType[]; onClose: () => void }) {
  const [history, setHistory] = useState<PriceHistory[]>([]);
  useEffect(() => {
    api.products.priceHistory(product.id).then(setHistory).catch(() => {});
  }, [product.id]);

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 560, maxHeight: '80vh', overflow: 'auto' }}
        onClick={e => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 16px' }}>История цен: {product.name}</h3>
        {history.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>Изменений цен не было</div>}
        {history.map(h => (
          <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderBottom: '1px solid var(--border-color)', fontSize: 14, flexWrap: 'wrap' }}>
            <span>{format(new Date(h.createdAt), 'dd.MM.yyyy HH:mm')}</span>
            <span style={{ fontWeight: 500 }}>{h.priceType?.label || priceTypes.find(t => t.id === h.priceTypeId)?.label}</span>
            <span>{fmtMoney(h.oldPrice)} → <b>{fmtMoney(h.newPrice)}</b></span>
            {h.source === 'import-xls' && <span title='Изменено импортом «Цены XLS»' style={{ fontSize: 11, fontWeight: 600, padding: '1px 6px', borderRadius: 6, background: '#dbeafe', color: '#1d4ed8' }}>XLS</span>}
            <span style={{ color: 'var(--text-muted)' }}>{h.user?.name || ''}</span>
          </div>
        ))}
        <button onClick={onClose} style={{ ...btnGhost, marginTop: 16 }}>Закрыть</button>
      </div>
    </div>
  );
}

/* ---------- Модалка склада ---------- */
/* ---------- Модалка управления складами: все склады, активность (витрина), адрес, график, телефон ---------- */
function WarehousesManageModal({ warehouses, division, onClose, onSaved, onChanged }: { warehouses: Warehouse[]; division: 'sale' | 'production'; onClose: () => void; onSaved: () => void; onChanged: () => void }) {
  const [showNew, setShowNew] = useState(false);
  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 760, maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ margin: 0, flex: 1 }}>Управление складами</h3>
          {!showNew && <button onClick={() => setShowNew(true)} style={{ ...btnPrimary, marginRight: 8 }}>+ Склад</button>}
          <button onClick={onClose} style={btnGhost}>Закрыть</button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {warehouses.map(w => (
            <WarehouseRow key={w.id} warehouse={w} onChanged={onChanged} onDeleted={onSaved} />
          ))}
          {warehouses.length === 0 && !showNew && (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '16px 0' }}>Склады не созданы</div>
          )}
          {showNew && <NewWarehouseRow division={division} onCreated={() => { setShowNew(false); onSaved(); }} onCancel={() => setShowNew(false)} />}
        </div>
      </div>
    </div>
  );
}

function WarehouseRow({ warehouse, onChanged, onDeleted }: { warehouse: Warehouse; onChanged: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(warehouse.name);
  const [location, setLocation] = useState(warehouse.location || '');
  const [address, setAddress] = useState(warehouse.address || '');
  const [workSchedule, setWorkSchedule] = useState(warehouse.workSchedule || '');
  const [phone, setPhone] = useState(warehouse.phone || '');
  const [isActive, setIsActive] = useState(warehouse.isActive);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedTick, setSavedTick] = useState(false);

  const save = async () => {
    if (!name.trim()) { setError('Название обязательно'); return; }
    setSaving(true); setError('');
    try {
      await api.products.warehouses.update(warehouse.id, { name, location, address, workSchedule, phone, isActive });
      setSavedTick(true); setTimeout(() => setSavedTick(false), 1600);
      onChanged();
    } catch (e: any) { setError(e.message || 'Ошибка'); }
    finally { setSaving(false); }
  };

  const remove = async () => {
    if (!confirm('Удалить склад «' + warehouse.name + '»?')) return;
    try { await api.products.warehouses.delete(warehouse.id); onDeleted(); }
    catch (e: any) { setError(e.message || 'Ошибка удаления'); }
  };

  return (
    <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input value={name} onChange={e => setName(e.target.value)} style={{ ...inputStyle, flex: 1, minWidth: 160 }} placeholder="Название склада" />
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} />
          Активен (на витрине)
        </label>
        <button onClick={save} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.6 : 1 }}>{savedTick ? 'Сохранено ✓' : 'Сохранить'}</button>
        <button onClick={remove} style={{ ...btnGhost, color: '#dc2626' }}>Удалить</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Расположение</label>
          <input value={location} onChange={e => setLocation(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} placeholder="Город, район..." />
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Телефон</label>
          <input value={phone} onChange={e => setPhone(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} placeholder="+7 ..." />
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Адрес</label>
        <div style={{ marginTop: 4 }}>
          <ReactQuill theme="snow" value={address} onChange={(v: string) => setAddress(v)} modules={quillModules} formats={quillFormats} placeholder="Адрес склада" />
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>График работы</label>
        <div style={{ marginTop: 4 }}>
          <ReactQuill theme="snow" value={workSchedule} onChange={(v: string) => setWorkSchedule(v)} modules={quillModules} formats={quillFormats} placeholder="Пн–Пт 9:00–18:00, Сб 10:00–14:00..." />
        </div>
      </div>
      {error && <div style={{ color: '#dc2626', marginTop: 8, fontSize: 13 }}>{error}</div>}
    </div>
  );
}

function NewWarehouseRow({ division, onCreated, onCancel }: { division: 'sale' | 'production'; onCreated: () => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [address, setAddress] = useState('');
  const [workSchedule, setWorkSchedule] = useState('');
  const [phone, setPhone] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!name.trim()) { setError('Название обязательно'); return; }
    setSaving(true); setError('');
    try {
      await api.products.warehouses.create({ name, location, address, workSchedule, phone, isActive, division });
      onCreated();
    } catch (e: any) { setError(e.message || 'Ошибка'); setSaving(false); }
  };

  return (
    <div style={{ border: '2px dashed var(--border-color)', borderRadius: 12, padding: 16 }}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Новый склад</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input value={name} onChange={e => setName(e.target.value)} style={{ ...inputStyle, flex: 1, minWidth: 160 }} placeholder="Название склада" />
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} />
          Активен (на витрине)
        </label>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Расположение</label>
          <input value={location} onChange={e => setLocation(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} placeholder="Город, район..." />
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Телефон</label>
          <input value={phone} onChange={e => setPhone(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} placeholder="+7 ..." />
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Адрес</label>
        <div style={{ marginTop: 4 }}>
          <ReactQuill theme="snow" value={address} onChange={(v: string) => setAddress(v)} modules={quillModules} formats={quillFormats} placeholder="Адрес склада" />
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>График работы</label>
        <div style={{ marginTop: 4 }}>
          <ReactQuill theme="snow" value={workSchedule} onChange={(v: string) => setWorkSchedule(v)} modules={quillModules} formats={quillFormats} placeholder="Пн–Пт 9:00–18:00, Сб 10:00–14:00..." />
        </div>
      </div>
      {error && <div style={{ color: '#dc2626', marginTop: 8, fontSize: 13 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button onClick={save} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.6 : 1 }}>Создать</button>
        <button onClick={onCancel} style={btnGhost}>Отмена</button>
      </div>
    </div>
  );
}

/* ---------- Модалка вида цены ---------- */
function PriceTypeModal({ priceType, division, onClose, onSaved }: { priceType: PriceType | 'new'; division: 'sale' | 'production'; onClose: () => void; onSaved: () => void }) {
  const isNew = priceType === 'new';
  const [name, setName] = useState(isNew ? '' : priceType.name);
  const [label, setLabel] = useState(isNew ? '' : priceType.label);
  const [color, setColor] = useState(isNew ? '#f0f0f0' : priceType.color);
  const [forVitrine, setForVitrine] = useState(isNew ? false : !!priceType.forVitrine);
  const [forVk, setForVk] = useState(isNew ? false : !!priceType.forVk);
  const [forOzon, setForOzon] = useState(isNew ? false : !!priceType.forOzon);
  const [forWb, setForWb] = useState(isNew ? false : !!priceType.forWb);
  const [forAvito, setForAvito] = useState(isNew ? false : !!priceType.forAvito);
  const [forWordpress, setForWordpress] = useState(isNew ? false : !!(priceType as any).forWordpress);
  const [isRetail, setIsRetail] = useState(isNew ? false : !!priceType.isRetail);
  const [forCashless, setForCashless] = useState(isNew ? false : !!priceType.forCashless);
  // Тип расчёта: fixed — цена задаётся вручную; dependent — вычисляется от базового вида цен с наценкой
  const [kind, setKind] = useState<'fixed' | 'dependent'>(isNew ? 'fixed' : (priceType.kind === 'dependent' ? 'dependent' : 'fixed'));
  const [basePriceTypeId, setBasePriceTypeId] = useState(isNew ? '' : (priceType.basePriceTypeId || ''));
  const [markupPercent, setMarkupPercent] = useState(isNew ? 0 : Number(priceType.markupPercent ?? 0));
  const [roundEnabled, setRoundEnabled] = useState(isNew ? false : !!priceType.roundEnabled);
  const [roundTo, setRoundTo] = useState(isNew ? 100 : Number(priceType.roundTo ?? 100));
  const [allTypes, setAllTypes] = useState<PriceType[]>([]);
  useEffect(() => { api.products.priceTypes.list().then(setAllTypes).catch(() => {}); }, []);
  const [error, setError] = useState('');

  const save = async () => {
    try {
      const depFields = {
        kind,
        basePriceTypeId: kind === 'dependent' ? basePriceTypeId : null,
        markupPercent: kind === 'dependent' ? Number(markupPercent) : null,
        roundEnabled: kind === 'dependent' ? roundEnabled : false,
        roundTo: kind === 'dependent' ? Number(roundTo) : 100,
      };
      if (isNew) await api.products.priceTypes.create({ name, label, color, forVitrine, forVk, forOzon, forWb, forAvito, forWordpress, isRetail, forCashless, division, ...depFields });
      else await api.products.priceTypes.update(priceType.id, { label, color, forVitrine, forVk, forOzon, forWb, forAvito, forWordpress, isRetail, forCashless, ...depFields });
      onSaved();
    } catch (e: any) { setError(e.message || 'Ошибка'); }
  };

  const remove = async () => {
    if (isNew || !confirm('Удалить вид цены?')) return;
    try { await api.products.priceTypes.delete(priceType.id); onSaved(); }
    catch (e: any) { setError(e.message || 'Ошибка удаления'); }
  };

  return (
    <div style={overlayStyle}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 400 }}>
        <h3 style={{ margin: '0 0 16px' }}>{isNew ? 'Новый вид цены' : 'Изменить вид цены'}</h3>
        {error && <div style={{ color: '#dc2626', marginBottom: 12, fontSize: 14 }}>{error}</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {isNew && (<>
            <label style={{ fontSize: 14, fontWeight: 500 }}>Системное имя (latin)</label>
            <input value={name} onChange={e => setName(e.target.value)} style={inputStyle} placeholder="dealer, vip..." />
          </>)}
          <label style={{ fontSize: 14, fontWeight: 500 }}>Название</label>
          <input value={label} onChange={e => setLabel(e.target.value)} style={inputStyle} placeholder="Дилерская, VIP..." />
          <label style={{ fontSize: 14, fontWeight: 500 }}>Цвет</label>
          <input type="color" value={color} onChange={e => setColor(e.target.value)} style={{ width: '100%', height: 40 }} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={forVitrine} onChange={e => setForVitrine(e.target.checked)} />
            Показывать на витрине
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={isRetail} onChange={e => setIsRetail(e.target.checked)} />
            Розничная
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={forCashless} onChange={e => setForCashless(e.target.checked)} />
            Использовать для безнала (счёт на организацию)
          </label>
          <label style={{ fontSize: 14, fontWeight: 500 }}>Тип цены</label>
          <select value={kind} onChange={e => setKind(e.target.value as 'fixed' | 'dependent')} style={inputStyle}>
            <option value="fixed">Фиксированная</option>
            <option value="dependent">Зависимая (от базового вида + наценка)</option>
          </select>
          {kind === 'dependent' && (
          <>
            <label style={{ fontSize: 14, fontWeight: 500 }}>Базовый вид цен</label>
            <select value={basePriceTypeId} onChange={e => setBasePriceTypeId(e.target.value)} style={inputStyle}>
              <option value="">— выберите —</option>
              {allTypes.filter(x => x.kind !== 'dependent' && (isNew || x.id !== priceType.id)).map(x => (
                <option key={x.id} value={x.id}>{x.label}</option>
              ))}
            </select>
            <label style={{ fontSize: 14, fontWeight: 500 }}>Наценка, %</label>
            <input type="number" min={0} max={1000} step="0.1" value={markupPercent} onChange={e => setMarkupPercent(Number(e.target.value))} style={inputStyle} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
              <input type="checkbox" checked={roundEnabled} onChange={e => setRoundEnabled(e.target.checked)} />
              Округлять
            </label>
            {roundEnabled && (
              <select value={roundTo} onChange={e => setRoundTo(Number(e.target.value))} style={inputStyle}>
                {[1, 10, 50, 100, 500, 1000].map(v => <option key={v} value={v}>до {v} ₽</option>)}
              </select>
            )}
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: -6 }}>
              Цена вычисляется автоматически: базовый вид цен + наценка. Вручную не редактируется.
            </div>
          </>
          )}
          {/* Флаги маркетплейсов — только у вида цен реализации (они глобально эксклюзивны) */}
          {division === 'sale' && (
          <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={forVk} onChange={e => setForVk(e.target.checked)} />
            Для ВК
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={forOzon} onChange={e => setForOzon(e.target.checked)} />
            Для OZON
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={forWb} onChange={e => setForWb(e.target.checked)} />
            Для WB
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={forAvito} onChange={e => setForAvito(e.target.checked)} />
            Для АВИТО
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" checked={forWordpress} onChange={e => setForWordpress(e.target.checked)} />
            Для WordPress
          </label>
          {forOzon && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: -6 }}>
              Этот вид цен будет использоваться при синхронизации с OZON Seller вместо розничного. Отметить можно только один вид цен.
            </div>
          )}
          {forWordpress && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: -6 }}>
              Этот вид цен будет использоваться при синхронизации цен с сайтом WordPress (WooCommerce). Отметить можно только один вид цен.
            </div>
          )}
          {forAvito && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: -6 }}>
              Этот вид цен будет использоваться при выгрузке товаров на Авито (фид и синхронизация цен). Отметить можно только один вид цен.
            </div>
          )}
          </>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={save} disabled={kind === 'dependent' && !basePriceTypeId} style={{ ...btnPrimary, opacity: kind === 'dependent' && !basePriceTypeId ? 0.5 : 1 }}>Сохранить</button>
            {!isNew && <button onClick={remove} style={{ ...btnPrimary, background: '#dc2626' }}>Удалить</button>}
            <button onClick={onClose} style={btnGhost}>Отмена</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Модал настройки префикса номеров резервов/заказов (кнопка-шестерёнка у поиска Каталога).
// Только администратор. Префикс — до 3 символов; пусто = префикс по умолчанию.
// Номер хранится как число, префикс применяется при отображении — новый префикс
// мгновенно действует и на уже созданные документы.
function NumberPrefixModal({ type, initial, onClose, onSaved }: {
  type: 'reserve' | 'sale';
  initial: string;
  onClose: () => void;
  onSaved: (prefixes: { reservePrefix: string; salePrefix: string }) => void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const isReserve = type === 'reserve';

  const save = async () => {
    setBusy(true);
    try {
      const updated = await api.numberPrefixes.save(isReserve ? { reservePrefix: value } : { salePrefix: value });
      onSaved(updated);
      onClose();
    } catch (e: any) {
      alert(e.message || e.error || 'Ошибка сохранения');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 400 }} onClick={e => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 4px', fontSize: 18, fontWeight: 600 }}>{isReserve ? 'Префикс номеров резервов' : 'Префикс номеров заказов'}</h3>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>
          {isReserve ? 'Номер резерва отображается как «префикс + 6 цифр»' : 'Номер заказа отображается как «префикс + 9 цифр»'}
        </div>
        <label style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Префикс</label>
        <input
          value={value}
          onChange={e => setValue(e.target.value)}
          maxLength={3}
          placeholder={isReserve ? 'Например: РЗ-' : 'Например: ЗК-'}
          style={{ ...inputStyle, fontSize: 16, fontWeight: 600, letterSpacing: '0.05em' }}
        />
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10, lineHeight: 1.5 }}>
          До 3 символов. Применяется ко всем номерам, включая уже созданные.
          Очистите поле, чтобы вернуть префикс по умолчанию ({isReserve ? RESERVE_DEFAULT_PREFIX : SALE_DEFAULT_PREFIX}).
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={btnGhost}>Отмена</button>
          <button onClick={save} disabled={busy} style={btnPrimary}>{busy ? 'Сохранение...' : 'Сохранить'}</button>
        </div>
      </div>
    </div>
  );
}

// Модал детализации резерва: кем и под каким номером зарезервирован товар
// (открывается по клику на количество в колонке «Резерв» таблицы «Склад»)
function ReserveDetailModal({ product, warehouseId, prefixes, onClose }: { product: Product; warehouseId: string | null; prefixes: { reservePrefix: string; salePrefix: string }; onClose: () => void }) {
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setError('');
    api.reservations.byProduct(product.id, warehouseId || undefined)
      .then((list: any[]) => { if (!cancelled) setItems(list); })
      .catch((e: any) => { if (!cancelled) setError(e.message || 'Ошибка загрузки'); });
    return () => { cancelled = true; };
  }, [product.id, warehouseId]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 12, padding: 20, width: 760, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
        <h3 style={{ margin: '0 0 4px' }}>Резерв: {product.name}</h3>
        {product.sku && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>Артикул: {product.sku}</div>}
        {error && <div style={{ color: '#dc2626', margin: '8px 0' }}>{error}</div>}
        {!error && items === null && <div style={{ padding: '12px 0', color: 'var(--text-muted)' }}>Загрузка...</div>}
        {items !== null && items.length === 0 && (
          <div style={{ padding: '12px 0', color: 'var(--text-muted)' }}>Активных резервов по этой позиции нет.</div>
        )}
        {items !== null && items.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={thStyle}>Резерв</th>
                  <th style={thStyle}>Кто зарезервировал</th>
                  <th style={thStyle}>Заказчик</th>
                  {!warehouseId && <th style={thStyle}>Склад</th>}
                  <th style={{ ...thStyle, textAlign: 'right' }}>Кол-во</th>
                  <th style={thStyle}>Дата</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it: any) => (
                  <tr key={it.id}>
                    <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: 'nowrap' }}>{fmtReserveNo(prefixes.reservePrefix, it.reservation.number)}</td>
                    <td style={tdStyle}>{it.reservation.user?.name || '—'}</td>
                    <td style={tdStyle}>{it.reservation.contact?.name || '—'}</td>
                    {!warehouseId && <td style={tdStyle}>{it.reservation.warehouse?.name || '—'}</td>}
                    <td style={{ ...tdStyle, textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtMoney(it.quantity)} {product.unit}</td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{new Date(it.reservation.createdAt).toLocaleString('ru-RU')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
          <button onClick={onClose} style={btnGhost}>Закрыть</button>
        </div>
      </div>
    </div>
  );
}

function ReservesTab({ prefixes }: { prefixes: { reservePrefix: string; salePrefix: string } }) {
  const { user } = useAuth();
  // Администратор и менеджер видят все кнопки действий, остальным — только «Счёт» и «Отменить»
  const isPrivileged = ['admin', 'manager'].includes((user as any)?.role) || !!(user as any)?.stockAccess;
  // Роль «Пользователь»: резерв оформляется на себя — контакт не выбирается
  const isUserRole = (user as any)?.role === 'user';
  const [reserves, setReserves] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [contacts, setContacts] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [editRes, setEditRes] = useState<any | null>(null);
  const [editContactId, setEditContactId] = useState('');
  const [editUserId, setEditUserId] = useState('');
  const [editNumber, setEditNumber] = useState('');
  const [editUsers, setEditUsers] = useState<any[]>([]);
  // Добавление товара в резерв из модалки: поиск + выбор вида цены
  const [addQuery, setAddQuery] = useState('');
  const [addFound, setAddFound] = useState<any[]>([]);
  const [addPriceType, setAddPriceType] = useState('base');
  const [editComment, setEditComment] = useState('');
  const [editItems, setEditItems] = useState<any[]>([]);
  const [editBusy, setEditBusy] = useState(false);
  const [delFor, setDelFor] = useState<string | null>(null);
  const [expandedRes, setExpandedRes] = useState<string | null>(null);

  const load = () => api.reservations.list().then(setReserves).catch(() => {});
  useEffect(() => {
    load().finally(() => setLoading(false));
    api.contacts.list().then(setContacts).catch(() => {});
    api.products.list().then(setProducts).catch(() => {});
  }, []);

  const setStatus = async (r: any, status: string) => {
    try { await api.reservations.update(r.id, { status }); load(); }
    catch (e: any) { alert(e.message || e.error || 'Ошибка'); }
  };
  const doDelete = async (r: any) => {
    try { await api.reservations.delete(r.id); setDelFor(null); load(); }
    catch (e: any) { alert(e.message || e.error || 'Ошибка'); }
  };
  const openEdit = async (r: any) => {
    setEditRes(r);
    setEditContactId(r.contactId || '');
    setEditUserId(r.userId || '');
    setEditNumber(String(r.number || ''));
    setEditComment(r.comment || '');
    setAddQuery(''); setAddFound([]); setAddPriceType('base');
    if (isPrivileged) {
      try { setEditUsers(await api.users.list()); } catch { setEditUsers([]); }
    }
    setEditItems(r.items.map((i: any) => ({ productId: i.productId, name: i.product.name, quantity: i.quantity, price: i.price })));
  };
  // Поиск товара для добавления в резерв
  const searchAddProduct = async (q: string) => {
    setAddQuery(q);
    if (q.trim().length < 2) { setAddFound([]); return; }
    try {
      const list = await api.products.list({ q });
      setAddFound(Array.isArray(list) ? list.slice(0, 8) : []);
    } catch { setAddFound([]); }
  };

  // Виды цен товара: из объекта prices (base / безнал / кор. и т.п.)
  const priceOptions = (p: any) => {
    const pr = p?.prices || {};
    const opts: Array<{ key: string; label: string; value: number }> = [];
    if (pr.base) opts.push({ key: 'base', label: 'Базовая', value: Number(pr.base) });
    if (pr.cash) opts.push({ key: 'cash', label: 'Наличный расчёт', value: Number(pr.cash) });
    if (pr.noncash) opts.push({ key: 'noncash', label: 'Безналичный расчёт', value: Number(pr.noncash) });
    Object.entries(pr).forEach(([k, v]: [string, any]) => {
      if (!['base', 'cash', 'noncash'].includes(k) && typeof v === 'number' && v > 0) {
        opts.push({ key: k, label: k, value: Number(v) });
      }
    });
    return opts.length ? opts : [{ key: 'manual', label: 'Вручную', value: 0 }];
  };

  const addProductToEdit = (p: any) => {
    const opt = priceOptions(p).find(o => o.key === addPriceType) || priceOptions(p)[0];
    setEditItems((prev: any[]) => {
      const ex = prev.find(i => i.productId === p.id);
      if (ex) return prev.map(i => i.productId === p.id ? { ...i, quantity: (Number(i.quantity) || 0) + 1 } : i);
      return [...prev, { productId: p.id, name: p.name, quantity: 1, price: opt.value }];
    });
    setAddQuery(''); setAddFound([]);
  };

  const saveEdit = async () => {
    setEditBusy(true);
    try {
      await api.reservations.update(editRes.id, {
        ...(isPrivileged && editNumber ? { number: editNumber } : {}),
        ...(isUserRole ? {} : { contactId: editContactId }),
        ...(isPrivileged && editUserId ? { userId: editUserId } : {}),
        comment: editComment,
        items: editItems.map((i) => ({ productId: i.productId, quantity: Number(i.quantity) || 0, price: Number(i.price) || 0 })),
      });
      setEditRes(null);
      load();
    } catch (e: any) { alert(e.message || e.error || 'Ошибка'); }
    setEditBusy(false);
  };
  // Отправка резерва в обсуждение задачи со статусом «В работе» (выпадающий список вместо prompt)
  const [shareRes, setShareRes] = useState<string | null>(null);
  const [shareTasks, setShareTasks] = useState<any[]>([]);
  const [shareTaskId, setShareTaskId] = useState('');
  const [shareBusy, setShareBusy] = useState(false);

  const openShare = async (id: string) => {
    setShareRes(id);
    setShareTaskId('');
    setShareTasks([]);
    try {
      const statuses = await api.statuses.list('task');
      const inWork = statuses.find((s: any) => s.name === 'in_progress') || statuses.find((s: any) => s.label === 'В работе');
      const tasks = await api.tasks.list(inWork ? `status=${encodeURIComponent(inWork.name)}` : '');
      setShareTasks(Array.isArray(tasks) ? tasks : (tasks as any)?.tasks ?? []);
    } catch { setShareTasks([]); }
  };

  const doShare = async () => {
    if (!shareRes || !shareTaskId) return;
    setShareBusy(true);
    try {
      await api.reservations.share(shareRes, shareTaskId);
      alert('Отправлено в обсуждение задачи');
      setShareRes(null);
    } catch (e: any) { alert(e.message || 'Ошибка отправки'); }
    finally { setShareBusy(false); }
  };
  const statusLabel = (s: string) => s === 'held' ? 'Отложено' : s === 'issued' ? 'Выдано' : s === 'canceled' ? 'Отменено' : s;

  if (loading) return <div style={{ padding: 16, color: 'var(--text-muted)' }}>Загрузка...</div>;
  return (
    <div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>
          <th style={thStyle}>№</th><th style={thStyle}>Дата</th><th style={thStyle}>Контрагент</th>
          <th style={thStyle}>Склад</th><th style={thStyle}>Сумма</th>
          <th style={thStyle}>Статус</th><th style={thStyle}>Автор</th><th style={thStyle}>Документ</th>
        </tr></thead>
        <tbody>
          {reserves.map((r: any) => (
            <Fragment key={r.id}>
              <tr>
                <td style={tdStyle}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button
                      onClick={() => setExpandedRes(expandedRes === r.id ? null : r.id)}
                      title={expandedRes === r.id ? 'Скрыть состав' : 'Показать состав'}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, padding: '0 2px', lineHeight: 1 }}
                    >
                      {expandedRes === r.id ? '▾' : '▸'}
                    </button>
                    <span>{fmtReserveNo(prefixes.reservePrefix, r.number)}</span>
                  </div>
                </td>
                <td style={tdStyle}>{new Date(r.createdAt).toLocaleString('ru-RU')}</td>
                <td style={tdStyle}>{r.contact?.name}</td>
                <td style={tdStyle}>{r.warehouse?.name || '—'}</td>
                <td style={tdStyle}>{r.total.toFixed(2)} ₽</td>
                <td style={tdStyle}>
                  {/* Статус — выпадающий список как у заказов; менять могут только admin/manager */}
                  <select
                    value={r.status}
                    disabled={!isPrivileged}
                    onChange={e => setStatus(r, e.target.value)}
                    style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: r.status === 'issued' || r.status === 'paid' ? '#16a34a' : r.status === 'completed' ? '#0d9488' : r.status === 'held' ? '#d97706' : 'var(--text-muted)', fontSize: 12 }}
                  >
                    <option value="held">Отложено</option>
                    <option value="issued">Выдано</option>
                    <option value="canceled">Отменён</option>
                    <option value="paid">Оплачен</option>
                    <option value="completed">Завершён</option>
                  </select>
                </td>
                <td style={tdStyle}>{r.user?.name || '—'}</td>
                <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {/* Редактировать — иконка карандаша */}
                    {isPrivileged && (
                      <button title="Изменить резерв" onClick={() => openEdit(r)}
                        style={{ ...btnGhost, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '6px 8px' }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>
                        </svg>
                      </button>
                    )}
                    {/* Счёт — только при безналичном способе оплаты (invoice) */}
                    {r.paymentMethod === 'invoice' && <button style={btnGhost} onClick={() => api.reservations.downloadPdf(r.id, r.number)}>Счёт</button>}
                    {isPrivileged && <button style={btnGhost} onClick={() => openShare(r.id)}>В задачу</button>}
                  </div>
                </td>
              </tr>
              {expandedRes === r.id && (
                <tr>
                  <td colSpan={8} style={{ ...tdStyle, background: 'var(--bg-hover)', padding: '10px 16px' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Состав резерва {fmtReserveNo(prefixes.reservePrefix, r.number)}</div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th style={{ ...thStyle, textAlign: 'left' }}>Товар</th>
                          <th style={{ ...thStyle, textAlign: 'right' }}>Кол-во</th>
                          <th style={{ ...thStyle, textAlign: 'right' }}>Цена</th>
                          <th style={{ ...thStyle, textAlign: 'right' }}>Сумма</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.items.map((i: any) => (
                          <tr key={i.id}>
                            <td style={{ padding: '4px 8px 4px 0', borderTop: '1px solid var(--border-color)' }}>
                              {i.product?.name}{i.product?.sku ? ` (арт. ${i.product.sku})` : ''}
                            </td>
                            <td style={{ padding: '4px 8px', borderTop: '1px solid var(--border-color)', textAlign: 'right', whiteSpace: 'nowrap' }}>{i.quantity} {i.product?.unit || 'шт'}</td>
                            <td style={{ padding: '4px 8px', borderTop: '1px solid var(--border-color)', textAlign: 'right', whiteSpace: 'nowrap' }}>{Number(i.price).toFixed(2)} ₽</td>
                            <td style={{ padding: '4px 0 4px 8px', borderTop: '1px solid var(--border-color)', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 500 }}>{(Number(i.price) * i.quantity).toFixed(2)} ₽</td>
                          </tr>
                        ))}
                        <tr>
                          <td colSpan={3} style={{ padding: '6px 8px 0 0', textAlign: 'right', fontWeight: 600 }}>Итого:</td>
                          <td style={{ padding: '6px 0 0 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{r.total.toFixed(2)} ₽</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {!reserves.length && <div style={{ padding: 16, color: 'var(--text-muted)' }}>Резервов пока нет.</div>}

      {/* Модал редактирования резерва */}
      {editRes && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 12, padding: 20, width: 560, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 14px' }}>Резерв {fmtReserveNo(prefixes.reservePrefix, editRes.number)}</h3>
            {isPrivileged && (
              <>
                <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Номер</label>
                <input value={editNumber} onChange={e => setEditNumber(e.target.value)} style={{ ...inputStyle, marginTop: 4, marginBottom: 10 }} />
              </>
            )}
            <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Заказчик</label>
            {isUserRole ? (
              <input value={user?.name || ''} readOnly style={{ ...inputStyle, marginTop: 4, marginBottom: 10, background: 'var(--bg-hover)' }} />
            ) : (
              <select value={editContactId} onChange={e => setEditContactId(e.target.value)} style={{ ...inputStyle, marginTop: 4, marginBottom: 10 }}>
                {contacts.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            {/* Смена автора резерва — только admin/manager */}
            {isPrivileged && (
              <>
                <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Автор</label>
                <select value={editUserId} onChange={e => setEditUserId(e.target.value)} style={{ ...inputStyle, marginTop: 4, marginBottom: 10 }}>
                  {editUsers.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </>
            )}
            <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Комментарий</label>
            <input value={editComment} onChange={e => setEditComment(e.target.value)} placeholder="Комментарий" style={{ ...inputStyle, marginTop: 4, marginBottom: 12 }} />
            {editItems.map((it, idx) => (
              <div key={it.productId} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>{it.name}</span>
                <input type="number" min={1} value={it.quantity} onChange={e => setEditItems(editItems.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x))} style={{ ...inputStyle, width: 72, flex: 'none' }} />
                <input type="number" min={0} value={it.price} onChange={e => setEditItems(editItems.map((x, i) => i === idx ? { ...x, price: e.target.value } : x))} style={{ ...inputStyle, width: 96, flex: 'none' }} />
                <button onClick={() => setEditItems(editItems.filter((_, i) => i !== idx))} style={{ ...btnGhost, flex: 'none', borderColor: '#FF3B30', color: '#FF3B30' }}>✕</button>
              </div>
            ))}
            {/* Добавление позиции: поиск товара + выбор вида цены */}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
              <input value={addQuery} onChange={e => searchAddProduct(e.target.value)} placeholder="Поиск товара…" style={{ ...inputStyle, flex: 2, minWidth: 200, marginBottom: 0 }} />
              <select value={addPriceType} onChange={e => setAddPriceType(e.target.value)} style={{ ...inputStyle, flex: 1, minWidth: 150, marginBottom: 0 }}>
                <option value="base">Базовая</option>
                <option value="cash">Наличный расчёт</option>
                <option value="noncash">Безналичный расчёт</option>
              </select>
            </div>
            {addFound.length > 0 && (
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, marginBottom: 12, maxHeight: 200, overflowY: 'auto' }}>
                {addFound.map((p: any) => (
                  <div key={p.id} onClick={() => addProductToEdit(p)}
                    style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                    {p.name}
                    <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>
                      {(priceOptions(p).find(o => o.key === addPriceType) || priceOptions(p)[0])?.value
                        ? `${(priceOptions(p).find(o => o.key === addPriceType) || priceOptions(p)[0]).value.toFixed(2)} ₽`
                        : 'цена вручную'}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setEditRes(null)} style={btnGhost}>Отмена</button>
              <button onClick={saveEdit} disabled={editBusy} style={btnPrimary}>{editBusy ? 'Сохранение...' : 'Сохранить'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Модал отправки резерва в обсуждение задачи «В работе» */}
      {shareRes && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 12, padding: 20, width: 480, maxWidth: '100%' }}>
            <h3 style={{ margin: '0 0 14px' }}>Отправить в обсуждение задачи</h3>
            <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Задача в работе</label>
            <select value={shareTaskId} onChange={e => setShareTaskId(e.target.value)} style={{ ...inputStyle, marginTop: 4, marginBottom: 14 }}>
              <option value="">— Выберите задачу —</option>
              {shareTasks.map((t: any) => <option key={t.id} value={t.id}>{t.ticketNumber ? `#${t.ticketNumber} ` : ''}{t.title}</option>)}
            </select>
            {!shareTasks.length && <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>Нет задач в статусе «В работе».</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setShareRes(null)} style={btnGhost}>Отмена</button>
              <button onClick={doShare} disabled={shareBusy || !shareTaskId} style={btnPrimary}>{shareBusy ? 'Отправка...' : 'Отправить'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Подписки: admin/manager видят все подписки всех пользователей, остальные — только свои.
// Продление подписки — кнопка «Продлить», редактирование номера и даты окончания — иконка ✎
function SubscriptionsTab() {
  const { user } = useAuth();
  const isPrivileged = ['admin', 'manager'].includes((user as any)?.role) || !!(user as any)?.stockAccess;
  const [subs, setSubs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editSub, setEditSub] = useState<any | null>(null);
  const [editNumber, setEditNumber] = useState('');
  const [editEndsAt, setEditEndsAt] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const load = () => api.subscriptions.list().then(setSubs).catch(() => {});
  useEffect(() => {
    load().finally(() => setLoading(false));
  }, []);

  const subNo = (s: any) => `We-${String(s.number).padStart(6, '0')}`;
  // Статусы: «Закончилась» бэкенд выставляет автоматически при истечении срока
  const SUBST: Record<string, { label: string; color: string }> = {
    active: { label: 'Активная', color: '#16a34a' },
    expired: { label: 'Закончилась', color: '#d97706' },
    cancelled: { label: 'Отменена', color: 'var(--text-muted)' },
  };
  const PERIOD_LBL: Record<string, string> = { month: 'мес.', quarter: 'квартал', year: 'год' };

  // Окно продления подписки: «корзина» с выбранным тарифом и онлайн-оплатой (Точка)
  const [renewSub, setRenewSub] = useState<any | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const [payOk, setPayOk] = useState('');
  // Контекст активного платежа (orderId) — восстанавливается из sessionStorage
  // после возврата со страницы банка, чтобы опрос статуса продолжился
  const [payCtx, setPayCtx] = useState<{ orderId: string } | null>(() => {
    try { const o = sessionStorage.getItem('subRenewOrderId'); return o ? { orderId: o } : null; }
    catch { return null; }
  });

  // Переход к оплате: создаём платёжную ссылку Точки и уходим на страницу банка
  const payRenew = async () => {
    if (!renewSub) return;
    setPaying(true); setPayError(''); setPayOk('');
    try {
      const r: any = await api.tochkaAcquiring.paySubscription(renewSub.id);
      if (r.paymentUrl) {
        try { sessionStorage.setItem('subRenewOrderId', r.orderId); } catch { /* приватный режим */ }
        setPayCtx({ orderId: r.orderId });
        window.location.href = r.paymentUrl;
      } else setPayError('Банк не вернул ссылку на оплату');
    } catch (e: any) {
      setPayError(e.message || 'Ошибка создания платежа');
    } finally { setPaying(false); }
  };

  // Опрос статуса платежа, пока он не станет paid/failed
  useEffect(() => {
    if (!payCtx) return;
    const t = setInterval(async () => {
      try {
        const st: any = await api.tochkaAcquiring.paymentStatus(payCtx.orderId);
        if (st.status === 'paid') {
          clearInterval(t);
          try { sessionStorage.removeItem('subRenewOrderId'); } catch { /* ignore */ }
          setPayCtx(null);
          setPayOk('Оплата получена — подписка продлена');
          load();
        } else if (st.status === 'failed') {
          clearInterval(t);
          try { sessionStorage.removeItem('subRenewOrderId'); } catch { /* ignore */ }
          setPayCtx(null);
          setPayError('Платёж не прошёл — попробуйте ещё раз');
        }
      } catch { /* повторим на следующем тике */ }
    }, 5000);
    return () => clearInterval(t);
  }, [payCtx]);

  // Смена статуса — только admin/manager
  const setStatusSub = async (s: any, status: string) => {
    try { await api.subscriptions.update(s.id, { status }); load(); }
    catch (e: any) { alert(e.message || e.error || 'Ошибка'); }
  };

  const openEdit = (s: any) => {
    setEditSub(s);
    setEditNumber(String(s.number || ''));
    // datetime-local: YYYY-MM-DDTHH:mm в локальном времени
    const d = s.endsAt ? new Date(s.endsAt) : null;
    setEditEndsAt(d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '');
  };

  const saveEdit = async () => {
    setEditBusy(true);
    try {
      await api.subscriptions.update(editSub.id, {
        number: Number(editNumber),
        endsAt: editEndsAt ? new Date(editEndsAt).toISOString() : null,
      });
      setEditSub(null);
      load();
    } catch (e: any) { alert(e.message || e.error || 'Ошибка'); }
    setEditBusy(false);
  };

  if (loading) return <div style={{ padding: 16, color: 'var(--text-muted)' }}>Загрузка...</div>;
  return (
    <div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>
          <th style={thStyle}>№</th><th style={thStyle}>Дата оформления</th><th style={thStyle}>Дата окончания</th>
          <th style={thStyle}>Тариф</th><th style={thStyle}>Сумма</th>
          <th style={thStyle}>Статус</th><th style={thStyle}>Автор</th><th style={thStyle}>Продление</th>
        </tr></thead>
        <tbody>
          {subs.map((s: any) => {
            const st = SUBST[s.status] || { label: s.status, color: 'var(--text-muted)' };
            return (
              <tr key={s.id}>
                <td style={tdStyle}>{subNo(s)}</td>
                <td style={tdStyle}>{new Date(s.createdAt).toLocaleDateString('ru-RU')}</td>
                <td style={tdStyle}>{s.activeUntil ? new Date(s.activeUntil).toLocaleDateString('ru-RU') : '—'}</td>
                <td style={tdStyle}>{s.product?.name || 'Услуга'}{s.period ? ` · ${PERIOD_LBL[s.period] || s.period}` : ''}</td>
                <td style={tdStyle}>{fmtMoney(Number(s.price || 0))} ₽</td>
                <td style={tdStyle}>
                  {/* Статус — выпадающий список как у резервов; менять могут только admin/manager */}
                  <select
                    value={s.status}
                    disabled={!isPrivileged}
                    onChange={e => setStatusSub(s, e.target.value)}
                    style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: st.color, fontSize: 12 }}
                  >
                    <option value="active">Активная</option>
                    <option value="expired">Закончилась</option>
                    <option value="cancelled">Отменена</option>
                  </select>
                </td>
                <td style={tdStyle}>{s.user?.name || s.contact?.name || '—'}</td>
                <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {(s.status === 'active' || s.status === 'expired') && (
                      <button title="Продлить подписку" onClick={() => { setPayError(''); setPayOk(''); setRenewSub(s); }} style={btnGhost}>Продлить</button>
                    )}
                    {/* Редактировать — иконка карандаша, как у резервов; только admin/manager */}
                    {isPrivileged && (
                      <button title="Изменить подписку" onClick={() => openEdit(s)}
                        style={{ ...btnGhost, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '6px 8px' }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>
                        </svg>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!subs.length && <div style={{ padding: 16, color: 'var(--text-muted)' }}>Подписок пока нет.</div>}

      {/* Модал редактирования подписки: номер и дата окончания */}
      {editSub && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 12, padding: 20, width: 420, maxWidth: '100%' }}>
            <h3 style={{ margin: '0 0 14px' }}>Подписка {subNo(editSub)}</h3>
            <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Номер</label>
            <input type="number" min={1} value={editNumber} onChange={e => setEditNumber(e.target.value)} style={{ ...inputStyle, marginTop: 4, marginBottom: 10 }} />
            <label style={{ fontSize: 13, color: 'var(--text-muted)' }}>Дата окончания</label>
            <input type="datetime-local" value={editEndsAt} onChange={e => setEditEndsAt(e.target.value)} style={{ ...inputStyle, marginTop: 4, marginBottom: 14 }} />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setEditSub(null)} style={btnGhost}>Отмена</button>
              <button onClick={saveEdit} disabled={editBusy || !editNumber} style={btnPrimary}>{editBusy ? 'Сохранение...' : 'Сохранить'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Модал продления: «корзина» с выбранным тарифом и онлайн-оплатой */}
      {renewSub && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 12, padding: 20, width: 440, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0 }}>Продление подписки {subNo(renewSub)}</h3>
              <button onClick={() => setRenewSub(null)} style={{ border: 'none', background: 'transparent', fontSize: 15, cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>✕</button>
            </div>
            {/* Позиция «корзины» — выбранный тариф */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid var(--border-color)', borderRadius: 10 }}>
              <span style={{ fontSize: 18 }}>🛒</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{renewSub.product?.name || 'Услуга'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Тариф: {PERIOD_LBL[renewSub.period] || renewSub.period} · 1 × {fmtMoney(Number(renewSub.price || 0))} ₽
                  {renewSub.activeUntil ? ` · действует до ${new Date(renewSub.activeUntil).toLocaleDateString('ru-RU')}` : ''}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
              <span>Итого к оплате</span><span>{fmtMoney(Number(renewSub.price || 0))} ₽</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>После оплаты к сроку окончания добавится {PERIOD_LBL[renewSub.period] || 'период'} тарифа. Выбор карта/СБП — на странице банка.</div>
            {payError && <div style={{ color: '#dc2626', fontSize: 13 }}>{payError}</div>}
            {payOk && <div style={{ color: '#16a34a', fontSize: 13 }}>{payOk}</div>}
            <button onClick={payRenew} disabled={paying} style={{ ...btnPrimary, width: '100%', justifyContent: 'center', padding: '10px 16px', fontWeight: 600, opacity: paying ? 0.7 : 1 }}>
              {paying ? 'Создание платежа...' : 'Перейти к оплате'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Продажи (реализация) с корзины витрины; оплата — позже
function SalesTab({ prefixes }: { prefixes: { reservePrefix: string; salePrefix: string } }) {
  const { user } = useAuth();
  // Только администратор и менеджер могут менять статусы заказов
  const canChangeStatus = ['admin', 'manager'].includes((user as any)?.role);
  const [sales, setSales] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [payingSaleId, setPayingSaleId] = useState<string | null>(null);
  const [pkoSaleId, setPkoSaleId] = useState<string | null>(null);

  // Онлайн-оплата продажи: создаём (или переиспользуем) платёжную ссылку Точки и переходим на неё
  const paySaleOnline = async (s: any) => {
    setPayingSaleId(s.id);
    try {
      const r: any = await api.tochkaAcquiring.pay(s.id, 'link');
      if (r.paymentUrl) window.open(r.paymentUrl, '_blank');
      else alert('Банк не вернул ссылку на оплату');
    } catch (e: any) {
      alert(e.message || 'Ошибка создания платежа');
    } finally {
      setPayingSaleId(null);
    }
  };
  const salesRef = useRef<any[]>([]);
  salesRef.current = sales;
  // Актуальный префикс заказов для автоопроса статуса оплат (интервал не пересоздаётся)
  const prefixesRef = useRef(prefixes);
  prefixesRef.current = prefixes;

  const load = () => api.sales.list().then(setSales).catch(() => {});
  useEffect(() => {
    load().finally(() => setLoading(false));
  }, []);

  // Автоопрос статуса онлайн-оплат Точки: «Новый» + способ «tochka» — сверяем с банком
  useEffect(() => {
    const check = async () => {
      let changed = false;
      for (const s of salesRef.current) {
        if (s.status === 'new' && s.paymentMethod === 'tochka') {
          try {
            const st: any = await api.tochkaAcquiring.paymentStatus(fmtSaleNo(prefixesRef.current.salePrefix, s.number));
            if (st.status === 'paid' || st.status === 'failed') changed = true;
          } catch {
            // Оплата могла быть создана до смены префикса — проверяем ещё и прежним префиксом
            try {
              const st: any = await api.tochkaAcquiring.paymentStatus(fmtSaleNo('', s.number));
              if (st.status === 'paid' || st.status === 'failed') changed = true;
            } catch { /* повторим на следующем тике */ }
          }
        }
      }
      if (changed) load();
    };
    check();
    const t = setInterval(check, 10000);
    return () => clearInterval(t);
  }, []);

  const downloadPko = async (s: any) => {
    setPkoSaleId(s.id);
    try {
      await api.sales.pkoPdf(s.id, saleNo(s));
    } catch (e: any) {
      alert(e.message || 'Ошибка формирования ПКО');
    } finally {
      setPkoSaleId(null);
    }
  };

  const changeStatus = async (s: any, status: string) => {
    if (!canChangeStatus) return;
    try {
      await api.sales.update(s.id, { status });
      await load();
    } catch (e: any) { alert(e.message || 'Ошибка смены статуса'); }
  };

  // Номер продажи = номер заказа в банке: префикс заказов (по умолчанию WE-) + 9 цифр
  const saleNo = (s: any) => fmtSaleNo(prefixes.salePrefix, s.number);

  const statusLabel = (s: string) => s === 'new' ? 'Новый' : s === 'paid' ? 'Оплачен' : s === 'cancelled' ? 'Отменён' : s === 'refund' ? 'Возврат' : s;
  const statusColor = (s: string) => s === 'paid' ? '#16a34a' : s === 'new' ? '#d97706' : s === 'refund' ? '#7c3aed' : 'var(--text-muted)';

  if (loading) return <div style={{ padding: 16, color: 'var(--text-muted)' }}>Загрузка...</div>;
  return (
    <div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>
          <th style={thStyle}>№</th><th style={thStyle}>Дата</th>
          {canChangeStatus && <th style={thStyle}>Контрагент</th>}
          <th style={thStyle}>Склад</th><th style={thStyle}>Сумма</th>
          <th style={thStyle}>Статус</th>
          {canChangeStatus && <th style={thStyle}>Автор</th>}
          <th style={thStyle}>Документ</th>
        </tr></thead>
        <tbody>
          {sales.map((s: any) => (
            <Fragment key={s.id}>
              <tr style={s.status === 'cancelled' || s.status === 'refund' ? { opacity: 0.55 } : undefined}>
                <td style={tdStyle}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <button
                      onClick={() => setExpanded(expanded === s.id ? null : s.id)}
                      title={expanded === s.id ? 'Скрыть состав' : 'Показать состав'}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, padding: '0 2px', lineHeight: 1 }}
                    >
                      {expanded === s.id ? '▾' : '▸'}
                    </button>
                    <span>{saleNo(s)}</span>
                  </div>
                </td>
                <td style={tdStyle}>{new Date(s.createdAt).toLocaleString('ru-RU')}</td>
                {canChangeStatus && <td style={tdStyle}>{s.contact?.name}</td>}
                <td style={tdStyle}>{s.warehouse?.name || '—'}</td>
                <td style={tdStyle}>{Number(s.total).toFixed(2)} ₽</td>
                <td style={{ ...tdStyle, color: statusColor(s.status), fontWeight: 600 }}>
                  <select value={s.status} disabled={!canChangeStatus || s.status === 'cancelled' || s.status === 'refund'} onChange={e => changeStatus(s, e.target.value)} style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'inherit', fontSize: 12 }}>
                    <option value="new">Новый</option>
                    <option value="paid">Оплачен</option>
                    <option value="cancelled">Отменён</option>
                    <option value="refund">Возврат</option>
                  </select>
                </td>
                {canChangeStatus && <td style={tdStyle}>{s.user?.name || '—'}</td>}
                <td style={tdStyle}>
                  {s.status === 'new' && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn-action" style={{ padding: '4px 12px', borderRadius: 8, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}
                        disabled={payingSaleId === s.id}
                        onClick={() => paySaleOnline(s)}>
                        {payingSaleId === s.id ? 'Создание...' : 'Оплатить'}
                      </button>
                      <button style={{ ...btnGhost }} onClick={() => api.sales.downloadPdf(s.id, s.number)}>Счёт</button>
                    </div>
                  )}
                  <button
                    style={{ ...btnGhost }}
                    disabled={pkoSaleId === s.id}
                    title="Приходный кассовый ордер"
                    onClick={() => downloadPko(s)}
                  >
                    {pkoSaleId === s.id ? 'ПКО…' : 'ПКО'}
                  </button>
                </td>
              </tr>
              {expanded === s.id && (
                <tr>
                  <td colSpan={canChangeStatus ? 8 : 6} style={{ ...tdStyle, background: 'var(--bg-hover)', padding: '10px 16px' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Состав заказа {saleNo(s)}</div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th style={{ ...thStyle, textAlign: 'left' }}>Товар</th>
                          <th style={{ ...thStyle, textAlign: 'right' }}>Кол-во</th>
                          <th style={{ ...thStyle, textAlign: 'right' }}>Цена</th>
                          <th style={{ ...thStyle, textAlign: 'right' }}>Сумма</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.items.map((i: any) => (
                          <tr key={i.id}>
                            <td style={{ padding: '4px 8px 4px 0', borderTop: '1px solid var(--border-color)' }}>
                              {i.product?.name}{i.product?.sku ? ` (арт. ${i.product.sku})` : ''}
                            </td>
                            <td style={{ padding: '4px 8px', borderTop: '1px solid var(--border-color)', textAlign: 'right', whiteSpace: 'nowrap' }}>{i.quantity} {i.product?.unit || 'шт'}</td>
                            <td style={{ padding: '4px 8px', borderTop: '1px solid var(--border-color)', textAlign: 'right', whiteSpace: 'nowrap' }}>{Number(i.price).toFixed(2)} ₽</td>
                            <td style={{ padding: '4px 0 4px 8px', borderTop: '1px solid var(--border-color)', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 500 }}>{(Number(i.price) * i.quantity).toFixed(2)} ₽</td>
                          </tr>
                        ))}
                        <tr>
                          <td colSpan={3} style={{ padding: '6px 8px 0 0', textAlign: 'right', fontWeight: 600 }}>Итого:</td>
                          <td style={{ padding: '6px 0 0 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{Number(s.total).toFixed(2)} ₽</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {!sales.length && <div style={{ padding: 16, color: 'var(--text-muted)' }}>Заказов пока нет.</div>}
    </div>
  );
}

/* ---------- Модалка категории (создание / редактирование) ---------- */
/* ---------- Каскадный выбор категории OZON (дерево из /api/ozon-plugin/categories) ---------- */
function OzonCategoryPicker({ tree, path, onChange }: {
  tree: any[];
  path: number[];
  onChange: (id: number | null, path: number[]) => void;
}) {
  // Группы имеют description_category_id и children; конечные типы — type_id (именно он нужен для создания товара в OZON)
  const levelOptions = (idx: number): any[] => {
    let nodes = tree;
    for (let i = 0; i < idx; i++) {
      const cur = nodes.find((n) => (n.type_id ?? n.description_category_id) === path[i]);
      nodes = cur?.children || [];
    }
    return nodes;
  };
  const pick = (idx: number, val: string) => {
    const next = path.slice(0, idx);
    let id: number | null = null;
    if (val.startsWith('g:')) {
      next.push(Number(val.slice(2))); // группа — только навигация
    } else if (val !== '') {
      id = Number(val); // лист — type_id
      next.push(id);
    }
    onChange(id, next);
  };
  const levels = Math.max(path.length + (levelOptions(path.length).length > 0 ? 1 : 0), 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {Array.from({ length: levels }).map((_, idx) => (
        <select key={idx} value={path[idx] != null ? String(path[idx]) : ''} onChange={e => pick(idx, e.target.value)} style={inputStyle}>
          <option value="">{idx === 0 ? '— Не привязано —' : '— Выберите —'}</option>
          {levelOptions(idx).map((n: any) => (
            <option key={n.type_id ?? n.description_category_id} value={n.type_id ? String(n.type_id) : `g:${n.description_category_id}`} disabled={n.disabled}>
              {n.type_name ?? n.category_name}
            </option>
          ))}
        </select>
      ))}
    </div>
  );
}

function CategoryModal({ modal, categories, division, onClose, onSaved }: {
  division: 'sale' | 'production';
  modal: { category: ProductCategory | 'new'; parentId?: string | null };
  categories: ProductCategory[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = modal.category === 'new';
  const editing = isNew ? null : modal.category as ProductCategory;
  const [name, setName] = useState(isNew ? '' : editing!.name);
  const [isGroup, setIsGroup] = useState(isNew ? false : editing!.isGroup);
  const [parentId, setParentId] = useState<string>(isNew ? (modal.parentId || '') : (editing!.parentId || ''));
  const [error, setError] = useState('');
  // Привязка категории OZON (показываем, только если плагин подключён)
  const [ozonActive, setOzonActive] = useState(false);
  const [ozonTree, setOzonTree] = useState<any[]>([]);
  const [ozonPath, setOzonPath] = useState<number[]>([]);
  const [ozonTypeId, setOzonTypeId] = useState<number | null>(isNew ? null : (editing!.ozonTypeId ?? null));
  const [isCrmTariff, setIsCrmTariff] = useState<boolean>((editing as any)?.isCrmTariff ?? false);
  const isMainHost = ['welans.cc', 'www.welans.cc'].includes(window.location.hostname);

  useEffect(() => {
    api.ozonPlugin.get().then(async (s: any) => {
      if (!s?.isActive) return;
      setOzonActive(true);
      try {
        const r = await api.ozonPlugin.categories();
        const tree = r.items || [];
        setOzonTree(tree);
        // восстанавливаем путь привязанной категории OZON — ищем лист с type_id
        const walk = (nodes: any[], trail: number[]): boolean => {
          for (const n of nodes) {
            const t = [...trail, n.type_id ?? n.description_category_id];
            if (n.type_id && n.type_id === (editing?.ozonTypeId ?? null)) { setOzonPath(t); return true; }
            if (n.children?.length && walk(n.children, t)) return true;
          }
          return false;
        };
        if (editing?.ozonTypeId) walk(tree, []);
      } catch { /* категории недоступны — оставляем пустым */ }
    }).catch(() => {});
  }, []);

  // Недопустимые родители при редактировании: сама категория и все её потомки
  const excluded = useMemo(() => {
    const set = new Set<string>();
    if (isNew || !editing) return set;
    set.add(editing.id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of categories) {
        if (c.parentId && set.has(c.parentId) && !set.has(c.id)) { set.add(c.id); grew = true; }
      }
    }
    return set;
  }, [categories, isNew, editing]);

  // Плоский список категорий с отступами по глубине (как в карточке товара)
  const parentOptions = useMemo(() => {
    const byParent = new Map<string | null, ProductCategory[]>();
    for (const c of categories) {
      const list = byParent.get(c.parentId || null) ?? [];
      list.push(c);
      byParent.set(c.parentId || null, list);
    }
    const out: { id: string; label: string }[] = [];
    const walk = (pid: string | null, depth: number) => {
      for (const c of byParent.get(pid) ?? []) {
        if (!excluded.has(c.id)) out.push({ id: c.id, label: `${'— '.repeat(depth)}${c.name}` });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [categories, excluded]);

  const save = async () => {
    if (!name.trim()) { setError('Название обязательно'); return; }
    try {
      if (isNew) await api.products.categories.create({ name, isGroup, parentId: parentId || null, isCrmTariff, ozonTypeId, division });
      else await api.products.categories.update(editing!.id, { name, isGroup, parentId: parentId || null, isCrmTariff, ozonTypeId });
      onSaved();
    } catch (e: any) { setError(e.message || 'Ошибка'); }
  };

  return (
    <div style={overlayStyle}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 400 }}>
        <h3 style={{ margin: '0 0 16px' }}>{isNew ? 'Новая категория' : 'Изменить категорию'}</h3>
        {error && <div style={{ color: '#dc2626', marginBottom: 12, fontSize: 14 }}>{error}</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ fontSize: 14, fontWeight: 500 }}>Название</label>
          <input value={name} onChange={e => setName(e.target.value)} style={inputStyle} placeholder="Например: Крепёж" autoFocus />
          <label style={{ fontSize: 14, fontWeight: 500 }}>Родительская категория</label>
          <select value={parentId} onChange={e => setParentId(e.target.value)} style={inputStyle}>
            <option value="">Без родительской категории</option>
            {parentOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          <label style={{ fontSize: 14, fontWeight: 500 }}>Тип</label>
          <select value={isGroup ? 'group' : 'item'} onChange={e => setIsGroup(e.target.value === 'group')} style={inputStyle}>
            <option value="item">Вид номенклатуры</option>
            <option value="group">Папка (группа)</option>
          </select>
          {isMainHost && (<label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, marginTop: 4 }}><input type="checkbox" checked={isCrmTariff} onChange={(e: any) => setIsCrmTariff(e.target.checked)} style={{ width: 18, height: 18, cursor: 'pointer' }} /><span>Тарифы CRM <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>(товары категории предлагаются при регистрации организаций)</span></span></label>)}
          {ozonActive && (
            <>
              <label style={{ fontSize: 14, fontWeight: 500 }}>
                Категория OZON{' '}
                <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: 12 }}>
                  (пусто — наследовать от родительской; товары попадут в OZON в эту категорию)
                </span>
              </label>
              <OzonCategoryPicker
                tree={ozonTree}
                path={ozonPath}
                onChange={(id, p) => { setOzonTypeId(id); setOzonPath(p); }}
              />
            </>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button onClick={save} style={btnPrimary}>Сохранить</button>
            <button onClick={onClose} style={btnGhost}>Отмена</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- Модалка удаления категории с переносом товаров ---------- */
function CategoryDeleteModal({ info, categories, onClose, onDeleted }: {
  info: { category: ProductCategory; products: number; children: number };
  categories: ProductCategory[];
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [moveTo, setMoveTo] = useState('none');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Варианты переноса: все категории, кроме удаляемой и её потомков
  const excluded = useMemo(() => {
    const set = new Set<string>([info.category.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of categories) {
        if (c.parentId && set.has(c.parentId) && !set.has(c.id)) { set.add(c.id); grew = true; }
      }
    }
    return set;
  }, [categories, info.category.id]);

  const options = useMemo(() => {
    const byParent = new Map<string | null, ProductCategory[]>();
    for (const c of categories) {
      const list = byParent.get(c.parentId || null) ?? [];
      list.push(c);
      byParent.set(c.parentId || null, list);
    }
    const out: { id: string; label: string }[] = [];
    const walk = (pid: string | null, depth: number) => {
      for (const c of byParent.get(pid) ?? []) {
        if (!excluded.has(c.id)) out.push({ id: c.id, label: `${'— '.repeat(depth)}${c.name}` });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [categories, excluded]);

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await api.products.categories.delete(info.category.id, moveTo);
      onDeleted(info.category.id);
    } catch (e: any) {
      setError(e.message || 'Ошибка удаления');
      setBusy(false);
    }
  };

  const parts: string[] = [];
  if (info.products > 0) parts.push(`${info.products} товар(ов)`);
  if (info.children > 0) parts.push(`${info.children} подкатегорий`);

  return (
    <div style={overlayStyle}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 420 }}>
        <h3 style={{ margin: '0 0 12px' }}>Удалить категорию «{info.category.name}»?</h3>
        <div style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 12 }}>
          В категории {parts.join(' и ')}. Выберите, куда их перенести:
        </div>
        {error && <div style={{ color: '#dc2626', marginBottom: 12, fontSize: 14 }}>{error}</div>}
        <select value={moveTo} onChange={e => setMoveTo(e.target.value)} style={{ ...inputStyle, marginBottom: 16 }}>
          <option value="none">Без категории (подкатегории — на уровень выше)</option>
          {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={remove} disabled={busy} style={{ ...btnPrimary, background: '#dc2626' }}>{busy ? 'Удаление…' : 'Удалить и перенести'}</button>
          <button onClick={onClose} style={btnGhost}>Отмена</button>
        </div>
      </div>
    </div>
  );
}


/* ---------- Модалка импорта цен из XLS ---------- */
type XlsParsedRow = { row: number; cells: unknown[] };
type XlsMatched = { row: number; productId: string; name: string; productName: string; article: string; oldPrice: number | null; newPrice: number; matchedBy: 'article' | 'name' };
type XlsUnmatched = { row: number; name: string; article: string; price: number; duplicate?: boolean };
type XlsApplyResult = { updated: number; created: number; errors: string[] };

const cellText = (v: unknown) => (typeof v === 'number' ? String(v) : String(v ?? ''));

// Плоский список категорий с отступами по глубине дерева
function flatCategoryOptions(cats: ProductCategory[]): { id: string; label: string }[] {
  const byParent = new Map<string | null, ProductCategory[]>();
  cats.forEach(c => {
    const k = c.parentId ?? null;
    if (!byParent.has(k)) byParent.set(k, []);
    byParent.get(k)!.push(c);
  });
  const out: { id: string; label: string }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    (byParent.get(parentId) || []).forEach(c => {
      out.push({ id: c.id, label: `${'  '.repeat(depth)}${c.name}` });
      walk(c.id, depth + 1);
    });
  };
  walk(null, 0);
  return out;
}

function ImportXlsModal({ categories, priceTypes, onClose, onDone }: { categories: ProductCategory[]; priceTypes: PriceType[]; onClose: () => void; onDone: () => void }) {
  const activePriceTypes = priceTypes.filter(t => t.isActive);
  const [file, setFile] = useState<File | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<XlsParsedRow[]>([]);
  const [colName, setColName] = useState<number | ''>('');
  const [colArticle, setColArticle] = useState<number | ''>('');
  const [colPrice, setColPrice] = useState<number | ''>('');
  const [colVariantGroup, setColVariantGroup] = useState<number | ''>('');
  const [variantKeyFields, setVariantKeyFields] = useState<string[]>(['width']);
  const [variantFields, setVariantFields] = useState<{ key: string; label: string }[]>([]);
  useEffect(() => { api.products.variantFields().then(setVariantFields).catch(() => {}); }, []);
  const [priceTypeId, setPriceTypeId] = useState('');
  const [threshold, setThreshold] = useState(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [matched, setMatched] = useState<XlsMatched[] | null>(null);
  const [unmatched, setUnmatched] = useState<XlsUnmatched[]>([]);
  const [skippedNoPrice, setSkippedNoPrice] = useState(0);
  const [selectedUnmatched, setSelectedUnmatched] = useState<Set<number>>(new Set());
  const [createCategoryId, setCreateCategoryId] = useState('');
  const [result, setResult] = useState<XlsApplyResult | null>(null);

  const effectivePriceTypeId = priceTypeId || activePriceTypes.find(t => t.isRetail)?.id || activePriceTypes[0]?.id || '';
  const priceTypeLabel = activePriceTypes.find(t => t.id === effectivePriceTypeId)?.label || '';
  const catOptions = flatCategoryOptions(categories);

  const doParse = async () => {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const res = await api.products.importXlsParse(file);
      if (!res.columns?.length) throw new Error('Не удалось определить столбцы файла');
      setColumns(res.columns);
      setRows(res.rows || []);
      const guess = (patterns: RegExp[]) => res.columns.findIndex(c => patterns.some(p => p.test(c.toLowerCase())));
      setColName(guess([/назван/, /номенклатур/, /наименование/, /товар/]));
      setColArticle(guess([/артикул/, /код/, /sku/, /арт\./]));
      setColPrice(guess([/ррц/, /^цена/, /price/, /стоимост/, /закуп/]));
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const doPreview = async () => {
    if (colName === '' || colPrice === '') { setError('Выберите столбцы названия и цены'); return; }
    if (!effectivePriceTypeId) { setError('Нет активных видов цен'); return; }
    setBusy(true); setError('');
    try {
      const res = await api.products.importXlsPreview({ rows, colName, colArticle: colArticle === '' ? null : colArticle, colPrice, priceTypeId: effectivePriceTypeId });
      setMatched(res.matched || []);
      setUnmatched(res.unmatched || []);
      setSkippedNoPrice(res.skippedNoPrice || 0);
      setSelectedUnmatched(new Set());
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const toggleUnmatched = (i: number) => {
    setSelectedUnmatched(prev => { const next = new Set(prev); next.has(i) ? next.delete(i) : next.add(i); return next; });
  };

  const doApply = async () => {
    setBusy(true); setError('');
    try {
      const creates = [...selectedUnmatched].map(i => unmatched[i]).filter(Boolean);
      // Столбец «Группа вариантов» (необязателен): строка -> имя группы
      const groupByRow = colVariantGroup === '' ? null : new Map(rows.map(r => [r.row, cellText(r.cells[colVariantGroup as number]).trim()]));
      const res = await api.products.importXlsApply({
        priceTypeId: effectivePriceTypeId,
        variantKeyFields,
        updates: (matched || []).map(m => ({ productId: m.productId, price: m.newPrice, ...(groupByRow ? { variantGroupName: groupByRow.get(m.row) } : {}) })),
        creates: creates.map(c => ({ name: c.name, article: c.article, price: c.price, ...(groupByRow ? { variantGroupName: groupByRow.get(c.row) } : {}) })),
        createCategoryId: creates.length ? createCategoryId : undefined,
      });
      setResult(res);
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const pctChange = (m: XlsMatched) => m.oldPrice != null && m.oldPrice > 0 ? Math.abs(m.newPrice - m.oldPrice) / m.oldPrice * 100 : null;

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 860, maxHeight: '88vh', overflow: 'auto' }}
        onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>Импорт цен из XLS</h3>
          <button onClick={onClose} style={btnGhost}>Закрыть</button>
        </div>

        {result ? (
          <div>
            <div style={{ padding: '12px 16px', borderRadius: 12, background: 'var(--bg-hover)', fontSize: 15, lineHeight: 1.7 }}>
              Обновлено цен: <b>{result.updated}</b> ({priceTypeLabel})<br />
              Создано новых товаров: <b>{result.created}</b>
            </div>
            {result.errors.length > 0 && (
              <div style={{ marginTop: 12, color: '#dc2626', fontSize: 13 }}>
                {result.errors.map((e, i) => <div key={i}>{e}</div>)}
              </div>
            )}
            <button onClick={onDone} style={{ ...btnPrimary, marginTop: 16 }}>Готово</button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Шаг 1: файл */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input type="file" accept=".xlsx,.xls,.csv" onChange={e => { setFile(e.target.files?.[0] || null); setColumns([]); setMatched(null); }}
                style={{ fontSize: 13 }} />
              <button onClick={doParse} disabled={busy || !file} style={{ ...btnPrimary, opacity: busy || !file ? 0.6 : 1 }}>Загрузить</button>
              <button onClick={() => api.products.importXlsTemplate()} style={btnGhost}>Скачать шаблон</button>
            </div>
            {columns.length > 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Найдено строк: {rows.length}. Укажите, какие столбцы что означают:</div>
            )}

            {/* Шаг 2: столбцы и параметры */}
            {columns.length > 0 && (
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  Столбец с названием *
                  <select value={colName} onChange={e => setColName(e.target.value === '' ? '' : Number(e.target.value))} style={{ ...inputStyle, width: 'auto' }}>
                    <option value="">—</option>
                    {columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                  </select>
                </label>
                <label style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  Столбец с артикулом
                  <select value={colArticle} onChange={e => setColArticle(e.target.value === '' ? '' : Number(e.target.value))} style={{ ...inputStyle, width: 'auto' }}>
                    <option value="">—</option>
                    {columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                  </select>
                </label>
                <label style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  Столбец с ценой *
                  <select value={colPrice} onChange={e => setColPrice(e.target.value === '' ? '' : Number(e.target.value))} style={{ ...inputStyle, width: 'auto' }}>
                    <option value="">—</option>
                    {columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                  </select>
                </label>
                <label style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  Обновляемая цена
                  <select value={effectivePriceTypeId} onChange={e => setPriceTypeId(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
                    {activePriceTypes.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
                <label style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  Группа вариантов (необязательно)
                  <select value={colVariantGroup} onChange={e => setColVariantGroup(e.target.value === '' ? '' : Number(e.target.value))} style={{ ...inputStyle, width: 'auto' }}>
                    <option value="">—</option>
                    {columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                  </select>
                </label>
                {colVariantGroup !== '' && (
                  <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    Поля объединения (можно несколько)
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {variantFields.map(f => {
                        const on = variantKeyFields.includes(f.key);
                        return (
                          <button key={f.key} type="button"
                            onClick={() => setVariantKeyFields(prev => on ? prev.filter(k => k !== f.key) : [...prev, f.key])}
                            style={{
                              padding: '5px 11px', borderRadius: 9, fontSize: 12, cursor: 'pointer', fontWeight: on ? 600 : 400,
                              border: on ? '2px solid #007AFF' : '1px solid var(--border-color)',
                              background: on ? '#007AFF' : 'var(--bg-card)', color: on ? '#fff' : 'var(--text-primary)',
                            }}>{f.label}</button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <label style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  Подсветка изменений &gt; %
                  <input type="number" min={0} value={threshold} onChange={e => setThreshold(Number(e.target.value) || 0)} style={{ ...inputStyle, width: 90 }} />
                </label>
                <button onClick={doPreview} disabled={busy} style={{ ...btnPrimary, opacity: busy ? 0.6 : 1 }}>Найти совпадения</button>
              </div>
            )}

            {/* Шаг 3: предпросмотр */}
            {matched !== null && (
              <>
                <div style={{ fontSize: 14 }}>
                  Найдено в каталоге: <b>{matched.length}</b>, не найдено: <b>{unmatched.length}</b>
                  {skippedNoPrice > 0 && <span style={{ color: 'var(--text-muted)' }}> (пропущено строк без цены: {skippedNoPrice})</span>}
                </div>
                {matched.length > 0 && (
                  <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'auto', maxHeight: 320 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-hover)' }}>
                          <th style={{ textAlign: 'left', padding: '8px 12px' }}>Позиция из файла</th>
                          <th style={{ textAlign: 'left', padding: '8px 12px' }}>В каталоге</th>
                          <th style={{ textAlign: 'right', padding: '8px 12px' }}>Было</th>
                          <th style={{ textAlign: 'right', padding: '8px 12px' }}>Стало</th>
                          <th style={{ textAlign: 'center', padding: '8px 12px' }}>Δ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {matched.map(m => {
                          const pct = pctChange(m);
                          const hot = pct != null && pct > threshold;
                          return (
                            <tr key={m.row} style={{ borderTop: '1px solid var(--border-color)', background: hot ? '#fef2f2' : m.oldPrice == null ? '#f0fdf4' : 'transparent' }}>
                              <td style={{ padding: '6px 12px' }}>{m.name}{m.article ? <span style={{ color: 'var(--text-muted)' }}> · {m.article}</span> : null}</td>
                              <td style={{ padding: '6px 12px', color: 'var(--text-muted)' }}>{m.productName}{m.matchedBy === 'name' ? ' (по названию)' : ''}</td>
                              <td style={{ padding: '6px 12px', textAlign: 'right' }}>{m.oldPrice != null ? fmtMoney(m.oldPrice) : '—'}</td>
                              <td style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 600 }}>{fmtMoney(m.newPrice)}</td>
                              <td style={{ padding: '6px 12px', textAlign: 'center', color: hot ? '#dc2626' : 'var(--text-muted)' }}>{pct != null ? `${pct.toFixed(1)}%` : 'новая'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {unmatched.length > 0 && (
                  <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <b style={{ fontSize: 14 }}>Не найдены в каталоге ({unmatched.length})</b>
                      <button onClick={() => setSelectedUnmatched(selectedUnmatched.size === unmatched.length ? new Set() : new Set(unmatched.map((_, i) => i)))} style={{ ...btnGhost, padding: '2px 10px', fontSize: 12 }}>
                        {selectedUnmatched.size === unmatched.length ? 'Снять выбор' : 'Выбрать все'}
                      </button>
                    </div>
                    <div style={{ maxHeight: 220, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {unmatched.map((u, i) => (
                        <label key={u.row} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, cursor: 'pointer' }}>
                          <input type="checkbox" checked={selectedUnmatched.has(i)} onChange={() => toggleUnmatched(i)} />
                          <span style={{ flex: 1 }}>{u.name}</span>
                          {u.article && <span style={{ color: 'var(--text-muted)' }}>{u.article}</span>}
                          <span style={{ fontWeight: 600 }}>{fmtMoney(u.price)}</span>
                          {u.duplicate && <span style={{ color: '#d97706', fontSize: 12 }}>дубль в файле</span>}
                        </label>
                      ))}
                    </div>
                    {selectedUnmatched.size > 0 && (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 13 }}>Создать {selectedUnmatched.size} товар(ов) в категории:</span>
                        <select value={createCategoryId} onChange={e => setCreateCategoryId(e.target.value)} style={{ ...inputStyle, width: 'auto', minWidth: 260 }}>
                          <option value="">— выберите категорию —</option>
                          {catOptions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <button onClick={doApply} disabled={busy || matched.length === 0 && selectedUnmatched.size === 0} style={btnPrimary}>
                    Применить{matched.length > 0 ? `: обновить ${matched.length} цен` : ''}{selectedUnmatched.size > 0 ? `, создать ${selectedUnmatched.size} товаров` : ''}
                  </button>
                  <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Цена «{priceTypeLabel}», история изменений сохранится</span>
                </div>
              </>
            )}
            {error && <div style={{ color: '#dc2626', fontSize: 13 }}>{error}</div>}
          </div>
        )}
      </div>
    </div>
  );
}


// ===== Вкладка «Инвентаризация» =====
// Сравнение прихода/расхода за период (неделя/месяц) по контурам:
// у каждого контура свой остаток в своей закупочной цене, между контурами — разница в количестве и цене.
function InventoryTab() {
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [totals, setTotals] = useState<{ sale: { qty: number; sum: number }; production: { qty: number; sum: number } }>({ sale: { qty: 0, sum: 0 }, production: { qty: 0, sum: 0 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Границы периода: неделя — последние 7 дней, месяц — текущий календарный месяц
  const range = useMemo(() => {
    const to = new Date();
    const from = new Date();
    if (period === 'week') from.setDate(to.getDate() - 6);
    else from.setDate(1);
    const f = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { from: f(from), to: f(to) };
  }, [period]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api.products.inventory(range.from, range.to)
      .then(d => { if (!alive) return; setItems(d.items); setTotals(d.totals); setError(''); })
      .catch(e => { if (alive) setError(e.message || 'Ошибка загрузки'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [range.from, range.to]);

  const fmtDate = (iso: string) => iso.split('-').reverse().join('.');

  const saleItems = useMemo(() => items.filter(i => i.division === 'sale'), [items]);
  const prodItems = useMemo(() => items.filter(i => i.division === 'production'), [items]);
  const diffQty = totals.sale.qty - totals.production.qty;
  const diffSum = totals.sale.sum - totals.production.sum;
  const hasAny = saleItems.length > 0 || prodItems.length > 0;

  const segBtn = (active: boolean): React.CSSProperties => ({ padding: '6px 16px', borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: active ? 500 : 400, background: active ? 'var(--bg-card)' : 'transparent', color: active ? 'var(--text-primary)' : 'var(--text-muted)', boxShadow: active ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' });
  const sumCard: React.CSSProperties = { flex: 1, minWidth: 200, border: '1px solid var(--border-color)', borderRadius: 10, padding: '12px 14px', background: 'var(--bg-card)' };
  const sumTitle: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 };
  const num = (v: number) => fmtMoney(Math.round(v * 100) / 100);
  const signed = (v: number) => `${v > 0 ? '+' : ''}${num(v)}`;

  const groupHeader = (label: string, color: string) => (
    <tr>
      <td colSpan={6} style={{ ...tdStyle, fontWeight: 600, fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.05em', color, background: 'var(--bg-hover)' }}>{label}</td>
    </tr>
  );
  const row = (i: InventoryItem) => (
    <tr key={`${i.division}-${i.productId}`}>
      <td style={tdStyle}>{i.name}</td>
      <td style={{ ...tdStyle, textAlign: 'right' }}>{num(i.incomeQty)} {i.unit}</td>
      <td style={{ ...tdStyle, textAlign: 'right' }}>{num(i.outcomeQty)} {i.unit}</td>
      <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 500 }}>{num(i.remainderQty)} {i.unit}</td>
      <td style={{ ...tdStyle, textAlign: 'right' }}>{i.purchasePrice ? `${num(i.purchasePrice)} ₽` : '—'}</td>
      <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 500, color: i.sum < 0 ? '#ff3b30' : undefined }}>{num(i.sum)} ₽</td>
    </tr>
  );
  const totalRow = (label: string, qty: number, sum: number, unit = 'шт') => (
    <tr style={{ background: 'var(--bg-hover)', fontWeight: 600 }}>
      <td style={tdStyle}>{label}</td>
      <td colSpan={2} style={tdStyle} />
      <td style={{ ...tdStyle, textAlign: 'right' }}>{num(qty)} {unit}</td>
      <td style={tdStyle} />
      <td style={{ ...tdStyle, textAlign: 'right', color: sum < 0 ? '#ff3b30' : undefined }}>{num(sum)} ₽</td>
    </tr>
  );

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'inline-flex', background: 'var(--bg-hover)', borderRadius: 12, padding: 3 }}>
          <button onClick={() => setPeriod('week')} style={segBtn(period === 'week')}>Неделя</button>
          <button onClick={() => setPeriod('month')} style={segBtn(period === 'month')}>Месяц</button>
        </div>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{fmtDate(range.from)} — {fmtDate(range.to)}</span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 'auto' }}>Остаток = Приход − Расход · оценка в закупочной цене контура</span>
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={sumCard}>
          <div style={sumTitle}>Реализация — остаток</div>
          <div style={{ fontSize: 17, fontWeight: 600 }}>{num(totals.sale.qty)} шт · {num(totals.sale.sum)} ₽</div>
        </div>
        <div style={sumCard}>
          <div style={sumTitle}>Производство — остаток</div>
          <div style={{ fontSize: 17, fontWeight: 600 }}>{num(totals.production.qty)} шт · {num(totals.production.sum)} ₽</div>
        </div>
        <div style={{ ...sumCard, borderColor: '#ffd9a8' }}>
          <div style={sumTitle}>Разница (Р − П)</div>
          <div style={{ fontSize: 17, fontWeight: 600, color: diffSum < 0 ? '#ff3b30' : '#34c759' }}>{signed(diffQty)} шт · {signed(diffSum)} ₽</div>
        </div>
      </div>

      {error && <div style={{ color: '#ff3b30', marginBottom: 12 }}>{error}</div>}
      {loading && <div style={{ padding: 12, color: 'var(--text-muted)' }}>Загрузка...</div>}
      {!loading && !error && !hasAny && (
        <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 14 }}>Нет движений за выбранный период.</div>
      )}
      {!loading && hasAny && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle}>Товар</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Приход</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Расход</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Остаток</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Закупочная</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Сумма остатка</th>
              </tr>
            </thead>
            <tbody>
              {saleItems.length > 0 && (<>{groupHeader('Реализация', '#007AFF')}{saleItems.map(row)}{totalRow('Итого: реализация', totals.sale.qty, totals.sale.sum)}</>)}
              {prodItems.length > 0 && (<>{groupHeader('Производство', '#7b61ff')}{prodItems.map(row)}{totalRow('Итого: производство', totals.production.qty, totals.production.sum)}</>)}
            </tbody>
          </table>
        </div>
      )}

    </div>
  );
}


const labelOf0 = (g?: Product) => (g ? `${g.name}${g.brand ? ' · ' + g.brand : ''}${g.sku ? ' (' + g.sku + ')' : ''}` : '');

// ===== Модал «Сборка / Разборка» (контур «Производство») =====
// Изделие и компоненты выбираются интерактивным поиском по вводу текста.
// Сборка: изделие оприходуется, компоненты списываются, себестоимость считается автоматически.
// Разборка: изделие списывается, компоненты оприходуются по ценам своих последних приходов.
function AssemblyModal({ products, warehouses, initial, editId, onClose, onSaved }: { products: Product[]; warehouses: Warehouse[]; initial?: any | null; editId?: string | null; onClose: () => void; onSaved: () => void }) {
  const goods = useMemo(() => products.filter(p => p.kind === 'product'), [products]);
  const [kind, setKind] = useState<'assemble' | 'disassemble'>(initial?.kind === 'disassemble' ? 'disassemble' : 'assemble');
  const [warehouseId, setWarehouseId] = useState(initial?.warehouseId || warehouses[0]?.id || '');
  const [warehouseToId, setWarehouseToId] = useState(initial?.warehouseToId || initial?.warehouseId || warehouses[0]?.id || ''); // склад выпуска
  const [productId, setProductId] = useState(initial?.productId || '');
  const [prodQuery, setProdQuery] = useState(initial?.productId ? (labelOf0(products.find(x => x.id === initial.productId)) || '') : '');
  const [quantity, setQuantity] = useState(initial?.quantity ? String(initial.quantity) : '1');
  const [components, setComponents] = useState<{ productId: string; quantity: string; query: string; area?: string }[]>(
    initial?.components?.length
      ? initial.components.map((c: any) => ({ productId: c.productId, quantity: String(c.quantity), query: labelOf0(products.find(x => x.id === c.productId)) || '' }))
      : [{ productId: '', quantity: '1', query: '' }]
  );
  // Разборка: способ расчёта закупочной цены получаемых позиций + доп. расходы (только режим «по площади»)
  const [pricingMode, setPricingMode] = useState<'quantity' | 'area'>(initial?.pricingMode === 'area' ? 'area' : 'quantity');
  const [expenses, setExpenses] = useState<{ name: string; amount: string }[]>(
    initial?.expenses?.length ? initial.expenses.map((e: any) => ({ name: e.name, amount: String(e.amount) })) : []
  );
  const [expenseTypes, setExpenseTypes] = useState<string[]>([]);
  useEffect(() => {
    api.products.assemblyExpenseTypes().then((d) => setExpenseTypes(d.items || [])).catch(() => {});
  }, []);
  // Разборка «по площади»: указанная закупочная цена изделия (вид цен «Закупочная») для живого расчёта цен
  const [lastPrice, setLastPrice] = useState<number | null>(null);
  const [priceSource, setPriceSource] = useState<string | null>(null);
  useEffect(() => {
    setLastPrice(null);
    setPriceSource(null);
    if (kind === 'disassemble' && pricingMode === 'area' && productId) {
      api.products.productPurchasePrice(productId).then((d) => { setLastPrice(d.price); setPriceSource(d.source || null); }).catch(() => {});
    }
  }, [kind, pricingMode, productId]);
  // Разборка «по площади»: площадь изделия (ширина × глубина), пул и живой расчёт строк.
  // Единичная цена позиции = пул × площадь единицы / Σ(площадь × кол-во) — округление как на бэкенде (0,001).
  const statCell: React.CSSProperties = { ...inputStyle, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', color: 'var(--text-muted)', background: 'var(--bg-hover)' };
  const selProduct = goods.find(g => g.id === productId);
  const productArea = (selProduct?.width && selProduct?.depth) ? Math.round((selProduct.width * selProduct.depth / 1000000) * 1000) / 1000 : 0;
  const q = Math.max(1, Number(quantity) || 1);
  const pool = (lastPrice || 0) * q + expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const compRows = components.filter(c => c.productId).map(c => ({
    ...c,
    a: Number(c.area) || 0,
    totalA: (Number(c.area) || 0) * (Number(c.quantity) || 0),
  }));
  const sumW = compRows.reduce((s, r) => s + r.totalA, 0);
  const rest = Math.round((productArea - sumW) * 1000) / 1000;

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  // Живой поиск: фильтр товаров по вводу (название, артикул, SKU, бренд)
  const matchGoods = (q: string, excludeId?: string) => {
    const t = q.trim().toLowerCase();
    return goods
      .filter(g => g.id !== excludeId && g.id !== productId)
      .filter(g => !t || g.name.toLowerCase().includes(t) || (g.sku || '').toLowerCase().includes(t)
        || (g.article || '').toLowerCase().includes(t) || (g.brand || '').toLowerCase().includes(t))
      .slice(0, 20);
  };

  const setComp = (idx: number, patch: Partial<{ productId: string; quantity: string; query: string; area: string }>) =>
    setComponents(prev => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));

  const labelOf = (g: Product) => `${g.name}${g.brand ? ' · ' + g.brand : ''}${g.sku ? ' (' + g.sku + ')' : ''}`;

  // Единый рендер поля поиска товара с выпадающим списком.
  // После выбора позиции выпадашка скрывается (edited: не висит «Ничего не найдено»).
  const goodsSearch = (value: string, onChange: (v: string) => void, excludeId: string | undefined, placeholder: string) => {
    const picked = excludeId === undefined ? !!productId : !!excludeId;
    const filtered = picked ? [] : matchGoods(value, excludeId);
    
return (
      <div style={{ position: 'relative' }}>
        <input
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          style={{ ...inputStyle, width: '100%' }}
        />
        {!picked && value.trim() && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, maxHeight: 200, overflowY: 'auto', zIndex: 30, boxShadow: '0 4px 16px rgba(0,0,0,0.12)' }}>
            {!filtered.length && <div style={{ padding: '9px 12px', color: 'var(--text-muted)', fontSize: 13 }}>Ничего не найдено</div>}
            {filtered.map(g => (
              <div key={g.id}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                onClick={() => onChange('__PICK__' + g.id)}
                style={{ padding: '9px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid #f2f2f7' }}>
                {labelOf(g)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const save = async () => {
    setError('');
    const q = Number(quantity);
    if (!productId) return setError('Выберите изделие');
    if (!warehouseId) return setError('Выберите склад');
    if (!Number.isFinite(q) || q <= 0) return setError('Количество изделий должно быть больше 0');
    const comps = components.filter(c => c.productId);
    if (!comps.length) return setError('Добавьте хотя бы один компонент');
    for (const c of comps) {
      if (!Number.isFinite(Number(c.quantity)) || Number(c.quantity) <= 0) return setError('У каждого компонента укажите количество больше 0');
    }
    if (kind === 'disassemble' && pricingMode === 'area') {
      if (!(productArea > 0)) return setError('У изделия не заданы габариты (ширина × глубина, мм) — площадь не вычисляется');
      const sumA = comps.reduce((s, c) => s + (Number(c.area) || 0) * (Number(c.quantity) || 0), 0);
      if (sumA > productArea + 1e-6) return setError(`Суммарная площадь получаемых позиций (${sumA.toFixed(3)} м²) превышает площадь изделия (${productArea.toFixed(3)} м²)`);
      for (const c of comps) {
        const area = Number(c.area);
        if (!Number.isFinite(area) || area <= 0) return setError(`У позиции «${c.query}» не вычисляется площадь — задайте ширину и глубину в карточке товара`);
      }
      for (const ex of expenses) {
        if (!ex.name.trim()) return setError('У каждого расхода должно быть название');
        if (ex.amount !== '' && (!Number.isFinite(Number(ex.amount)) || Number(ex.amount) < 0)) return setError(`Расход «${ex.name}»: сумма от 0 и выше`);
      }
    }
    setSaving(true);
    try {
      if (!warehouseToId) return setError('Выберите склад выпуска');
      const payload = {
        kind, productId, warehouseId, warehouseToId, quantity: q,
        components: comps.map(c => ({ productId: c.productId, quantity: Number(c.quantity) })),
        ...(kind === 'disassemble' && pricingMode === 'area' ? {
          pricingMode: 'area' as const,
          expenses: expenses.filter(e => e.name.trim()).map(e => ({ name: e.name.trim(), amount: Number(e.amount) || 0 })),
        } : {}),
      };
      const res = editId ? await api.products.assembleUpdate(editId, payload) : await api.products.assemble(payload);
      setDone(kind === 'assemble'
        ? `Готово. Собрано ${q} шт., себестоимость единицы — ${fmtMoney(res.cost || 0)} ₽`
        : pricingMode === 'area' && res.produced?.length
          ? `Готово. Разобрано ${q} шт. на ${comps.length} позиций (пул ${fmtMoney(res.pool || 0)} ₽): ` + res.produced.map((p: any) => `${p.name} — ${fmtMoney(p.price)} ₽`).join('; ')
          : `Готово. Разобрано ${q} шт. на ${comps.length} компонент(а).`);
      setTimeout(onSaved, 1200);
    } catch (e: any) {
      setError(e.message || 'Ошибка');
      setSaving(false);
    }
  };

  const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100 };
  const card: React.CSSProperties = { background: 'var(--bg-card)', borderRadius: 12, padding: 20, width: 560, maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto' };
  const segBtn = (active: boolean): React.CSSProperties => ({ flex: 1, padding: '8px 0', borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: active ? 500 : 400, background: active ? 'var(--bg-card)' : 'transparent', color: active ? 'var(--text-primary)' : 'var(--text-muted)', boxShadow: active ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' });

  return (
    <div style={overlay} onClick={onClose}>
      <div style={card} onClick={e => e.stopPropagation()}>
        <h3 style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 600 }}>{editId ? 'Изменение операции' : 'Сборка / Разборка'}</h3>

        <div style={{ display: 'flex', background: 'var(--bg-hover)', borderRadius: 12, padding: 3, marginBottom: 14 }}>
          <button onClick={() => { setKind('assemble'); setDone(''); }} style={segBtn(kind === 'assemble')}>Сборка</button>
          <button onClick={() => { setKind('disassemble'); setDone(''); }} style={segBtn(kind === 'disassemble')}>Разборка</button>
        </div>

        {kind === 'disassemble' && (
          <div style={{ display: 'flex', background: 'var(--bg-hover)', borderRadius: 12, padding: 3, marginBottom: 14 }}>
            <button onClick={() => { setPricingMode('quantity'); setDone(''); }} style={segBtn(pricingMode === 'quantity')}>По количеству</button>
            <button onClick={() => { setPricingMode('area'); setDone(''); }} style={segBtn(pricingMode === 'area')}>По площади</button>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 10 }}>
          <div>
            <label style={{ fontSize: 14, fontWeight: 500 }}>{kind === 'assemble' ? 'Изделие (оприходуется)' : 'Изделие (списывается)'}</label>
            {goodsSearch(prodQuery, v => {
              if (v.startsWith('__PICK__')) {
                const id = v.slice(8);
                setProductId(id);
                const g = goods.find(x => x.id === id);
                setProdQuery(g ? labelOf(g) : '');
              } else {
                setProdQuery(v);
                setProductId('');
              }
            }, undefined, 'Поиск изделия по названию, артикулу…')}
          </div>
          <div>
            <label style={{ fontSize: 14, fontWeight: 500 }}>Кол-во</label>
            <input type="number" min="0" step="any" value={quantity} onChange={e => setQuantity(e.target.value)} style={{ ...inputStyle, width: '100%' }} />
          </div>
        </div>

        {kind === 'disassemble' && pricingMode === 'area' && productId && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 12 }}>
            <div>
              <label style={{ fontSize: 14, fontWeight: 500 }}>Площадь изделия</label>
              <div style={{ ...statCell, justifyContent: 'flex-start' }} title="Считается автоматически: ширина × глубина из карточки товара (мм)">
                {productArea ? `${productArea.toFixed(3)} м²` : 'задайте ширину и глубину в карточке товара (в мм)'}
              </div>
            </div>
            <div>
              <label style={{ fontSize: 14, fontWeight: 500 }}>Закупочная цена</label>
              <div style={{ ...statCell, justifyContent: 'flex-start' }} title={priceSource === 'income' ? 'Закупочная не указана — показана цена последнего прихода' : 'Указанная закупочная цена (вид цен «Закупочная»)'}>
                {lastPrice != null ? `${fmtMoney(lastPrice)} ₽${priceSource === 'income' ? ' (последний приход)' : ''}` : 'не указана — задайте вид цен «Закупочная» в карточке товара'}
              </div>
            </div>
          </div>
        )}

        {/* Два склада: списание (откуда) и выпуск (куда) */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          <div>
            <label style={{ fontSize: 14, fontWeight: 500 }}>{kind === 'assemble' ? 'Склад списания (компоненты)' : 'Склад списания (изделие)'}</label>
            <select value={warehouseId} onChange={e => setWarehouseId(e.target.value)} style={{ ...inputStyle, width: '100%' }}>
              {!warehouses.length && <option value="">Нет складов — создайте в «Управление складами»</option>}
              {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          <div>
            <label style={{ fontSize: 14, fontWeight: 500 }}>{kind === 'assemble' ? 'Склад выпуска (изделие)' : 'Склад выпуска (позиции)'}</label>
            <select value={warehouseToId} onChange={e => setWarehouseToId(e.target.value)} style={{ ...inputStyle, width: '100%' }}>
              {!warehouses.length && <option value="">Нет складов</option>}
              {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
        </div>

        <label style={{ fontSize: 14, fontWeight: 500 }}>{kind === 'assemble' ? 'Компоненты (списываются)' : 'Получаемые позиции (оприходуются)'}</label>
        {components.map((c, idx) => (
          <div key={idx} style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: '10px 12px', marginTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>{goodsSearch(c.query, v => {
                if (v.startsWith('__PICK__')) {
                  const id = v.slice(8);
                  {
                    const g = goods.find(x => x.id === id);
                    const area = g && g.width && g.depth ? Math.round((g.width * g.depth / 1000000) * 1000) / 1000 : 0;
                    setComp(idx, { productId: id, query: labelOf(g as Product), area: area ? String(area) : '' });
                  }
                } else {
                  setComp(idx, { query: v, productId: '' });
                }
              }, c.productId, 'Поиск компонента…')}</div>
              <button onClick={() => setComponents(prev => prev.filter((_, i2) => i2 !== idx))} style={{ ...btnGhost, padding: '8px 12px' }} disabled={components.length === 1}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))', gap: 10, marginTop: 10 }}>
              <div>
                <span style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: '.4px', color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>Кол-во</span>
                <input type="number" min="0" step="any" value={c.quantity} onChange={e => setComp(idx, { quantity: e.target.value })} style={{ ...inputStyle, width: '100%' }} />
              </div>
              {pricingMode === 'area' && (
                <>
                  <div>
                    <span style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: '.4px', color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>Площадь 1 шт, м²</span>
                    <div style={{ ...statCell, justifyContent: 'flex-start', fontWeight: 500, color: 'var(--text-primary)' }} title="Считается из габаритов карточки: ширина × глубина (мм) ÷ 1 000 000">
                      {(Number(c.area) || 0) ? (Number(c.area) || 0).toFixed(3) : '—'}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: '.4px', color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>Всего, м²</span>
                    <div style={{ ...statCell, justifyContent: 'flex-start', fontWeight: 500, color: 'var(--text-primary)' }} title="Площадь строки: площадь единицы × количество">
                      {(Number(c.area) || 0) * (Number(c.quantity) || 0) ? ((Number(c.area) || 0) * (Number(c.quantity) || 0)).toFixed(3) : '—'}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: '.4px', color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>Цена, ₽</span>
                    <div style={{ ...statCell, justifyContent: 'flex-start', fontWeight: 500, color: 'var(--text-primary)' }} title="Предполагаемая закупочная цена единицы: пул ÷ площадь изделия × площадь единицы (округление 0,001)">
                      {lastPrice != null && productArea > 0 && (Number(c.area) || 0) > 0 ? `${fmtMoney(pool * (Number(c.area) || 0) / productArea)} ₽` : '—'}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        ))}
        <button onClick={() => setComponents(prev => [...prev, { productId: '', quantity: '1', query: '' }])} style={{ ...btnGhost, marginTop: 8 }}>+ Компонент</button>

        {kind === 'disassemble' && pricingMode === 'area' && (
          <div style={{ marginTop: 14 }}>
            <label style={{ fontSize: 14, fontWeight: 500 }}>Дополнительные расходы</label>
            {expenses.map((ex, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 140px 36px', gap: 8, marginTop: 8, alignItems: 'center' }}>
                <input list="assembly-expense-types" value={ex.name} placeholder="Название (логистика, работа…)"
                  onChange={e => setExpenses(prev => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                  style={{ ...inputStyle, width: '100%' }} />
                <datalist id="assembly-expense-types">
                  {expenseTypes.map((t) => <option key={t} value={t} />)}
                </datalist>
                <input type="number" min="0" step="any" value={ex.amount} placeholder="Сумма, ₽"
                  onChange={e => setExpenses(prev => prev.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                  style={{ ...inputStyle, width: '100%' }} />
                <button onClick={() => setExpenses(prev => prev.filter((_, i) => i !== idx))} style={{ ...btnGhost, padding: '8px 0' }}>✕</button>
              </div>
            ))}
            <button onClick={() => setExpenses(prev => [...prev, { name: '', amount: '' }])} style={{ ...btnGhost, marginTop: 8 }}>+ Добавить расход</button>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
              Итого расходы: {fmtMoney(expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0))} ₽ — войдут в стоимость вместе с закупочной ценой изделия и распределятся по позициям пропорционально площади.
            </div>
          </div>
        )}

        {kind === 'disassemble' && pricingMode === 'area' && productId && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginTop: 14 }}>
            {[
              { label: 'Итого площадь', value: `${sumW ? sumW.toFixed(3) : '0.000'} м²`, bad: false },
              { label: 'Остаток', value: `${rest < -1e-9 ? '−' : ''}${Math.abs(rest).toFixed(3)} м²`, bad: rest < -1e-9 },
              { label: `Пул · ${productArea ? fmtMoney(pool / productArea) : '—'} ₽/м²`, value: `${fmtMoney(pool)} ₽`, bad: false },
            ].map((s, si) => (
              <div key={si} style={{ background: s.bad ? 'rgba(255,59,48,0.12)' : 'var(--bg-hover)', borderRadius: 12, padding: '10px 12px' }}>
                <span style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: '.4px', color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>{s.label}</span>
                <div style={{ fontSize: 16, fontWeight: 700, color: s.bad ? '#ff3b30' : 'var(--text-primary)' }}>{s.value}</div>
              </div>
            ))}
          </div>
        )}

        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
          {kind === 'assemble'
            ? 'Себестоимость изделия рассчитается автоматически — по ценам последних приходов компонентов.'
            : pricingMode === 'area'
              ? 'Цена единицы = пул (закупочная цена изделия + расходы) ÷ площадь изделия × площадь единицы: зависит только от площади. Площадь берётся из габаритов карточки (ширина × глубина, мм) и не редактируется.'
              : 'Себестоимость компонентов — по ценам их последних приходов.'}
        </div>

        {error && <div style={{ color: '#ff3b30', marginTop: 10, fontSize: 13 }}>{error}</div>}
        {done && <div style={{ color: '#34c759', marginTop: 10, fontSize: 13 }}>{done}</div>}

        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button onClick={save} disabled={saving} style={btnPrimary}>{saving ? 'Выполняется…' : 'Применить'}</button>
          <button onClick={onClose} style={btnGhost}>Отмена</button>
        </div>
      </div>
    </div>
  );
}


// ===== Виджет «Сборки и разборки» — раскрываемая история операций =====
// Под-вкладка контура «Производство»: повтор / изменение / удаление операций.
function AssemblyHistoryWidget({ asmRefreshKey = 0, onRepeatOperation, onEditOperation, onDeleteOperation }: { asmRefreshKey?: number; onRepeatOperation?: (op: any) => void; onEditOperation?: (op: any) => void; onDeleteOperation?: (op: any) => void }) {
  const [asmHist, setAsmHist] = useState<any[]>([]);
  const [asmOpen, setAsmOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    api.products.assembleHistory().then(d => setAsmHist(d.items || [])).catch(() => setAsmHist([]));
  }, [asmRefreshKey]);

  return (
    <div>
      {/* ===== Виджет «Сборки и разборки» — раскрываемая история операций ===== */}
      <div style={{ marginTop: 22, border: '1px solid var(--border-color)', borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-hover)', display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <b style={{ fontSize: 15 }}>Сборки и разборки</b>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>операции контура «Производство» · клик по строке — состав</span>
        </div>
        {!asmHist.length && <div style={{ padding: 14, color: 'var(--text-muted)', fontSize: 13 }}>Операций пока не было.</div>}
        {asmHist.map(op => {
          const open = asmOpen.has(op.id);
          const comps = op.components || [];
          return (
            <div key={op.id} style={{ borderBottom: '1px solid #f2f2f7' }}>
              <div
                onClick={() => setAsmOpen(prev => { const n = new Set(prev); if (n.has(op.id)) n.delete(op.id); else n.add(op.id); return n; })}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer', fontSize: 13, flexWrap: 'wrap' }}>
                <span style={{ padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600, background: op.kind === 'assemble' ? '#eef4ff' : '#fff4e5', color: op.kind === 'assemble' ? '#007AFF' : '#ff9500' }}>
                  {op.kind === 'assemble' ? 'Сборка' : 'Разборка'}
                </span>
                <span style={{ fontWeight: 600 }}>{op.productName}</span>
                <span style={{ color: 'var(--text-muted)' }}>× {op.quantity} {op.unit}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>· {op.warehouseName}{op.warehouseToName && op.warehouseToName !== op.warehouseName ? ` → ${op.warehouseToName}` : ''}</span>
                {op.kind === 'disassemble' && op.pricingMode === 'area' && <span style={{ fontSize: 12, color: '#007AFF' }}>по площади</span>}
                {op.kind === 'disassemble' && op.pricingMode === 'area' && (op.expenses?.length ?? 0) > 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>расходы {fmtMoney((op.expenses || []).reduce((s: number, e: any) => s + (e.amount || 0), 0))} ₽</span>}
                {op.kind === 'assemble' && op.cost > 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>· себестоимость {fmtMoney(op.cost)} ₽/шт</span>}
                <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: 12 }}>{new Date(op.createdAt).toLocaleString('ru-RU')}</span>
                {/* Действия: повторить / изменить */}
                <span style={{ display: 'flex', gap: 4 }} onClick={e => e.stopPropagation()}>
                  <button title="Повторить операцию" onClick={() => onRepeatOperation && onRepeatOperation(op)}
                    style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', fontSize: 12, cursor: 'pointer' }}>↻</button>
                  <button title="Изменить (откатит старую операцию и проведёт новую с правками)"
                    onClick={() => onEditOperation && onEditOperation(op)}
                    style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', fontSize: 12, cursor: 'pointer' }}>✎</button>
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
              </div>
              {open && (
                <div style={{ padding: '2px 14px 12px 14px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={thStyle}>{op.kind === 'assemble' ? 'Компоненты (списаны со склада)' : 'Полученные позиции (оприходованы)'}</th>
                        <th style={{ ...thStyle, textAlign: 'right' }}>Кол-во</th>
                        <th style={{ ...thStyle, textAlign: 'right' }}>Цена прихода</th>
                        <th style={{ ...thStyle, textAlign: 'right' }}>Сумма</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comps.map((c: any, i: number) => (
                        <tr key={i}>
                          <td style={tdStyle}>{c.name}</td>
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{c.qty} {c.unit}</td>
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{c.price ? `${fmtMoney(c.price)} ₽` : '—'}</td>
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{c.price ? `${fmtMoney(c.qty * c.price)} ₽` : '—'}</td>
                        </tr>
                      ))}
                      {op.kind === 'assemble' && (
                        <tr style={{ background: 'var(--bg-hover)', fontWeight: 600 }}>
                          <td style={tdStyle}>Итого себестоимость {op.productName} × {op.quantity}</td>
                          <td style={tdStyle} />
                          <td style={tdStyle} />
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{fmtMoney(op.cost * op.quantity)} ₽</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Хелпер номеров страниц (с многоточиями) ---------- */
function dupPageButtons(total: number, current: number): (number | '…')[] {
  if (total <= 9) return Array.from({ length: total }, (_, i) => i + 1);
  const set = new Set<number>([1, total, current - 1, current, current + 1]);
  if (current <= 4) [2, 3, 4, 5].forEach(n => set.add(n));
  if (current >= total - 3) [total - 4, total - 3, total - 2, total - 1].forEach(n => set.add(n));
  const arr = [...set].filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  for (let i = 0; i < arr.length; i++) {
    if (i > 0 && arr[i] - arr[i - 1] > 1) out.push('…');
    out.push(arr[i]);
  }
  return out;
}

/* ---------- Модалка «Поиск дублей» номенклатуры ---------- */
function DuplicatesModal({ products, onClose, onDone }: { products: any[]; onClose: () => void; onDone: () => Promise<void> }) {
  const [byName, setByName] = useState(true);
  const [bySku, setBySku] = useState(false);
  const [byBarcode, setByBarcode] = useState(false);
  const [mode, setMode] = useState<'view' | 'deactivate' | 'delete' | 'merge'>('merge');
  // Выбранная «основная» карточка по ключу группы (id)
  const [keepByGroup, setKeepByGroup] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ done: number; failed: number; messages: string[]; merged?: number; deactivated?: number } | null>(null);
  // Неотмеченные группы (по умолчанию выбраны все)
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  // Виды цен — чтобы показать цены по каждому виду в карточках группы
  const [dupPriceTypes, setDupPriceTypes] = useState<{ id: string; label: string; color?: string; sortOrder?: number; isActive?: boolean }[]>([]);
  useEffect(() => { api.products.priceTypes.list('sale').then(setDupPriceTypes).catch(() => {}); }, []);
  const fmtPriceVal = (v: any) => Number(v ?? 0).toLocaleString('ru-RU');

  useEffect(() => { setUnchecked(new Set()); setResult(null); }, [byName, bySku, byBarcode]);
  // Группы дублей: одинаковые значения ВСЕХ выбранных полей (пустые значения в группу не попадают)
  const groups = useMemo(() => {
    if (!byName && !bySku && !byBarcode) return [];
    const map = new Map<string, any[]>();
    for (const p of products) {
      const parts: string[] = [];
      let ok = true;
      if (byName) { const v = String(p.name || '').trim().toLowerCase(); if (!v) ok = false; parts.push('n:' + v); }
      if (bySku) { const v = String(p.sku || '').trim(); if (!v) ok = false; parts.push('s:' + v); }
      if (byBarcode) { const v = String(p.barcode || '').trim(); if (!v) ok = false; parts.push('b:' + v); }
      if (!ok) continue;
      const key = parts.join('|');
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(p);
    }
    return [...map.entries()]
      .filter(([, arr]) => arr.length > 1)
      .map(([key, arr]) => {
        // По умолчанию оставляем карточку с наибольшим остатком (при равенстве — активную)
        const stockOf = (p: any) => (p.stocks || []).reduce((s: number, x: any) => s + Number(x.quantity || 0), 0);
        const sorted = [...arr].sort((a, b) => (stockOf(b) - stockOf(a)) || (Number(b.isActive !== false) - Number(a.isActive !== false)));
        return { key, items: arr, defaultKeep: sorted[0].id };
      });
  }, [products, byName, bySku, byBarcode]);

  const targetGroups = groups.filter(g => !unchecked.has(g.key));
  const totalDupItems = targetGroups.reduce((sum, g) => {
    const keep = keepByGroup[g.key] || g.defaultKeep;
    return sum + g.items.filter(i => i.id !== keep).length;
  }, 0);
  const toggleGroup = (key: string, on: boolean) => setUnchecked(prev => { const n = new Set(prev); if (on) n.delete(key); else n.add(key); return n; });

  const apply = async () => {
    if (mode === 'view') return;
    setBusy(true); setResult(null);
    if (mode === 'merge') {
      try {
        const groupsPayload = targetGroups.map(g => ({ keepId: keepByGroup[g.key] || g.defaultKeep, mergeIds: g.items.map(i => i.id).filter(id => id !== (keepByGroup[g.key] || g.defaultKeep)) }));
        const r = await api.products.merge(groupsPayload);
        setResult({ done: r.merged + r.deactivated, failed: 0, messages: r.errors, merged: r.merged, deactivated: r.deactivated });
      } catch (e: any) {
        setResult({ done: 0, failed: 1, messages: [e.message || 'Ошибка объединения'] });
      }
      setBusy(false);
      await onDone();
      return;
    }
    let done = 0; const messages: string[] = [];
    let failed = 0;
    for (const g of targetGroups) {
      const keep = keepByGroup[g.key] || g.defaultKeep;
      const victims = g.items.filter(i => i.id !== keep);
      for (const v of victims) {
        try {
          if (mode === 'delete') await api.products.delete(v.id);
          else await api.products.update(v.id, { isActive: false });
          done++;
        } catch (e: any) {
          failed++;
          if (messages.length < 10) messages.push(`${v.name}: ${e.message || 'ошибка'}`);
        }
      }
    }
    setBusy(false);
    setResult({ done, failed, messages });
    await onDone();
  };

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 820, maxHeight: '86vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Поиск дублей номенклатуры</h3>
          <button onClick={onClose} style={btnGhost}>✕</button>
        </div>

        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>Искать дубли по полю</div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14 }}><input type="checkbox" checked={byName} onChange={e => setByName(e.target.checked)} /> Название</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14 }}><input type="checkbox" checked={bySku} onChange={e => setBySku(e.target.checked)} /> Артикул (SKU)</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14 }}><input type="checkbox" checked={byBarcode} onChange={e => setByBarcode(e.target.checked)} /> Штрихкод</label>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
          Если отмечено несколько полей — в одну группу попадают позиции, совпадающие по всем выбранным полям сразу. Пустые значения не сравниваются.
        </div>

        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>Что делать с дублями</div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14 }}><input type="radio" name="dupmode" checked={mode === 'merge'} onChange={() => setMode('merge')} /> Объединить с основной</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14 }}><input type="radio" name="dupmode" checked={mode === 'deactivate'} onChange={() => setMode('deactivate')} /> Деактивировать дубли (скрыть из активных)</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14 }}><input type="radio" name="dupmode" checked={mode === 'delete'} onChange={() => setMode('delete')} /> Удалить дубли</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 14 }}><input type="radio" name="dupmode" checked={mode === 'view'} onChange={() => setMode('view')} /> Только показать</label>
        </div>
        {mode === 'merge' && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
            Остатки дублей складываются с остатками основной карточки (по тем же складам); переносятся цены по всем видам цен (в пустые и нулевые ячейки основной), фото, описание, теги и флаг выгрузки на сайт. Дубли удаляются — если на них есть документы/движения, они автоматически деактивируются, сохраняя историю.
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', borderTop: '1px solid var(--border-color)', paddingTop: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', fontSize: 13, marginBottom: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
              <input type="checkbox" checked={groups.length > 0 && targetGroups.length === groups.length} onChange={e => setUnchecked(e.target.checked ? new Set() : new Set(groups.map(g => g.key)))} />
              Выбрать все
            </label>
            <span>Отмечено: <b>{targetGroups.length}</b> из {groups.length} групп, позиций к обработке: <b>{totalDupItems}</b></span>
          </div>
          {groups.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>Дублей по выбранным полям не найдено</div>}
          {groups.slice(0, 300).map(g => {
            const keep = keepByGroup[g.key] || g.defaultKeep;
            const isSel = !unchecked.has(g.key);
            return (
              <div key={g.key} style={{ border: isSel ? '1px solid var(--accent, #007AFF)' : '1px solid var(--border-color)', borderRadius: 10, padding: 12, marginBottom: 10, opacity: isSel ? 1 : 0.55 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                  <input type="checkbox" checked={isSel} onChange={e => toggleGroup(g.key, e.target.checked)} style={{ width: 16, height: 16, cursor: 'pointer' }} />
                  <span>{g.items[0].name} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({g.items.length} шт.)</span></span>
                </div>
                {g.items.map((it: any) => {
                  const stock = (it.stocks || []).reduce((s: number, x: any) => s + Number(x.quantity || 0), 0);
                  const isKeep = it.id === keep;
                  return (
                    <label key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', borderRadius: 8, background: isKeep ? 'rgba(0,122,255,0.08)' : 'transparent', cursor: 'pointer', fontSize: 13, flexWrap: 'wrap' }}>
                      <input type="radio" name={`keep-${g.key}`} checked={isKeep} onChange={() => setKeepByGroup(prev => ({ ...prev, [g.key]: it.id }))} />
                      <span style={{ fontWeight: isKeep ? 600 : 400, flex: '1 1 240px' }}>{it.name}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>SKU: {it.sku || '—'}</span>
                      {it.source === 'wordpress' && <span style={{ padding: '1px 6px', borderRadius: 6, background: '#21759B', color: '#fff', fontSize: 11 }}>WP ↓</span>}
                      {it.syncToWordpress && <span style={{ padding: '1px 6px', borderRadius: 6, background: '#21759B', color: '#fff', fontSize: 11 }}>WP</span>}
                      {it.syncToOzon && <span style={{ padding: '1px 6px', borderRadius: 6, background: '#005BFF', color: '#fff', fontSize: 11 }}>OZON</span>}
                      <span style={{ fontSize: 12 }}>остаток: <b>{stock}</b></span>
                      {it.isActive === false && <span style={{ fontSize: 11, color: '#dc2626' }}>неактивна</span>}
                      <span style={{ fontSize: 11, fontWeight: 600, color: isKeep ? 'var(--accent, #007AFF)' : 'var(--text-muted)' }}>{isKeep ? 'Оставить' : (mode === 'merge' ? 'В основную' : mode === 'delete' ? 'Удалить' : mode === 'deactivate' ? 'Деактивировать' : '')}</span>
                      <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingLeft: 24, fontSize: 11 }}>
                        <span style={{ padding: '1px 6px', borderRadius: 6, background: KIND_COLORS[it.kind] || '#f0f0f0', color: 'var(--text-primary)' }}>{KIND_LABELS[it.kind] || it.kind}</span>
                        {(dupPriceTypes.length ? dupPriceTypes.filter(t => t.isActive !== false) : []).map(pt => {
                          const pr = (it.prices || []).find((x: any) => x.priceTypeId === pt.id);
                          const val = pr ? Number(pr.price) : null;
                          return (
                            <span key={pt.id} style={{ padding: '2px 7px', borderRadius: 6, background: val != null && val > 0 ? '#dcfce7' : '#f3f4f6', color: val != null && val > 0 ? '#166534' : 'var(--text-muted)', fontWeight: val != null && val > 0 ? 600 : 400 }}>
                              {pt.label}: {val != null ? `${fmtPriceVal(val)} ₽` : '—'}
                            </span>
                          );
                        })}
                      </div>
                    </label>
                  );
                })}
              </div>
            );
          })}
          {groups.length > 300 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Показаны первые 300 групп (в обработку попадут все {groups.length}).</div>}
        </div>

        {result && (
          <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: result.failed ? '#fee2e2' : '#dcfce7', color: result.failed ? '#dc2626' : '#16a34a', fontSize: 13 }}>
            {result.merged !== undefined ? `Объединено и удалено дублей: ${result.merged}${result.deactivated ? `, деактивировано (есть документы): ${result.deactivated}` : ''}` : `Обработано: ${result.done}`}{result.failed ? `, не удалось: ${result.failed} (есть связанные документы/движения — выберите «Деактивировать»)` : ''}
            {result.messages.length > 0 && <div style={{ fontSize: 12, marginTop: 4 }}>{result.messages.join('; ')}</div>}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 14, justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={btnGhost}>Закрыть</button>
          {mode !== 'view' && (
            <button onClick={apply} disabled={busy || !targetGroups.length} style={{ ...btnPrimary, opacity: busy || !targetGroups.length ? 0.5 : 1, background: mode === 'delete' ? '#dc2626' : btnPrimary.background }}>
              {busy ? 'Выполняется…' : mode === 'merge' ? `Объединить выбранные (${totalDupItems})` : mode === 'delete' ? `Удалить выбранные (${totalDupItems})` : `Деактивировать выбранные (${totalDupItems})`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
