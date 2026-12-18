// Клиент 1С УТ 8.3 через стандартный OData-интерфейс (odata/standard.odata, Basic Auth).
// Публикация: https://host/<base>/ -> OData: https://host/<base>/odata/standard.odata
// Локаль веб-клиента (/ru, /en) из базового URL отсекается автоматически.
//
// Особенности платформы:
// - чтение: Accept application/json;odata=verbose, ответ {d:{results:[...]}} или {value:[...]}
// - запись: Accept application/json (verbose-вид на запись 1С не поддерживает -> HTTP 406),
//   ответ — созданная сущность с Ref_Key на верхнем уровне.

// Строка справочника «Виды номенклатуры» 1С
interface KindRow { type?: string; parent?: string; isGroup: boolean; name: string; deleted?: boolean }

export interface OneCNomenclature {
  id: string;                       // GUID (Ref_Key) номенклатуры в 1С
  name: string;
  sku?: string;                     // артикул
  barcode?: string;                 // штрихкод
  unit?: string;                    // ед. измерения
  kind?: 'product' | 'service';
  kindResolved?: boolean;           // false = 1С не отдала тип вида (база занята) — вид в CRM не меняем
  price?: number;
  description?: string;
  isActive?: boolean;
  categoryPath?: string[];          // путь категорий: [категория, подкатегория, ...]
  kindKey?: string;                 // Ref_Key вида номенклатуры (категория 1С)
}

export interface OneCCounterparty {
  id: string;                       // GUID (Ref_Key) контрагента в 1С
  name: string;
  kind: 'organization' | 'contact'; // ЮрЛицо/ИП | ФизЛицо
  inn?: string;
  ogrn?: string;
  legalAddress?: string;
  phone?: string;
  email?: string;
  isActive?: boolean;
}

// Заказ клиента 1С (Document_ЗаказКлиента) — read-only список для раздела «Документы»
export interface OneCOrder {
  id: string;                       // GUID (Ref_Key) заказа в 1С
  number: string;
  date: string;                     // ISO
  posted: boolean;
  counterpartyKey?: string;
  counterparty?: string;
  amount?: number;
  comment?: string;
  paymentStatus?: OneCOrderPaymentStatus;
}

export type OneCOrderPaymentState = 'paid' | 'partial' | 'unpaid' | 'unknown';

export interface OneCOrderPaymentStatus {
  status: OneCOrderPaymentState;
  paidAmount: number;
  debt?: number;
}

export interface OneCOrderLinkedDocument {
  id: string;
  kind: string;
  title: string;
  number: string;
  date: string;
  amount?: number;
  posted?: boolean;
}

export type OneCPrintableDocumentKind = 'invoice' | 'act';

export interface OneCPrintableDocument {
  id: string;
  kind: OneCPrintableDocumentKind;
  title: string;
  number: string;
  date: string;
  orderNumber: string;
  orderDate: string;
  total: number;
  subtotal: number;
  vatSum: number;
  vatRate?: string;
  customer: {
    name: string;
    fullName?: string;
    kind: 'contact' | 'organization';
    inn?: string;
    kpp?: string;
    ogrn?: string;
    legalAddress?: string;
    address?: string;
    phone?: string;
    email?: string;
  };
  items: Array<{
    name: string;
    qty: number;
    price: number;
    sum: number;
    unit: string;
  }>;
}

export interface OneCOrderDetails {
  order: OneCOrder;
  linkedDocuments: OneCOrderLinkedDocument[];
  payments: OneCOrderLinkedDocument[];
  paymentStatus: OneCOrderPaymentStatus;
}

export interface OneCOrdersPage {
  orders: OneCOrder[];
  total: number;
  limit: number;
  offset: number;
  detailsById?: Record<string, OneCOrderDetails>;
}

