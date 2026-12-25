import VitrinePromoSlider from './VitrinePromoSlider';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { Product, ProductCategory, PromoBlock } from '../types';
import { useBrandProductDefaultImage, useBrandProductCardStyle } from '../lib/branding';
import { safeHtml } from '../lib/safeHtml';

const fmtMoney = (v: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(v);
const fmtQty = (v: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(v);

interface VitrineCard {
  product: Product;
  price: any;
  inStock: number;
  image: any;
}

export function Vitrine({ search = '', embedded = false, taskContactId }: { search?: string; embedded?: boolean; taskContactId?: string }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  // Выбранные теги — фильтр показа витрины (мультивыбор: товар подходит по любому из тегов)
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [activeVariantValue, setActiveVariantValue] = useState<string | null>(null);
  // Сортировка каталога: по названию / по цене, по возрастанию / убыванию
  const [sort, setSort] = useState<'name-asc' | 'name-desc' | 'price-asc' | 'price-desc'>('name-asc');
  // Вид каталога: карточки (как раньше) / список — выбор сохраняется в localStorage
  const [viewMode, setViewMode] = useState<'cards' | 'list'>(() => {
    try { return localStorage.getItem('wecrm_vitrine_view') === 'list' ? 'list' : 'cards'; } catch { return 'cards'; }
  });
  const [inStockOnly, setInStockOnly] = useState(true);
  // Скидки и акции на витрине: активные кампании, фильтр «Со скидкой», расчёт корзины и кошелёк баллов
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [onlyDiscount, setOnlyDiscount] = useState(false);
  // Мобильный слайдер акций: определение ширины экрана, индекс активного слайда и плавная прокрутка
  const [isMobilePromo, setIsMobilePromo] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
  const [sliderStyle, setSliderStyle] = useState<string>('gloss');
  const [promoIdx, setPromoIdx] = useState(0);
  const promoTrackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onResize = () => setIsMobilePromo(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const goPromo = (idx: number) => {
    const track = promoTrackRef.current;
    if (!track || !campaigns.length) return;
    const n = campaigns.length;
    const i = ((idx % n) + n) % n;
    const child = track.children[i] as HTMLElement | undefined;
    if (!child) return;
    const left = track.scrollLeft + (child.getBoundingClientRect().left - track.getBoundingClientRect().left) - (track.clientWidth - child.clientWidth) / 2;
    track.scrollTo({ left, behavior: 'smooth' });
    setPromoIdx(i);
  };
  const onPromoTrackScroll = () => {
    const track = promoTrackRef.current;
    if (!track) return;
    const center = track.getBoundingClientRect().left + track.clientWidth / 2;
    let best = 0, bestDist = Number.POSITIVE_INFINITY;
    Array.from(track.children).forEach((ch, idx) => {
      const r = (ch as HTMLElement).getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - center);
      if (d < bestDist) { bestDist = d; best = idx; }
    });
    setPromoIdx(best);
  };
  const promoAction = (c: any) => {
    if (c.kind === 'promocode' && c.promoCode) {
      setPromoInput(c.promoCode); setPromoApplied(c.promoCode); setCartAccOpen('promo'); setCartOpen(true);
    } else if (c.categoryId) {
      setActiveCategoryId(c.categoryId);
    } else {
      setOnlyDiscount(true);
    }
  };
  const [promoInput, setPromoInput] = useState('');
  const [promoApplied, setPromoApplied] = useState('');
  const [cartCalc, setCartCalc] = useState<any>(null);
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [useAllPoints, setUseAllPoints] = useState(false);
  // Изображение товара по умолчанию из настроек дизайна (у товаров без фото)
  const defaultProductImage = useBrandProductDefaultImage();
  // Стиль карточек из настроек дизайна: gloss (глянец) | flat (классика) | neomorph
  const cardStyle = useBrandProductCardStyle();
  // Панель категорий по умолчанию свёрнута — на странице «Каталог» и во
  // встроенной витрине (панель задачи): пользователь открывает её сам
  const [catalogOpen, setCatalogOpen] = useState(false);
  // Десктопная страница «Каталог»: панель категорий сворачивается лепестком
  // у её правой границы (слайд влево); состояние запоминается, как вид карточек
  const [catPanelOpen, setCatPanelOpen] = useState(() => {
    try { return localStorage.getItem('wecrm_vitrine_catpanel') !== '0'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('wecrm_vitrine_catpanel', catPanelOpen ? '1' : '0'); } catch {}
  }, [catPanelOpen]);
  // Лепесток зафиксирован по центру экрана (position: fixed) — следим за левым
  // краем витрины, чтобы при сворачивании бокового меню лепесток не уехал под него;
  // resize не срабатывает при анимации ширины меню, поэтому MutationObserver
  const layoutRef = useRef<HTMLDivElement>(null);
  const [layoutLeft, setLayoutLeft] = useState(0);
  useEffect(() => {
    const measure = () => setLayoutLeft(layoutRef.current?.getBoundingClientRect().left ?? 0);
    measure();
    window.addEventListener('resize', measure);
    const t1 = setTimeout(measure, 230);
    const t2 = setTimeout(measure, 450);
    const mo = new MutationObserver(measure);
    mo.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    return () => { window.removeEventListener('resize', measure); clearTimeout(t1); clearTimeout(t2); mo.disconnect(); };
  }, []);

  // Встроенная витрина (панель задачи): локальный поиск — та же фильтрация,
  // что и у пропа search на странице «Каталог»
  const [embeddedQuery, setEmbeddedQuery] = useState("");
  const effectiveSearch = embedded ? embeddedQuery : search;
  // Счётчик резерва: тот же localStorage + событие wecrm:reserve, что и в шапке страницы
  const [reserveCount, setReserveCount] = useState(0);
  useEffect(() => {
    const read = () => {
      try {
        setReserveCount(
          (JSON.parse(localStorage.getItem("wecrm_vitrine_reserve") || "[]") as any[])
            .reduce((s, i) => s + i.quantity, 0),
        );
      } catch {
        setReserveCount(0);
      }
    };
    read();
    window.addEventListener("wecrm:reserve", read);
    return () => window.removeEventListener("wecrm:reserve", read);
  }, []);
  // Открытие резерв-листа — та же логика, что по событию wecrm:open-reserve
  const openReserveListInternal = () => {
    if (!user) { window.location.href = '/'; return; }
    setSaveError("");
    setSaveOk("");
    setPaymentMethod("postpone");
    // Заказчик по умолчанию — контакт задачи (сотрудник может сменить поиском)
    setReserveContactId(taskContactId || '');
    setReserveContactQuery(taskContactId ? (contacts.find((c: any) => c.id === taskContactId)?.name || '') : '');
    setReserveOpen(true);
  };
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [contacts, setContacts] = useState<any[]>([]);
  // Заказчик резерва: сотрудник может выбрать контрагента через поиск контакта
  // (по умолчанию — контакт задачи, если витрина открыта внутри задачи)
  const [reserveContactId, setReserveContactId] = useState('');
  const [reserveContactQuery, setReserveContactQuery] = useState('');
  const [showReserveContactDd, setShowReserveContactDd] = useState(false);
  const reserveContactDdRef = useRef<HTMLDivElement>(null);
  // Подробная информация о товаре (открывается по нажатию на карточку)
  const [details, setDetails] = useState<Product | null>(null);
  // Информация о складе (карточка товара): карта, адрес, график, телефон
  const [warehouseInfo, setWarehouseInfo] = useState<any | null>(null);
  const [detailsImage, setDetailsImage] = useState(0);
  const [detailsVariant, setDetailsVariant] = useState<any>(null);
  // Корзина (localStorage) — оформление продажи/реализации
  const [cart, setCart] = useState<any[]>(() => {
    try { return JSON.parse(localStorage.getItem('wecrm_vitrine_cart') || '[]'); } catch { return []; }
  });
  const [cartOpen, setCartOpen] = useState(false);
  type CartAccKey = 'items' | 'promo' | 'buyer' | 'pay';
  const [cartAccOpen, setCartAccOpen] = useState<CartAccKey | null>('items');
  const toggleCartAcc = (k: CartAccKey) => setCartAccOpen(prev => (prev === k ? null : k));
  const [warehouseInfoOpen, setWarehouseInfoOpen] = useState(false);
  const cartFieldLabel: any = { display: 'block', fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 };
  const cartInputSt: any = { width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 15, boxSizing: 'border-box', outline: 'none' };
  const cartAccHead = (k: CartAccKey, title: string, right: ReactNode) => (
    <button type="button" onClick={() => toggleCartAcc(k)} aria-expanded={cartAccOpen === k} style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '14px 14px', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}>
      <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>{title}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 165 }}>{right}</span>
        <span style={{ fontSize: 16, color: 'var(--text-muted)', transform: cartAccOpen === k ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease', display: 'inline-block' }}>▾</span>
      </span>
    </button>
  );
  // Тело раскрытого блока: свой скролл при переполнении, без сжатия внутренних элементов
  const cartAccBody = (children: ReactNode) => (
    <div style={{ borderTop: '1px solid var(--border-color)', maxHeight: 'calc(100dvh - 430px)', overflowY: 'auto', overscrollBehavior: 'contain' }}>
      <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>
    </div>
  );
  // Способ получения заказа: самовывоз со склада / доставка
  const [receiveMode, setReceiveMode] = useState<'pickup' | 'delivery'>('pickup');
  const [pickupWarehouseId, setPickupWarehouseId] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  // Активные склады с контактами (публичный список) для выбора самовывоза
  const [pickupWarehouses, setPickupWarehouses] = useState<any[]>([]);
  useEffect(() => {
    fetch('/api/products/vitrine/warehouses').then((r) => (r.ok ? r.json() : [])).then((list: any[]) => {
      setPickupWarehouses(Array.isArray(list) ? list : []);
      setPickupWarehouseId((prev) => prev || list?.[0]?.id || '');
    }).catch(() => { /* без списка складов самовывоз недоступен */ });
  }, []);

  // Для самовывоза показываем только склады, где есть наличие ВСЕХ позиций корзины в нужном количестве
  const cartWarehouses = useMemo(() => {
    if (!cart.length) return pickupWarehouses;
    const avail = pickupWarehouses.filter(w => cart.every(ci => {
      const prod = products.find((x: any) => x.id === ci.productId);
      const st = (prod?.stocks || []).find((x: any) => x.warehouseId === w.id);
      return !!st && Math.max(Number(st.quantity || 0) - Number(st.reserved || 0), 0) >= (Number(ci.quantity) || 1);
    }));
    return avail.length ? avail : pickupWarehouses;
  }, [cart, pickupWarehouses, products]);

  // Выбранный склад должен быть из списка с наличием — иначе берём первый подходящий
  const effPickupId = cartWarehouses.some(w => w.id === pickupWarehouseId)
    ? pickupWarehouseId
    : (cartWarehouses[0]?.id || pickupWarehouseId);
  // Если в корзине есть услуга — выбор склада самовывоза неактивен
  const hasServiceInCart = cart.some(ci => {
    const pr = products.find((x: any) => x.id === ci.productId);
    return (pr as any)?.kind === 'service' || (ci as any).kind === 'service' || Number(ci.maxQty) >= Number.MAX_SAFE_INTEGER;
  });
  // Избранное (localStorage) — отметка «Избранное» на карточках товаров витрины
  // Избранное витрины (сервер, личное у каждого пользователя): группы с товарами
  const [favGroups, setFavGroups] = useState<any[]>([]);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  // Развёрнутые группы избранного в панели (по id группы) — по умолчанию группы свёрнуты
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const toggleGroupExpanded = (id: string) => setExpandedGroups(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // Товар, для которого выбираем группу избранного (модальное окно)
  const [favoritePick, setFavoritePick] = useState<Product | null>(null);
  const [favoritePickGroupId, setFavoritePickGroupId] = useState('');
  const [favoriteNewGroupName, setFavoriteNewGroupName] = useState('');
  const [favoriteSaving, setFavoriteSaving] = useState(false);
  const [favoriteError, setFavoriteError] = useState('');
  // Передача группы: модальное окно со ссылкой-приглашением (получатель открывает
  // ссылку будучи авторизованным и принимает копию группы в своё избранное)
  const [shareTarget, setShareTarget] = useState<any | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [shareLoading, setShareLoading] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareOk, setShareOk] = useState('');

  // Открытие окна передачи: получаем (или создаём) ссылку-приглашение на группу
  const openShare = (g: any) => {
    setShareTarget(g);
    setShareUrl('');
    setShareCopied(false);
    setShareOk('');
    setShareLoading(true);
    api.favorites.shareLink(g.id)
      .then(r => setShareUrl(`${window.location.origin}${r.url}`))
      .catch((e: any) => setShareOk(e.message || 'Ошибка создания ссылки'))
      .finally(() => setShareLoading(false));
  };

  // Перевыпуск ссылки: старая перестаёт работать
  const renewShareUrl = () => {
    if (!shareTarget) return;
    setShareLoading(true);
    setShareCopied(false);
    setShareOk('');
    api.favorites.shareLink(shareTarget.id, true)
      .then(r => setShareUrl(`${window.location.origin}${r.url}`))
      .catch((e: any) => setShareOk(e.message || 'Ошибка обновления ссылки'))
      .finally(() => setShareLoading(false));
  };

  // Копирование ссылки в буфер обмена
  const copyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 1500);
    } catch {
      const el = document.createElement('textarea');
      el.value = shareUrl;
      document.body.appendChild(el);
      el.select();
      try { document.execCommand('copy'); setShareCopied(true); setTimeout(() => setShareCopied(false), 1500); } catch { /* ignore */ }
      document.body.removeChild(el);
    }
  };
  const [saleComment, setSaleComment] = useState('');
  // Способ оплаты: 'cash' — наличными, 'card' — банковской картой, 'invoice' — счёт на организацию (безнал)
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'invoice' | 'tochka' | 'postpone'>('tochka');
  // Подписка на услугу: панель оформления подписочной заявки
  const [subscribeProduct, setSubscribeProduct] = useState<Product | null>(null);
  const [subscribePeriod, setSubscribePeriod] = useState<'month' | 'year'>('month');
  const [subscribeComment, setSubscribeComment] = useState('');
  const [savingSubscribe, setSavingSubscribe] = useState(false);
  const [subscribeError, setSubscribeError] = useState('');
  const [subscribeOk, setSubscribeOk] = useState('');
  const [savingSale, setSavingSale] = useState(false);
  const [saleError, setSaleError] = useState('');
  const [saleOk, setSaleOk] = useState('');
  // Онлайн-оплата через «Эквайринг от Точки»: активность плагина, экран оплаты заказа
  const [tochkaActive, setTochkaActive] = useState(false);
  const [paySale, setPaySale] = useState<any | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');
  const [payOrderId, setPayOrderId] = useState('');

  useEffect(() => {
    try { localStorage.setItem('wecrm_vitrine_cart', JSON.stringify(cart)); } catch { /* ignore */ }
    try { window.dispatchEvent(new CustomEvent('wecrm:cart')); } catch { /* ignore */ }
  }, [cart]);

  // id товаров во всех моих группах избранного (для подсветки звёздочек)
  const favoriteIds = useMemo(
    () => new Set(favGroups.flatMap((g: any) => g.items.map((i: any) => i.productId))),
    [favGroups],
  );

  // Загрузка избранного — только для авторизованных (на публичной витрине /vitrine запрос вернул бы 401)
  useEffect(() => {
    if (user) refreshFavorites();
  }, []);

  // Оповещаем шапку «Товаров» (счётчик кнопки «Избранное» берёт данные с сервера)
  useEffect(() => {
    try { window.dispatchEvent(new CustomEvent('wecrm:favorites')); } catch { /* ignore */ }
  }, [favGroups]);

  function refreshFavorites() {
    api.favorites.list().then(setFavGroups).catch(() => {});
  }

  // Клик по звёздочке: товар уже в избранном — убираем из своей группы,
  // иначе открываем окно выбора группы (куда добавить товар)
  const toggleFavorite = (p: Product) => {
    // Аноним на публичной витрине — предлагаем войти (избранное доступно только пользователям CRM)
    if (!user) { window.location.href = '/'; return; }
    if (favoriteIds.has(p.id)) {
      const grp = favGroups.find((g: any) => g.items.some((i: any) => i.productId === p.id));
      if (grp) api.favorites.removeItem(grp.id, p.id).then(setFavGroups).catch(() => {});
    } else {
      setFavoriteError('');
      setFavoriteNewGroupName('');
      setFavoritePickGroupId(favGroups[0]?.id || '');
      setFavoritePick(p);
    }
  };

  // Добавление товара в выбранную группу (или в новую группу)
  const confirmAddToFavorites = async () => {
    if (!favoritePick) return;
    setFavoriteSaving(true);
    setFavoriteError('');
    try {
      let groupId = favoritePickGroupId;
      if (!groupId) {
        const name = favoriteNewGroupName.trim();
        if (!name) { setFavoriteError('Укажите название новой группы'); setFavoriteSaving(false); return; }
        const groups = await api.favorites.createGroup(name);
        setFavGroups(groups);
        groupId = groups.find((g: any) => g.name === name)?.id || groups[groups.length - 1]?.id;
      }
      if (!groupId) throw new Error('Не удалось определить группу');
      setFavGroups(await api.favorites.addItem(groupId, favoritePick.id));
      setFavoritePick(null);
    } catch (e: any) {
      setFavoriteError(e.message || 'Ошибка сохранения');
    }
    setFavoriteSaving(false);
  };

  // Открытие списка избранного по событию из шапки страницы «Товары»
  useEffect(() => {
    const h = () => setFavoritesOpen(true);
    window.addEventListener('wecrm:open-favorites', h);
    return () => window.removeEventListener('wecrm:open-favorites', h);
  }, []);

  // Запоминаем выбранный вид каталога (карточки/список) между визитами
  useEffect(() => {
    try { localStorage.setItem('wecrm_vitrine_view', viewMode); } catch { /* ignore */ }
  }, [viewMode]);

  // Открытие корзины по событию из шапки страницы «Товары»
  useEffect(() => {
    const h = () => { setSaleOk(''); setCartOpen(true); };
    window.addEventListener('wecrm:open-cart', h);
    return () => window.removeEventListener('wecrm:open-cart', h);
  }, []);

  // Открытие карточки товара: deep-link ?p=<артикул> и событие «wecrm:open-product» из CRM
  useEffect(() => {
    const openByArticle = (article: string) => {
      const a = article.trim().toLowerCase();
      if (!a) return;
      const p = products.find((x: any) => String(x.article || '').toLowerCase() === a || String(x.sku || '').toLowerCase() === a);
      if (p) { setDetails(p); window.history.replaceState(null, '', '/shop'); }
    };
    try {
      const m = new URLSearchParams(window.location.search).get('p');
      if (m) openByArticle(m);
    } catch { /* ignore */ }
    const h = () => {
      try {
        const a = localStorage.getItem('wecrm_open_product');
        if (a) { localStorage.removeItem('wecrm_open_product'); openByArticle(a); }
      } catch { /* ignore */ }
    };
    window.addEventListener('wecrm:open-product', h);
    return () => window.removeEventListener('wecrm:open-product', h);
  }, [products]);
  const [contactId, setContactId] = useState('');
  // Интерактивный выбор контрагента: поиск по имени/телефону/email, список открыт при фокусе
  const [contactQuery, setContactQuery] = useState('');
  const [contactOpen, setContactOpen] = useState(false);
  const contactWrapRef = useRef<HTMLDivElement | null>(null);

  // Закрытие выпадающего списка контрагентов по клику вне него
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (contactWrapRef.current && !contactWrapRef.current.contains(e.target as Node)) setContactOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveOk, setSaveOk] = useState('');
  // Резерв-лист (аналог корзины): позиции для резервирования, хранится в localStorage
  const [reserveList, setReserveList] = useState<any[]>(() => {
    try { return JSON.parse(localStorage.getItem('wecrm_vitrine_reserve') || '[]'); } catch { return []; }
  });
  const [reserveOpen, setReserveOpen] = useState(false);
  const [reserveComment, setReserveComment] = useState('');

  useEffect(() => {
    try { localStorage.setItem('wecrm_vitrine_reserve', JSON.stringify(reserveList)); } catch { /* ignore */ }
    try { window.dispatchEvent(new CustomEvent('wecrm:reserve')); } catch { /* ignore */ }
  }, [reserveList]);

  // Открытие резерв-листа по событию из шапки страницы «Товары»
  useEffect(() => {
    const h = () => { setSaveError(''); setSaveOk(''); setPaymentMethod('postpone'); setReserveContactId(taskContactId || ''); setReserveContactQuery(taskContactId ? (contacts.find((c: any) => c.id === taskContactId)?.name || '') : ''); setReserveOpen(true); };
    window.addEventListener('wecrm:open-reserve', h);
    return () => window.removeEventListener('wecrm:open-reserve', h);
  }, []);

  const { user } = useAuth();
  const prevAuthForPayRef = useRef<boolean | null>(null);
  useEffect(() => {
    const isAuth = !!user;
    if (prevAuthForPayRef.current === null) {
      if (!isAuth) setPaymentMethod('postpone');
    } else if (prevAuthForPayRef.current !== isAuth) {
      setPaymentMethod(isAuth ? 'tochka' : 'postpone');
    } else if (isAuth && paymentMethod === 'postpone') {
      setPaymentMethod('tochka');
    }
    prevAuthForPayRef.current = isAuth;
  }, [user, paymentMethod]);
  // Роль «Пользователь»: резерв оформляется на себя — контакт не выбирается
  const isUserRole = (user as any)?.role === 'user';

  // Закрывать выпадающий список контактов резерва при клике вне него
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (reserveContactDdRef.current && !reserveContactDdRef.current.contains(event.target as Node)) {
        setShowReserveContactDd(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Контакты и эквайринг — только для авторизованных (публичная витрина /vitrine работает без них).
  // Скрытые типы контактов бэкенд исключает по умолчанию (includeHidden не передаём).
  useEffect(() => {
    if (!user) return;
    api.contacts.list('kind=contact').then((list: any) => setContacts(Array.isArray(list) ? list : [])).catch(() => {});
    api.tochkaAcquiring.get().then((s: any) => setTochkaActive(!!s.isActive)).catch(() => {});
  }, [user]);

  // Контакты могут догрузиться после открытия панели резерва —
  // тогда подставляем имя выбранного заказчика (контакта задачи) в строку поиска
  useEffect(() => {
    if (reserveOpen && reserveContactId && !reserveContactQuery && contacts.length) {
      setReserveContactQuery(contacts.find((c: any) => c.id === reserveContactId)?.name || '');
    }
  }, [contacts, reserveOpen]);

  const filteredReserveContacts = contacts.filter((c: any) => {
    if (!reserveContactQuery.trim()) return true;
    const q = reserveContactQuery.toLowerCase();
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q) ||
      (c.emails || []).some((e: string) => e.toLowerCase().includes(q)) ||
      (c.phones || []).some((p: string) => p.toLowerCase().includes(q))
    );
  });

  useEffect(() => {
    // Автоповтор при сетевых сбоях (например, окно перезапуска контейнеров
    // во время деплоя, когда прокси отдаёт HTML вместо JSON): до 3 попыток
    // с паузой 3 с; после итоговой неудачи — setError с кнопкой «Повторить».
    let cancelled = false;
    let attempt = 0;
    const load = () => {
      if (cancelled) return;
      attempt += 1;
      api.products.vitrine()
        .then((data: any) => { if (!cancelled) { setProducts(data); setError(''); } })
        .catch((e: any) => {
          if (cancelled) return;
          if (attempt < 3) setTimeout(load, 3000);
          else setError(e.message || 'Ошибка загрузки витрины');
        })
        .finally(() => { if (!cancelled) setLoading(false); });
    };
    load();
    api.products.vitrineCategories()
      .then((cats) => {
        setCategories(cats);
        setExpanded(new Set(cats.map((c) => c.id))); // дерево раскрыто по умолчанию
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const origin = window.location.origin;
  const categorySubtreeIds = (rootId: string): Set<string> => {
    const out = new Set<string>([rootId]);
    const stack = [rootId];
    while (stack.length) {
      const cur = stack.pop()!;
      categories.forEach((c: any) => { if (c.parentId === cur && !out.has(c.id)) { out.add(c.id); stack.push(c.id); } });
    }
    return out;
  };
  const discountInfoFor = (prod: any, basePrice: number): { percent: number; finalPrice: number } | null => {
    if (!basePrice || basePrice <= 0 || !campaigns.length) return null;
    let bestAmount = 0;
    for (const c of campaigns) {
      if (c.kind === 'products') {
        if (!(c.productIds || []).includes(prod.id)) continue;
      } else if (c.kind === 'category') {
        if (!c.categoryId || !categorySubtreeIds(c.categoryId).has(prod.categoryId)) continue;
      } else continue;
      const amt = c.valueType === 'percent' ? basePrice * Math.min(Number(c.value) || 0, 100) / 100 : Math.min(basePrice, Number(c.value) || 0);
      if (amt > bestAmount) bestAmount = amt;
    }
    if (bestAmount <= 0) return null;
    const finalPrice = Math.max(0, Math.round((basePrice - bestAmount) * 100) / 100);
    const percent = Math.max(1, Math.round(((basePrice - finalPrice) / basePrice) * 100));
    return { percent, finalPrice };
  };

  const cards = useMemo<VitrineCard[]>(() => products.map((p) => {
    // Нулевая цена = не выводить: сначала показываем самую минимальную цену
    const visiblePrices = (p.prices || []).filter((x: any) => Number(x.price) > 0)
      .sort((a: any, b: any) => Number(a.price) - Number(b.price));
    const flaggedPrices = visiblePrices.filter((x: any) => x.priceType?.forVitrine);
    let price = (flaggedPrices.length ? flaggedPrices : visiblePrices)[0] as any;
    const pVariants: any[] = (p as any).variants || [];
    // Вариативная группа: минимальная цена среди вариантов В НАЛИЧИИ (если все на нуле — среди всех) с пометкой «от»
    if ((p as any).variantMinPrice != null && pVariants.length > 1) {
      const pricedInStock = pVariants.filter(v => typeof v.price === 'number' && Number(v.stockTotal) > 0);
      const pool = pricedInStock.length ? pricedInStock : pVariants.filter(v => typeof v.price === 'number');
      const minP = pool.length ? Math.min(...pool.map(v => v.price)) : (p as any).variantMinPrice;
      price = { ...(price || {}), price: minP, priceFrom: true };
    }
    // Доступность группы — по сумме остатков всех вариантов (главная карточка может быть на нуле)
    const inStock = pVariants.length
      ? pVariants.reduce((s, v) => s + (Number(v.stockTotal) || 0), 0)
      : (p.stocks || []).reduce((s, x) => s + Math.max(x.quantity - (x.reserved || 0), 0), 0);
    // Товар без фото показываем с изображением по умолчанию из настроек дизайна
    const di = discountInfoFor(p as any, Number(price?.price || 0));
    const priced: any = di ? { ...(price || {}), price: di.finalPrice, oldPrice: price?.price, discountPercent: di.percent } : price;
    return { product: p, price: priced, inStock, image: ((p.images || [])[0] || (defaultProductImage ? { url: defaultProductImage } : undefined)) as any };
  }), [products, defaultProductImage, campaigns, categories]);

  const freeQty = (p: Product) =>
    (p.stocks || []).reduce((s, x) => s + Math.max(x.quantity - (x.reserved || 0), 0), 0);

  // Минимальная видимая цена товара (как у карточек витрины)
  const favPrice = (prod: any) => {
    const visible = (prod.prices || []).filter((x: any) => Number(x.price) > 0)
      .sort((a: any, b: any) => Number(a.price) - Number(b.price));
    const flagged = visible.filter((x: any) => x.priceType?.forVitrine);
    return (flagged.length ? flagged : visible)[0];
  };
  // Свободный остаток товара
  const favInStock = (prod: any) =>
    (prod.stocks || []).reduce((s: number, x: any) => s + Math.max(x.quantity - (x.reserved || 0), 0), 0);

  // ===== Каталог: дерево категорий и фильтрация витрины =====
  const childrenOf = (parentId: string | null) =>
    categories.filter((c) => (c.parentId ?? null) === parentId);

  const collectSubtree = (id: string): Set<string> => {
    const ids = new Set<string>([id]);
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const ch of categories) {
        if (ch.parentId === cur && !ids.has(ch.id)) { ids.add(ch.id); stack.push(ch.id); }
      }
    }
    return ids;
  };

  const countInCategory = (id: string) => {
    const ids = collectSubtree(id);
    // При включённом «В наличии» считаем только позиции с остатком (услуги — всегда)
    return cards.filter((c) =>
      c.product.categoryId && ids.has(c.product.categoryId) &&
      (!inStockOnly || c.inStock || c.product.kind === 'service')).length;
  };

  // Карточки после фильтров категории/наличия/поиска — без учёта тегов:
  // именно из них собирается список тегов для фильтра
  const baseCards = useMemo(() => {
    let list = cards;
    if (activeCategoryId) {
      const ids = collectSubtree(activeCategoryId);
      list = list.filter((c) => c.product.categoryId && ids.has(c.product.categoryId));
    }
    // Услуги не зависят от остатков — фильтр «В наличии» их не скрывает
    if (inStockOnly) list = list.filter((c) => c.inStock || c.product.kind === 'service');
    if (onlyDiscount) list = list.filter((c: any) => Number(c.price?.discountPercent || 0) > 0);
    const s = effectiveSearch.trim().toLowerCase();
    if (s) {
      list = list.filter((c) =>
        c.product.name.toLowerCase().includes(s) ||
        (c.product.sku || '').toLowerCase().includes(s) ||
        (c.product.category || '').toLowerCase().includes(s) ||
        (c.product.subcategory || '').toLowerCase().includes(s));
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, activeCategoryId, inStockOnly, categories, effectiveSearch, onlyDiscount]);

  // Теги, указанные в показанных карточках (алфавит) — источник фильтра на витрине
  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of baseCards) {
      for (const t of c.product.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
  }, [baseCards]);

  // Значения вариантов в показанных карточках — фильтр «только 50 мм» по всем группам
  const availableVariantValues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of baseCards) {
      for (const v of ((c.product as any).variants || [])) for (const val of (Array.isArray(v.values) && v.values.length ? v.values : [v.value])) counts.set(val, (counts.get(val) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru', { numeric: true }));
  }, [baseCards]);

  const toggleTag = (tag: string) => {
    setActiveTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);
  };

  const filteredCards = useMemo(() => {
    let list = baseCards;
    if (activeTags.length) {
      const sel = new Set(activeTags);
      // Мультивыбор: остаются карточки с любым из выбранных тегов
      list = list.filter((c) => (c.product.tags || []).some(t => sel.has(t)));
    }
    if (activeVariantValue) {
      // Фильтр по варианту: остаются группы, где есть карточка с таким значением
      list = list.filter((c) => (((c.product as any).variants) || []).some((v: any) => (Array.isArray(v.values) && v.values.length ? v.values : [v.value]).includes(activeVariantValue)));
    }
    if (sort === 'name-asc' || sort === 'name-desc') {
      list = [...list].sort((a, b) => {
        const cmp = a.product.name.localeCompare(b.product.name, 'ru');
        return sort === 'name-asc' ? cmp : -cmp;
      });
    } else {
      // Договорная цена (нет цены) всегда в конце, в обоих направлениях сортировки
      const priceOf = (c: VitrineCard) => {
        const v = Number(c.price?.price ?? 0);
        return v > 0 ? v : Number.POSITIVE_INFINITY;
      };
      list = [...list].sort((a, b) => {
        const pa = priceOf(a), pb = priceOf(b);
        if (pa !== pb) return sort === 'price-asc' ? pa - pb : pb - pa;
        return a.product.name.localeCompare(b.product.name, 'ru');
      });
    }
    return list;
  }, [baseCards, activeTags, sort]);

  // ===== Вид «Список»: группировка строк по категориям (в порядке дерева) =====
  const listGroups = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    // Порядок обхода дерева в глубину — группы в списке идут как в сайдбаре
    const order = new Map<string, number>();
    let seq = 0;
    const walk = (parentId: string | null) => {
      for (const c of categories) {
        if ((c.parentId ?? null) === parentId && !order.has(c.id)) {
          order.set(c.id, seq++);
          walk(c.id);
        }
      }
    };
    walk(null);
    const groups = new Map<string, { key: string; name: string; order: number; items: VitrineCard[] }>();
    for (const card of filteredCards) {
      const cid = card.product.categoryId;
      const name = (cid && byId.get(cid)?.name) || 'Без категории';
      const ord = cid && order.has(cid) ? (order.get(cid) as number) : Number.MAX_SAFE_INTEGER;
      const key = cid || 'none';
      if (!groups.has(key)) groups.set(key, { key, name, order: ord, items: [] });
      groups.get(key)!.items.push(card);
    }
    return [...groups.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ru'));
  }, [filteredCards, categories]);

  const toggleExpand = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id); else next.add(id);
    setExpanded(next);
  };

  const renderTree = (parentId: string | null, depth: number): any => (
    <ul className="vitrine-cat-list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {childrenOf(parentId).map((c) => {
        const kids = childrenOf(c.id);
        const open = expanded.has(c.id);
        const active = activeCategoryId === c.id;
        return (
          <li key={c.id}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 2, paddingLeft: depth * 14 }}>
              {kids.length > 0 ? (
                <button className="vitrine-cat-toggle" onClick={() => toggleExpand(c.id)}
                  style={{ width: 20, flexShrink: 0, border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 12, padding: '6px 0' }}>
                  {open ? '▾' : '▸'}
                </button>
              ) : <span style={{ width: 20, flexShrink: 0 }} />}
              <button className="vitrine-cat-btn" onClick={() => { setActiveCategoryId(active ? null : c.id); setCatalogOpen(false); }}
                style={{ flex: 1, textAlign: 'left', border: 'none', background: active ? 'var(--bg-hover)' : 'transparent', color: active ? '#007AFF' : 'var(--text-primary)', borderRadius: 8, padding: '6px 8px', cursor: 'pointer', fontSize: 13, fontWeight: active ? 600 : 400, display: 'flex', justifyContent: 'space-between', gap: 6, whiteSpace: 'nowrap', overflow: 'hidden' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 12, flexShrink: 0 }}>{countInCategory(c.id)}</span>
              </button>
            </div>
            {open && kids.length > 0 && renderTree(c.id, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  const addToReserve = (p: Product, variant?: any) => {
    if (!user) { window.location.href = '/'; return; }
    // Вариант товара — отдельная позиция резерва (свой productId, имя «Товар · значение»)
    if (variant) {
      const maxQtyV = Number(variant.stockTotal) || 0;
      setReserveList(prev => {
        const ex = prev.find(i => i.productId === variant.id);
        if (ex) return prev.map(i => (i.productId === variant.id ? { ...i, quantity: Math.min(i.quantity + 1, i.maxQty) } : i));
        return [...prev, { productId: variant.id, name: `${p.name} · ${variant.value}`, unit: variant.unit || p.unit, imageUrl: p.images?.[0]?.url || defaultProductImage || '', price: variant.price ?? 0, quantity: 1, maxQty: maxQtyV }];
      });
      return;
    }
    // Нулевая цена не участвует: берём самую минимальную ненулевую цену
    const visiblePrices = (p.prices || []).filter((x: any) => Number(x.price) > 0)
      .sort((a: any, b: any) => Number(a.price) - Number(b.price));
    const flaggedPrices = visiblePrices.filter((x: any) => x.priceType?.forVitrine);
    const priceObj = (flaggedPrices.length ? flaggedPrices : visiblePrices)[0] as any;
    const maxQty = freeQty(p);
    setReserveList(prev => {
      const ex = prev.find(i => i.productId === p.id);
      if (ex) return prev.map(i => (i.productId === p.id ? { ...i, quantity: Math.min(i.quantity + 1, i.maxQty) } : i));
      return [...prev, { productId: p.id, name: p.name, unit: p.unit, imageUrl: p.images?.[0]?.url || defaultProductImage || '', price: priceObj?.price ?? 0, quantity: 1, maxQty }];
    });
  };

  const openDetails = (p: Product) => {
    setDetailsImage(0);
    setDetailsVariant(null);
    setDetails(p);
  };

  const addToCart = (p: Product, variant?: any) => {
    // Вариант товара — отдельная позиция корзины (свой productId, имя «Товар · значение»)
    if (variant) {
      const maxQtyV = Number(variant.stockTotal) || 0;
      setCart(prev => {
        const ex = prev.find(i => i.productId === variant.id);
        if (ex) return prev.map(i => (i.productId === variant.id ? { ...i, quantity: Math.min(i.quantity + 1, i.maxQty) } : i));
        return [...prev, { productId: variant.id, name: `${p.name} · ${variant.value}`, unit: variant.unit || p.unit, imageUrl: p.images?.[0]?.url || defaultProductImage || '', price: variant.price ?? 0, quantity: 1, maxQty: maxQtyV }];
      });
      return;
    }
    // Гость тоже может наполнять корзину — оформление заказа потребует входа
    // Нулевая цена не участвует: берём самую минимальную ненулевую цену
    const visiblePrices = (p.prices || []).filter((x: any) => Number(x.price) > 0)
      .sort((a: any, b: any) => Number(a.price) - Number(b.price));
    const flaggedPrices = visiblePrices.filter((x: any) => x.priceType?.forVitrine);
    const priceObj = (flaggedPrices.length ? flaggedPrices : visiblePrices)[0] as any;
    // Услуги не ограничены остатком — количество в корзине любое
    const maxQty = p.kind === 'service' ? Number.MAX_SAFE_INTEGER : freeQty(p);
    setCart(prev => {
      const ex = prev.find(i => i.productId === p.id);
      if (ex) return prev.map(i => (i.productId === p.id ? { ...i, quantity: Math.min(i.quantity + 1, i.maxQty) } : i));
      return [...prev, { productId: p.id, name: p.name, unit: p.unit, imageUrl: p.images?.[0]?.url || defaultProductImage || '', price: priceObj?.price ?? 0, quantity: 1, maxQty }];
    });
  };


  // Безналичная цена товара: минимальная ненулевая цена с признаком «Использовать для безнала».
  // Если такой цены нет — null (остаётся обычная цена).
  const cashlessPriceOf = (productId: string): number | null => {
    const p = products.find((x: any) => x.id === productId);
    const cl = p?.prices?.filter((x: any) => x.priceType?.forCashless && Number(x.price) > 0).sort((a: any, b: any) => Number(a.price) - Number(b.price))[0];
    return cl ? Number(cl.price) : null;
  };
  // Эффективная цена позиции с учётом способа оплаты
  const effPrice = (it: { productId: string; price: number }): number =>
    paymentMethod === 'invoice' ? (cashlessPriceOf(it.productId) ?? it.price) : it.price;

  const cartTotal = cart.reduce((s, i) => s + effPrice(i) * i.quantity, 0);
  const cartLinePrice = (it: any) => {
    const l = cartCalc?.lines?.find((x: any) => x.productId === it.productId);
    return l ? Number(l.unitPrice) : effPrice(it);
  };
  useEffect(() => {
    api.vitrinePromo.campaigns().then(list => setCampaigns(Array.isArray(list) ? list : [])).catch(() => {});
    api.vitrinePromo.settings().then(s => setSliderStyle(s?.sliderStyle || 'gloss')).catch(() => {});
  }, []);
  useEffect(() => { if (user?.email) setBuyerEmail(prev => prev || user.email); }, [user?.email]);
  useEffect(() => {
    if (!cartOpen || !cart.length) { setCartCalc(null); return; }
    const t = setTimeout(() => {
      api.vitrinePromo.cartCalc({
        items: cart.map(i => ({ productId: i.productId, quantity: i.quantity })),
        promoCode: promoApplied || undefined,
        phone: buyerPhone.trim() || undefined,
        email: buyerEmail.trim() || undefined,
      }).then(r => { if (r && !r.error) setCartCalc(r); }).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [cartOpen, cart, promoApplied, buyerPhone, buyerEmail]);

  const checkout = async () => {
    if (!cart.length) { setSaleError('Корзина пуста'); return; }
    if (!user && !buyerPhone.trim()) { setCartAccOpen('buyer'); setSaleError('Укажите номер телефона — для гостей это обязательное поле'); return; }
    if (!buyerPhone.trim() && !buyerEmail.trim()) { setCartAccOpen('buyer'); setSaleError('Укажите телефон или email — по ним привязывается кошелёк баллов'); return; }
    setSavingSale(true); setSaleError('');
    try {
      const deliveryNote = receiveMode === 'delivery' && deliveryAddress.trim() ? `Доставка: ${deliveryAddress.trim()}` : '';
      const usePoints = useAllPoints && cartCalc ? Number(cartCalc.maxSpendPoints || 0) : 0;
      const s: any = await api.vitrinePromo.checkout({
        name: (buyerName || user?.name || '').trim() || undefined,
        phone: buyerPhone.trim() || undefined,
        email: buyerEmail.trim() || undefined,
        comment: [deliveryNote, saleComment].filter(Boolean).join('\n') || undefined,
        warehouseId: receiveMode === 'pickup' && effPickupId && !hasServiceInCart ? effPickupId : undefined,
        paymentMethod: paymentMethod === 'tochka' ? 'card' : paymentMethod,
        promoCode: promoApplied || undefined,
        usePoints,
        items: cart.map(i => ({ productId: i.productId, quantity: i.quantity })),
      });
      const parts = [`Заказ №${s.number} создан`];
      if (s.discountSum > 0) parts.push(`скидка ${fmtMoney(s.discountSum)} ₽`);
      if (s.pointsSpent > 0) parts.push(`списано ${fmtMoney(s.pointsSpent)} балл.`);
      parts.push(`к оплате ${fmtMoney(s.total)} ₽`);
      if (s.pointsEarned > 0) parts.push(`начислено ${fmtMoney(s.pointsEarned)} балл.`);
      setCart([]); setCartCalc(null); setUseAllPoints(false); setPromoApplied(''); setPromoInput(''); setSaleComment('');
      if (paymentMethod === 'tochka' && !usePoints && Number(s.total || 0) > 0) {
        setPaySale(s); setPayError('');
        setSaleOk(parts.join(', ') + '. Переходим к оплате на странице банка...');
        void payOnline(s);
      } else {
        setSaleOk(parts.join(', ') + `. Баланс кошелька: ${fmtMoney(s.walletBalance)} балл.`);
      }
    } catch (e: any) {
      setSaleError(e.message || 'Ошибка создания заказа');
    } finally {
      setSavingSale(false);
    }
  };

  // Цена подписки за период: самая минимальная ненулевая цена для витрины, иначе — минимальная ненулевая
  const subscribePrice = (p: Product) => {
    const visiblePrices = (p.prices || []).filter((x: any) => Number(x.price) > 0)
      .sort((a: any, b: any) => Number(a.price) - Number(b.price));
    const flaggedPrices = visiblePrices.filter((x: any) => x.priceType?.forVitrine);
    return Number((flaggedPrices.length ? flaggedPrices : visiblePrices)[0]?.price ?? 0);
  };


  const openSubscribe = (p: Product) => {
    setSubscribeProduct(p);
    setSubscribePeriod('month');
    setSubscribeComment('');
    setSubscribeError('');
    setSubscribeOk('');
  };

  const submitSubscribe = async () => {
    if (!subscribeProduct) return;
    if (!isUserRole && !contactId) { setSubscribeError('Выберите контрагента'); return; }
    setSavingSubscribe(true); setSubscribeError('');
    try {
      const s: any = await api.subscriptions.create({
        productId: subscribeProduct.id,
        ...(isUserRole ? {} : { contactId }),
        period: subscribePeriod,
        comment: subscribeComment,
      });
      setSubscribeOk(`Заявка на подписку №${s.number} оформлена`);
      setSubscribeComment('');
    } catch (e: any) {
      setSubscribeError(e.message || 'Ошибка оформления подписки');
    } finally {
      setSavingSubscribe(false);
    }
  };

  // Оплата онлайн: создаём платёжную ссылку Точки и переходим на неё
  // (выбор карта/СБП/T-Pay/«Долями» — на странице банка)
  const payOnline = async (saleObj?: any) => {
    const target = saleObj || paySale;
    if (!target || !target.id) return;
    setPaying(true); setPayError('');
    try {
      let r: any;
      if (user) {
        r = await api.tochkaAcquiring.pay(target.id, 'link');
      } else {
        const resp = await fetch('/api/tochka-acquiring/pay-vitrine-public', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ saleId: target.id }),
        });
        const j = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(j?.error || 'Не удалось создать ссылку на оплату');
        r = j;
      }
      if (r?.paymentUrl) { window.location.href = r.paymentUrl; return; }
      setPayError('Банк не вернул ссылку на оплату');
    } catch (e: any) {
      setPayError(e.message || 'Ошибка создания платежа');
    } finally { setPaying(false); }
  };

  // После возврата со страницы банка опрашиваем статус, пока заказ не станет оплаченным
  useEffect(() => {
    if (!paySale || !user) return;
    const t = setInterval(async () => {
      try {
        const st: any = await api.tochkaAcquiring.paymentStatus(`WE-${String(paySale.number).padStart(9, '0')}`);
        if (st.status === 'paid') {
          clearInterval(t);
          setSaleOk(`Заказ №${paySale.number} оплачен`);
          setPaySale(null); setPayOrderId('');
        }
      } catch { /* повторим на следующем тике */ }
    }, 5000);
    return () => clearInterval(t);
  }, [paySale, user]);

  const reserveTotal = reserveList.reduce((s, i) => s + effPrice(i) * i.quantity, 0);

  const saveReserve = async () => {
    if (!reserveList.length) { setSaveError('Нет позиций'); return; }
    setSaving(true); setSaveError('');
    try {
      const r: any = await api.reservations.create({
        // контрагент не передаём — backend подставит личный контакт автора (ФИО пользователя)
        ...(!isUserRole && reserveContactId ? { contactId: reserveContactId } : {}),
        paymentMethod,
        comment: reserveComment,
        items: reserveList.map((i) => ({ productId: i.productId, quantity: i.quantity, price: effPrice(i) })),
      });
      setSaveOk(`Резерв №${r.number} создан`);
      setReserveList([]);
      setReserveComment('');
      setTimeout(() => setReserveOpen(false), 1200);
    } catch (e: any) {
      setSaveError(e.message || 'Ошибка создания резерва');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ padding: 24, color: 'var(--text-muted)' }}>Загрузка витрины...</div>;
  if (error) return (
    <div style={{ padding: 24, color: '#ef4444', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
      <span>{error}</span>
      <button
        onClick={() => { setError(''); setLoading(true); window.location.reload(); }}
        style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 }}
      >Повторить</button>
    </div>
  );
  if (!cards.length && !reserveList.length) {
    return (
      <div style={{ padding: 24, color: 'var(--text-muted)' }}>
        На витрине пока нет товаров. Отметьте позиции признаком «На витрине» в разделе «Номенклатура».
      </div>
    );
  }

  return (
    <>
      <style>{`
        .vitrine-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; padding: 4px 2px; flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; justify-items: stretch; align-content: start; }
        .vitrine-grid > div { height: max-content; }
        .vitrine-name { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; width: 100%; min-height: 2.7em; }
        @media (max-width: 640px) {
          .vitrine-grid { grid-template-columns: repeat(2, 1fr); gap: 10px; }
          .vitrine-card-body { padding: 10px !important; gap: 4px !important; }
          .vitrine-name { font-size: 13px !important; }
          .vitrine-price { font-size: 14px !important; }
          .vitrine-btn { padding: 9px 10px !important; font-size: 13px !important; width: 100%; }
        }
        @media (max-width: 400px) { .vitrine-grid { grid-template-columns: 1fr; } }
        /* Вид «Список»: компактные строки — артикул, название, цена, кнопка действия */
        .vitrine-list { display: flex; flex-direction: column; gap: 8px; padding: 4px 2px; flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; }
        .vitrine-list-head { display: grid; grid-template-columns: minmax(90px, 150px) minmax(0, 1fr) minmax(110px, auto) auto; gap: 12px; align-items: center; padding: 2px 12px; font-size: 12px; font-weight: 600; color: var(--text-muted); }
        .vitrine-list-row { display: grid; grid-template-columns: minmax(90px, 150px) minmax(0, 1fr) minmax(110px, auto) auto; gap: 12px; align-items: center; padding: 8px 12px; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; cursor: pointer; transition: box-shadow .15s ease; }
        .vitrine-list-row:hover { box-shadow: 0 3px 10px rgba(0,0,0,.08); }
        .vitrine-list-sku { font-size: 12px; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .vitrine-list-name { font-size: 14px; font-weight: 600; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .vitrine-list-price { font-size: 15px; font-weight: 700; color: var(--text-primary); white-space: nowrap; text-align: right; }
        /* Вид «Список»: заголовки групп по категориям */
        .vitrine-list-group { display: flex; align-items: baseline; gap: 8px; margin-top: 14px; padding: 0 12px; font-size: 14px; font-weight: 700; color: var(--accent, #007AFF); user-select: none; }
        .vitrine-list-group:not(.static) { cursor: pointer; }
        .vitrine-list-group:not(.static):hover > span:first-child { text-decoration: underline; }
        .vitrine-list-group.active { color: #0056b3; }
        .vitrine-list-count { font-size: 12px; font-weight: 600; color: var(--text-muted); }
        @media (max-width: 640px) {
          .vitrine-list-head { display: none; }
          .vitrine-list-row { grid-template-columns: minmax(0, 1fr) auto; gap: 6px 10px; }
          .vitrine-list-sku { grid-column: 1; grid-row: 1; }
          .vitrine-list-name { grid-column: 1; grid-row: 2; }
          .vitrine-list-price { grid-column: 2; grid-row: 1; align-self: start; }
          .vitrine-list-row > .vitrine-list-action { grid-column: 2; grid-row: 2; justify-self: end; }
        }
        .vitrine-catalog-head { display: none; }
        .vitrine-catalog-toggle { display: none; }
        /* Десктоп: лепесток сворачивания панели категорий (мобильная кнопка,
          повёрнутая на 90° против часовой) — плоским левым краем у правой
          границы панели; панель уезжает влево */
        .vitrine-cat-petal { display: none; }
        @media (min-width: 641px) {
          .vitrine-cat-wrap:not(.embedded) { display: flex; width: 240px; flex-shrink: 0; overflow: hidden; transition: width .25s ease, margin-right .25s ease; }
          .vitrine-cat-wrap:not(.embedded).collapsed { width: 0; margin-right: -16px; }
          /* Лепесток зафиксирован по центру экрана (position: fixed); left приходит
            инлайн от левого края витрины — при открытой панели с 6px отступом от неё */
          .vitrine-cat-petal { display: flex; align-items: center; justify-content: center; position: fixed; top: 50%; z-index: 5; width: 28px; height: 60px; padding: 0; border: 1px solid var(--border-color); border-left: none; border-radius: 0 14px 14px 0; background: var(--bg-card); color: var(--text-primary); cursor: pointer; box-shadow: 0 4px 10px rgba(0,0,0,.14); transform: translateY(-50%); transition: left .25s ease, background .15s ease; }
          .vitrine-cat-petal:hover { background: var(--bg-hover); }
        }
        @media (max-width: 640px) {
          .vitrine-layout { flex-direction: column !important; gap: 10px !important; }
          .vitrine-catalog { display: none !important; }
          .vitrine-catalog.open { display: block !important; position: fixed; top: calc(56px + env(safe-area-inset-top, 0px)); left: 0; right: 0; width: auto !important; max-height: 65vh; overflow-y: auto; background: var(--bg-card); border-bottom: 1px solid var(--border-color); border-radius: 0 0 16px 16px; box-shadow: 0 10px 28px rgba(0,0,0,.18); z-index: 60; padding: 12px; animation: vitrineDrop .18s ease-out; -webkit-overflow-scrolling: touch; }
          .vitrine-catalog.open .vitrine-catalog-head { display: flex; width: 100%; }
          .vitrine-catalog-toggle { display: flex !important; align-items: center; justify-content: center; position: fixed; top: calc(56px + env(safe-area-inset-top, 0px)); left: 50%; transform: translateX(-50%); z-index: 61; width: 58px; height: 27px; padding: 0; border-radius: 0 0 13px 13px; border: 1px solid var(--border-color); border-top: none; background: var(--bg-card); color: var(--text-primary); cursor: pointer; box-shadow: 0 4px 10px rgba(0,0,0,.14); }
          @keyframes vitrineDrop { from { transform: translateY(-100%); } to { transform: translateY(0); } }
        }
        /* Карточки «глянец» (по умолчанию): блик на фото, лёгкая перспектива, акцентная зелёная тень */
        .vitrine-card { background: var(--bg-card); border: none; border-radius: 20px; transform: perspective(900px) rotateX(2deg); box-shadow: 0 20px 44px rgba(0, 179, 0, .22), 0 4px 12px rgba(16, 24, 40, .10); transition: box-shadow .25s ease, transform .25s ease; }
        .vitrine-card:hover { transform: perspective(900px) rotateX(0deg) translateY(-4px) scale(1.015); box-shadow: 0 28px 56px rgba(0, 179, 0, .30), 0 6px 16px rgba(16, 24, 40, .12); }
        /* Блик на фото карточки */
        .vitrine-card .vitrine-card-img::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(160deg, rgba(255, 255, 255, .55) 0%, rgba(255, 255, 255, 0) 38%); }
        /* «Классика»: как раньше — рамка, без перспективы, лёгкий подъём при наведении */
        .vitrine-card--flat { transform: none; border: 1px solid var(--border-color); border-radius: 12px; box-shadow: none; transition: box-shadow .15s ease, transform .15s ease; }
        .vitrine-card--flat:hover { transform: translateY(-2px); box-shadow: 0 6px 18px rgba(0, 0, 0, .10); }
        .vitrine-card--flat .vitrine-card-img::after { display: none; }
        /* «Неоморфизм»: мягкие двойные тени, подложка цвета фона */
        .vitrine-card--neomorph { background: var(--bg-hover); transform: none; border: none; border-radius: 20px; box-shadow: 9px 9px 18px rgba(0, 0, 0, .12), -9px -9px 18px rgba(255, 255, 255, .55); transition: box-shadow .2s ease, transform .2s ease; }
        .vitrine-card--neomorph:hover { transform: translateY(-3px); box-shadow: 12px 12px 24px rgba(0, 0, 0, .14), -12px -12px 24px rgba(255, 255, 255, .65); }
        .vitrine-card--neomorph .vitrine-card-img::after { display: none; }
        [data-theme="dark"] .vitrine-card--neomorph { background: var(--bg-card); box-shadow: 9px 9px 18px rgba(0, 0, 0, .5), -9px -9px 18px rgba(255, 255, 255, .05); }
        [data-theme="dark"] .vitrine-card--neomorph:hover { box-shadow: 12px 12px 24px rgba(0, 0, 0, .55), -12px -12px 24px rgba(255, 255, 255, .07); }
        .btn-reserve { display: inline-flex; align-items: center; gap: 8px; padding: 8px 16px; border: 1px solid rgba(120, 255, 122, 0.4); border-radius: 10px; background: linear-gradient(135deg, rgb(10, 136, 0) 0%, rgb(51, 194, 120) 50%, rgb(4, 110, 0) 100%); color: #ffffff; font: 500 14px/1.4 system-ui, sans-serif; cursor: pointer; box-shadow: rgba(8, 255, 0, 0.35) 0 4px 20px, rgba(255, 255, 255, 0.25) 0 1px 0 inset; transition: opacity .15s ease-out, transform .15s ease-out; }
        .btn-reserve:hover { opacity: .9; }
        .btn-reserve:active { transform: scale(.97); }
        .btn-reserve:disabled { opacity: .4; cursor: default; box-shadow: none; }
        .btn-reserve:focus-visible { outline: 2px solid rgb(51, 194, 120); outline-offset: 2px; }
        .btn-cart { display: inline-flex; align-items: center; justify-content: center; padding: 8px; border: 1px solid rgba(120,180,255,0.40); border-radius: 10px; background: linear-gradient(135deg, #007aff 0%, #5856d6 50%, #af52de 100%); color: #ffffff; cursor: pointer; box-shadow: 0 4px 20px rgba(0,122,255,0.35), inset 0 1px 0 rgba(255,255,255,0.25); transition: opacity .15s ease-out, transform .15s ease-out; }
        .btn-cart:hover { opacity: .9; }
        .btn-cart:active { transform: scale(.97); }
        .btn-cart:disabled { opacity: .4; cursor: default; box-shadow: none; }
        .btn-cart:focus-visible { outline: 2px solid #007aff; outline-offset: 2px; }
        @media (max-width: 640px) { .btn-reserve span { display: none; } .btn-reserve { flex: 1; justify-content: center; padding: 8px; } .btn-cart { flex: 1; } }
        .vitrine-cart { width: 380px; }
        .vitrine-checkout-panel { width: 420px; }
        @media (max-width: 640px) {
          .vitrine-checkout-overlay { align-items: stretch !important; padding: 0 !important; }
          .vitrine-checkout-panel { width: 100% !important; height: 100% !important; height: 100dvh !important; max-height: none !important; border-radius: 0 !important; border: none !important; box-shadow: none !important; }
        }
        @media (max-width: 640px) {
          .vitrine-cart-overlay { align-items: flex-end !important; padding: 0 !important; }
          .vitrine-cart { width: 100% !important; height: auto !important; max-height: 92vh !important; border-radius: 16px 16px 0 0 !important; border-left: none !important; border-top: 1px solid var(--border-color); box-shadow: 0 -8px 24px rgba(0,0,0,.15) !important; }
          /* Панель «Избранное» на мобильных — приподнята до 85% высоты экрана */
          .vitrine-fav-panel { height: 85% !important; }
        }
        .vitrine-details-grid { display: grid; grid-template-columns: minmax(220px, 320px) 1fr; gap: 20px; }
        @media (max-width: 640px) {
          .vitrine-details-grid { grid-template-columns: 1fr; gap: 14px; }
        }
        @media (max-width: 640px) {
          .reserve-overlay { align-items: flex-end !important; padding: 0 !important; }
          .reserve-modal { max-width: 100% !important; border-radius: 16px 16px 0 0 !important; max-height: 92vh !important; }
          .vitrine-details-overlay { align-items: flex-end !important; padding: 0 !important; }
          .vitrine-details-modal { max-width: 100% !important; border-radius: 16px 16px 0 0 !important; max-height: 92vh !important; }
        }
      `}</style>
      {embedded && (
        <div className="vitrine-embedded-toolbar">
          <button
            type="button"
            className="vitrine-embedded-catalog-btn"
            onClick={() => setCatalogOpen(o => !o)}
            aria-label={catalogOpen ? 'Скрыть каталог' : 'Показать каталог'}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: catalogOpen ? 'rotate(180deg)' : 'none', transition: 'transform .18s ease' }}>
              <polyline points="5 10 12 16 19 10" />
            </svg>
            {catalogOpen ? 'Скрыть каталог' : 'Каталог'}
          </button>
          <input
            className="vitrine-embedded-search"
            value={embeddedQuery}
            onChange={(e) => setEmbeddedQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            placeholder="Поиск: название, артикул, категория"
            aria-label="Поиск по витрине"
          />
          <button
            type="button"
            className="vitrine-embedded-reserve"
            onClick={openReserveListInternal}
            title="В резерве"
            aria-label="В резерве"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path fillRule="evenodd" clipRule="evenodd" d="M17 3.8H7C5.78497 3.8 4.8 4.78497 4.8 6V15.7647C4.8 16.574 5.24438 17.318 5.95698 17.7017L10.957 20.394C11.6081 20.7446 12.3919 20.7446 13.043 20.394L18.043 17.7017C18.7556 17.318 19.2 16.574 19.2 15.7647V6C19.2 4.78497 18.215 3.8 17 3.8ZM7 2C4.79086 2 3 3.79086 3 6V15.7647C3 17.2362 3.80796 18.5889 5.1036 19.2866L10.1036 21.9789C11.2875 22.6164 12.7125 22.6164 13.8964 21.9789L18.8964 19.2866C20.192 18.5889 21 17.2362 21 15.7647V6C21 3.79086 19.2091 2 17 2H7Z" fill="currentColor"/>
            <path fillRule="evenodd" clipRule="evenodd" d="M16.7248 8.63051C17.0763 8.98198 17.0763 9.55183 16.7248 9.9033L11.7627 14.8654C11.4113 15.2169 10.8414 15.2169 10.4899 14.8654L7.81839 12.1939C7.46692 11.8424 7.46691 11.2726 7.81839 10.9211C8.16986 10.5696 8.7397 10.5696 9.09118 10.9211L11.1263 12.9562L15.4521 8.63051C15.8035 8.27904 16.3734 8.27904 16.7248 8.63051Z" fill="currentColor"/>
          </svg>
            {reserveCount > 0 && (
              <span className="vitrine-embedded-reserve-badge">{reserveCount}</span>
            )}
          </button>
        </div>
      )}
      {campaigns.length > 0 && (
        isMobilePromo ? (
          <div style={{ margin: '0 0 10px', flexShrink: 0 }}>
            <VitrinePromoSlider campaigns={campaigns} style={sliderStyle as any} onAction={promoAction} />
          </div>
        ) : (
          <div style={{ marginBottom: 14, flexShrink: 0 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 8 }}>Акции и скидки</div>
            <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
              {campaigns.map(c => (
                <div key={c.id} onClick={() => promoAction(c)} style={{ minWidth: 230, maxWidth: 290, flex: '0 0 auto', borderRadius: 12, border: '1px solid rgba(239,68,68,0.25)', background: 'linear-gradient(135deg, rgba(239,68,68,0.14), rgba(249,115,22,0.10))', padding: '12px 14px', cursor: 'pointer', boxShadow: '0 2px 10px rgba(239,68,68,0.08)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span style={{ background: '#ef4444', color: '#fff', borderRadius: 6, padding: '2px 7px', fontSize: 12, fontWeight: 700 }}>{c.valueType === 'percent' ? `−${c.value}%` : `−${c.value} ₽`}</span>
                    {c.cashbackPercent > 0 && <span style={{ color: '#16a34a', fontSize: 11, fontWeight: 700 }}>+{c.cashbackPercent}% баллами</span>}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>🔥 {c.title}</div>
                  {c.endAt && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>до {new Date(c.endAt).toLocaleDateString('ru-RU')}</div>}
                </div>
              ))}
            </div>
          </div>
        )
      )}
      <div ref={layoutRef} className="vitrine-layout" style={{ display: 'flex', gap: 16, flex: 1, minHeight: 0 }}>
        <div className={'vitrine-cat-wrap' + (catPanelOpen ? '' : ' collapsed') + (embedded ? ' embedded' : '')}>
        <aside className={'vitrine-catalog' + (catalogOpen ? ' open' : '') + (embedded ? ' embedded' + (catalogOpen ? '' : ' cat-collapsed') : '')} style={{ width: 240, flexShrink: 0, overflowY: 'auto', paddingRight: 4 }}>
          <div className="vitrine-catalog-head" style={{ justifyContent: 'space-between', alignItems: 'center', padding: '2px 2px 8px' }}>
            <strong style={{ fontSize: 14 }}>Каталог</strong>
            <button type="button" onClick={() => setCatalogOpen(false)} style={{ border: 'none', background: 'transparent', fontSize: 15, cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>✕</button>
          </div>
          <button className="vitrine-cat-btn" onClick={() => { setActiveCategoryId(null); setCatalogOpen(false); }}
            style={{ width: '100%', textAlign: 'left', border: 'none', background: !activeCategoryId ? 'var(--bg-hover)' : 'transparent', color: !activeCategoryId ? '#007AFF' : 'var(--text-primary)', borderRadius: 8, padding: '6px 8px', cursor: 'pointer', fontSize: 13, fontWeight: !activeCategoryId ? 600 : 400, display: 'flex', justifyContent: 'space-between', gap: 6, marginBottom: 4 }}>
            <span>Каталог</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{cards.length}</span>
          </button>
          {renderTree(null, 0)}
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap', userSelect: 'none', marginTop: 4 }}>
            <input type="checkbox" checked={inStockOnly} onChange={e => setInStockOnly(e.target.checked)} />
            В наличии
          </label>
<label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13, marginLeft: 12 }}>
  <input type="checkbox" checked={onlyDiscount} onChange={e => setOnlyDiscount(e.target.checked)} /> Со скидкой
</label>
        </aside>
        </div>
        {!embedded && (
          <button
            type="button"
            className="vitrine-cat-petal"
            style={{ left: layoutLeft + (catPanelOpen ? 246 : 0) }}
            onClick={() => setCatPanelOpen(o => !o)}
            aria-label={catPanelOpen ? 'Скрыть категории' : 'Показать категории'}
            title={catPanelOpen ? 'Скрыть категории' : 'Показать категории'}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: catPanelOpen ? 'rotate(90deg)' : 'rotate(-90deg)', transition: 'transform .18s ease' }}>
              <polyline points="5 10 12 16 19 10" />
              <polyline points="5 5 12 11 19 5" />
            </svg>
          </button>
        )}
                {!activeCategoryId && !effectiveSearch.trim() ? (
          <PromoMosaic onOpenCategory={(id) => setActiveCategoryId(id)} />
        ) : (
        <div className={viewMode === 'cards' ? 'vitrine-grid' : 'vitrine-list'}>
          <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {activeCategoryId && (
              <>
                {/* Кнопка «Назад» — возврат на общий вид «Каталог» */}
                <button type="button" onClick={() => setActiveCategoryId(null)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13 }}>
                  <span aria-hidden="true">←</span> Назад
                </button>
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {categories.find(c => c.id === activeCategoryId)?.name || ''}
                </span>
              </>
            )}
            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
              <select id="vitrine-sort" value={sort} onChange={e => setSort(e.target.value as typeof sort)} title="Сортировка каталога"
                style={{ padding: '5px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 13, cursor: 'pointer' }}>
                <option value="name-asc">Название А→Я</option>
                <option value="name-desc">Название Я→А</option>
                <option value="price-asc">Цена ↑</option>
                <option value="price-desc">Цена ↓</option>
              </select>
              {/* Переключатель вида каталога: карточки / список */}
              <div role="group" aria-label="Вид каталога" style={{ display: 'flex', border: '1px solid var(--border-color)', borderRadius: 8, overflow: 'hidden' }}>
                <button type="button" onClick={() => setViewMode('cards')} title="Показать карточками" aria-pressed={viewMode === 'cards'}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '5px 9px', border: 'none', cursor: 'pointer', background: viewMode === 'cards' ? 'var(--accent, #007AFF)' : 'transparent', color: viewMode === 'cards' ? '#fff' : 'var(--text-primary)' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
                    <rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>
                  </svg>
                </button>
                <button type="button" onClick={() => setViewMode('list')} title="Показать списком" aria-pressed={viewMode === 'list'}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '5px 9px', border: 'none', cursor: 'pointer', background: viewMode === 'list' ? 'var(--accent, #007AFF)' : 'transparent', color: viewMode === 'list' ? '#fff' : 'var(--text-primary)' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/>
                    <line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>
                  </svg>
                </button>
              </div>
            </div>
          </div>
          {(availableTags.length > 0 || activeTags.length > 0) && (
            // Фильтр по тегам: собирается из тегов показанных карточек, мультивыбор
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>Теги:</span>
              {activeTags.map(t => (
                <button key={t} type="button" onClick={() => toggleTag(t)} title="Снять фильтр по тегу"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 500, border: '1px solid #007AFF', background: '#007AFF', color: '#fff', cursor: 'pointer' }}>
                  {t} <span style={{ fontSize: 12, lineHeight: 1 }}>×</span>
                </button>
              ))}
              {availableTags.filter(([t]) => !activeTags.includes(t)).map(([t, n]) => (
                <button key={t} type="button" onClick={() => toggleTag(t)} title="Фильтровать по тегу"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 500, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer' }}>
                  {t} <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{n}</span>
                </button>
              ))}
              {activeTags.length > 0 && (
                <button type="button" onClick={() => setActiveTags([])}
                  style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', padding: '3px 6px' }}>
                  Сбросить
                </button>
              )}
            </div>
          )}
          {availableVariantValues.length > 0 && (
            // Фильтр по значению варианта: остаются группы, где есть такой вариант
            <div style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>Варианты:</span>
              {availableVariantValues.map(([v, n]) => {
                const active = activeVariantValue === v;
                return (
                  <button key={v} type="button" onClick={() => setActiveVariantValue(active ? null : v)} title="Фильтровать по значению варианта"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 500, border: active ? '1px solid #007AFF' : '1px solid var(--border-color)', background: active ? '#007AFF' : 'var(--bg-card)', color: active ? '#fff' : 'var(--text-primary)', cursor: 'pointer' }}>
                    {v} <span style={{ opacity: 0.7, fontSize: 11 }}>{n}</span>
                  </button>
                );
              })}
              {activeVariantValue && (
                <button type="button" onClick={() => setActiveVariantValue(null)}
                  style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', padding: '3px 6px' }}>
                  Сбросить
                </button>
              )}
            </div>
          )}
          {filteredCards.length === 0 && (
            <div style={{ gridColumn: '1 / -1', padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              По запросу «{effectiveSearch.trim()}» ничего не найдено
            </div>
          )}
          {viewMode === 'list' && filteredCards.length > 0 && (
            // Вид «Список»: группы по категориям; в строке — артикул, название, цена, кнопка действия
            <>
              <div className="vitrine-list-head">
                <span>Артикул</span>
                <span>Название</span>
                <span style={{ textAlign: 'right' }}>Цена</span>
                <span />
              </div>
              {listGroups.map((g, gi) => (
              <Fragment key={g.key}>
              {/* Клик по заголовку группы фильтрует витрину по категории (как выбор в дереве слева); повторный клик снимает фильтр */}
              <div className={`vitrine-list-group${activeCategoryId === g.key ? ' active' : ''}${g.key === 'none' ? ' static' : ''}`}
                style={gi === 0 ? { marginTop: 4 } : undefined}
                role={g.key === 'none' ? undefined : 'button'}
                title={g.key === 'none' ? undefined : 'Показать только эту категорию'}
                onClick={g.key === 'none' ? undefined : () => setActiveCategoryId(activeCategoryId === g.key ? null : g.key)}>
                <span>{g.name}</span>
                <span className="vitrine-list-count">{g.items.length}</span>
              </div>
              {g.items.map(({ product: p, price, inStock }) => (
                <div key={p.id} className="vitrine-list-row" onClick={() => openDetails(p)} title={p.name}>
                  {/* Отметка «Избранное» первой в строке — звёздочка как у карточек задач, в одну линию с артикулом */}
                  <span className="vitrine-list-sku" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <button type="button"
                      onClick={(e) => { e.stopPropagation(); toggleFavorite(p); }}
                      title={favoriteIds.has(p.id) ? 'Убрать из избранного' : 'В избранное'}
                      style={{
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                        width: 30, height: 30, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)',
                        color: favoriteIds.has(p.id) ? '#f59e0b' : 'var(--text-muted)', cursor: 'pointer', padding: 0,
                      }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill={favoriteIds.has(p.id) ? '#f59e0b' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </button>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.sku || '—'}</span>
                  </span>
                  <span className="vitrine-list-name">{p.name}</span>
                  <span className="vitrine-list-price">
                    {price && Number(price.price) > 0 ? (<span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>{(price as any).discountPercent > 0 && <span style={{ background: "#ef4444", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11, fontWeight: 700 }}>−{(price as any).discountPercent}%</span>}<span>{price.priceFrom ? "от " : ""}{fmtMoney(price.price)} ₽</span>{(price as any).oldPrice && <span style={{ textDecoration: "line-through", fontWeight: 400, fontSize: 12, color: "var(--text-muted)" }}>{fmtMoney((price as any).oldPrice)} ₽</span>}</span>) : "Договорная"}
                  </span>
                  {p.kind === 'service' && p.isSubscription ? (
                    <button type="button" className="vitrine-list-action btn-reserve" style={{ whiteSpace: 'nowrap' }}
                      title="Оформить подписку" onClick={(e) => { e.stopPropagation(); openSubscribe(p); }}>
                      Подписаться
                    </button>
                  ) : (
                    // Обе кнопки — в ОДНОЙ ячейке грида (строка = 4 колонки),
                    // иначе вторая кнопка переносится на новую строку
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifySelf: 'end' }}>
                    {/* «В резерв» — зелёная кнопка-иконка тем же .btn-reserve, что на карточках; стоит между ценой и «В корзину» */}
                    <button type="button" className="vitrine-list-action btn-reserve" disabled={p.kind !== 'service' && inStock <= 0}
                      title="В резерв" style={{ display: 'inline-flex', alignItems: 'center', padding: '6px 8px' }}
                      onClick={(e) => { e.stopPropagation(); addToReserve(p); }}>
                      {/* Тот же значок «резерв», что и в шапке (щит с галочкой) */}
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                        <path fillRule="evenodd" clipRule="evenodd" d="M17 3.8H7C5.78497 3.8 4.8 4.78497 4.8 6V15.7647C4.8 16.574 5.24438 17.318 5.95698 17.7017L10.957 20.394C11.6081 20.7446 12.3919 20.7446 13.043 20.394L18.043 17.7017C18.7556 17.318 19.2 16.574 19.2 15.7647V6C19.2 4.78497 18.215 3.8 17 3.8ZM7 2C4.79086 2 3 3.79086 3 6V15.7647C3 17.2362 3.80796 18.5889 5.1036 19.2866L10.1036 21.9789C11.2875 22.6164 12.7125 22.6164 13.8964 21.9789L18.8964 19.2866C20.192 18.5889 21 17.2362 21 15.7647V6C21 3.79086 19.2091 2 17 2H7Z" fill="currentColor"/>
                        <path fillRule="evenodd" clipRule="evenodd" d="M16.7248 8.63051C17.0763 8.98198 17.0763 9.55183 16.7248 9.9033L11.7627 14.8654C11.4113 15.2169 10.8414 15.2169 10.4899 14.8654L7.81839 12.1939C7.46692 11.8424 7.46691 11.2726 7.81839 10.9211C8.16986 10.5696 8.7397 10.5696 9.09118 10.9211L11.1263 12.9562L15.4521 8.63051C15.8035 8.27904 16.3734 8.27904 16.7248 8.63051Z" fill="currentColor"/>
                      </svg>
                    </button>
                    <button type="button" className="vitrine-list-action btn-cart" disabled={p.kind !== 'service' && inStock <= 0}
                      title="В корзину" style={{ display: 'inline-flex', alignItems: 'center', padding: '6px 8px' }}
                      onClick={(e) => { e.stopPropagation(); addToCart(p); }}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                      </svg>
                    </button>
                    </span>
                  )}
                </div>
              ))}
              </Fragment>
              ))}
            </>
          )}
          {viewMode === 'cards' && filteredCards.map(({ product: p, price, inStock, image }) => (
          <div key={p.id} className={`vitrine-card vitrine-card--${cardStyle}`} onClick={() => openDetails(p)}
            style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', cursor: 'pointer' }}>
            <div className="vitrine-card-img" style={{ position: 'relative', width: '100%', paddingTop: '100%', background: 'var(--bg-hover)' }}>
              {((p as any).prices && (() => { const vi = (p as any).prices.filter((x: any) => Number(x.price) > 0); const base = Number(vi.find((x: any) => x.priceType?.forVitrine)?.price ?? vi[0]?.price ?? 0); const d = discountInfoFor(p, base); return d ? <span style={{ position: "absolute", top: 8, left: 8, zIndex: 2, background: "#ef4444", color: "#fff", borderRadius: 8, padding: "3px 8px", fontSize: 12, fontWeight: 700, boxShadow: "0 2px 6px rgba(0,0,0,0.15)" }}>−{d.percent}%</span> : null; })())}
              {image ? (
                <img src={`${origin}${image.url}`} alt={p.name} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <span style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 40, color: 'var(--text-muted)' }}>📦</span>
              )}
              {/* Отметка «Избранное» — звёздочка как у карточек задач */}
              <button type="button"
                onClick={(e) => { e.stopPropagation(); toggleFavorite(p); }}
                title={favoriteIds.has(p.id) ? 'Убрать из избранного' : 'В избранное'}
                style={{
                  position: 'absolute', top: 8, right: 8, zIndex: 2,
                  width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)',
                  color: favoriteIds.has(p.id) ? '#f59e0b' : 'var(--text-muted)', cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill={favoriteIds.has(p.id) ? '#f59e0b' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              </button>
            </div>
            <div className="vitrine-card-body" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
              <div className="vitrine-name" style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.35 }}>{p.name}</div>
              {(p.tags || []).length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {p.tags!.slice(0, 3).map(t => (
                    <button key={t} type="button" onClick={(e) => { e.stopPropagation(); toggleTag(t); }} title="Фильтровать по тегу"
                      style={{ padding: '1px 8px', borderRadius: 10, fontSize: 11, border: 'none', background: 'var(--bg-hover)', color: 'var(--text-muted)', cursor: 'pointer' }}>
                      {t}
                    </button>
                  ))}
                  {p.tags!.length > 3 && (
                    <span style={{ padding: '1px 6px', borderRadius: 10, fontSize: 11, background: 'var(--bg-hover)', color: 'var(--text-muted)' }}>+{p.tags!.length - 3}</span>
                  )}
                </div>
              )}
              <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div className="vitrine-price" style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {price && Number(price.price) > 0 ? (<span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>{(price as any).discountPercent > 0 && <span style={{ background: "#ef4444", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11, fontWeight: 700 }}>−{(price as any).discountPercent}%</span>}<span>{price.priceFrom ? "от " : ""}{fmtMoney(price.price)} ₽</span>{(price as any).oldPrice && <span style={{ textDecoration: "line-through", fontWeight: 400, fontSize: 12, color: "var(--text-muted)" }}>{fmtMoney((price as any).oldPrice)} ₽</span>}</span>) : "Договорная"}
                </div>
                {p.kind !== 'service' && (
                  <div style={{ fontSize: 12, fontWeight: 500, color: inStock > 0 ? '#16a34a' : 'var(--text-muted)' }}>
                    {inStock > 0 ? `В наличии: ${fmtQty(inStock)} ${p.unit}` : 'Нет в наличии'}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                {p.kind === 'service' && p.isSubscription ? (
                  <button type="button" className="btn-reserve" style={{ flex: 1, justifyContent: 'center' }}
                    title="Оформить подписку" aria-label="Подписаться"
                    onClick={(e) => { e.stopPropagation(); openSubscribe(p); }}>
                    Подписаться
                  </button>
                ) : (
                  // Единственная кнопка в карточке (услуга без подписки) — с текстом и во всю ширину;
                  // у товаров рядом есть «В резерв» — оставляем компактной, только с иконкой
                  <button type="button" className="btn-cart" disabled={p.kind !== 'service' && inStock <= 0} title="В корзину" aria-label="В корзину"
                    style={p.kind === 'service' ? { flex: 1, gap: 8 } : undefined}
                    onClick={(e) => { e.stopPropagation(); addToCart(p); }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                    </svg>
                    {p.kind === 'service' && <span>В корзину</span>}
                  </button>
                )}
                {p.kind !== 'service' && (
                  <button type="button" className="btn-reserve" disabled={inStock <= 0} style={{ flex: 1, justifyContent: 'center' }}
                    onClick={(e) => { e.stopPropagation(); addToReserve(p); }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                      <path fillRule="evenodd" clipRule="evenodd" d="M17 3.8H7C5.78497 3.8 4.8 4.78497 4.8 6V15.7647C4.8 16.574 5.24438 17.318 5.95698 17.7017L10.957 20.394C11.6081 20.7446 12.3919 20.7446 13.043 20.394L18.043 17.7017C18.7556 17.318 19.2 16.574 19.2 15.7647V6C19.2 4.78497 18.215 3.8 17 3.8ZM7 2C4.79086 2 3 3.79086 3 6V15.7647C3 17.2362 3.80796 18.5889 5.1036 19.2866L10.1036 21.9789C11.2875 22.6164 12.7125 22.6164 13.8964 21.9789L18.8964 19.2866C20.192 18.5889 21 17.2362 21 15.7647V6C21 3.79086 19.2091 2 17 2H7Z" fill="currentColor"/>
                      <path fillRule="evenodd" clipRule="evenodd" d="M16.7248 8.63051C17.0763 8.98198 17.0763 9.55183 16.7248 9.9033L11.7627 14.8654C11.4113 15.2169 10.8414 15.2169 10.4899 14.8654L7.81839 12.1939C7.46692 11.8424 7.46691 11.2726 7.81839 10.9211C8.16986 10.5696 8.7397 10.5696 9.09118 10.9211L11.1263 12.9562L15.4521 8.63051C15.8035 8.27904 16.3734 8.27904 16.7248 8.63051Z" fill="currentColor"/>
                    </svg>
                    <span>В резерв</span>
                  </button>
                )}
              </div>
            </div>
          </div>
          ))}
          {!filteredCards.length && (
            <div style={{ gridColumn: '1 / -1', padding: 24, color: 'var(--text-muted)' }}>В этой категории пока нет товаров на витрине.</div>
          )}
        </div>
        )}

      </div>

      <button type="button" className="vitrine-catalog-toggle" onClick={() => setCatalogOpen(o => !o)} aria-label={catalogOpen ? 'Скрыть каталог' : 'Показать каталог'}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ transform: catalogOpen ? 'rotate(180deg)' : 'none', transition: 'transform .18s ease' }}>
          <polyline points="5 10 12 16 19 10" />
          <polyline points="5 5 12 11 19 5" />
        </svg>
      </button>

      {details && (() => {
        const d = details;
        // Вариативная группа: выбранный вариант переопределяет карточку целиком
        const dVariants: any[] = (d as any).variants || [];
        const dVariant = dVariants.length
          ? (detailsVariant && dVariants.find((v: any) => v.id === detailsVariant.id)) || (() => {
            // Дефолт: главная карточка, если в наличии; иначе первый вариант с остатком
            const main = dVariants.find((v: any) => v.id === d.id) || dVariants[0];
            return Number(main.stockTotal) > 0 ? main : (dVariants.find((v: any) => Number(v.stockTotal) > 0) || main);
          })()
          : null;
        const dSrc: any = dVariant || d;
        const dImages = ((dSrc.images || []).length ? dSrc.images : d.images) || [];
        const dImage = dImages[detailsImage] || dImages[0] || (defaultProductImage ? { url: defaultProductImage } : undefined);
        // На витрине показываем только цены с включённой опцией «на витрине»;
        // если ни одна не отмечена — показываем все (обратная совместимость)
        const dPricesFlagged = (dSrc.prices || []).filter((x: any) => x.priceType?.forVitrine);
        // Нулевая цена = не выводить её у карточки; сначала — самая минимальная цена
        const dPrices = (dPricesFlagged.length ? dPricesFlagged : (dSrc.prices || []))
          .filter((x: any) => Number(x.price) > 0)
          .sort((a: any, b: any) => Number(a.price) - Number(b.price));
        const dMainPrice = dPrices[0];
        const dDisc = dMainPrice ? discountInfoFor(d, Number(dMainPrice.price)) : null;
        const dInStock = (dSrc.stocks || []).reduce((s, x) => s + Math.max(x.quantity - (x.reserved || 0), 0), 0);
        const dEffStock = dVariant ? Number(dVariant.stockTotal) : dInStock;
        const dDescription = dSrc.description || d.description;
        const dCategory = categories.find((c) => c.id === d.categoryId);
        return (
          <div className="vitrine-details-overlay reserve-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
            onClick={() => setDetails(null)}>
            <div className="vitrine-details-modal" style={{ background: 'var(--bg-card)', borderRadius: 14, padding: 20, width: '100%', maxWidth: 920, maxHeight: '90vh', overflowY: 'auto', border: '1px solid var(--border-color)' }}
              onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
                <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>{dSrc.name}</div>
                <button type="button" onClick={() => setDetails(null)}
                  style={{ border: 'none', background: 'transparent', fontSize: 15, cursor: 'pointer', color: 'var(--text-muted)', padding: 4, flexShrink: 0 }}>✕</button>
              </div>
              <div className="vitrine-details-grid">
                <div>
                  <div style={{ position: 'relative', width: '100%', paddingTop: '100%', background: 'var(--bg-hover)', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                    {dImage ? (
                      <img src={`${origin}${dImage.url}`} alt={d.name} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <span style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 48, color: 'var(--text-muted)' }}>📦</span>
                    )}
                  </div>
                  {dImages.length > 1 && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                      {dImages.map((img: any, i: number) => (
                        <button key={img.id} type="button" onClick={() => setDetailsImage(i)}
                          style={{ width: 52, height: 52, padding: 0, borderRadius: 8, overflow: 'hidden', cursor: 'pointer', border: i === detailsImage ? '2px solid #007AFF' : '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
                          <img src={`${origin}${img.url}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                  {(dSrc.sku || dSrc.barcode || dCategory) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: 'var(--text-muted)' }}>
                      {dSrc.sku && <div>Артикул: <span style={{ color: 'var(--text-primary)' }}>{dSrc.sku}</span></div>}
                      {dSrc.barcode && <div>Штрихкод: <span style={{ color: 'var(--text-primary)' }}>{dSrc.barcode}</span></div>}
                      {dCategory && <div>Категория: <span style={{ color: 'var(--text-primary)' }}>{dCategory.name}</span></div>}
                    </div>
                  )}
                  {(d.tags || []).length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {d.tags!.map(t => (
                        <span key={t} style={{ padding: '2px 10px', borderRadius: 12, fontSize: 12, fontWeight: 500, background: 'var(--bg-hover)', color: 'var(--text-primary)', border: '1px solid var(--border-color)' }}>{t}</span>
                      ))}
                    </div>
                  )}
                  {dVariants.length > 0 && (() => {
                    const dims: { key: string; label: string }[] = (d as any).variantFields?.length
                      ? (d as any).variantFields
                      : [{ key: 'value', label: (d as any).variantKeyLabel || 'Вариант' }];
                    const valuesOf = (v: any): string[] => (Array.isArray(v.values) && v.values.length ? v.values : [v.value]);
                    const cur = valuesOf(dVariant || d);
                    const pickDim = (fi: number, opt: string) => {
                      const target =
                        dVariants.find((v: any) => valuesOf(v).every((val: string, i: number) => (i === fi ? val === opt : val === cur[i]))) ||
                        dVariants.find((v: any) => valuesOf(v)[fi] === opt);
                      if (target) setDetailsVariant(target);
                    };
                    return (
                      <div style={{ display: 'grid', gap: 10 }}>
                        {dims.map((f: any, fi: number) => {
                          const opts = [...new Set(dVariants.map((v: any) => valuesOf(v)[fi] ?? ''))].filter(Boolean) as string[];
                          if (!opts.length) return null;
                          return (
                            <div key={f.key + fi}>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                                {f.label}
                              </div>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                                {opts.map((opt: string) => {
                                  const active = cur[fi] === opt;
                                  const target =
                                    dVariants.find((v: any) => valuesOf(v).every((val: string, i: number) => (i === fi ? val === opt : val === cur[i]))) ||
                                    dVariants.find((v: any) => valuesOf(v)[fi] === opt);
                                  const out = !dVariants.some((v: any) => valuesOf(v)[fi] === opt && Number(v.stockTotal) > 0);
                                  return (
                                    <button key={opt} type="button" onClick={() => pickDim(fi, opt)}
                                      title={out ? 'Нет в наличии' : target ? `В наличии: ${fmtQty(target.stockTotal)} ${target.unit}` : ''}
                                      style={{
                                        padding: '6px 12px', borderRadius: 10, fontSize: 13, fontWeight: active ? 600 : 500, cursor: 'pointer',
                                        border: active ? '2px solid #007AFF' : '1px solid var(--border-color)',
                                        background: active ? '#007AFF' : 'var(--bg-card)',
                                        color: active ? '#fff' : out ? 'var(--text-muted)' : 'var(--text-primary)',
                                        opacity: out && !active ? 0.65 : 1,
                                      }}>
                                      {opt}{target?.price != null ? ` · ${fmtMoney(target.price)} ₽` : ''}{dims.length === 1 && out ? ' · нет' : ''}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {dMainPrice
                        ? (<>{dDisc && <span style={{ background: '#ef4444', color: '#fff', borderRadius: 6, padding: '2px 8px', fontSize: 13, fontWeight: 700, marginRight: 8 }}>−{dDisc.percent}%</span>}{dDisc ? dDisc.finalPrice.toLocaleString('ru-RU') : fmtMoney(dMainPrice.price)} ₽{dDisc ? <span style={{ textDecoration: 'line-through', fontSize: 15, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 8 }}>{fmtMoney(Number(dMainPrice.price))} ₽</span> : ''}</>)
                        : dVariants.length > 1 && (d as any).variantMinPrice != null
                          ? `от ${fmtMoney((d as any).variantMinPrice)} ₽`
                          : 'Договорная'}
                    </span>
                    {d.kind !== 'service' && (
                      <span style={{ fontSize: 13, fontWeight: 500, color: dEffStock > 0 ? '#16a34a' : 'var(--text-muted)' }}>
                        {dEffStock > 0 ? `В наличии: ${fmtQty(dEffStock)} ${dVariant?.unit || d.unit}` : 'Нет в наличии'}
                      </span>
                    )}
                  </div>
                  {dPrices.length > 1 && (
                    <div style={{ border: '1px solid var(--border-color)', borderRadius: 10, overflow: 'hidden' }}>
                      {dPrices.map((pr: any) => (
                        <div key={pr.priceTypeId} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '7px 12px', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}>
                          <span style={{ color: 'var(--text-muted)' }}>{pr.priceType?.label || 'Цена'}</span>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{pr.priceFrom ? 'от ' : ''}{fmtMoney(pr.price)} ₽</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Склады с нулевым доступным остатком не показываем */}
                  {(dSrc.stocks || []).filter((s: any) => Math.max(Number(s.quantity || 0) - Number(s.reserved || 0), 0) > 0).length > 0 && d.kind !== 'service' && (
                    <div style={{ border: '1px solid var(--border-color)', borderRadius: 10, overflow: 'hidden' }}>
                      {(dSrc.stocks || []).filter((s: any) => Math.max(Number(s.quantity || 0) - Number(s.reserved || 0), 0) > 0).map((s: any) => (
                        <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '7px 12px', fontSize: 13, borderBottom: '1px solid var(--border-color)' }}>
                          <button type="button" onClick={() => setWarehouseInfo(s.warehouse || { name: 'Склад' })}
                            style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', fontSize: 13, textAlign: 'left', color: '#007AFF' }}
                            title="Информация о складе">{s.warehouse?.name || 'Склад'}</button>
                          <span style={{ color: 'var(--text-primary)' }}>
                            доступно <b>{fmtQty(Math.max(s.quantity - (s.reserved || 0), 0))}</b> {d.unit}
                            {(s.reserved || 0) > 0 && <span style={{ color: 'var(--text-muted)' }}> (всего {fmtQty(s.quantity)}, резерв {fmtQty(s.reserved)})</span>}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {dDescription && (
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 6 }}>Описание</div>
                      <div className="rich-text" style={{ fontSize: 14, color: 'var(--text-primary)' }} dangerouslySetInnerHTML={{ __html: safeHtml(dDescription) }} />
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4, flexWrap: 'nowrap', alignItems: 'center' }}>
                    <button style={{ padding: '8px 12px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 14, whiteSpace: 'nowrap' }}
                      onClick={() => setDetails(null)}>Закрыть</button>
                    {d.kind !== 'service' && (
                      <button type="button" className="btn-action" style={{ flex: 1, minWidth: 0, justifyContent: 'center', borderRadius: 12, padding: '10px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}
                        disabled={dEffStock <= 0}
                        onClick={() => { addToReserve(d, dVariant || undefined); setDetails(null); setPaymentMethod('postpone'); setReserveOpen(true); }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                          <path d="M9 12l2 2 4-4"/>
                        </svg>
                        В резерв
                      </button>
                    )}
                    {d.kind === 'service' && d.isSubscription ? (
                      <button type="button" className="btn-action" style={{ flex: 1, minWidth: 0, justifyContent: 'center', whiteSpace: 'nowrap' }}
                        onClick={() => { openSubscribe(d); setDetails(null); }}>
                        Подписаться
                      </button>
                    ) : (
                      <button type="button" className="btn-action-cart" style={{ flex: 1, minWidth: 0, justifyContent: 'center', borderRadius: 12, padding: '10px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}
                        disabled={d.kind !== 'service' && dEffStock <= 0}
                        onClick={() => { addToCart(d, dVariant || undefined); setDetails(null); setCartOpen(true); }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="9" cy="21" r="1"/>
                          <circle cx="20" cy="21" r="1"/>
                          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                        </svg>
                        В корзину
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {cartOpen && createPortal(
        <div className="vitrine-cart-overlay vitrine-checkout-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1200, display: 'flex', justifyContent: 'flex-end' }} onClick={() => setCartOpen(false)}>
          <div className="vitrine-checkout-panel" style={{ height: '100%', maxWidth: '100vw', background: 'var(--bg-hover)', borderLeft: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', boxShadow: '-8px 0 24px rgba(0,0,0,.18)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-card)', flexShrink: 0 }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>Корзина</div>
              <button type="button" onClick={() => setCartOpen(false)} style={{ border: 'none', background: 'transparent', fontSize: 18, cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>✕</button>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* 1. Выбранные товары */}
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 14, background: 'var(--bg-card)', overflow: 'hidden', flexShrink: 0 }}>
                {cartAccHead('items', 'Выбранные товары', cart.length ? `${cart.length} поз.` : 'пусто')}
                {cartAccOpen === 'items' && cartAccBody(
                  !cart.length ? (
                    <div style={{ color: 'var(--text-muted)', fontSize: 14, textAlign: 'center', padding: '8px 0' }}>Корзина пуста. Добавьте товары с витрины.</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {cart.map(i => (
                <div key={i.productId} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid var(--border-color)', borderRadius: 12, padding: 8 }}>
                  <div style={{ width: 48, height: 48, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-hover)', flexShrink: 0, position: 'relative' }}>
                    {i.imageUrl ? <img src={`${origin}${i.imageUrl}`} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>📦</span>}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{fmtMoney(cartLinePrice(i))} ₽ × {fmtQty(i.quantity)} {i.unit} = <b style={{ color: 'var(--text-primary)' }}>{fmtMoney(cartLinePrice(i) * i.quantity)} ₽</b></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      <button type="button" onClick={() => setCart(prev => prev.map(x => (x.productId === i.productId ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))} style={{ width: 24, height: 24, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer' }}>−</button>
                      <span style={{ fontSize: 13, minWidth: 24, textAlign: 'center', color: 'var(--text-primary)' }}>{fmtQty(i.quantity)}</span>
                      <button type="button" onClick={() => setCart(prev => prev.map(x => (x.productId === i.productId ? { ...x, quantity: Math.min(x.maxQty, x.quantity + 1) } : x)))} style={{ width: 24, height: 24, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer' }}>+</button>
                      {i.maxQty !== Number.MAX_SAFE_INTEGER && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>доступно {fmtQty(i.maxQty)}</span>}
                    </div>
                  </div>
                  <button type="button" onClick={() => setCart(prev => prev.filter(x => x.productId !== i.productId))} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 4 }}>✕</button>
                </div>
              ))}
                    </div>
                  )
                )}
              </div>

              {/* 2. Скидки и акции */}
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 14, background: 'var(--bg-card)', overflow: 'hidden', flexShrink: 0 }}>
                {cartAccHead('promo', 'Скидки и акции', promoApplied ? `Промокод ${promoApplied}` : (Number(cartCalc?.discountSum || 0) > 0 ? `Скидка −${fmtMoney(cartCalc.discountSum)} ₽` : 'Промокод и баллы'))}
                {cartAccOpen === 'promo' && cartAccBody(
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Промокод</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={promoInput} onChange={e => setPromoInput(e.target.value.toUpperCase())} placeholder="Введите промокод" style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14, background: 'var(--bg-card)', color: 'var(--text-primary)' }} />
            <button type="button" onClick={() => setPromoApplied(promoInput.trim())} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)', cursor: 'pointer', fontSize: 13 }}>Применить</button>
          </div>
          {cartCalc?.promoError && <div style={{ fontSize: 12, color: '#dc2626' }}>{cartCalc.promoError}</div>}
          {promoApplied && <div style={{ fontSize: 12, color: '#16a34a' }}>Промокод {promoApplied} применён <button type="button" onClick={() => { setPromoApplied(''); setPromoInput(''); }} style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}>✕</button></div>}
                    </div>
                    <div style={{ height: 1, background: 'var(--border-color)' }}/>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Бонусы и кэшбэк</span>
          <div style={{ fontSize: 13, color: 'var(--text-primary)' }}>Баланс кошелька: <b>{fmtMoney(Number(cartCalc?.walletBalance || 0))}</b> балл.</div>
          {Number(cartCalc?.maxSpendPoints || 0) > 0 ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={useAllPoints} onChange={e => setUseAllPoints(e.target.checked)} />
              Списать баллы (макс. {fmtMoney(Number(cartCalc.maxSpendPoints))} балл. — до 50% заказа)
            </label>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Укажите телефон в блоке «Данные покупателя», чтобы использовать свои баллы</div>
          )}
          {cartCalc && Number(cartCalc.cashbackPercent) > 0 && <div style={{ fontSize: 12, color: '#16a34a' }}>Кэшбэк {cartCalc.cashbackPercent}% — вернётся баллами на кошелёк</div>}
                    </div>
                    {cartCalc && Number(cartCalc.discountSum) > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--text-muted)' }}>
                        <span>Скидка по акциям</span>
                        <span><s>{fmtMoney(cartCalc.subtotal)} ₽</s> −{fmtMoney(cartCalc.discountSum)} ₽</span>
                      </div>
                    )}
                    {cartCalc && useAllPoints && Number(cartCalc.maxSpendPoints) > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#16a34a' }}>
                        <span>Оплата баллами</span>
                        <span>−{fmtMoney(Number(cartCalc.maxSpendPoints))} ₽</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* 3. Данные покупателя */}
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 14, background: 'var(--bg-card)', overflow: 'hidden', flexShrink: 0 }}>
                {cartAccHead('buyer', 'Данные покупателя', buyerPhone.trim() || buyerEmail.trim() ? 'заполнено' : 'телефон / email')}
                {cartAccOpen === 'buyer' && cartAccBody(
                  <>
                    <div>
                      <label style={{ ...cartFieldLabel }}>Контакты для заказа и баллов</label>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <input value={buyerName || user?.name || ''} onChange={e => setBuyerName(e.target.value)} placeholder="Имя (необязательно)" style={cartInputSt} />
                        <input value={buyerPhone} onChange={e => setBuyerPhone(e.target.value)} placeholder={user ? 'Телефон' : 'Телефон *'} style={cartInputSt} />
                        <input value={buyerEmail} onChange={e => setBuyerEmail(e.target.value)} placeholder="Email" type="email" style={cartInputSt} />
                        {!user && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            <span style={{ color: '#ef4444', fontWeight: 700 }}>*</span> Телефон обязателен для оформления заказа
                          </div>
                        )}
                      </div>
                    </div>
                    <div>
                      <span style={{ ...cartFieldLabel }}>Способ получения</span>
                      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                        <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, padding: '10px 12px', borderRadius: 10, border: `1px solid ${receiveMode === 'pickup' ? '#007AFF' : 'var(--border-color)'}`, background: receiveMode === 'pickup' ? 'rgba(0,122,255,0.06)' : 'var(--bg-card)', cursor: 'pointer', fontSize: 14, color: 'var(--text-primary)' }}>
                          <input type="radio" name="receive-mode" checked={receiveMode === 'pickup'} onChange={() => setReceiveMode('pickup')} />
                          Самовывоз
                        </label>
                        <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, padding: '10px 12px', borderRadius: 10, border: `1px solid ${receiveMode === 'delivery' ? '#007AFF' : 'var(--border-color)'}`, background: receiveMode === 'delivery' ? 'rgba(0,122,255,0.06)' : 'var(--bg-card)', cursor: 'pointer', fontSize: 14, color: 'var(--text-primary)' }}>
                          <input type="radio" name="receive-mode" checked={receiveMode === 'delivery'} onChange={() => setReceiveMode('delivery')} />
                          Доставка
                        </label>
                      </div>
                      {receiveMode === 'pickup' ? (
                        cartWarehouses.length ? (
                          <>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <select value={effPickupId} disabled={hasServiceInCart} onChange={e => setPickupWarehouseId(e.target.value)} aria-label="Склад самовывоза"
                                style={{ ...cartInputSt, flex: 1, width: 'auto', minWidth: 0, fontSize: 14, opacity: hasServiceInCart ? 0.55 : 1, cursor: hasServiceInCart ? 'not-allowed' : 'pointer' }}>
                                {cartWarehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                              </select>
                              <button type="button" onClick={() => setWarehouseInfoOpen(true)} title="Информация о выбранном складе" aria-label="Информация о выбранном складе"
                                style={{ width: 44, height: 44, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, padding: 0 }}>
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#007AFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <circle cx="12" cy="12" r="10"/>
                                  <line x1="12" y1="16" x2="12" y2="12"/>
                                  <line x1="12" y1="8" x2="12.01" y2="8"/>
                                </svg>
                              </button>
                            </div>
                          </>
                        ) : (
                          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Нет активных складов для самовывоза</div>
                        )
                      ) : (
                        <input value={deliveryAddress} onChange={e => setDeliveryAddress(e.target.value)} placeholder="Адрес доставки" style={cartInputSt} />
                      )}
                    </div>
                    <div>
                      <span style={{ ...cartFieldLabel }}>Комментарий</span>
                      <input value={saleComment} onChange={e => setSaleComment(e.target.value)} placeholder="Комментарий к заказу" style={cartInputSt} />
                    </div>
                  </>
                )}
              </div>

              {/* 4. Способ оплаты */}
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 14, background: 'var(--bg-card)', overflow: 'hidden', flexShrink: 0 }}>
                {cartAccHead('pay', 'Способ оплаты', ({
                  tochka: 'Онлайн-оплата', invoice: 'Счёт на организацию', cash: 'Наличными при получении',
                  card: 'Картой при получении', postpone: 'После подтверждения',
                } as Record<string, string>)[paymentMethod] || 'Выбрать')}
                {cartAccOpen === 'pay' && cartAccBody(
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {(user ? [
                        ['tochka', 'Онлайн-оплата', 'Карта, СБП, T-Pay, Долями через банк'],
                        ['invoice', 'Счёт на организацию', 'Безналичный расчёт по выставленному счёту'],
                        ['cash', 'Наличными при получении', 'Оплата наличными в магазине или курьеру'],
                      ] : [
                        ['cash', 'Наличными при получении', 'В магазине или курьеру при получении заказа'],
                        ['tochka', 'Онлайн-оплата (карта, СБП, T-Pay, Долями через банк)', 'Оплата на защищённой странице банка сразу после оформления'],
                        ['invoice', 'Счёт на организацию', 'Безналичный расчёт по выставленному счёту'],
                        ['postpone', 'После подтверждения заказа', 'Менеджер свяжется с вами для согласования заказа и оплаты'],
                      ]).map(([val, lbl, sub]) => {
                        const active = paymentMethod === val;
                        return (
                          <button key={val} type="button" onClick={() => setPaymentMethod(val as any)}
                            style={{ display: 'flex', alignItems: 'flex-start', gap: 10, textAlign: 'left', padding: '11px 12px', borderRadius: 12, border: active ? '1.5px solid #007AFF' : '1px solid var(--border-color)', background: active ? 'rgba(0,122,255,0.07)' : 'var(--bg-card)', cursor: 'pointer', width: '100%' }}>
                            <span style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${active ? '#007AFF' : 'var(--text-muted)'}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1 }}>
                              {active && <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#007AFF' }}/>}
                            </span>
                            <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{lbl}</span>
                              <span style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.35 }}>{sub}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>

                  </>
                )}
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-color)', padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))', background: 'var(--bg-card)', display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0 }}>
              {saleError && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13, color: '#ef4444', background: 'rgba(239,68,68,0.08)', padding: '8px 12px', borderRadius: 10 }}>
                  <span>{saleError}</span>
                  <button type="button" onClick={() => setSaleError('')} aria-label="Скрыть ошибку" style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', fontSize: 15, padding: 0 }}>✕</button>
                </div>
              )}
              {saleOk && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13, color: '#16a34a', background: 'rgba(22,163,74,0.1)', padding: '8px 12px', borderRadius: 10 }}>
                  <span>{saleOk}</span>
                  <button type="button" onClick={() => setSaleOk('')} aria-label="Скрыть сообщение" style={{ border: 'none', background: 'transparent', color: '#16a34a', cursor: 'pointer', fontSize: 15, padding: 0 }}>✕</button>
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>Итого к оплате</span>
                <span style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)' }}>{fmtMoney(cartCalc ? Math.max(0, cartCalc.totalBeforePoints - (useAllPoints ? Number(cartCalc.maxSpendPoints || 0) : 0)) : cartTotal)} ₽</span>
              </div>
              {paySale ? (
                // Заказ создан — вместо «Оформить заказ» показываем оплату
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button type="button" onClick={() => payOnline()} disabled={paying} className="btn-action-cart"
                    style={{ width: '100%', justifyContent: 'center', padding: '10px 16px', fontWeight: 600, cursor: paying ? 'default' : 'pointer', opacity: paying ? 0.7 : 1 }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2" y="5" width="20" height="14" rx="2"/>
                      <path d="M2 10h20"/>
                    </svg>
                    {paying ? 'Создание платежа...' : 'Перейти к оплате'}
                  </button>
                  {payError && <div style={{ fontSize: 12, color: '#dc2626' }}>{payError}</div>}
                  <button type="button" onClick={() => { setPaySale(null); }} style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', alignSelf: 'center' }}>
                    Закрыть (оплатить позже из списка продаж)
                  </button>
                </div>
              ) : (
                <button disabled={savingSale || !cart.length} onClick={checkout} className="btn-action-cart" style={{ width: '100%', justifyContent: 'center', padding: '10px 16px', fontWeight: 600, opacity: savingSale || !cart.length ? 0.6 : 1, cursor: savingSale || !cart.length ? 'not-allowed' : 'pointer' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="9" cy="21" r="1"/>
                    <circle cx="20" cy="21" r="1"/>
                    <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                  </svg>
                  {savingSale ? 'Оформление...' : 'Оформить заказ'}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {warehouseInfoOpen && createPortal(
        <div onClick={() => setWarehouseInfoOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, maxHeight: '85dvh', overflowY: 'auto', background: 'var(--bg-card)', color: 'var(--text-primary)', borderRadius: 18, padding: 20, boxShadow: '0 24px 60px rgba(0,0,0,0.35)', border: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Информация о складе</div>
              <button type="button" onClick={() => setWarehouseInfoOpen(false)} aria-label="Закрыть" style={{ border: 'none', background: 'transparent', fontSize: 20, cursor: 'pointer', color: 'var(--text-muted)', lineHeight: 1, padding: 2 }}>✕</button>
            </div>
            {(() => {
              const w = cartWarehouses.find(x => x.id === effPickupId) || pickupWarehouses.find(x => x.id === effPickupId);
              if (!w) return <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>Склад не выбран</div>;
              const plainAddr = String(w.address || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.25 }}>{w.name}</div>
                  {!!w.address && (
                    <div>
                      <div style={{ ...cartFieldLabel }}>Адрес</div>
                      <div className="rich-text" style={{ fontSize: 14, lineHeight: 1.45, color: 'var(--text-primary)' }} dangerouslySetInnerHTML={{ __html: safeHtml(w.address) }} />
                    </div>
                  )}
                  {!!w.workSchedule && (
                    <div>
                      <div style={{ ...cartFieldLabel }}>График работы</div>
                      <div className="rich-text" style={{ fontSize: 14, lineHeight: 1.45, color: 'var(--text-primary)' }} dangerouslySetInnerHTML={{ __html: safeHtml(w.workSchedule) }} />
                    </div>
                  )}
                  {!!w.phone && (
                    <div>
                      <div style={{ ...cartFieldLabel }}>Телефон</div>
                      <a href={'tel:' + String(w.phone).replace(/[^\d+]/g, '')} style={{ fontSize: 16, fontWeight: 600, color: '#007AFF', textDecoration: 'none' }}>{w.phone}</a>
                    </div>
                  )}
                  {!!plainAddr && (
                    <a href={'https://yandex.ru/maps/?text=' + encodeURIComponent(plainAddr)} target="_blank" rel="noopener noreferrer"
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4, padding: '12px 14px', borderRadius: 12, border: '1px solid rgba(0,122,255,0.35)', background: 'rgba(0,122,255,0.08)', color: '#007AFF', fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>
                      Построить маршрут на карте ↗
                    </a>
                  )}
                </div>
              );
            })()}
          </div>
        </div>,
        document.body,
      )}



      {subscribeProduct && (
        <div className="vitrine-cart-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 210, display: 'flex', justifyContent: 'flex-end' }} onClick={() => { setSubscribeOk(''); setSubscribeProduct(null); }}>
          <div className="vitrine-cart" style={{ height: '100%', background: 'var(--bg-card)', borderLeft: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', boxShadow: '-8px 0 24px rgba(0,0,0,.15)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Оформление подписки</div>
              <button type="button" onClick={() => { setSubscribeOk(''); setSubscribeProduct(null); }} style={{ border: 'none', background: 'transparent', fontSize: 15, cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>✕</button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {subscribeOk ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
                  <div style={{ color: '#16a34a', fontSize: 14 }}>{subscribeOk}</div>
                  <button type="button" onClick={() => { setSubscribeOk(''); setSubscribeProduct(null); }} style={{ padding: '10px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
                    Закрыть
                  </button>
                </div>
              ) : (<>
              <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{subscribeProduct.name}</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                  {subscribePrice(subscribeProduct) > 0 ? `${fmtMoney(subscribePrice(subscribeProduct))} ₽ за период` : 'Цена по запросу'}
                </div>
              </div>
              <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                Период оплаты
                <select value={subscribePeriod} onChange={e => setSubscribePeriod(e.target.value as any)} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 14 }}>
                  <option value="month">Месяц</option>
                  <option value="year">Год</option>
                </select>
              </label>
              {!isUserRole && (
                <select value={contactId} onChange={e => setContactId(e.target.value)} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 14 }}>
                  <option value="">— Контрагент —</option>
                  {contacts.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              <input value={subscribeComment} onChange={e => setSubscribeComment(e.target.value)} placeholder="Комментарий" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 14 }} />
              {subscribeError && <div style={{ color: '#ef4444', fontSize: 13 }}>{subscribeError}</div>}
              {subscribeOk && <div style={{ color: '#16a34a', fontSize: 13 }}>{subscribeOk}</div>}
              <button disabled={savingSubscribe} onClick={submitSubscribe} style={{ padding: '10px 16px', borderRadius: 12, border: 'none', background: savingSubscribe ? 'var(--bg-hover)' : '#1a1a1a', color: savingSubscribe ? 'var(--text-muted)' : '#fff', fontSize: 14, fontWeight: 600, cursor: savingSubscribe ? 'not-allowed' : 'pointer' }}>
                {savingSubscribe ? 'Оформление...' : 'Оформить подписку'}
              </button>
              </>)}
            </div>
          </div>
        </div>
      )}

      {reserveOpen && (
        <div className="vitrine-cart-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 210, display: 'flex', justifyContent: 'flex-end' }} onClick={() => setReserveOpen(false)}>
          <div className="vitrine-cart" style={{ height: '100%', background: 'var(--bg-card)', borderLeft: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', boxShadow: '-8px 0 24px rgba(0,0,0,.15)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>В резерве</div>
              <button type="button" onClick={() => setReserveOpen(false)} style={{ border: 'none', background: 'transparent', fontSize: 15, cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>✕</button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {!reserveList.length && !saveOk && <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>Список резерва пуст. Добавьте товары с витрины кнопкой «В резерв».</div>}
              {reserveList.map(i => (
                <div key={i.productId} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid var(--border-color)', borderRadius: 12, padding: 8 }}>
                  <div style={{ width: 48, height: 48, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-hover)', flexShrink: 0, position: 'relative' }}>
                    {i.imageUrl ? <img src={`${origin}${i.imageUrl}`} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>📦</span>}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{fmtMoney(effPrice(i))} ₽ × {fmtQty(i.quantity)} {i.unit} = <b style={{ color: 'var(--text-primary)' }}>{fmtMoney(effPrice(i) * i.quantity)} ₽</b></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      <button type="button" onClick={() => setReserveList(prev => prev.map(x => (x.productId === i.productId ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))} style={{ width: 24, height: 24, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer' }}>−</button>
                      <span style={{ fontSize: 13, minWidth: 24, textAlign: 'center', color: 'var(--text-primary)' }}>{fmtQty(i.quantity)}</span>
                      <button type="button" onClick={() => setReserveList(prev => prev.map(x => (x.productId === i.productId ? { ...x, quantity: Math.min(x.maxQty, x.quantity + 1) } : x)))} style={{ width: 24, height: 24, borderRadius: 6, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', cursor: 'pointer' }}>+</button>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>доступно {fmtQty(i.maxQty)}</span>
                    </div>
                  </div>
                  <button type="button" onClick={() => setReserveList(prev => prev.filter(x => x.productId !== i.productId))} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 4 }}>✕</button>
                </div>
              ))}
            </div>
            <div style={{ borderTop: '1px solid var(--border-color)', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                <span>Итого</span><span>{fmtMoney(reserveTotal)} ₽</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Заказчик</span>
                {isUserRole ? (
                  <input value={user?.name || ''} readOnly title="Заказ оформляется на вас — ваше ФИО будет указано как контрагент" style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)', color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
                ) : (
                  <div ref={reserveContactDdRef} style={{ position: 'relative' }}>
                    <input value={reserveContactQuery} placeholder="Поиск контакта..."
                      onChange={(e) => { setReserveContactQuery(e.target.value); setShowReserveContactDd(true); if (!e.target.value) setReserveContactId(''); }}
                      onFocus={() => setShowReserveContactDd(true)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
                    {reserveContactId && (
                      <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>
                        Выбрано: {contacts.find((c: any) => c.id === reserveContactId)?.name || '—'}
                      </div>
                    )}
                    {showReserveContactDd && (
                      <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, maxHeight: 200, overflow: 'auto', zIndex: 300, boxShadow: '0 4px 20px rgba(0,0,0,0.1)' }}>
                        {filteredReserveContacts.length === 0 ? (
                          <div style={{ padding: 10, fontSize: 13, color: 'var(--text-muted)' }}>Ничего не найдено</div>
                        ) : (
                          filteredReserveContacts.map((c: any) => (
                            <div key={c.id}
                              onMouseDown={(e) => { e.preventDefault(); setReserveContactId(c.id); setReserveContactQuery(c.name); setShowReserveContactDd(false); }}
                              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; }}
                              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                              style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)' }}>
                              {c.name}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Способ оплаты</span>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  {([
                    ['postpone', 'Отложить'],
                    ['invoice', 'Запросить счёт'],
                  ] as const).map(([val, lbl]) => (
                    <button key={val} type="button" onClick={() => setPaymentMethod(val as any)}
                      className={paymentMethod === val ? 'btn-action' : undefined}
                      style={{ flex: 1, justifyContent: 'center', borderRadius: 12, padding: '10px 12px', fontWeight: paymentMethod === val ? 600 : 400, whiteSpace: 'nowrap', border: paymentMethod === val ? 'none' : '1px solid var(--border-color)', background: paymentMethod === val ? undefined : 'var(--bg-card)', color: paymentMethod === val ? '#fff' : 'var(--text-primary)', cursor: 'pointer' }}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Комментарий</span>
                <input value={reserveComment} onChange={e => setReserveComment(e.target.value)} placeholder="Комментарий" style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 14, outline: 'none' }} />
              </div>
              {saveError && <div style={{ color: '#ef4444', fontSize: 13 }}>{saveError}</div>}
              {saveOk && <div style={{ color: '#16a34a', fontSize: 13 }}>{saveOk}</div>}
              <button type="button" className="btn-action-cart" disabled={saving || !reserveList.length} onClick={saveReserve}
                style={{ width: '100%', justifyContent: 'center', padding: '10px 16px', fontWeight: 600, opacity: saving || !reserveList.length ? 0.6 : 1, cursor: saving || !reserveList.length ? 'not-allowed' : 'pointer' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                  <path d="M9 12l2 2 4-4"/>
                </svg>
                {saving ? 'Сохранение...' : 'Создать резерв'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Список избранных товаров — выезжающая панель как у корзины/резерва, товары сгруппированы по группам */}
      {favoritesOpen && (
        <div className="vitrine-cart-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 210, display: 'flex', justifyContent: 'flex-end' }} onClick={() => setFavoritesOpen(false)}>
          <div className="vitrine-cart vitrine-fav-panel" style={{ height: '100%', background: 'var(--bg-card)', borderLeft: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', boxShadow: '-8px 0 24px rgba(0,0,0,.15)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Избранное{favGroups.length > 0 && <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}> ({favGroups.reduce((s: number, g: any) => s + g.items.length, 0)})</span>}</div>
              <button type="button" onClick={() => setFavoritesOpen(false)} style={{ border: 'none', background: 'transparent', fontSize: 15, cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>✕</button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {!favGroups.length && <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>В избранном пока пусто. Отмечайте товары звёздочкой на карточке и выбирайте группу.</div>}
              {favGroups.map((g: any) => (
                <div key={g.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {/* Заголовок группы: сворачивание/разворачивание, название, отметка «Передано от…», действия */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button type="button" onClick={() => toggleGroupExpanded(g.id)} title={!expandedGroups.has(g.id) ? 'Развернуть группу' : 'Свернуть группу'}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, border: 'none', background: 'transparent', cursor: 'pointer', padding: '2px 4px 2px 0', minWidth: 0, flex: 1 }}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                        style={{ flexShrink: 0, transform: !expandedGroups.has(g.id) ? 'rotate(-90deg)' : 'none', transition: 'transform 0.15s' }}>
                        <polyline points="6 9 12 15 18 9"/>
                      </svg>
                      <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>({g.items.length})</span>
                      {g.sharedByName && (
                        <span title="Группа передана от другого пользователя" style={{ fontSize: 11, color: '#d97706', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)', borderRadius: 10, padding: '1px 8px', flexShrink: 0 }}>Передано от {g.sharedByName}</span>
                      )}
                    </button>
                    <div style={{ marginLeft: 'auto', display: 'flex', gap: 4, flexShrink: 0 }}>
                      <button type="button" title="Передать группу по ссылке другому пользователю"
                        onClick={() => openShare(g)}
                        style={{ width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>
                        </svg>
                      </button>
                      <button type="button" title="Удалить группу"
                        onClick={() => { if (window.confirm(`Удалить группу «${g.name}» вместе с товарами?`)) api.favorites.deleteGroup(g.id).then(setFavGroups).catch(() => {}); }}
                        style={{ width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}>✕</button>
                    </div>
                  </div>
                  {!!expandedGroups.has(g.id) && !g.items.length && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>В группе нет товаров.</div>}
                  {!!expandedGroups.has(g.id) && g.items.map((item: any) => {
                    const p = item.product;
                    if (!p) return null;
                    const price = favPrice(p);
                    const inStock = favInStock(p);
                    const image = (p.images || [])[0];
                    return (
                      <div key={item.id} style={{ display: 'flex', gap: 10, alignItems: 'center', border: '1px solid var(--border-color)', borderRadius: 12, padding: 8, cursor: 'pointer' }}
                        onClick={() => { setFavoritesOpen(false); openDetails(p); }}>
                        <div style={{ width: 48, height: 48, borderRadius: 8, overflow: 'hidden', background: 'var(--bg-hover)', flexShrink: 0, position: 'relative' }}>
                          {image ? <img src={`${origin}${image.url}`} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>📦</span>}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {price && Number(price.price) > 0 ? (<span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>{(price as any).discountPercent > 0 && <span style={{ background: "#ef4444", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11, fontWeight: 700 }}>−{(price as any).discountPercent}%</span>}<span>{price.priceFrom ? "от " : ""}{fmtMoney(price.price)} ₽</span>{(price as any).oldPrice && <span style={{ textDecoration: "line-through", fontWeight: 400, fontSize: 12, color: "var(--text-muted)" }}>{fmtMoney((price as any).oldPrice)} ₽</span>}</span>) : "Договорная"}
                            {p.kind !== 'service' && (inStock > 0 ? ` · в наличии: ${fmtQty(inStock)} ${p.unit}` : ' · нет в наличии')}
                          </div>
                        </div>
                        {p.kind !== 'service' && inStock > 0 && (
                          <button type="button" className="btn-cart" title="В корзину" aria-label="В корзину"
                            style={{ flexShrink: 0 }}
                            onClick={(e) => { e.stopPropagation(); addToCart(p); }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                            </svg>
                          </button>
                        )}
                        {/* Резерв — рядом с корзиной, тот же зелёный стиль .btn-reserve, что и на карточках витрины */}
                        {p.kind !== 'service' && inStock > 0 && (
                          <button type="button" className="btn-reserve" title="В резерв" aria-label="В резерв"
                            style={{ flexShrink: 0, flex: '0 0 auto', padding: 8 }}
                            onClick={(e) => { e.stopPropagation(); addToReserve(p); }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                              <path fillRule="evenodd" clipRule="evenodd" d="M17 3.8H7C5.78497 3.8 4.8 4.78497 4.8 6V15.7647C4.8 16.574 5.24438 17.318 5.95698 17.7017L10.957 20.394C11.6081 20.7446 12.3919 20.7446 13.043 20.394L18.043 17.7017C18.7556 17.318 19.2 16.574 19.2 15.7647V6C19.2 4.78497 18.215 3.8 17 3.8ZM7 2C4.79086 2 3 3.79086 3 6V15.7647C3 17.2362 3.80796 18.5889 5.1036 19.2866L10.1036 21.9789C11.2875 22.6164 12.7125 22.6164 13.8964 21.9789L18.8964 19.2866C20.192 18.5889 21 17.2362 21 15.7647V6C21 3.79086 19.2091 2 17 2H7Z" fill="currentColor"/>
                              <path fillRule="evenodd" clipRule="evenodd" d="M16.7248 8.63051C17.0763 8.98198 17.0763 9.55183 16.7248 9.9033L11.7627 14.8654C11.4113 15.2169 10.8414 15.2169 10.4899 14.8654L7.81839 12.1939C7.46692 11.8424 7.46691 11.2726 7.81839 10.9211C8.16986 10.5696 8.7397 10.5696 9.09118 10.9211L11.1263 12.9562L15.4521 8.63051C15.8035 8.27904 16.3734 8.27904 16.7248 8.63051Z" fill="currentColor"/>
                            </svg>
                          </button>
                        )}
                        <button type="button" onClick={(e) => { e.stopPropagation(); api.favorites.removeItem(g.id, p.id).then(setFavGroups).catch(() => {}); }} title="Убрать из избранного"
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#f59e0b', fontSize: 14, padding: 4, flexShrink: 0 }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="#f59e0b" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                          </svg>
                        </button>
                      </div>
                    );
                  })}
                  {!!expandedGroups.has(g.id) && g.items.length > 0 && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="btn-action-cart" onClick={() => { g.items.forEach((i: any) => i.product && addToCart(i.product)); }}
                        style={{ padding: '6px 14px', fontWeight: 600, fontSize: 13 }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                        </svg>
                        Все в корзину ({g.items.length})
                      </button>
                      {/* Зелёный «Все в резерв» — тот же .btn-action, что и у карточек; только товары в наличии */}
                      <button type="button" className="btn-action" onClick={() => { g.items.forEach((i: any) => { const p = i.product; if (p && p.kind !== 'service' && favInStock(p) > 0) addToReserve(p); }); }}
                        style={{ padding: '6px 14px', fontWeight: 600, fontSize: 13 }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                          <path fillRule="evenodd" clipRule="evenodd" d="M17 3.8H7C5.78497 3.8 4.8 4.78497 4.8 6V15.7647C4.8 16.574 5.24438 17.318 5.95698 17.7017L10.957 20.394C11.6081 20.7446 12.3919 20.7446 13.043 20.394L18.043 17.7017C18.7556 17.318 19.2 16.574 19.2 15.7647V6C19.2 4.78497 18.215 3.8 17 3.8ZM7 2C4.79086 2 3 3.79086 3 6V15.7647C3 17.2362 3.80796 18.5889 5.1036 19.2866L10.1036 21.9789C11.2875 22.6164 12.7125 22.6164 13.8964 21.9789L18.8964 19.2866C20.192 18.5889 21 17.2362 21 15.7647V6C21 3.79086 19.2091 2 17 2H7Z" fill="currentColor"/>
                          <path fillRule="evenodd" clipRule="evenodd" d="M16.7248 8.63051C17.0763 8.98198 17.0763 9.55183 16.7248 9.9033L11.7627 14.8654C11.4113 15.2169 10.8414 15.2169 10.4899 14.8654L7.81839 12.1939C7.46692 11.8424 7.46691 11.2726 7.81839 10.9211C8.16986 10.5696 8.7397 10.5696 9.09118 10.9211L11.1263 12.9562L15.4521 8.63051C15.8035 8.27904 16.3734 8.27904 16.7248 8.63051Z" fill="currentColor"/>
                        </svg>
                        Все в резерв ({g.items.length})
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Модальное окно: выбор группы избранного при добавлении товара */}
      {favoritePick && (
        <div className="vitrine-details-overlay reserve-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setFavoritePick(null)}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 14, padding: 20, width: '100%', maxWidth: 440, border: '1px solid var(--border-color)' }}
            onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Добавить в избранное</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{favoritePick.name}</div>
            {favGroups.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Выберите группу</span>
                {favGroups.map((g: any) => (
                  <button key={g.id} type="button" onClick={() => setFavoritePickGroupId(g.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, textAlign: 'left', cursor: 'pointer', fontSize: 14,
                      border: favoritePickGroupId === g.id ? '1px solid #f59e0b' : '1px solid var(--border-color)',
                      background: favoritePickGroupId === g.id ? 'rgba(245,158,11,0.08)' : 'var(--bg-card)',
                      color: 'var(--text-primary)' }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill={favoritePickGroupId === g.id ? '#f59e0b' : 'none'} stroke={favoritePickGroupId === g.id ? '#f59e0b' : 'var(--text-muted)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{g.items.length}</span>
                  </button>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{favGroups.length > 0 ? '…или создайте новую группу' : 'Назовите первую группу'}</span>
              <input value={favoriteNewGroupName} onChange={e => { setFavoriteNewGroupName(e.target.value); if (e.target.value.trim()) setFavoritePickGroupId(''); }}
                placeholder="Новая группа" maxLength={100}
                style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box', width: '100%' }} />
            </div>
            {favoriteError && <div style={{ color: '#ef4444', fontSize: 13, marginBottom: 10 }}>{favoriteError}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => setFavoritePick(null)} className="btn-reserve"
                style={{ flex: 1, justifyContent: 'center', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                Отмена
              </button>
              <button type="button" className="btn-action-cart" disabled={favoriteSaving || (!favoritePickGroupId && !favoriteNewGroupName.trim())}
                onClick={confirmAddToFavorites}
                style={{ flex: 2, justifyContent: 'center', padding: '10px 16px', fontWeight: 600, opacity: favoriteSaving || (!favoritePickGroupId && !favoriteNewGroupName.trim()) ? 0.6 : 1 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="#f59e0b" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
                {favoriteSaving ? 'Сохранение...' : 'Добавить'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Модальное окно: передача группы по ссылке-приглашению */}
      {shareTarget && (
        <div className="vitrine-details-overlay reserve-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setShareTarget(null)}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 14, padding: 20, width: '100%', maxWidth: 480, border: '1px solid var(--border-color)' }}
            onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>Передать группу «{shareTarget.name}»</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
              Отправьте ссылку любому пользователю CRM. Он сможет посмотреть группу и принять её копию с отметкой «Передано от {user?.name || 'вас'}» в своё избранное.
            </div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <input readOnly value={shareUrl} onFocus={(e) => e.target.select()} placeholder={shareLoading ? 'Создание ссылки...' : ''}
                style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)', color: 'var(--text-primary)', fontSize: 13, outline: 'none', boxSizing: 'border-box' }} />
              <button type="button" className="btn-action-cart" disabled={shareLoading || !shareUrl} onClick={copyShareUrl}
                style={{ padding: '8px 16px', fontWeight: 600, opacity: shareLoading || !shareUrl ? 0.6 : 1 }}>
                {shareCopied ? 'Скопировано!' : 'Копировать'}
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <button type="button" disabled={shareLoading} onClick={renewShareUrl}
                style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer', opacity: shareLoading ? 0.6 : 1 }}>
                Обновить ссылку
              </button>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>старая ссылка перестанет работать</span>
            </div>
            {shareOk && <div style={{ color: '#ef4444', fontSize: 13, marginBottom: 10 }}>{shareOk}</div>}
            <button type="button" onClick={() => setShareTarget(null)} className="btn-reserve"
              style={{ width: '100%', justifyContent: 'center', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
              Закрыть
            </button>
          </div>
        </div>
      )}

      {warehouseInfo && (
        <WarehouseInfoModal warehouse={warehouseInfo} onClose={() => setWarehouseInfo(null)} />
      )}

    </>
  );
}


/* ---------- Промо-карточка с интерактивным 3D-наклоном за курсором ---------- */
const TILT_MAX = 8; // максимальный угол наклона, градусы

function PromoBlockCard({ block: b, spanStyle, onOpen }: { block: PromoBlock; spanStyle: React.CSSProperties; onOpen: () => void }) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50, hover: false });

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;   // 0..1 слева направо
    const py = (e.clientY - r.top) / r.height;   // 0..1 сверху вниз
    setTilt({
      ry: (px - 0.5) * 2 * TILT_MAX,
      rx: (0.5 - py) * 2 * TILT_MAX,
      gx: px * 100,
      gy: py * 100,
      hover: true,
    });
  };

  const onLeave = () => setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, hover: false });

  // Тень усиливается и смещается по направлению наклона — эффект «парения» над сеткой
  const shadow = tilt.hover
    ? `0 ${18 + Math.abs(tilt.rx)}px ${42 + Math.abs(tilt.ry)}px rgba(0,0,0,.45), 0 4px 12px rgba(0,0,0,.3)`
    : '0 2px 8px rgba(0,0,0,.18)';

  return (
    <div
      onClick={onOpen}
      onMouseMove={onMove}
      onMouseLeave={onLeave}
      style={{
        ...spanStyle,
        position: 'relative',
        borderRadius: 12,
        overflow: 'hidden',
        cursor: b.categoryId ? 'pointer' : 'default',
        background: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        transformStyle: 'preserve-3d',
        willChange: 'transform',
        zIndex: tilt.hover ? 2 : 1,
        boxShadow: shadow,
        transform: tilt.hover
          ? `perspective(800px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale3d(1.03, 1.03, 1.03)`
          : 'perspective(800px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)',
        transition: tilt.hover ? 'transform .12s ease-out, box-shadow .12s ease-out' : 'transform .5s ease, box-shadow .5s ease',
      }}
    >
      {b.imageUrl
        ? <img src={b.imageUrl} alt={b.title} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
        : <div style={{ position: 'absolute', inset: 0, background: 'var(--bg-hover)' }} />}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,.78) 100%)' }} />
      {/* Блик, следующий за курсором — усиливает ощущение объёма */}
      <div style={{
        position: 'absolute', inset: 0,
        background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,.18), rgba(255,255,255,0) 55%)`,
        opacity: tilt.hover ? 1 : 0,
        transition: tilt.hover ? 'opacity .12s ease-out' : 'opacity .5s ease',
        pointerEvents: 'none',
      }} />
      {/* Текст слева, кнопка справа (flex-раскладка нижнего оверлея) */}
      <div style={{ position: 'absolute', left: 16, right: 16, bottom: 14, color: '#fff', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{b.title}</div>
          {b.subtitle && <div style={{ fontSize: 13, opacity: .85, marginTop: 4 }}>{b.subtitle}</div>}
        </div>
        {/* Стиль кнопки: green — как «В резерв» (.btn-reserve), blue — как «В корзину» (.btn-cart) */}
        <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }}
          className={b.buttonStyle === 'green' ? 'btn-reserve' : 'btn-cart'}
          style={{ flexShrink: 0, padding: '6px 14px', borderRadius: 8, fontSize: 13 }}>
          {b.buttonText || 'Подробнее'}
        </button>
      </div>
    </div>
  );
}

/* ---------- Промо-мозаика раздела «Каталог» ---------- */
function PromoMosaic({ onOpenCategory }: { onOpenCategory: (id: string) => void }) {
  const [blocks, setBlocks] = useState<PromoBlock[]>([]);

  useEffect(() => {
    api.promoBlocks.list().then(setBlocks).catch(() => setBlocks([]));
  }, []);

  // Размеры блоков в сетке: big = 2×2, wide = 2×1, square = 1×1
  const span = (f: string): React.CSSProperties =>
    f === 'big' ? { gridColumn: 'span 2', gridRow: 'span 2' } : f === 'wide' ? { gridColumn: 'span 2' } : {};

  const open = (b: PromoBlock) => { if (b.categoryId) onOpenCategory(b.categoryId); };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gridAutoRows: '170px', gap: 16, padding: '2px' }}>
        {blocks.map(b => (
          <PromoBlockCard key={b.id} block={b} spanStyle={span(b.format)} onOpen={() => open(b)} />
        ))}
      </div>
      {!blocks.length && (
        <div style={{ padding: 24, color: 'var(--text-muted)', fontSize: 14 }}>
          Промо-блоки не добавлены — настройте их в «Системных настройках».
        </div>
      )}
    </div>
  );
}

/* ---------- Информация о складе: карта (2ГИС/Яндекс), адрес, график работы, телефон ---------- */
const externalScriptCache = new Map<string, Promise<boolean>>();

function loadExternalScript(src: string): Promise<boolean> {
  const cached = externalScriptCache.get(src);
  if (cached) return cached;
  const promise = new Promise<boolean>((resolve) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => resolve(true);
    el.onerror = () => resolve(false);
    document.head.appendChild(el);
  });
  externalScriptCache.set(src, promise);
  return promise;
}

function stripHtml(html: string): string {
  const d = document.createElement('div');
  d.innerHTML = html;
  return (d.textContent || '').trim();
}

function WarehouseInfoModal({ warehouse, onClose }: { warehouse: any; onClose: () => void }) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapState, setMapState] = useState<'loading' | 'ok' | 'none'>('loading');
  const addressPlain = stripHtml(warehouse.address || '');

  useEffect(() => {
    let cancelled = false;
    let mapInstance: any = null;
    const init = async () => {
      try {
        if (!addressPlain) { setMapState('none'); return; }
        const res = await fetch('/api/products/meta/map-config');
        if (!res.ok) { setMapState('none'); return; }
        const cfg = await res.json();
        if (cancelled) return;
        if (cfg.provider === 'dgis' && cfg.apiKey) {
          const ok = await loadExternalScript('https://mapgl.2gis.com/api/js/v1?key=' + encodeURIComponent(cfg.apiKey));
          if (cancelled || !ok || !(window as any).mapgl) { setMapState('none'); return; }
          const geo = await fetch('https://catalog.api.2gis.com/3.0/items/geocode?q=' + encodeURIComponent(addressPlain) + '&key=' + encodeURIComponent(cfg.apiKey) + '&fields=items.point')
            .then((r) => r.json()).catch(() => null);
          const point = geo?.result?.items?.[0]?.point;
          if (cancelled || !point || !mapRef.current) { setMapState('none'); return; }
          mapInstance = new (window as any).mapgl.Map(mapRef.current, { center: [point.lon, point.lat], zoom: 15, key: cfg.apiKey });
          new (window as any).mapgl.Marker(mapInstance, { coordinates: [point.lon, point.lat] });
          setMapState('ok');
        } else if (cfg.provider === 'yandex' && cfg.apiKey) {
          const ok = await loadExternalScript('https://api-maps.yandex.ru/2.1/?apikey=' + encodeURIComponent(cfg.apiKey) + '&lang=ru_RU');
          if (cancelled || !ok || !(window as any).ymaps) { setMapState('none'); return; }
          (window as any).ymaps.ready(async () => {
            if (cancelled) return;
            try {
              const result = await (window as any).ymaps.geocode(addressPlain);
              const first = result.geoObjects.get(0);
              if (!first || !mapRef.current) { setMapState('none'); return; }
              const coords = first.geometry.getCoordinates();
              mapInstance = new (window as any).ymaps.Map(mapRef.current, { center: coords, zoom: 15, controls: ['zoomControl'] });
              mapInstance.geoObjects.add(new (window as any).ymaps.Placemark(coords));
              setMapState('ok');
            } catch {
              if (!cancelled) setMapState('none');
            }
          });
        } else {
          setMapState('none');
        }
      } catch {
        if (!cancelled) setMapState('none');
      }
    };
    init();
    return () => {
      cancelled = true;
      if (mapInstance && typeof mapInstance.destroy === 'function') {
        try { mapInstance.destroy(); } catch { /* ignore */ }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasAny = !!(addressPlain || stripHtml(warehouse.workSchedule || '') || (warehouse.phone || '').trim());
  const rowLabel: React.CSSProperties = { fontSize: 13, color: 'var(--text-muted)', marginBottom: 2 };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onClick={onClose}>
      <div style={{ background: 'var(--bg-card)', borderRadius: 14, padding: 20, width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto', border: '1px solid var(--border-color)' }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>{warehouse.name || 'Склад'}</div>
          <button type="button" onClick={onClose}
            style={{ border: 'none', background: 'transparent', fontSize: 15, cursor: 'pointer', color: 'var(--text-muted)', padding: 4, flexShrink: 0 }}>✕</button>
        </div>
        {mapState === 'ok' && (
          <div ref={mapRef} style={{ width: '100%', height: 240, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border-color)', marginBottom: 14 }} />
        )}
        {mapState === 'loading' && (
          <div style={{ height: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 13, marginBottom: 14 }}>
            Загрузка карты…
          </div>
        )}
        {!hasAny ? (
          <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>Информация о складе не заполнена — укажите адрес, график работы и телефон в «Управление складами».</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!!warehouse.address && (
              <div>
                <div style={rowLabel}>Адрес</div>
                <div className="rich-text" style={{ fontSize: 14, color: 'var(--text-primary)' }} dangerouslySetInnerHTML={{ __html: safeHtml(warehouse.address) }} />
              </div>
            )}
            {!!stripHtml(warehouse.workSchedule || '') && (
              <div>
                <div style={rowLabel}>График работы</div>
                <div className="rich-text" style={{ fontSize: 14, color: 'var(--text-primary)' }} dangerouslySetInnerHTML={{ __html: safeHtml(warehouse.workSchedule || '') }} />
              </div>
            )}
            {!!(warehouse.phone || '').trim() && (
              <div>
                <div style={rowLabel}>Телефон</div>
                <a href={'tel:' + String(warehouse.phone).replace(/[^\d+]/g, '')} style={{ fontSize: 15, fontWeight: 600, color: '#007AFF', textDecoration: 'none' }}>{warehouse.phone}</a>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