function parseOneCDate(value: any): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string') {
    const ticks = value.match(/^\/Date\((\d+)(?:[+-]\d+)?\)\/$/);
    if (ticks) return new Date(Number(ticks[1]));
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export class OneCClient {
  private kindKeyCache: { service?: string; product?: string } = {};

  constructor(
    private baseUrl: string,
    private login: string,
    private password: string
  ) {}

  // https://host/welans/ru -> https://host/welans/odata/standard.odata
  private odataBase(): string {
    let u = this.baseUrl.trim().replace(/\/+$/, '');
    u = u.replace(/\/(ru|en|uk|de|fr|it)(?=\/|$)/i, ''); // отрезать локаль веб-клиента
    return `${u}/odata/standard.odata`;
  }

  private authHeader(): string {
    return 'Basic ' + Buffer.from(`${this.login}:${this.password}`).toString('base64');
  }

  private async request(path: string, options: RequestInit = {}): Promise<any> {
    const headers: Record<string, string> = {
      Authorization: this.authHeader(),
      Accept: 'application/json;odata=verbose',
      ...(options.headers as Record<string, string>),
    };
    const res = await fetch(`${this.odataBase()}/${path}`, { ...options, headers });
    if (res.status === 401 || res.status === 403) throw new Error('Неверный логин или пароль 1С');
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* 1С может вернуть не-JSON */ }
    if (!res.ok) {
      const msg = data?.error?.message?.value || data?.error?.message || data?.message || `Ошибка 1С: HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }

  // Запись: Accept только application/json (verbose -> 406)
  private async writeRequest(path: string, method: string, body: Record<string, any>): Promise<any> {
    return this.request(path, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json;odata=verbose',
      },
      body: JSON.stringify(body),
    });
  }

  // Строки коллекции в любом из форматов ответа 1С
  private rowsOf(data: any): any[] {
    return data?.d?.results ?? data?.value ?? [];
  }

  // Записи регистров: 1С группирует их по регистратору — {Recorder, Recorder_Type, RecordSet: [...]}
  private recordsOf(data: any): any[] {
    const out: any[] = [];
    for (const r of this.rowsOf(data)) {
      if (Array.isArray(r.RecordSet)) out.push(...r.RecordSet);
      else out.push(r);
    }
    return out;
  }

  // Чтение коллекции с постраничностью ($top/$skip).
  // skipDeletionFilter — для регистров (у записей регистров нет DeletionMark)
  private async readCollection(entitySet: string, select?: string, skipDeletionFilter = false, extraFilter?: string): Promise<any[]> {
    const items: any[] = [];
    const top = 200;
    let skip = 0;
    for (;;) {
      // $orderby обязателен: без него 1С игнорирует $skip и каждая «страница» возвращает одно и то же начало каталога
      const params = [`$format=json`, `$top=${top}`, `$skip=${skip}`, `$orderby=Ref_Key`];
      const filters: string[] = [];
      if (!skipDeletionFilter) filters.push('DeletionMark eq false');
      if (extraFilter) filters.push(extraFilter);
      if (filters.length) params.push(`$filter=${filters.join(' and ')}`);
      if (select) params.push(`$select=${select}`);
      const data = await this.request(`${entitySet}?${params.join('&')}`);
      const rows = this.rowsOf(data);
      items.push(...rows);
      if (rows.length < top) break;
      skip += top;
    }
    return items;
  }

  private entityUrl(entitySet: string, id: string): string {
    return `${entitySet}(guid'${id}')`;
  }

  // Создание сущности; возвращает Ref_Key созданной записи
  private async createEntity(entitySet: string, body: Record<string, any>): Promise<string> {
    const res = await this.writeRequest(entitySet, 'POST', body);
    return res?.d?.Ref_Key ?? res?.Ref_Key;
  }

  // Обновление: PATCH, при неудаче — MERGE (OData v3)
  private async updateEntity(entitySet: string, id: string, body: Record<string, any>): Promise<void> {
    const url = this.entityUrl(entitySet, id);
    try {
      await this.writeRequest(url, 'PATCH', body);
    } catch (e: any) {
      await this.request(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json;odata=verbose',
          'X-HTTP-Method': 'MERGE',
        },
        body: JSON.stringify(body),
      });
    }
  }

  // Виды номенклатуры: Ref_Key -> ТипНоменклатуры ('Товар'/'Услуга'/'' — пусто у групп и видов без типа)
  private kindsCache: Map<string, string> | null = null;
  // Сырые строки справочника «Виды номенклатуры» (группы + виды) — основа и kindsMap, и дерева категорий
  private kindRowsCache: Map<string, KindRow> | null = null;

  private async kindRows(): Promise<Map<string, KindRow>> {
    if (this.kindRowsCache) return this.kindRowsCache;
    // полные записи без $select: 1С в сессионном режиме может игнорировать $select с Parent_Key
    const rows = await this.readCollection(encodeURI('Catalog_ВидыНоменклатуры'), undefined, true);
    const raw = new Map<string, KindRow>();
    for (const r of rows) {
      raw.set(r.Ref_Key, {
        type: r['ТипНоменклатуры'] || undefined,
        parent: r.Parent_Key || undefined,
        isGroup: !!r.IsFolder,
        name: r.Description || '',
        deleted: !!r.DeletionMark,
      });
    }
    this.kindRowsCache = raw;
    return raw;
  }

  private async kindsMap(): Promise<Map<string, string>> {
    if (this.kindsCache) return this.kindsCache;
    const raw = await this.kindRows();
    // Виды иерархические: если тип не заполнен у вида, берём у родительского (с защитой от циклов)
    this.kindsCache = new Map<string, string>();
    for (const key of raw.keys()) {
      const guard = new Set<string>();
      let cur: string | undefined = key;
      while (cur && raw.has(cur) && !guard.has(cur)) {
        guard.add(cur);
        const t: KindRow = raw.get(cur)!;
        if (t.type) { this.kindsCache.set(key, t.type); break; }
        cur = t.parent;
      }
      if (!this.kindsCache.has(key)) this.kindsCache.set(key, '');
    }
    return this.kindsCache;
  }

  // Дерево «Виды и свойства» 1С: группы (папки) и виды номенклатуры (категории товаров)
  async getKindTree(): Promise<{ onecId: string; name: string; parentOnecId?: string; isGroup: boolean }[]> {
    const rows = await this.kindRows();
    // у корневых узлов 1С Parent_Key = пустой GUID, а не undefined
    const EMPTY_GUID = '00000000-0000-0000-0000-000000000000';
    const out: { onecId: string; name: string; parentOnecId?: string; isGroup: boolean }[] = [];
    for (const [onecId, r] of rows) {
      if (r.deleted) continue; // помеченные на удаление в дерево не включаем
      out.push({ onecId, name: r.name, parentOnecId: r.parent && r.parent !== EMPTY_GUID ? r.parent : undefined, isGroup: r.isGroup });
    }
    return out;
  }

  // Ключ вида номенклатуры по умолчанию (для создания товаров/услуг в 1С)
  private async defaultKindKey(kind?: 'product' | 'service'): Promise<string | undefined> {
    const cacheKey = kind === 'service' ? 'service' : 'product';
    const cached = this.kindKeyCache[cacheKey];
    if (cached) return cached;
    try {
      const kinds = await this.kindsMap();
      const byType = (t: string) => [...kinds.entries()].find(([, type]) => type === t)?.[0];
      let key: string | undefined;
      if (kind === 'service') key = byType('Услуга') || byType('Работа');
      // для товара: сначала тип «Товар», иначе любой вид (у части видов тип не заполнен)
      key = key || byType('Товар') || [...kinds.keys()][0];
      if (key) this.kindKeyCache[cacheKey] = key;
      return key;
    } catch {
      return undefined;
    }
  }

  // --- Группы номенклатуры (категории) ---
  private folderCache: { folders: Map<string, { name: string; parent?: string }>; loaded: boolean } = {
    folders: new Map(),
    loaded: false,
  };

  private async loadFolders(): Promise<Map<string, { name: string; parent?: string }>> {
    if (this.folderCache.loaded) return this.folderCache.folders;
    const rows = await this.readCollection(
      encodeURI('Catalog_Номенклатура'),
      'Ref_Key,Description,Parent_Key,IsFolder,DeletionMark'
    );
    // у корневых групп 1С Parent_Key = пустой GUID, а не undefined — нормализуем,
    // иначе ensureFolder не находит корневую группу (сравнение с undefined) и создаёт дубль
    const EMPTY_GUID = '00000000-0000-0000-0000-000000000000';
    for (const r of rows) {
      if (r.IsFolder) this.folderCache.folders.set(r.Ref_Key, { name: r.Description || '', parent: r.Parent_Key && r.Parent_Key !== EMPTY_GUID ? r.Parent_Key : undefined });
    }
    this.folderCache.loaded = true;
    return this.folderCache.folders;
  }

  // Путь категорий элемента по Parent_Key (сверху вниз: [категория, подкатегория, ...])
  private async categoryPathOf(parentKey?: string): Promise<string[] | undefined> {
    if (!parentKey) return undefined;
    const folders = await this.loadFolders();
    const path: string[] = [];
    let cur: string | undefined = parentKey;
    const guard = new Set<string>();
    while (cur && folders.has(cur) && !guard.has(cur)) {
      guard.add(cur);
      const f: { name: string; parent?: string } = folders.get(cur)!;
      path.unshift(f.name);
      cur = f.parent;
    }
    return path.length ? path : undefined;
  }

  // Найти или создать группу по пути; возвращает Ref_Key группы
  async ensureFolder(path: string[]): Promise<string | undefined> {
    if (!path.length) return undefined;
    const folders = await this.loadFolders();
    let parentKey: string | undefined;
    for (const name of path) {
      const found = [...folders.entries()].find(([, f]) => f.name.trim() === name.trim() && f.parent === parentKey);
      if (found) {
        parentKey = found[0];
        continue;
      }
      // создаём недостающий уровень
      const body: Record<string, any> = { Description: name, IsFolder: true };
      if (parentKey) body['Parent_Key'] = parentKey;
      const key = await this.createEntity(encodeURI('Catalog_Номенклатура'), body);
      if (!key) return undefined;
      folders.set(key, { name, parent: parentKey });
      parentKey = key;
    }
    return parentKey;
  }

  // Единицы измерения: Ref_Key -> наименование
  private unitsCache: Map<string, string> | null = null;

  private async unitsMap(): Promise<Map<string, string>> {
    if (this.unitsCache) return this.unitsCache;
    try {
      const rows = await this.readCollection(encodeURI('Catalog_ЕдиницыИзмерения'), 'Ref_Key,Description,DeletionMark');
      this.unitsCache = new Map(rows.map((r) => [r.Ref_Key, r.Description || '']));
    } catch {
      this.unitsCache = new Map();
    }
    return this.unitsCache;
  }

  // --- Номенклатура ---
  async getNomenclature(): Promise<{ items: OneCNomenclature[] }> {
    const entitySet = encodeURI('Catalog_Номенклатура');
    const rows = await this.readCollection(entitySet, 'Ref_Key,Description,Артикул,ЕдиницаИзмерения_Key,ВидНоменклатуры_Key,Parent_Key,IsFolder,Описание,DeletionMark');

    // Штрихкоды из регистра сведений (best-effort — регистр может отсутствовать)
    const barcodes = new Map<string, string>();
    try {
      const bcRows = await this.readCollection(encodeURI('InformationRegister_ШтрихкодыНоменклатуры'), 'Номенклатура_Key,Штрихкод', true);
      for (const r of bcRows) {
        if (r.Номенклатура_Key && r.Штрихкод) barcodes.set(r.Номенклатура_Key, r.Штрихкод);
      }
    } catch { /* регистр недоступен — штрихкоды пропускаем */ }

    const items: OneCNomenclature[] = [];
    let kinds = await this.kindsMap();
    // 1С под нагрузкой иногда отдаёт виды без типов — перечитываем, пока доля неразрешённых < 30% (макс. 3 раза)
    for (let attempt = 0; attempt < 3; attempt++) {
      const goods = rows.filter((r: any) => !r.IsFolder);
      const unresolved = goods.filter((r: any) => {
        const k = typeof r.ВидНоменклатуры === 'object' ? r.ВидНоменклатуры?.Ref_Key : (r.ВидНоменклатуры_Key ?? r.ВидНоменклатуры);
        return !k || !kinds.get(k);
      }).length;
      if (!goods.length || unresolved / goods.length < 0.3) break;
      this.kindsCache = null;
      await new Promise((res) => setTimeout(res, 2000));
      kinds = await this.kindsMap();
    }
    const units = await this.unitsMap();
    for (const r of rows) {
      if (r.IsFolder) continue; // группы — это категории, обрабатываются отдельно
      const vidKey = typeof r.ВидНоменклатуры === 'object'
        ? r.ВидНоменклатуры?.Ref_Key
        : (r.ВидНоменклатуры_Key ?? r.ВидНоменклатуры);
      const typeName = vidKey ? kinds.get(vidKey) : undefined;
      const unitKey = typeof r.ЕдиницаИзмерения === 'object'
        ? r.ЕдиницаИзмерения?.Ref_Key
        : (r.ЕдиницаИзмерения_Key ?? r.ЕдиницаИзмерения);
      items.push({
        id: r.Ref_Key,
        name: r.Description || '',
        sku: r['Артикул'] || undefined,
        barcode: barcodes.get(r.Ref_Key),
        unit: (unitKey ? units.get(unitKey) : undefined) || undefined,
        kind: typeName === 'Услуга' || typeName === 'Работа' ? 'service' : 'product',
        kindResolved: typeName === 'Услуга' || typeName === 'Работа' || typeName === 'Товар',
        description: r['Описание'] || undefined,
        isActive: !r.DeletionMark,
        categoryPath: await this.categoryPathOf(r.Parent_Key || undefined),
        kindKey: vidKey || undefined, // Ref_Key вида номенклатуры → категория CRM
      });
    }
    return { items };
  }

  async createNomenclature(item: Partial<OneCNomenclature>): Promise<{ id: string }> {
    const body: Record<string, any> = {
      Description: item.name,
      Артикул: item.sku || '',
    };
    const kindKey = await this.defaultKindKey(item.kind);
    if (kindKey) body['ВидНоменклатуры_Key'] = kindKey;
    body['Описание'] = item.description || '';
    const folderKey = await this.ensureFolder(item.categoryPath ?? []);
    if (folderKey) body['Parent_Key'] = folderKey;
    const id = await this.createEntity(encodeURI('Catalog_Номенклатура'), body);
    return { id };
  }

  async updateNomenclature(id: string, item: Partial<OneCNomenclature>): Promise<void> {
    const body: Record<string, any> = {
      Description: item.name,
      Артикул: item.sku || '',
      Описание: item.description || '',
    };
    if (item.categoryPath) {
      const folderKey = await this.ensureFolder(item.categoryPath);
      if (folderKey) body['Parent_Key'] = folderKey;
    }
    await this.updateEntity(encodeURI('Catalog_Номенклатура'), id, body);
  }

  // --- Склады ---
  async getWarehouses(): Promise<{ id: string; name: string }[]> {
    const rows = await this.readCollection(encodeURI('Catalog_Склады'), 'Ref_Key,Description,DeletionMark');
    return rows.map((r) => ({ id: r.Ref_Key, name: r.Description || '' }));
  }

  // --- Остатки (AccumulationRegister_ТоварыНаСкладах), свёртка по номенклатуре+складу ---
  async getStock(): Promise<{ nomenclatureKey: string; warehouseKey: string; quantity: number }[]> {
    // полные записи без $select — состав ресурсов варьируется по версиям УТ
    const rows = await this.readCollection(encodeURI('AccumulationRegister_ТоварыНаСкладах'), undefined, true);
    const sums = new Map<string, number>();
    for (const r of this.recordsOf({ value: rows })) {
      if (!r.Номенклатура_Key || !r.Склад_Key) continue;
      const q = Number(r['ВНаличии'] ?? r['Количество'] ?? 0) || 0;
      const sign = r.RecordType === 'Expense' || r.ВидДвижения === 'Расход' ? -1 : 1;
      const k = `${r.Номенклатура_Key}|${r.Склад_Key}`;
      sums.set(k, (sums.get(k) ?? 0) + q * sign);
    }
    return [...sums.entries()].map(([k, quantity]) => {
      const [nomenclatureKey, warehouseKey] = k.split('|');
      return { nomenclatureKey, warehouseKey, quantity };
    });
  }

  // --- Цены: виды цен и актуальные цены (последний период по каждой паре) ---
  // Наименования номенклатуры (для fallback-матчинга цен по дублирующим карточкам)
  async getNomenclatureNames(): Promise<Map<string, string>> {
    const rows = await this.readCollection(encodeURI('Catalog_Номенклатура'), 'Ref_Key,Description,IsFolder', true);
    return new Map(rows.filter((r: any) => !r.IsFolder).map((r: any) => [r.Ref_Key, r.Description || '']));
  }

  async getPriceKinds(): Promise<Map<string, string>> {
    const rows = await this.readCollection(encodeURI('Catalog_ВидыЦен'), 'Ref_Key,Description,DeletionMark');
    return new Map(rows.map((r) => [r.Ref_Key, r.Description || '']));
  }

  async getPrices(): Promise<{ nomenclatureKey: string; priceKindKey: string; price: number }[]> {
    const rows = await this.readCollection(encodeURI('InformationRegister_ЦеныНоменклатуры'), undefined, true);
    const latest = new Map<string, { nomenclatureKey: string; priceKindKey: string; price: number; period: number }>();
    for (const r of this.recordsOf({ value: rows })) {
      if (!r.Номенклатура_Key || !r.ВидЦены_Key) continue;
      const period = r.Period ? new Date(r.Period).getTime() : 0;
      const k = `${r.Номенклатура_Key}|${r.ВидЦены_Key}`;
      const cur = latest.get(k);
      if (!cur || period > cur.period) {
        latest.set(k, { nomenclatureKey: r.Номенклатура_Key, priceKindKey: r.ВидЦены_Key, price: Number(r.Цена) || 0, period });
      }
    }
    // Документы «Установка цен» (ТЧ «Товары2_5»): в этой конфигурации проведение НЕ пишет их
    // в регистр «Цены номенклатуры», поэтому цены из проведённых документов накладываем поверх
    // регистра — дата документа новее периода регистра, документ считаем актуальным источником
    try {
      const docsData = await this.request(encodeURI(`Document_УстановкаЦенНоменклатуры?$format=json&$top=100&$orderby=Date desc&$select=Ref_Key,Date,Posted`));
      const docs = this.rowsOf(docsData)
        .filter((d: any) => d.Posted)
        .sort((a: any, b: any) => new Date(a.Date).getTime() - new Date(b.Date).getTime()); // старые → новые, новые перекрывают
      for (const d of docs) {
        const dp = d.Date ? new Date(d.Date).getTime() : 0;
        const linesData = await this.request(encodeURI(`Document_УстановкаЦенНоменклатуры(guid'${d.Ref_Key}')/Товары2_5?$format=json&$top=1000`));
        for (const l of this.rowsOf(linesData)) {
          if (!l.Номенклатура_Key || !l.ВидЦены_Key) continue;
          const price = Number(l.Цена) || 0;
          if (price <= 0) continue; // пустая ячейка документа = цена не задана, не обнуляем
          const k = `${l.Номенклатура_Key}|${l.ВидЦены_Key}`;
          const cur = latest.get(k);
          if (!cur || dp > cur.period) {
            latest.set(k, { nomenclatureKey: l.Номенклатура_Key, priceKindKey: l.ВидЦены_Key, price, period: dp });
          }
        }
      }
    } catch (e: any) {
      console.error('[1c] prices from УстановкаЦен documents:', e.message);
    }
    return [...latest.values()].map(({ period, ...rest }) => rest);
  }

  // --- Контрагенты / контакты ---
  async getCounterparties(): Promise<{ items: OneCCounterparty[] }> {
    const rows = await this.readCollection(
      encodeURI('Catalog_Контрагенты'),
      'Ref_Key,Description,ИНН,ЮридическоеФизическоеЛицо,DeletionMark'
    );
    const items: OneCCounterparty[] = rows.map((r) => {
      const jf = r['ЮридическоеФизическоеЛицо'];
      const isOrg = jf === 'ЮридическоеЛицо' || jf === 'ИндивидуальныйПредприниматель';
      return {
        id: r.Ref_Key,
        name: r.Description || '',
        kind: isOrg ? 'organization' : 'contact',
        inn: r['ИНН'] || undefined,
        isActive: !r.DeletionMark,
      };
    });
    return { items };
  }

  async createCounterparty(item: Partial<OneCCounterparty>): Promise<{ id: string }> {
    // Дедупликация: если контрагент с таким именем уже есть в 1С — привязываемся к нему
    const existingId = await this.findCounterpartyByName(item.name || '');
    if (existingId) return { id: existingId };
    // УТ 11: Контрагент без Партнёра не записывается (обработчик ПриЗаписи -> HTTP 500)
    let partnerKey = await this.findByName(encodeURI('Catalog_Партнеры'), item.name || '');
    if (!partnerKey) {
      try {
        partnerKey = await this.createEntity(encodeURI('Catalog_Партнеры'), { Description: item.name });
      } catch { /* если партнёры недоступны — пробуем создать контрагента без них */ }
    }
    // Вид контрагента: ИП (ИНН 12 знаков) -> «ИндивидуальныйПредприниматель», организация -> «ЮридическоеЛицо», контакт -> «ФизическоеЛицо»
    const innDigits = (item.inn || '').replace(/\D/g, '');
    const legalType = item.kind === 'contact'
      ? 'ФизическоеЛицо'
      : (innDigits.length === 12 ? 'ИндивидуальныйПредприниматель' : 'ЮридическоеЛицо');
    const body: Record<string, any> = {
      Description: item.name,
      ИНН: item.inn || '',
      ЮридическоеФизическоеЛицо: legalType,
    };
    if (partnerKey) body['Партнер_Key'] = partnerKey;
    const id = await this.createEntity(encodeURI('Catalog_Контрагенты'), body);
    return { id };
  }

  // Поиск контрагента/партнёра по точному имени (дедупликация при выгрузке)
  private async findByName(entitySet: string, name: string): Promise<string | undefined> {
    try {
      const filter = encodeURIComponent(`Description eq '${name.replace(/'/g, "''")}' and DeletionMark eq false`);
      const data = await this.request(`${entitySet}?$format=json&$top=1&$select=Ref_Key&$filter=${filter}`);
      return this.rowsOf(data)[0]?.Ref_Key;
    } catch {
      return undefined;
    }
  }

  async findCounterpartyByName(name: string): Promise<string | undefined> {
    return this.findByName(encodeURI('Catalog_Контрагенты'), name);
  }

  async updateCounterparty(id: string, item: Partial<OneCCounterparty>): Promise<void> {
    // Вид (ЮрЛицо/ФизЛицо) при обновлении НЕ меняем — только при создании
    await this.updateEntity(encodeURI('Catalog_Контрагенты'), id, {
      Description: item.name,
      ИНН: item.inn || '',
    });
  }

  private pick(row: Record<string, any>, keys: string[]): any {
    for (const key of keys) {
      const value = row[key];
      if (value === undefined || value === null || value === '') continue;
      if (typeof value === 'object') return value.Ref_Key ?? value.Description ?? value.Key ?? value;
      return value;
    }
    return undefined;
  }

  private extractGuid(value: any): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'object') return this.extractGuid(value.Ref_Key ?? value.Value ?? value.Key);
    const match = String(value).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    return match ? match[0].toLowerCase() : undefined;
  }

  private extractOrderReference(value: any, type?: any): string | undefined {
    const id = this.extractGuid(value);
    if (!id) return undefined;
    if (!type) return id;
    const typeText = String(type);
    return typeText.includes('Document_ЗаказКлиента') ? id : undefined;
  }

  private isOrderReference(row: Record<string, any>, fields: string[], orderId: string): boolean {
    const expected = orderId.toLowerCase();
    return fields.some((field) => this.extractOrderReference(row[field], row[`${field}_Type`]) === expected);
  }

  private getOrderNumberAliases(number: string): string[] {
    const raw = (number || '').trim();
    if (!raw) return [];
    const aliases = new Set<string>();
    const lower = raw.toLowerCase();
    const compact = lower.replace(/[^a-zа-яё0-9]+/gi, '');
    aliases.add(lower);
    aliases.add(compact);

    const digits = (raw.match(/(\d+)(?!.*\d)/)?.[1] || raw.replace(/\D/g, ''));
    if (digits) {
      const numeric = parseInt(digits, 10).toString();
      const variants = [digits, numeric, digits.padStart(3, '0'), numeric.padStart(3, '0'), digits.padStart(6, '0'), numeric.padStart(6, '0')];
      for (const variant of variants) {
        aliases.add(`we-${variant}`);
        aliases.add(`00we-${variant}`);
      }
      aliases.add(`we${numeric}`);
      aliases.add(`we${numeric.padStart(3, '0')}`);
      aliases.add(`we${numeric.padStart(6, '0')}`);
      aliases.add(`00we${numeric}`);
      aliases.add(`00we${numeric.padStart(6, '0')}`);
    }

    return [...aliases].filter((alias) => alias.length >= 5);
  }

  private isPaymentRowForOrder(row: Record<string, any>, order: OneCOrder): boolean {
    // Только прямая ссылка документа оплаты на заказ.
    // Текстовый матчинг по назначению платежа отключён: он дал ложные совпадения.
    return this.isOrderReference(row, ['ДокументОснование'], order.id.toLowerCase());
  }

  private findOrderIdForPaymentRow(row: Record<string, any>, orders: OneCOrder[]): string | undefined {
    for (const order of orders) {
      if (this.isPaymentRowForOrder(row, order)) return order.id.toLowerCase();
    }
    return undefined;
  }

  private makePaymentStatus(amount: number | undefined, paidRaw: number): OneCOrderPaymentStatus {
    const paidAmount = Math.round((Number(paidRaw) || 0) * 100) / 100;
    if (amount === undefined || !Number.isFinite(amount)) {
      return { status: paidAmount > 0 ? 'partial' : 'unknown', paidAmount };
    }
    const debt = Math.max(0, Math.round((amount - paidAmount) * 100) / 100);
    const status: OneCOrderPaymentState = paidAmount >= amount - 0.01 ? 'paid' : paidAmount > 0.01 ? 'partial' : 'unpaid';
    return { status, paidAmount, debt };
  }

  private toLinkedDocument(kind: string, title: string, row: Record<string, any>, amountOverride?: number): OneCOrderLinkedDocument {
    const date = parseOneCDate(row.Date);
    const amount = amountOverride !== undefined ? amountOverride : Number(row['СуммаДокумента']);
    return {
      id: String(row.Ref_Key || ''),
      kind,
      title,
      number: String(row.Number || ''),
      date: date ? date.toISOString() : '',
      amount: Number.isFinite(amount) ? amount : undefined,
      posted: row.Posted === true,
    };
  }

  // Входящие оплаты по заказам из табличных частей «РасшифровкаПлатежа»
  private async getIncomingPaymentsByOrder(): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    const specs = [
      { entity: 'Document_ПоступлениеБезналичныхДенежныхСредств', child: 'Document_ПоступлениеБезналичныхДенежныхСредств_РасшифровкаПлатежа' },
      { entity: 'Document_ОперацияПоПлатежнойКарте', child: 'Document_ОперацияПоПлатежнойКарте_РасшифровкаПлатежа' },
      { entity: 'Document_ПоступлениеНаличныхДенежныхСредств', child: 'Document_ПоступлениеНаличныхДенежныхСредств_РасшифровкаПлатежа' },
    ];

    for (const spec of specs) {
      try {
        const rows = await this.readCollection(encodeURI(spec.child), 'Ref_Key,ОснованиеПлатежа,ОснованиеПлатежа_Type,Сумма', true);
        for (const row of rows) {
          const orderId = this.extractOrderReference(row['ОснованиеПлатежа'], row['ОснованиеПлатежа_Type']);
          if (!orderId) continue;
          const amount = Number(row['Сумма']);
          if (!Number.isFinite(amount)) continue;
          result.set(orderId, (result.get(orderId) || 0) + amount);
        }
      } catch {
        // Некоторые виды оплат могут отсутствовать в конкретной публикации OData — пропускаем их.
      }
    }
    return result;
  }

  // --- Заказы клиента (Document_ЗаказКлиента): read-only список для раздела «Документы» ---
  async getCustomerOrders(options: { dateFrom?: Date; dateTo?: Date; search?: string; limit?: number; offset?: number; includePaymentStatus?: boolean; includeDetails?: boolean } = {}): Promise<OneCOrdersPage> {
    const entitySet = encodeURI('Document_ЗаказКлиента');
    const fullSelect = 'Ref_Key,Number,Date,Posted,DeletionMark,Контрагент_Key,СуммаДокумента,Комментарий';
    const baseSelect = 'Ref_Key,Number,Date,Posted,DeletionMark,Контрагент_Key,СуммаДокумента';
    let rows: any[];
    try {
      rows = await this.readCollection(entitySet, fullSelect);
    } catch {
      // Некоторые типовые конфигурации не отдают «Комментарий» через OData — показываем список без колонки
      rows = await this.readCollection(entitySet, baseSelect);
    }

    const counterpartyKeys = [...new Set(rows
      .map((r) => this.pick(r, ['Контрагент_Key']))
      .filter(Boolean))] as string[];
    const counterpartyNames = new Map<string, string>();
    if (counterpartyKeys.length) {
      try {
        const counterparties = await this.readCollection(encodeURI('Catalog_Контрагенты'), 'Ref_Key,Description');
        for (const row of counterparties) counterpartyNames.set(row.Ref_Key, row.Description || '');
      } catch { /* имена контрагентов недоступны — список всё равно показываем */ }
    }

    const search = (options.search || '').trim().toLowerCase();
    const limit = Math.max(1, Math.min(500, Number(options.limit) || 200));
    const offset = Math.max(0, Math.floor(Number(options.offset) || 0));
    const dateFromTime = options.dateFrom?.getTime();
    const dateToTime = options.dateTo?.getTime();
    const paymentsByOrder = options.includePaymentStatus ? await this.getIncomingPaymentsByOrder() : new Map<string, number>();
    const prepared = rows.map((row) => {
      const counterpartyKey = this.pick(row, ['Контрагент_Key']);
      const date = parseOneCDate(row.Date);
      const amount = Number(row['СуммаДокумента']);
      return {
        id: String(row.Ref_Key || ''),
        number: String(row.Number || ''),
        date,
        dateIso: date ? date.toISOString() : '',
        posted: row.Posted === true,
        counterpartyKey,
        counterparty: counterpartyKey ? counterpartyNames.get(counterpartyKey) || '' : '',
        amount: Number.isFinite(amount) ? amount : undefined,
        comment: row['Комментарий'] ? String(row['Комментарий']) : undefined,
      };
    });

    const filtered = prepared
      .filter((row) => {
        const time = row.date?.getTime() || 0;
        if (dateFromTime && time < dateFromTime) return false;
        if (dateToTime && time > dateToTime) return false;
        return !search || `${row.number} ${row.counterparty}`.toLowerCase().includes(search);
      })
      .sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0));

    const pageOrders = filtered.slice(offset, offset + limit).map((row) => ({
      id: row.id,
      number: row.number,
      date: row.dateIso,
      posted: row.posted,
      counterpartyKey: row.counterpartyKey,
      counterparty: row.counterparty,
      amount: row.amount,
      comment: row.comment,
      paymentStatus: this.makePaymentStatus(row.amount, paymentsByOrder.get(row.id) || 0),
    }));

    return {
      orders: pageOrders,
      total: filtered.length,
      limit,
      offset,
      detailsById: options.includeDetails ? await this.getCustomerOrderDetailsForOrders(pageOrders) : undefined,
    };
  }

  // Пакетная загрузка связанных документов и оплат для уже полученной страницы заказов
  async getCustomerOrderDetailsForOrders(orders: OneCOrder[]): Promise<Record<string, OneCOrderDetails>> {
    const detailsById: Record<string, OneCOrderDetails> = {};
    const ids = orders.map((order) => order.id?.toLowerCase()).filter((id): id is string => Boolean(id));
    const orderIds = new Set(ids);
    if (!orderIds.size) return detailsById;

    const linkedByOrder = new Map<string, OneCOrderLinkedDocument[]>();
    const paymentsByOrder = new Map<string, OneCOrderLinkedDocument[]>();

    const documentSpecs = [
      { kind: 'invoice', title: 'Счёт на оплату', entity: 'Document_СчетНаОплатуКлиенту', fields: ['ДокументОснование'] },
      { kind: 'sales', title: 'Реализация товаров и услуг', entity: 'Document_РеализацияТоваровУслуг', fields: ['ЗаказКлиента'] },
      { kind: 'act', title: 'Акт выполненных работ', entity: 'Document_АктВыполненныхРабот', fields: ['ЗаказКлиента'] },
    ];

    for (const spec of documentSpecs) {
      try {
        const referenceSelect = spec.fields.flatMap((field) => [field, `${field}_Type`]).join(',');
        const rows = await this.readCollection(encodeURI(spec.entity), `Ref_Key,Number,Date,Posted,DeletionMark,СуммаДокумента,${referenceSelect}`);
        for (const row of rows) {
          for (const field of spec.fields) {
            const orderId = this.extractOrderReference(row[field], row[`${field}_Type`]);
            if (!orderId || !orderIds.has(orderId)) continue;
            const list = linkedByOrder.get(orderId) || [];
            if (!list.some((doc) => doc.kind === spec.kind && doc.id === String(row.Ref_Key || ''))) {
              list.push(this.toLinkedDocument(spec.kind, spec.title, row));
              linkedByOrder.set(orderId, list);
            }
            break;
          }
        }
      } catch { /* документ отсутствует в публикации OData */ }
    }

    const paymentSpecs = [
      { kind: 'bank_in', title: 'Поступление безналичных ДС', entity: 'Document_ПоступлениеБезналичныхДенежныхСредств', child: 'Document_ПоступлениеБезналичныхДенежныхСредств_РасшифровкаПлатежа', purposeFields: ['НазначениеПлатежа', 'ФорматированноеНазначениеПлатежа', 'ДанныеВыписки', 'ИдентификаторПлатежа', 'Комментарий'] },
      { kind: 'card_in', title: 'Операция по платёжной карте', entity: 'Document_ОперацияПоПлатежнойКарте', child: 'Document_ОперацияПоПлатежнойКарте_РасшифровкаПлатежа' },
      { kind: 'cash_in', title: 'Поступление наличных ДС', entity: 'Document_ПоступлениеНаличныхДенежныхСредств', child: 'Document_ПоступлениеНаличныхДенежныхСредств_РасшифровкаПлатежа' },
    ];

    for (const spec of paymentSpecs) {
      const allocated = new Map<string, Map<string, number>>(); // orderId -> parentKey -> amount
      try {
        const rows = await this.readCollection(encodeURI(spec.child), 'Ref_Key,ОснованиеПлатежа,ОснованиеПлатежа_Type,Сумма', true);
        for (const row of rows) {
          const orderId = this.extractOrderReference(row['ОснованиеПлатежа'], row['ОснованиеПлатежа_Type']);
          if (!orderId || !orderIds.has(orderId)) continue;
          const amount = Number(row['Сумма']);
          const parentKey = String(row.Ref_Key || '');
          if (!Number.isFinite(amount) || !parentKey) continue;
          const parents = allocated.get(orderId) || new Map<string, number>();
          parents.set(parentKey, (parents.get(parentKey) || 0) + amount);
          allocated.set(orderId, parents);
        }
      } catch { /* fallback ниже */ }

      try {
        const purposeSelect = (spec as any).purposeFields?.length ? `,${(spec as any).purposeFields.join(',')}` : '';
        const parentRows = await this.readCollection(encodeURI(spec.entity), `Ref_Key,Number,Date,Posted,DeletionMark,СуммаДокумента,ДокументОснование,ДокументОснование_Type${purposeSelect}`);
        const parentsById = new Map(parentRows.map((row) => [String(row.Ref_Key || ''), row]));
        for (const [orderId, parents] of allocated) {
          const list = paymentsByOrder.get(orderId) || [];
          for (const [parentKey, amount] of parents) {
            const parentRow = parentsById.get(parentKey) || { Ref_Key: parentKey };
            if (!list.some((doc) => doc.kind === spec.kind && doc.id === parentKey)) list.push(this.toLinkedDocument(spec.kind, spec.title, parentRow, amount));
          }
          paymentsByOrder.set(orderId, list);
        }

        for (const row of parentRows) {
          const orderId = this.findOrderIdForPaymentRow(row, orders);
          if (!orderId) continue;
          const list = paymentsByOrder.get(orderId) || [];
          const id = String(row.Ref_Key || '');
          if (!list.some((doc) => doc.kind === spec.kind && doc.id === id)) {
            list.push(this.toLinkedDocument(spec.kind, spec.title, row));
            paymentsByOrder.set(orderId, list);
          }
        }
      } catch { /* вид оплаты недоступен */ }
    }

    const byDateDesc = (a: OneCOrderLinkedDocument, b: OneCOrderLinkedDocument) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
    for (const order of orders) {
      const id = order.id?.toLowerCase();
      const linkedDocuments = (linkedByOrder.get(id) || []).sort(byDateDesc);
      const payments = (paymentsByOrder.get(id) || []).sort(byDateDesc);
      const paidAmount = payments.reduce((sum, doc) => sum + (Number(doc.amount) || 0), 0);
      detailsById[order.id] = {
        order: { ...order, paymentStatus: this.makePaymentStatus(order.amount, paidAmount) },
        linkedDocuments,
        payments,
        paymentStatus: this.makePaymentStatus(order.amount, paidAmount),
      };
    }
    return detailsById;
  }

  async getCounterpartyName(id?: string): Promise<string> {
    if (!id) return '';
    try {
      const raw = await this.request(`${this.entityUrl(encodeURI('Catalog_Контрагенты'), id)}?$format=json&$select=Ref_Key,Description`);
      const row = raw?.d ?? raw;
      return String(row?.Description || '');
    } catch {
      return '';
    }
  }

  // Детали заказа: связанные документы и входящие оплаты
  async getCustomerOrderDetails(orderId: string): Promise<OneCOrderDetails> {
    const normalizedOrderId = orderId.toLowerCase();
    const orderSet = encodeURI('Document_ЗаказКлиента');
    const orderRaw = await this.request(`${this.entityUrl(orderSet, normalizedOrderId)}?$format=json&$select=Ref_Key,Number,Date,Posted,DeletionMark,Контрагент_Key,СуммаДокумента,Комментарий`);
    const orderRow = orderRaw?.d ?? orderRaw;
    if (!orderRow?.Ref_Key) throw new Error('Заказ 1С не найден');

    const orderDate = parseOneCDate(orderRow.Date);
    const orderAmount = Number(orderRow['СуммаДокумента']);
    const order: OneCOrder = {
      id: String(orderRow.Ref_Key),
      number: String(orderRow.Number || ''),
      date: orderDate ? orderDate.toISOString() : '',
      posted: orderRow.Posted === true,
      counterpartyKey: this.pick(orderRow, ['Контрагент_Key']),
      amount: Number.isFinite(orderAmount) ? orderAmount : undefined,
      comment: orderRow['Комментарий'] ? String(orderRow['Комментарий']) : undefined,
    };

    const linkedDocuments: OneCOrderLinkedDocument[] = [];
    const seenLinked = new Set<string>();
    const documentSpecs = [
      { kind: 'invoice', title: 'Счёт на оплату', entity: 'Document_СчетНаОплатуКлиенту', fields: ['ДокументОснование'] },
      { kind: 'sales', title: 'Реализация товаров и услуг', entity: 'Document_РеализацияТоваровУслуг', fields: ['ЗаказКлиента'] },
      { kind: 'act', title: 'Акт выполненных работ', entity: 'Document_АктВыполненныхРабот', fields: ['ЗаказКлиента'] },
    ];

    for (const spec of documentSpecs) {
      try {
        const referenceSelect = spec.fields.flatMap((field) => [field, `${field}_Type`]).join(',');
        const rows = await this.readCollection(encodeURI(spec.entity), `Ref_Key,Number,Date,Posted,DeletionMark,СуммаДокумента,${referenceSelect}`);
        for (const row of rows) {
          const id = String(row.Ref_Key || '');
          if (!id || seenLinked.has(`${spec.kind}:${id}`) || !this.isOrderReference(row, spec.fields, normalizedOrderId)) continue;
          seenLinked.add(`${spec.kind}:${id}`);
          linkedDocuments.push(this.toLinkedDocument(spec.kind, spec.title, row));
        }
      } catch { /* документ может отсутствовать в публикации OData */ }
    }

    const payments: OneCOrderLinkedDocument[] = [];
    const seenPayments = new Set<string>();
    let paidAmount = 0;
    const paymentSpecs = [
      { kind: 'bank_in', title: 'Поступление безналичных ДС', entity: 'Document_ПоступлениеБезналичныхДенежныхСредств', child: 'Document_ПоступлениеБезналичныхДенежныхСредств_РасшифровкаПлатежа', purposeFields: ['НазначениеПлатежа', 'ФорматированноеНазначениеПлатежа', 'ДанныеВыписки', 'ИдентификаторПлатежа', 'Комментарий'] },
      { kind: 'card_in', title: 'Операция по платёжной карте', entity: 'Document_ОперацияПоПлатежнойКарте', child: 'Document_ОперацияПоПлатежнойКарте_РасшифровкаПлатежа' },
      { kind: 'cash_in', title: 'Поступление наличных ДС', entity: 'Document_ПоступлениеНаличныхДенежныхСредств', child: 'Document_ПоступлениеНаличныхДенежныхСредств_РасшифровкаПлатежа' },
    ];

    for (const spec of paymentSpecs) {
      const allocatedByParent = new Map<string, number>();
      try {
        const rows = await this.readCollection(encodeURI(spec.child), 'Ref_Key,ОснованиеПлатежа,ОснованиеПлатежа_Type,Сумма', true);
        for (const row of rows) {
          const linkedOrderId = this.extractOrderReference(row['ОснованиеПлатежа'], row['ОснованиеПлатежа_Type']);
          if (linkedOrderId !== normalizedOrderId) continue;
          const amount = Number(row['Сумма']);
          if (!Number.isFinite(amount)) continue;
          allocatedByParent.set(String(row.Ref_Key || ''), (allocatedByParent.get(String(row.Ref_Key || '')) || 0) + amount);
        }
      } catch {
        // fallback ниже пробует искать по шапке платёжного документа
      }

      try {
        if (allocatedByParent.size) {
          for (const [parentKey, amount] of allocatedByParent) {
            if (!parentKey || seenPayments.has(`${spec.kind}:${parentKey}`)) continue;
            const parentRaw = await this.request(`${this.entityUrl(encodeURI(spec.entity), parentKey)}?$format=json&$select=Ref_Key,Number,Date,Posted,DeletionMark,СуммаДокумента`);
            const parentRow = parentRaw?.d ?? parentRaw;
            seenPayments.add(`${spec.kind}:${parentKey}`);
            paidAmount += amount;
            payments.push(this.toLinkedDocument(spec.kind, spec.title, parentRow || { Ref_Key: parentKey }, amount));
          }
          continue;
        }

        const purposeSelect = (spec as any).purposeFields?.length ? `,${(spec as any).purposeFields.join(',')}` : '';
        const rows = await this.readCollection(encodeURI(spec.entity), `Ref_Key,Number,Date,Posted,DeletionMark,СуммаДокумента,ДокументОснование,ДокументОснование_Type${purposeSelect}`);
        for (const row of rows) {
          const id = String(row.Ref_Key || '');
          if (!id || seenPayments.has(`${spec.kind}:${id}`) || !this.isPaymentRowForOrder(row, order)) continue;
          seenPayments.add(`${spec.kind}:${id}`);
          const amount = Number(row['СуммаДокумента']);
          if (Number.isFinite(amount)) paidAmount += amount;
          payments.push(this.toLinkedDocument(spec.kind, spec.title, row));
        }
      } catch { /* вид оплаты недоступен в этой публикации OData */ }
    }

    const byDateDesc = (a: OneCOrderLinkedDocument, b: OneCOrderLinkedDocument) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime();
    linkedDocuments.sort(byDateDesc);
    payments.sort(byDateDesc);

    return {
      order,
      linkedDocuments,
      payments,
      paymentStatus: this.makePaymentStatus(order.amount, paidAmount),
    };
  }

  // Данные печатной формы связанного счёта/акта. Сначала проверяем прямую ссылку
  // документа на открытый заказ — чужой Ref_Key нельзя использовать для чтения PDF.
  async getCustomerOrderPrintData(orderId: string, kind: OneCPrintableDocumentKind, documentId: string): Promise<OneCPrintableDocument> {
    const normalizedOrderId = orderId.toLowerCase();
    const normalizedDocumentId = documentId.toLowerCase();
    const spec = kind === 'invoice'
      ? { entity: 'Document_СчетНаОплатуКлиенту', referenceField: 'ДокументОснование', title: 'Счёт на оплату', children: ['Товары'] }
      : { entity: 'Document_АктВыполненныхРабот', referenceField: 'ЗаказКлиента', title: 'Акт выполненных работ', children: ['Товары', 'Услуги'] };

    const orderRaw = await this.request(`${this.entityUrl(encodeURI('Document_ЗаказКлиента'), normalizedOrderId)}?$format=json&$select=Ref_Key,Number,Date,Контрагент_Key,ЦенаВключаетНДС`);
    const orderRow = orderRaw?.d ?? orderRaw;
    if (!orderRow?.Ref_Key) throw new Error('Заказ 1С не найден');

    const documentRaw = await this.request(`${this.entityUrl(encodeURI(spec.entity), normalizedDocumentId)}?$format=json`);
    const documentRow = documentRaw?.d ?? documentRaw;
    if (!documentRow?.Ref_Key) throw new Error('Документ 1С не найден');
    if (!this.isOrderReference(documentRow, [spec.referenceField], normalizedOrderId)) {
      throw new Error('Документ 1С не связан с указанным заказом');
    }

    const finite = (value: any, fallback = 0) => {
      const number = Number(value);
      return Number.isFinite(number) ? number : fallback;
    };
    const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
    const valueText = (value: any): string => {
      if (value === undefined || value === null) return '';
      if (typeof value === 'object') return String(value.Description ?? value.Name ?? value.Value ?? value.Ref_Key ?? '');
      return String(value);
    };

    let itemRows: any[] = [];
    let childLoaded = false;
    let itemOwner = documentRow;
    const readItems = async (owner: any, entity: string, ownerId: string, children: string[]) => {
      for (const child of children) {
        const embedded = owner[child]?.results ?? owner[child];
        if (Array.isArray(embedded)) {
          itemRows = embedded;
          childLoaded = true;
          itemOwner = owner;
        } else {
          try {
            itemRows = await this.readCollection(
              encodeURI(`${entity}_${child}`),
              undefined,
              true,
              `Ref_Key eq guid'${ownerId}'`,
            );
            childLoaded = true;
            itemOwner = owner;
          } catch {
            // В разных конфигурациях 1С табличная часть может называться «Товары» или «Услуги».
          }
        }
        if (childLoaded && itemRows.length) break;
        if (childLoaded && child === children[children.length - 1]) break;
      }
    };
    await readItems(documentRow, spec.entity, normalizedDocumentId, spec.children);
    if (!childLoaded && kind === 'invoice') {
      // В УТ 11 у счёта есть только этапы оплаты, а товары печатная форма получает
      // из проверенного выше заказа-основания. Сумма и дата остаются из самого счёта.
      await readItems(orderRow, 'Document_ЗаказКлиента', normalizedOrderId, ['Товары', 'Услуги']);
    }
    if (!childLoaded) throw new Error(kind === 'invoice'
      ? 'Позиции счёта и его заказа-основания недоступны через OData 1С'
      : `Табличная часть документа «${spec.title}» недоступна через OData 1С`);

    const nomenclatureIds = [...new Set(itemRows.map((row) => this.extractGuid(row['Номенклатура_Key'] ?? row['Номенклатура'])).filter((id): id is string => !!id))];
    const nomenclatureNames = new Map<string, string>();
    for (const id of nomenclatureIds) {
      try {
        const raw = await this.request(`${this.entityUrl(encodeURI('Catalog_Номенклатура'), id)}?$format=json&$select=Ref_Key,Description`);
        const row = raw?.d ?? raw;
        nomenclatureNames.set(id, String(row?.Description || ''));
      } catch {
        // Если справочник закрыт, в PDF остаются только фактические суммы и количество.
      }
    }
    const units = await this.unitsMap();
    const pricesIncludeVat = itemOwner['ЦенаВключаетНДС'] === true;
    const vatRates = new Set<string>();
    const items = itemRows.map((row) => {
      const nomenclatureId = this.extractGuid(row['Номенклатура_Key'] ?? row['Номенклатура']);
      const embeddedName = typeof row['Номенклатура'] === 'object' ? valueText(row['Номенклатура']) : '';
      const unitId = this.extractGuid(row['ЕдиницаИзмерения_Key'] ?? row['ЕдиницаИзмерения']);
      const embeddedUnit = typeof row['ЕдиницаИзмерения'] === 'object' ? valueText(row['ЕдиницаИзмерения']) : '';
      const qty = finite(row['Количество']);
      const rawSum = finite(row['Сумма']);
      const vatSum = finite(row['СуммаНДС']);
      const hasSumWithVat = row['СуммаСНДС'] !== undefined && row['СуммаСНДС'] !== null;
      const sumWithVat = hasSumWithVat ? finite(row['СуммаСНДС']) : pricesIncludeVat ? rawSum : rawSum + vatSum;
      const baseSum = hasSumWithVat ? sumWithVat - vatSum : pricesIncludeVat ? rawSum - vatSum : rawSum;
      const rateMatch = valueText(row['СтавкаНДС']).match(/(\d+(?:[.,]\d+)?)/);
      if (rateMatch && vatSum !== 0) vatRates.add(`${rateMatch[1].replace(',', '.')}%`);
      return {
        name: (nomenclatureId ? nomenclatureNames.get(nomenclatureId) : '') || embeddedName || '—',
        qty,
        price: round(qty ? baseSum / qty : finite(row['Цена'])),
        sum: round(baseSum),
        unit: (unitId ? units.get(unitId) : '') || embeddedUnit || '—',
        vatSum,
        sumWithVat,
      };
    });

    const documentAmount = finite(documentRow['СуммаДокумента'], items.reduce((sum, item) => sum + item.sumWithVat, 0));
    const total = round(documentAmount);
    const vatSum = round(items.reduce((sum, item) => sum + item.vatSum, 0));
    const subtotal = round(total - vatSum);
    const date = parseOneCDate(documentRow.Date);
    const orderDate = parseOneCDate(orderRow.Date);

    const counterpartyKey = this.extractGuid(documentRow['Контрагент_Key'] ?? documentRow['Контрагент']) || this.extractGuid(orderRow['Контрагент_Key']);
    let counterparty: Record<string, any> = {};
    let contactRows: any[] = [];
    if (counterpartyKey) {
      try {
        const raw = await this.request(`${this.entityUrl(encodeURI('Catalog_Контрагенты'), counterpartyKey)}?$format=json`);
        counterparty = raw?.d ?? raw ?? {};
      } catch {
        // Имя контрагента ниже берётся из доступных полей документа.
      }
      try {
        contactRows = await this.readCollection(
          encodeURI('Catalog_Контрагенты_КонтактнаяИнформация'),
          undefined,
          true,
          `Ref_Key eq guid'${counterpartyKey}'`,
        );
      } catch {
        // Контактная информация не обязательна для формирования PDF.
      }
    }

    let legalAddress = '';
    let address = '';
    let phone = valueText(counterparty['Телефон']);
    let email = valueText(counterparty['ЭлектроннаяПочта'] ?? counterparty['Email']);
    for (const row of contactRows) {
      const presentation = valueText(row['Представление'] ?? row['Значение']).trim();
      if (!presentation) continue;
      const type = `${valueText(row['Тип'])} ${valueText(row['Вид'])}`.toLowerCase();
      if (type.includes('электрон') || type.includes('email')) {
        if (!email) email = presentation;
      } else if (type.includes('телефон')) {
        if (!phone) phone = presentation;
      } else if (type.includes('адрес')) {
        if (type.includes('юрид') && !legalAddress) legalAddress = presentation;
        if (!address) address = presentation;
      }
    }
    if (!address) address = valueText(counterparty['Адрес'] ?? counterparty['ФактическийАдрес']);
    if (!legalAddress) legalAddress = valueText(counterparty['ЮридическийАдрес']) || address;
    const legalType = valueText(counterparty['ЮридическоеФизическоеЛицо'] ?? counterparty['ЮрФизЛицо']);
    const customerKind = legalType.toLowerCase().includes('физ') ? 'contact' : 'organization';
    const customerName = valueText(counterparty['НаименованиеПолное']) || valueText(counterparty.Description) || valueText(documentRow['Контрагент']) || '—';

    return {
      id: String(documentRow.Ref_Key),
      kind,
      title: spec.title,
      number: String(documentRow.Number || ''),
      date: date ? date.toISOString() : '',
      orderNumber: String(orderRow.Number || ''),
      orderDate: orderDate ? orderDate.toISOString() : '',
      total,
      subtotal,
      vatSum,
      vatRate: vatRates.size === 1 ? [...vatRates][0] : undefined,
      customer: {
        name: customerName,
        fullName: valueText(counterparty['НаименованиеПолное']) || customerName,
        kind: customerKind,
        inn: valueText(counterparty['ИНН']) || undefined,
        kpp: valueText(counterparty['КПП']) || undefined,
        ogrn: valueText(counterparty['ОГРН'] ?? counterparty['ОГРНИП']) || undefined,
        legalAddress: legalAddress || undefined,
        address: address || undefined,
        phone: phone || undefined,
        email: email || undefined,
      },
      items: items.map(({ name, qty, price, sum, unit }) => ({ name, qty, price, sum, unit })),
    };
  }

  async ping(): Promise<boolean> {
    try {
      await this.request(`${encodeURI('Catalog_Номенклатура')}?$format=json&$top=1`);
      return true;
    } catch {
      return false;
    }
  }


  // Проверка соединения с детальной причиной ошибки (кнопка «Проверить соединение» в CRM)
  async pingDetailed(): Promise<{ ok: boolean; message: string }> {
    try {
      await this.request(`${encodeURI('Catalog_Номенклатура')}?$format=json&$top=1`);
      return { ok: true, message: 'Соединение с 1С установлено' };
    } catch (e: any) {
      // Node fetch прячет причину в e.cause — без маппина тенант видел безликое "fetch failed"
      const code: string = e?.cause?.code || '';
      if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
        return { ok: false, message: 'Сервер 1С не найден (DNS). Проверьте адрес базы в поле «Ссылка веб-версии 1С» — он должен открываться в браузере.' };
      }
      if (code === 'ECONNREFUSED') {
        return { ok: false, message: 'Соединение отклонено сервером 1С. Проверьте порт веб-сервера и что база опубликована (шаг 1 инструкции).' };
      }
      if (code === 'ETIMEDOUT' || /timed? ?out/i.test(e?.message || '')) {
        return { ok: false, message: 'Тайм-аут: сервер 1С не отвечает. Проверьте файрвол/VPN и что с сервера CRM (IP 89.23.5.137) разрешён доступ к 1С.' };
      }
      if (e?.message && e.message !== 'fetch failed') {
        return { ok: false, message: e.message };
      }
      return { ok: false, message: 'Не удалось подключиться к 1С. Откройте адрес базы в браузере — если там ошибка, причина та же.' };
    }
  }
}
