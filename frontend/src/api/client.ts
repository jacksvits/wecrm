import { PromoBlock, AdBlock, LoginSlide, LoginBrandText, User, Task, Contact, ContactAccess, ContactAccessDirection, Deal, Project, Activity, DashboardStats, DashboardMetricSetting, Role, Status, Comment, EmailSettings, EmailFilter, EmailFilterLog, ChatMessage, FileAttachment, ChatSummary, ChatRead, TelephonySettings, Call, WebCall, CallConference, NovofonEmployee, TaskFinances, TaskTransaction, SmsMessage, Note, Reminder, AutoReplyTrigger, Product, ProductCategory, ProductImage, Warehouse, PriceType, StockMovement, StockMovementsPage, TopSellerItem, MostActiveItem, PriceHistory, InventoryItem, AnalogGroupInfo, AssemblyOperation, FinanceDocument, BankPayment, AccountingRule, AccountingEmailSettings, AccountingAnalytics, ReconciliationResponse, UserDeletePreview, ClientDevice } from '../types'; import type { LabelTemplate, LabelPrintItem } from '../types'; const API_URL = ''; function getToken() { return localStorage.getItem('token'); }
// Безопасная обработка 401: не удаляем чужой (более новый) токен, если запрос уходил со старым,
// и никогда не перезагружаем страницу во время OAuth-возврата или чаще 1 раза в 30 сек.
function handleUnauthorized(sentToken: string | null) { const current = localStorage.getItem('token'); if (current === sentToken) localStorage.removeItem('token'); const stillHasToken = !!localStorage.getItem('token'); const hasOAuthReturn = /[?&](vk_state|token|switch_token)=/.test(window.location.search) || /vk_token=|sso_token=/.test(window.location.hash); let recentReload = false; try { const last = Number(sessionStorage.getItem('auth401_reload') || 0); recentReload = Date.now() - last < 30_000; if (!stillHasToken && !hasOAuthReturn && !recentReload) sessionStorage.setItem('auth401_reload', String(Date.now())); } catch {} if (!stillHasToken && !hasOAuthReturn && !recentReload) window.location.reload(); } async function downloadBlob(url: string, filename?: string) { const sentToken = getToken(); const res = await fetch(`${API_URL}${url}`, { headers: { ...(sentToken ? { 'X-Auth-Token': sentToken } : {}) } }); if (res.status === 401) { handleUnauthorized(sentToken); throw new Error('Unauthorized'); } if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `HTTP ${res.status}`); } const disposition = res.headers.get('Content-Disposition') || ''; const serverFilename = disposition.match(/filename="?([^";]+)"?/i)?.[1]; const blob = await res.blob(); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = filename || serverFilename || 'download'; document.body.appendChild(link); link.click(); document.body.removeChild(link); const href = link.href; setTimeout(() => URL.revokeObjectURL(href), 60000); }
// Нативное скачивание браузером: без Blob и без накопления всего файла в памяти.
// Для закрытых API JWT остаётся на сервере, в URL выдаётся одноразовый билет.
async function downloadNative(url: string) {
  let target = url;
  if (getToken()) {
    const ticket = await fetchApi('/api/downloads/ticket', {
      method: 'POST',
      body: JSON.stringify({ target: url }),
    });
    target = ticket.url;
  }
  const link = document.createElement('a');
  link.href = `${API_URL}${target}`;
  link.setAttribute('download', '');
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
async function fetchBlob(url: string) { const sentToken = getToken(); const res = await fetch(`${API_URL}${url}`, { headers: { ...(sentToken ? { 'X-Auth-Token': sentToken } : {}) } }); if (res.status === 401) { handleUnauthorized(sentToken); throw new Error('Unauthorized'); } if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `HTTP ${res.status}`); } return res.blob(); } async function fetchApiInternal(path: string, options?: RequestInit) { let sentToken: string | null = null; const doFetch = () => { sentToken = getToken(); return fetch(`${API_URL}${path}`, { cache: 'no-store', ...options, headers: { 'Content-Type': 'application/json', ...(sentToken ? { 'X-Auth-Token': sentToken } : {}), ...options?.headers, }, }); }; let res = await doFetch(); if (res.status === 401) { handleUnauthorized(sentToken); throw new Error('Unauthorized'); } if (!res.ok) { const err = await res.json().catch(() => ({})); const e: any = new Error(err.error || `HTTP ${res.status}`); e.status = res.status; e.data = err; throw e; } const ct = res.headers.get('content-type') || ''; if (!ct.includes('application/json')) { /* maintenance-страница nginx (error_page 502/503/504 =200 HTML) в окно переключения blue-green: пауза 1 c, один повтор; принимаем только валидный JSON */ const retryRes: Response | null = await new Promise(r => setTimeout(() => r(null), 1000)).then(() => doFetch().catch(() => null)); if (retryRes && retryRes.status !== 401 && retryRes.ok && String(retryRes.headers.get('content-type') || '').includes('application/json')) return retryRes.json(); const ne: any = new Error('Сервер вернул не-JSON ответ (HTML)'); ne.status = res.status; throw ne; } return res.json(); } // Вход для create/update рекламных блоков: images — массив URL (хранится на сервере как JSON-строка)
export type MenuLinkItem = { key: string; title: string; url: string; isActive: boolean; sortOrder: number };
type AdBlockInput = Omit<Partial<AdBlock>, 'images'> & { images?: string[] };

// Дедупликация одновременных одинаковых GET-запросов (например auth/me и branding
// из нескольких контекстов при старте страницы). Каждому вызывающему отдаём копию,
// чтобы сортировка/мутация массива в одном компоненте не ломала другой.
const inflightGetRequests = new Map<string, Promise<any>>();
async function fetchApi(path: string, options?: RequestInit): Promise<any> {
  const method = (options?.method || 'GET').toUpperCase();
  if (method !== 'GET') return fetchApiInternal(path, options);
  const clone = (data: any) => (typeof structuredClone === 'function' ? structuredClone(data) : JSON.parse(JSON.stringify(data)));
  const existing = inflightGetRequests.get(path);
  if (existing) return existing.then(clone);
  const base = fetchApiInternal(path, options);
  inflightGetRequests.set(path, base);
  const done = () => { if (inflightGetRequests.get(path) === base) inflightGetRequests.delete(path); };
  base.then(done, done);
  return base.then(clone);
}

export const api = {
  discounts: {
    list: () => fetchApi('/api/discounts'),
    create: (data: any) => fetchApi('/api/discounts', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/discounts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    remove: (id: string) => fetchApi(`/api/discounts/${id}`, { method: 'DELETE' }),
    products: (q = '', ids: string[] = []) => fetchApi(`/api/discounts/products?q=${encodeURIComponent(q)}${ids.length ? `&ids=${encodeURIComponent(ids.join(','))}` : ''}`),
    categories: () => fetchApi('/api/discounts/categories'),
    getSliderSettings: (): Promise<{ sliderStyle: string; cardStyle?: string }> => fetchApi('/api/discounts/slider-settings'),
    saveSliderSettings: (settings: string | { sliderStyle?: string; cardStyle?: string }): Promise<{ sliderStyle: string; cardStyle?: string }> => fetchApi('/api/discounts/slider-settings', { method: 'PUT', body: JSON.stringify(typeof settings === 'string' ? { sliderStyle: settings } : settings) }),
  },
  referral: {
    get: (): Promise<{ code: string; balance: number; referrals: { id: string; name: string; email: string; createdAt: string; earned: number }[] }> => fetchApi('/api/referral'),
    claim: (refCode: string): Promise<{ ok: boolean; referrerGot: number; referredGot: number }> => fetchApi('/api/referral/claim', { method: 'POST', body: JSON.stringify({ refCode }) }),
  },

  wallet: {
    get: (contactId: string) => fetchApi(`/api/wallet/${contactId}`),
    adjust: (contactId: string, data: { amount: number; comment?: string }) => fetchApi(`/api/wallet/${contactId}/adjust`, { method: 'POST', body: JSON.stringify(data) }),
  },
  vitrinePromo: {
    campaigns: (): Promise<any[]> => fetch(`${API_URL}/api/vitrine-promo/campaigns`).then(r => r.ok ? r.json() : []),
    settings: (): Promise<{ sliderStyle: string; cardStyle?: string }> => fetch(`${API_URL}/api/vitrine-promo/settings`).then(r => r.ok ? r.json() : { sliderStyle: 'gloss' }).catch(() => ({ sliderStyle: 'gloss' })),
    cartCalc: (data: any): Promise<any> => fetch(`${API_URL}/api/vitrine-promo/cart-calc`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(getToken() ? { 'X-Auth-Token': getToken()! } : {}) }, body: JSON.stringify(data) }).then(r => r.json()),
    checkout: (data: any): Promise<any> => fetch(`${API_URL}/api/vitrine-promo/checkout`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(getToken() ? { 'X-Auth-Token': getToken()! } : {}) }, body: JSON.stringify(data) }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Ошибка оформления заказа'); return j; }),
  },
  labels: {
    templates: (): Promise<LabelTemplate[]> => fetchApi('/api/label-templates'),
    createTemplate: (data: Partial<LabelTemplate>): Promise<LabelTemplate> => fetchApi('/api/label-templates', { method: 'POST', body: JSON.stringify(data) }),
    updateTemplate: (id: string, data: Partial<LabelTemplate>): Promise<LabelTemplate> => fetchApi(`/api/label-templates/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteTemplate: (id: string): Promise<{ ok: boolean }> => fetchApi(`/api/label-templates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    printData: (productIds: string[], priceTypeId?: string): Promise<{ items: LabelPrintItem[]; priceType: { id: string; name: string } | null }> => fetchApi('/api/labels/print-data', { method: 'POST', body: JSON.stringify({ productIds, priceTypeId }) }),
    barcodeUrl: (text: string, format?: string) => `/api/labels/barcode?text=${encodeURIComponent(text)}${format ? `&format=${format}` : ''}`,
  },
 onecPlugin: { orders: (params?: { days?: number; search?: string; limit?: number; offset?: number; includeDetails?: boolean }): Promise<{ orders: any[]; days?: number; limit?: number; search?: string; total?: number; offset?: number; detailsById?: Record<string, any> }> => { const qs = new URLSearchParams(); if (params?.days !== undefined) qs.set('days', String(params.days)); if (params?.search) qs.set('search', params.search); if (params?.limit !== undefined) qs.set('limit', String(params.limit)); if (params?.offset !== undefined) qs.set('offset', String(params.offset)); if (params?.includeDetails) qs.set('includeDetails', '1'); const suffix = qs.toString(); return fetchApi(`/api/onec-plugin/orders${suffix ? `?${suffix}` : ''}`); }, orderDetails: (id: string): Promise<any> => fetchApi(`/api/onec-plugin/orders/${encodeURIComponent(id)}/details`), orderDocumentPdf: (orderId: string, kind: 'invoice' | 'act', documentId: string): Promise<Blob> => fetchBlob(`/api/onec-plugin/orders/${encodeURIComponent(orderId)}/documents/${kind}/${encodeURIComponent(documentId)}/pdf`), downloadOrderDocumentPdf: (orderId: string, kind: 'invoice' | 'act', documentId: string, fileName: string): Promise<void> => downloadBlob(`/api/onec-plugin/orders/${encodeURIComponent(orderId)}/documents/${kind}/${encodeURIComponent(documentId)}/pdf`, fileName) }, platformSupport: { tenants: (): Promise<Array<{ slug: string; name: string; status: string; url: string }>> => fetchApi('/api/platform-support/tenants'), threads: (slug: string): Promise<{ tenant: string; tenantName: string; threads: Array<{ chatId: string; user: { id: string; name: string; email?: string } | null; lastMessage: ChatMessage | null }> }> => fetchApi(`/api/platform-support/threads?slug=${encodeURIComponent(slug)}`), thread: (slug: string, chatId: string): Promise<{ tenant: string; tenantName: string; chatId: string; user: { id: string; name: string; email?: string } | null; pinnedMessage: { id: string; content: string; createdAt: string; author?: { id: string; name: string } } | null; messages: ChatMessage[]; supportUserId: string | null; reads: Array<{ userId: string; lastReadAt: string }> }> => fetchApi(`/api/platform-support/thread?slug=${encodeURIComponent(slug)}&chatId=${encodeURIComponent(chatId)}`), react: (slug: string, data: { chatId: string; messageId: string; emoji: string }) => fetchApi('/api/platform-support/react', { method: 'POST', body: JSON.stringify({ slug, ...data }) }),
    editMessage: (slug: string, data: { chatId: string; messageId: string; content: string }) => fetchApi('/api/platform-support/message', { method: 'PATCH', body: JSON.stringify({ slug, ...data }) }),
    deleteMessage: (slug: string, data: { chatId: string; messageId: string }) => fetchApi('/api/platform-support/delete', { method: 'POST', body: JSON.stringify({ slug, ...data }) }),
    pinMessage: (slug: string, data: { chatId: string; messageId: string }) => fetchApi('/api/platform-support/pin', { method: 'POST', body: JSON.stringify({ slug, ...data }) }),
    messageToTask: (slug: string, data: { chatId: string; messageId: string }): Promise<{ taskId: string }> => fetchApi('/api/platform-support/task', { method: 'POST', body: JSON.stringify({ slug, ...data }) }),
    messageToReminder: (slug: string, data: { chatId: string; messageId: string; remindAt: string }) => fetchApi('/api/platform-support/reminder', { method: 'POST', body: JSON.stringify({ slug, ...data }) }),
    markRead: (slug: string, chatId: string) => fetchApi('/api/platform-support/read', { method: 'POST', body: JSON.stringify({ slug, chatId }) }),
    reply: (slug: string, chatId: string, content: string, attachmentIds?: string[], replyToId?: string) => fetchApi('/api/platform-support/reply', { method: 'POST', body: JSON.stringify({ slug, chatId, content, attachmentIds, replyToId }) }) }, auth: { login: (login: string, password: string) => fetchApi('/api/auth/login', { method: 'POST', body: JSON.stringify({ login, password }) }), register: (email: string, password: string, name: string, username?: string, refCode?: string) => fetchApi('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password, name, username, refCode }) }), me: (): Promise<User> => fetchApi('/api/auth/me'), impersonate: (userId: string) => fetchApi('/api/auth/impersonate', { method: 'POST', body: JSON.stringify({ userId }) }), stopImpersonation: () => fetchApi('/api/auth/stop-impersonation', { method: 'POST' }), guest: () => fetchApi('/api/auth/guest', { method: 'POST' }), }, tasks: {
    markSpam: (id: string): Promise<{ filterCreated: boolean; message?: string }> => fetchApi(`/api/tasks/${id}/mark-spam`, { method: 'POST' }), list: (params?: string): Promise<Task[]> => fetchApi(`/api/tasks${params ? `?${params}` : ''}`), get: (id: string): Promise<Task> => fetchApi(`/api/tasks/${id}`), history: (id: string) => fetchApi(`/api/tasks/${id}/history`), exportPdf: (id: string) => downloadBlob(`/api/tasks/${id}/export/pdf`, `wecrm-zadacha-${id}.pdf`), create: (data: Partial<Task>) => fetchApi('/api/tasks', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<Task>) => fetchApi(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/tasks/${id}`, { method: 'DELETE' }), files: { list: (id: string, path?: string): Promise<{name: string; size: number; createdAt: string; isDirectory?: boolean}[]> => fetchApi(`/api/tasks/${id}/files${path ? `?path=${encodeURIComponent(path)}` : ''}`), upload: (id: string, formData: FormData, path?: string) => fetch(`/api/tasks/${id}/files${path ? `?path=${encodeURIComponent(path)}` : ''}`, { method: 'POST', headers: { 'X-Auth-Token': getToken()! }, body: formData }).then(r => r.json()), delete: (id: string, filename: string, path?: string) => fetchApi(`/api/tasks/${id}/files/${encodeURIComponent(filename)}${path ? `?path=${encodeURIComponent(path)}` : ''}`, { method: 'DELETE' }), download: (id: string, filename: string, path?: string) => fetch(`${API_URL}/api/tasks/${id}/files/${encodeURIComponent(filename)}/download${path ? `?path=${encodeURIComponent(path)}` : ''}`, { headers: { 'X-Auth-Token': getToken()! } }), }, }, yandex: { getSettings: () => fetchApi('/api/yandex/settings'), saveSettings: (data: { apiKey: string }) => fetchApi('/api/yandex/settings', { method: 'POST', body: JSON.stringify(data) }) }, dgis: { getSettings: () => fetchApi('/api/dgis/settings'), saveSettings: (data: { apiKey?: string; isActive?: boolean }) => fetchApi('/api/dgis/settings', { method: 'POST', body: JSON.stringify(data) }) },
    yandexMetrika: {
      getSettings: (): Promise<{ counterId: string; hasToken: boolean; isActive: boolean }> => fetchApi('/api/yandex-metrika/settings'),
      saveSettings: (data: { counterId?: string; token?: string; isActive: boolean }): Promise<{ counterId: string; hasToken: boolean; isActive: boolean }> => fetchApi('/api/yandex-metrika/settings', { method: 'POST', body: JSON.stringify(data) }),
      getStatus: (): Promise<{ ok: boolean; counterId: string; visitsToday: number }> => fetchApi('/api/yandex-metrika/status'),
      getSummary: (params?: { date1?: string; date2?: string; counter?: string; refresh?: boolean }): Promise<any> => { const q = new URLSearchParams(); if (params?.date1) q.set('date1', params.date1); if (params?.date2) q.set('date2', params.date2); if (params?.counter && params.counter !== 'all') q.set('counter', params.counter); if (params?.refresh) q.set('refresh', '1'); const qs = q.toString(); return fetchApi(`/api/yandex-metrika/summary${qs ? `?${qs}` : ''}`).catch(() => null); },
    }, reservations: { list: () => fetchApi('/api/reservations'), create: (data: any) => fetchApi('/api/reservations', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: any) => fetchApi(`/api/reservations/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/reservations/${id}`, { method: 'DELETE' }), issue: (id: string) => fetchApi(`/api/reservations/${id}/issue`, { method: 'POST' }), byProduct: (productId: string, warehouseId?: string): Promise<any[]> => fetchApi(`/api/reservations/by-product/${productId}${warehouseId ? `?warehouseId=${warehouseId}` : ''}`), downloadPdf: (id: string, number: number | string) => downloadBlob(`/api/reservations/${id}/pdf`, `schet-${typeof number === 'number' ? `We-${number}` : number}.pdf`), aktPdf: (id: string, number: string) => downloadBlob(`/api/reservations/${id}/akt.pdf`, `AVR-${number}.pdf`), updPdf: (id: string, number: string) => downloadBlob(`/api/reservations/${id}/upd.pdf`, `UPD-${number}.pdf`), updXml: (id: string) => downloadBlob(`/api/reservations/${id}/upd.xml`), previewPdf: (id: string, document: 'pdf' | 'akt.pdf' | 'upd.pdf') => fetchBlob(`/api/reservations/${id}/${document}`), share: (id: string, taskId: string) => fetchApi(`/api/reservations/${id}/share`, { method: 'POST', body: JSON.stringify({ taskId }) }), },
  sales: { list: () => fetchApi('/api/sales'), create: (data: any) => fetchApi('/api/sales', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: any) => fetchApi(`/api/sales/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), downloadPdf: (id: string, number: number | string) => downloadBlob(`/api/sales/${id}/pdf`, `nakladnaya-${typeof number === 'number' ? String(number).padStart(6, '0') : number}.pdf`), pkoPdf: (id: string, number: string) => downloadBlob(`/api/sales/${id}/pko.pdf`, `PKO-${number}.pdf`), aktPdf: (id: string, number: string) => downloadBlob(`/api/sales/${id}/akt.pdf`, `AVR-${number}.pdf`), updPdf: (id: string, number: string) => downloadBlob(`/api/sales/${id}/upd.pdf`, `UPD-${number}.pdf`), updXml: (id: string) => downloadBlob(`/api/sales/${id}/upd.xml`), previewPdf: (id: string, document: 'pdf' | 'akt.pdf' | 'upd.pdf' | 'pko.pdf') => fetchBlob(`/api/sales/${id}/${document}`) },
  // Префиксы номеров резервов и заказов (Каталог, кнопка-шестерёнка у поиска; менять может только админ)
  numberPrefixes: {
    get: (): Promise<{ reservePrefix: string; salePrefix: string }> => fetchApi('/api/number-prefixes'),
    save: (data: { reservePrefix?: string; salePrefix?: string }): Promise<{ reservePrefix: string; salePrefix: string }> => fetchApi('/api/number-prefixes', { method: 'PUT', body: JSON.stringify(data) }),
  }, subscriptions: { list: () => fetchApi('/api/subscriptions'), my: () => fetchApi('/api/subscriptions/my'), cancel: (id: string) => fetchApi(`/api/subscriptions/${id}/cancel`, { method: 'POST' }), create: (data: any) => fetchApi('/api/subscriptions', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: any) => fetchApi(`/api/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), renew: (id: string) => fetchApi(`/api/subscriptions/${id}/renew`, { method: 'POST' }) }, contacts: { list: (params?: string): Promise<Contact[]> => fetchApi(`/api/contacts${params ? `?${params}` : ''}`),
    get: (id: string): Promise<Contact> => fetchApi(`/api/contacts/${id}`),
    byEmails: (emails: string[]): Promise<Record<string, { id: string; name: string }>> => fetchApi('/api/contacts/by-emails', { method: 'POST', body: JSON.stringify({ emails }) }),
    statsBatch: (ids: string[]): Promise<Record<string, { points: number; income: number | null }>> => fetchApi('/api/contacts/stats-batch', { method: 'POST', body: JSON.stringify({ ids }) }), confirmRequisites: (id: string): Promise<{ id: string; requisitesStatus: string | null }> => fetchApi(`/api/contacts/${id}/confirm-requisites`, { method: 'POST' }), create: (data: Partial<Contact>) => fetchApi('/api/contacts', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<Contact>) => fetchApi(`/api/contacts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/contacts/${id}`, { method: 'DELETE' }),
    merge: (targetId: string, sourceIds: string[]) => fetchApi('/api/contacts/merge', { method: 'POST', body: JSON.stringify({ targetId, sourceIds }) }),
    changeKind: (ids: string[], kind: 'contact' | 'organization'): Promise<{ success: boolean; updated: number }> => fetchApi('/api/contacts/bulk-kind', { method: 'POST', body: JSON.stringify({ ids, kind }) }),
    checkDuplicates: (data: any): Promise<{ duplicates: any[] }> => fetchApi('/api/contacts/check-duplicates', { method: 'POST', body: JSON.stringify(data) }),
    mergeNew: (targetId: string, data: any): Promise<Contact> => fetchApi('/api/contacts/merge-new', { method: 'POST', body: JSON.stringify({ targetId, data }) }),
    import: (format: 'vcf' | 'csv' | 'xlsx', data: string) => fetchApi('/api/contacts/import', { method: 'POST', body: JSON.stringify({ format, data }) }),
}, clientDevices: {
    installer: (contactId?: string): Promise<void> => downloadNative(`/api/client-devices/installer${contactId ? `?contactId=${encodeURIComponent(contactId)}` : ''}`),
    list: (contactId: string): Promise<ClientDevice[]> => fetchApi(`/api/client-devices?contactId=${contactId}`),
    update: (id: string, data: Partial<ClientDevice>): Promise<ClientDevice> => fetchApi(`/api/client-devices/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string): Promise<{ ok: boolean }> => fetchApi(`/api/client-devices/${id}`, { method: 'DELETE' }),
  }, contactAccesses: { list: (contactId: string): Promise<ContactAccess[]> => fetchApi(`/api/contact-accesses?contactId=${contactId}`), create: (data: Partial<ContactAccess> & { contactId: string; direction: ContactAccessDirection; values?: Record<string, unknown> }): Promise<ContactAccess> => fetchApi('/api/contact-accesses', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<ContactAccess> & { values?: Record<string, unknown> }): Promise<ContactAccess> => fetchApi(`/api/contact-accesses/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/contact-accesses/${id}`, { method: 'DELETE' }), }, deals: { list: (params?: string): Promise<Deal[]> => fetchApi(`/api/deals${params ? `?${params}` : ''}`), create: (data: Partial<Deal>) => fetchApi('/api/deals', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<Deal>) => fetchApi(`/api/deals/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/deals/${id}`, { method: 'DELETE' }), }, projects: { list: (params?: string): Promise<Project[]> => fetchApi(`/api/projects${params ? `?${params}` : ''}`), get: (id: string): Promise<Project> => fetchApi(`/api/projects/${id}`), create: (data: Partial<Project>) => fetchApi('/api/projects', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<Project>) => fetchApi(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/projects/${id}`, { method: 'DELETE' }), }, dashboard: { stats: (): Promise<DashboardStats> => fetchApi('/api/dashboard/stats'), activities: (): Promise<Activity[]> => fetchApi('/api/dashboard/activities'), layout: (): Promise<DashboardMetricSetting[]> => fetchApi('/api/dashboard/layout'), saveLayout: (items: Array<{ metricKey: string; visible: boolean }>) => fetchApi('/api/dashboard/layout', { method: 'PUT', body: JSON.stringify({ items }) }), }, favorites: {
  list: (): Promise<any[]> => fetchApi('/api/favorites'),
  createGroup: (name: string): Promise<any[]> => fetchApi('/api/favorites/groups', { method: 'POST', body: JSON.stringify({ name }) }),
  deleteGroup: (id: string): Promise<any[]> => fetchApi(`/api/favorites/groups/${id}`, { method: 'DELETE' }),
  addItem: (groupId: string, productId: string): Promise<any[]> => fetchApi(`/api/favorites/groups/${groupId}/items`, { method: 'POST', body: JSON.stringify({ productId }) }),
  removeItem: (groupId: string, productId: string): Promise<any[]> => fetchApi(`/api/favorites/groups/${groupId}/items/${productId}`, { method: 'DELETE' }),
  shareLink: (groupId: string, renew?: boolean): Promise<{ url: string }> => fetchApi(`/api/favorites/groups/${groupId}/share`, { method: 'POST', body: JSON.stringify({ renew: !!renew }) }),
  getShared: (token: string): Promise<any> => fetchApi(`/api/favorites/shared/${token}`),
  acceptShared: (token: string): Promise<{ ok: boolean; sharedByName: string }> => fetchApi(`/api/favorites/shared/${token}/accept`, { method: 'POST' }),
}, users: { list: (): Promise<User[]> => fetchApi('/api/users'), create: (data: { email: string; password: string; name: string; roleId?: string }) => fetchApi('/api/users', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<User>) => fetchApi(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string, reassignToId?: string) => fetchApi(`/api/users/${id}`, { method: 'DELETE', body: JSON.stringify({ reassignToId }) }), deletePreview: (id: string): Promise<UserDeletePreview> => fetchApi(`/api/users/${id}/delete-preview`), resetPassword: (id: string, password: string) => fetchApi(`/api/users/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ password }) }),
    online: () => fetchApi('/api/users/online'),
    heartbeat: () => fetchApi('/api/users/heartbeat', { method: 'POST' }),
    uploadAvatar: (image: string) => fetchApi('/api/users/avatar', { method: 'POST', body: JSON.stringify({ image }) }),
    deleteAvatar: () => fetchApi('/api/users/avatar', { method: 'DELETE' }), }, roles: { list: (): Promise<Role[]> => fetchApi('/api/roles'), create: (data: Partial<Role>) => fetchApi('/api/roles', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<Role>) => fetchApi(`/api/roles/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/roles/${id}`, { method: 'DELETE' }), }, statuses: { list: (entityType?: string): Promise<Status[]> => fetchApi(`/api/statuses${entityType ? `?entityType=${entityType}` : ''}`), create: (data: Partial<Status>) => fetchApi('/api/statuses', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<Status>) => fetchApi(`/api/statuses/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), delete: (id: string) => fetchApi(`/api/statuses/${id}`, { method: 'DELETE' }), }, profile: { get: (): Promise<User> => fetchApi('/api/profile'), update: (data: Partial<User>) => fetchApi('/api/profile', { method: 'PATCH', body: JSON.stringify(data) }), changePassword: (currentPassword: string, newPassword: string) => fetchApi('/api/profile/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  },

  soundSettings: {
    get: (): Promise<{ message: string | null; task: string | null; call: string | null }> => fetchApi('/api/sound-settings'),
    upload: (kind: string, audio: string) => fetchApi('/api/sound-settings', { method: 'POST', body: JSON.stringify({ kind, audio }) }),
    reset: (kind: string) => fetchApi(`/api/sound-settings/${kind}`, { method: 'DELETE' }), }, comments: { list: (taskId: string): Promise<Comment[]> => fetchApi(`/api/tasks/${taskId}/comments`), create: (taskId: string, content: string, attachmentIds?: string[], isInternal?: boolean) => fetchApi(`/api/tasks/${taskId}/comments`, { method: 'POST', body: JSON.stringify({ content, attachmentIds, isInternal }) }), delete: (taskId: string, commentId: string) => fetchApi(`/api/tasks/${taskId}/comments/${commentId}`, { method: 'DELETE' }), pin: (taskId: string, commentId: string): Promise<Comment> => fetchApi(`/api/tasks/${taskId}/comments/${commentId}/pin`, { method: 'PATCH' }), markRead: (taskId: string) => fetchApi(`/api/tasks/${taskId}/comments/read`, { method: 'POST' }), }, push: { vapidKey: () => fetchApi('/api/push/vapid-public-key'), subscribe: (data: any) => fetchApi('/api/push/subscribe', { method: 'POST', body: JSON.stringify(data) }), unsubscribe: (data: any) => fetchApi('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify(data) }), }, emailSettings: { get: (): Promise<EmailSettings | null> => fetchApi('/api/email-settings'), save: (data: Partial<EmailSettings> & { imapPass?: string }) => fetchApi('/api/email-settings', { method: 'POST', body: JSON.stringify(data) }), delete: () => fetchApi('/api/email-settings', { method: 'DELETE' }), }, chat: {
    // Legacy-эндпоинты общего чата (совместимость с виджетом FloatingGlobalChat)
    list: (afterId?: string): Promise<ChatMessage[]> => fetchApi(`/api/chat${afterId ? `?afterId=${afterId}` : ''}`),
    listPage: async (beforeId?: string): Promise<{ messages: ChatMessage[]; hasMore: boolean }> => { const sentToken = getToken(); const res = await fetch(`/api/chat${beforeId ? `?beforeId=${encodeURIComponent(beforeId)}` : ''}`, { headers: { ...(sentToken ? { 'X-Auth-Token': sentToken } : {}) } }); if (res.status === 401) { handleUnauthorized(sentToken); throw new Error('Unauthorized'); } if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `HTTP ${res.status}`); } const messages = await res.json(); return { messages, hasMore: res.headers.get('X-Chat-Has-More') === 'true' }; },
    send: (content: string, replyToId?: string, recipientIds?: string[], attachmentIds?: string[]) => fetchApi('/api/chat', { method: 'POST', body: JSON.stringify({ content, replyToId, recipientIds, attachmentIds }) }),
    markAsRead: (messageId: string) => fetchApi(`/api/chat/${messageId}/read`, { method: 'POST' }),
    delete: (id: string) => fetchApi(`/api/chat/${id}`, { method: 'DELETE' }),
    react: (messageId: string, emoji: string) => fetchApi(`/api/chat/${messageId}/react`, { method: 'POST', body: JSON.stringify({ emoji }) }),
    // Комнаты чатов: личные, группы, поддержка
    chats: (q?: string): Promise<ChatSummary[]> => fetchApi(`/api/chat/chats${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    createChat: (type: 'direct' | 'group', memberIds: string[], title?: string): Promise<ChatSummary> => fetchApi('/api/chat/chats', { method: 'POST', body: JSON.stringify({ type, memberIds, title }) }),
    messages: async (chatId: string, beforeId?: string): Promise<{ messages: ChatMessage[]; hasMore: boolean; reads: ChatRead[] }> => { const sentToken = getToken(); const res = await fetch(`/api/chat/chats/${chatId}/messages${beforeId ? `?beforeId=${encodeURIComponent(beforeId)}` : ''}`, { headers: { ...(sentToken ? { 'X-Auth-Token': sentToken } : {}) } }); if (res.status === 401) { handleUnauthorized(sentToken); throw new Error('Unauthorized'); } if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `HTTP ${res.status}`); } const data = await res.json(); return { ...data, hasMore: res.headers.get('X-Chat-Has-More') === 'true' }; },
    sendTo: (chatId: string, data: { content?: string; replyToId?: string; attachmentIds?: string[]; mentionIds?: string[]; poll?: { question: string; options: string[]; multiple?: boolean } }): Promise<ChatMessage> => fetchApi(`/api/chat/chats/${chatId}/messages`, { method: 'POST', body: JSON.stringify({ content: '', ...data }) }),
    editMessage: (chatId: string, messageId: string, content: string) => fetchApi(`/api/chat/chats/${chatId}/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify({ content }) }),
    pinMessage: (chatId: string, messageId: string): Promise<{ pinnedMessage: ChatSummary['pinnedMessage'] }> => fetchApi(`/api/chat/chats/${chatId}/messages/${messageId}/pin`, { method: 'POST' }),
    forwardMessage: (chatId: string, messageId: string, toChatIds: string[]) => fetchApi(`/api/chat/chats/${chatId}/messages/${messageId}/forward`, { method: 'POST', body: JSON.stringify({ toChatIds }) }),
    markChatRead: (chatId: string, messageId?: string) => fetchApi(`/api/chat/chats/${chatId}/read`, { method: 'POST', body: JSON.stringify({ messageId }) }),
    // Heartbeat «смотрю этот чат на экране» — сервер не шлёт push, пока чат открыт
    viewing: (chatId: string | null) => fetchApi('/api/chat/viewing', { method: 'POST', body: JSON.stringify({ chatId }) }),
    typing: (chatId: string) => fetchApi(`/api/chat/chats/${chatId}/typing`, { method: 'POST' }),
    muteChat: (chatId: string, mutedUntil: string | null) => fetchApi(`/api/chat/chats/${chatId}/mute`, { method: 'POST', body: JSON.stringify({ mutedUntil }) }),
    searchChat: (chatId: string, q: string): Promise<ChatMessage[]> => fetchApi(`/api/chat/chats/${chatId}/search?q=${encodeURIComponent(q)}`),
    // Все файлы, отправленные в чат — список открывается по клику на аватарку
    chatFiles: (chatId: string): Promise<FileAttachment[]> => fetchApi(`/api/chat/chats/${chatId}/files`),
    votePoll: (optionId: string): Promise<ChatMessage> => fetchApi(`/api/chat/polls/${optionId}/vote`, { method: 'POST' }),
    messageToTask: (chatId: string, messageId: string): Promise<{ taskId: string }> => fetchApi(`/api/chat/chats/${chatId}/messages/${messageId}/task`, { method: 'POST' }),
    updateChat: (chatId: string, data: { title?: string; avatar?: string | null; addMemberIds?: string[]; removeMemberIds?: string[] }): Promise<ChatSummary> => fetchApi(`/api/chat/chats/${chatId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    inviteLink: (chatId: string): Promise<{ code: string; path: string }> => fetchApi(`/api/chat/chats/${chatId}/invite-link`),
    clearChat: (chatId: string, scope: 'me' | 'all') => fetchApi(`/api/chat/chats/${chatId}/clear`, { method: 'POST', body: JSON.stringify({ scope }) }),
    leaveChat: (chatId: string) => fetchApi(`/api/chat/chats/${chatId}/leave`, { method: 'POST' }),
    deleteChat: (chatId: string) => fetchApi(`/api/chat/chats/${chatId}`, { method: 'DELETE' }),
  }, supportChat: { my: (): Promise<{ task: Task | null; messages: any[] }> => fetchApi('/api/support-chat'), send: (content: string, attachmentIds?: string[]): Promise<{ task: Task; message: any }> => fetchApi('/api/support-chat', { method: 'POST', body: JSON.stringify({ content, attachmentIds }) }), tickets: (): Promise<Task[]> => fetchApi('/api/support-chat/tickets'), taskMessages: (taskId: string): Promise<{ task: Task; messages: any[] }> => fetchApi(`/api/support-chat/task/${taskId}`), reply: (taskId: string, content: string, attachmentIds?: string[]): Promise<{ task: Task; message: any }> => fetchApi(`/api/support-chat/task/${taskId}`, { method: 'POST', body: JSON.stringify({ content, attachmentIds }) }), }, adBlocks: { list: (): Promise<AdBlock[]> => fetchApi('/api/ad-blocks'), listAll: (): Promise<AdBlock[]> => fetchApi('/api/ad-blocks/all'), create: (data: AdBlockInput) => fetchApi('/api/ad-blocks', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: AdBlockInput) => fetchApi(`/api/ad-blocks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), remove: (id: string) => fetchApi(`/api/ad-blocks/${id}`, { method: 'DELETE' }), },
promoBlocks: { list: (): Promise<PromoBlock[]> => fetchApi('/api/promo-blocks'), listAll: (): Promise<PromoBlock[]> => fetchApi('/api/promo-blocks/all'), create: (data: Partial<PromoBlock>) => fetchApi('/api/promo-blocks', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<PromoBlock>) => fetchApi(`/api/promo-blocks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), remove: (id: string) => fetchApi(`/api/promo-blocks/${id}`, { method: 'DELETE' }), }, loginSlides: { list: (): Promise<LoginSlide[]> => fetchApi('/api/login-slides'), listAll: (): Promise<LoginSlide[]> => fetchApi('/api/login-slides/all'), create: (data: Partial<LoginSlide>) => fetchApi('/api/login-slides', { method: 'POST', body: JSON.stringify(data) }), update: (id: string, data: Partial<LoginSlide>) => fetchApi(`/api/login-slides/${id}`, { method: 'PATCH', body: JSON.stringify(data) }), remove: (id: string) => fetchApi(`/api/login-slides/${id}`, { method: 'DELETE' }), getText: (): Promise<LoginBrandText> => fetchApi('/api/login-slides/text'), saveText: (data: LoginBrandText) => fetchApi('/api/login-slides/text', { method: 'PUT', body: JSON.stringify(data) }), }, uploads: { list: (entityType: string, entityId: string): Promise<FileAttachment[]> => fetchApi(`/api/uploads?entityType=${entityType}&entityId=${entityId}`), upload: (file: File, entityType: string, entityId: string, kind?: string) => { const form = new FormData(); form.append('file', file); form.append('entityType', entityType); form.append('entityId', entityId); if (kind) form.append('kind', kind); return fetch(`${API_URL}/api/uploads`, { method: 'POST', headers: { ...(getToken() ? { 'X-Auth-Token': getToken()! } : {}) }, body: form, }).then(r => { if (!r.ok) throw new Error('Upload failed'); return r.json(); }); }, delete: (id: string) => fetchApi(`/api/uploads/${id}`, { method: 'DELETE' }), }, stickers: { list: (): Promise<any[]> => fetchApi('/api/stickers'), upload: (title: string, files: File[]) => { const form = new FormData(); form.append('title', title); files.forEach(f => form.append('files', f)); return fetch(`${API_URL}/api/stickers`, { method: 'POST', headers: { ...(getToken() ? { 'X-Auth-Token': getToken()! } : {}) }, body: form, }).then(r => { if (!r.ok) throw new Error('Upload failed'); return r.json(); }); }, remove: (id: string) => fetchApi(`/api/stickers/${id}`, { method: 'DELETE' }), },
  telephony: {
    getSettings: (): Promise<TelephonySettings | null> => fetchApi('/api/telephony/settings'),
    saveSettings: (data: Partial<TelephonySettings>) => fetchApi('/api/telephony/settings', { method: 'POST', body: JSON.stringify(data) }),
    getCalls: (params?: string): Promise<{ calls: Call[]; total: number }> => fetchApi(`/api/telephony/calls${params ? `?${params}` : ''}`),
    updateCall: (id: string, data: Partial<Call>) => fetchApi(`/api/telephony/calls/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    callback: (phone: string, employeeId?: number) => fetchApi('/api/telephony/callback', { method: 'POST', body: JSON.stringify({ phone, employeeId }) }),
    getEmployees: (): Promise<NovofonEmployee[]> => fetchApi('/api/telephony/employees'),
    downloadRecord: (callId: string) => `${API_URL}/api/telephony/records/${callId}/download`,
    getSms: (params?: string): Promise<{ items: SmsMessage[]; total: number }> => fetchApi(`/api/telephony/sms${params ? `?${params}` : ''}`),
    getWebRtcKey: (): Promise<{ key: string | null; sip: string | null }> => fetchApi('/api/telephony/webrtc/key'),
    testConnection: (): Promise<{ ok: boolean; employees?: number; error?: string }> => fetchApi('/api/telephony/test', { method: 'POST' }),
  },
  notifications: {
    list: (limit?: number): Promise<{ items: any[]; unreadCount: number }> => fetchApi(`/api/notifications?limit=${limit || 5}`),
    markRead: (id: string) => fetchApi(`/api/notifications/${id}/read`, { method: 'PATCH' }),
    markAllRead: () => fetchApi('/api/notifications/read-all', { method: 'POST' }),
    deleteAll: () => fetchApi('/api/notifications', { method: 'DELETE' }),
  },
  max: {
    getSettings: () => fetchApi('/api/max/settings'),
    saveSettings: (data: any) => fetchApi('/api/max/settings', { method: 'POST', body: JSON.stringify(data) }),
    sendMessage: (chatId: string, text: string) => fetchApi('/api/max/send', { method: 'POST', body: JSON.stringify({ chatId, text }) }),
    getMyChat: () => fetchApi('/api/max/my-chat'),
    linkChat: (chatId: string) => fetchApi('/api/max/link-chat', { method: 'POST', body: JSON.stringify({ chatId }) }),
  },
  telegram: {
    getSettings: () => fetchApi('/api/telegram/settings'),
    saveSettings: (data: any) => fetchApi('/api/telegram/settings', { method: 'POST', body: JSON.stringify(data) }),
    sendMessage: (chatId: string, text: string) => fetchApi('/api/telegram/send', { method: 'POST', body: JSON.stringify({ chatId, text }) }),
    getMyChat: () => fetchApi('/api/telegram/my-chat'),
    getChats: () => fetchApi('/api/telegram/chats'),
    linkChat: (chatId: string) => fetchApi('/api/telegram/link-chat', { method: 'POST', body: JSON.stringify({ chatId }) }),
  },
  vpn: {
    getSettings: () => fetchApi('/api/vpn/settings'),
    saveSettings: (data: { isActive: boolean; subscriptionUrl?: string }) => fetchApi('/api/vpn/settings', { method: 'POST', body: JSON.stringify(data) }),
    test: (): Promise<{ ok: boolean; servers: number; telegramReachable: boolean }> => fetchApi('/api/vpn/test', { method: 'POST' }),
  },
  beget: {
    account: () => fetchApi('/api/beget/account'),
    domains: () => fetchApi('/api/beget/domains'),
  },
  tochkaPlugin: {
    get: () => fetchApi('/api/tochka-plugin'),
    save: (data: { updateIntervalMinutes?: number }) => fetchApi('/api/tochka-plugin', { method: 'POST', body: JSON.stringify(data) }),
  },
  tochkaAcquiring: {
    get: () => fetchApi('/api/tochka-acquiring'),
    save: (data: any) => fetchApi('/api/tochka-acquiring', { method: 'POST', body: JSON.stringify(data) }),
    pay: (saleId: string, method: string) => fetchApi('/api/tochka-acquiring/pay', { method: 'POST', body: JSON.stringify({ saleId, method }) }),
    paySubscription: (subscriptionId: string) => fetchApi('/api/tochka-acquiring/pay-subscription', { method: 'POST', body: JSON.stringify({ subscriptionId }) }),
    paymentStatus: (orderId: string) => fetchApi(`/api/tochka-acquiring/status/${orderId}`),
  },
  oneCPlugin: {
    get: () => fetchApi('/api/onec-plugin'),
    save: (data: any) => fetchApi('/api/onec-plugin', { method: 'POST', body: JSON.stringify(data) }),
    test: (data?: any) => fetchApi('/api/onec-plugin/test', { method: 'POST', body: JSON.stringify(data ?? {}) }),
    sync: () => fetchApi('/api/onec-plugin/sync', { method: 'POST' }),
    pruneCategories: () => fetchApi('/api/onec-plugin/prune-categories', { method: 'POST' }),
  },
  pskovlinePlugin: {
    get: () => fetchApi('/api/pskovline-plugin'),
    save: (data: any) => fetchApi('/api/pskovline-plugin', { method: 'POST', body: JSON.stringify(data) }),
  },

  dromBazaPlugin: {
    get: () => fetchApi('/api/drom-baza-plugin'),
    save: (data: any) => fetchApi('/api/drom-baza-plugin', { method: 'POST', body: JSON.stringify(data) }),
    sync: () => fetchApi('/api/drom-baza-plugin/sync', { method: 'POST' }),
    price: (): Promise<void> => downloadBlob('/api/drom-baza-plugin/price', 'drom-baza-price.csv'),
  },
  ozonPlugin: {
    get: (): Promise<any> => fetchApi('/api/ozon-plugin'),
    save: (data: any) => fetchApi('/api/ozon-plugin', { method: 'POST', body: JSON.stringify(data) }),
    sync: (): Promise<{ created: number; updated: number; failed: number; errors: string[] }> => fetchApi('/api/ozon-plugin/sync', { method: 'POST' }),
    import: (): Promise<{ created: number; linked: number; skipped: number; errors: string[] }> => fetchApi('/api/ozon-plugin/import', { method: 'POST' }),
    categories: (): Promise<{ items: any[] }> => fetchApi('/api/ozon-plugin/categories'),
    postings: (days = 30): Promise<{ postings: any[]; reserves: any[] }> => fetchApi(`/api/ozon-plugin/postings?days=${days}`),
    // PDF-наклейка отправления для печати (без входа в OZON Seller)
    label: (postingNumber: string): Promise<Blob> => fetchBlob(`/api/ozon-plugin/postings/${encodeURIComponent(postingNumber)}/label`),
    // «Передать к отгрузке» — перевод сборки в статус «Ожидает отгрузки»
    ship: (postingNumber: string): Promise<{ ok: boolean }> => fetchApi(`/api/ozon-plugin/postings/${encodeURIComponent(postingNumber)}/ship`, { method: 'POST' }),
    // Действие со статусом отправления: confirm | assemble | ship | cancel (единый роут, v4→v2 fallback на бэке)
    action: (postingNumber: string, action: string): Promise<{ ok: boolean }> =>
      fetchApi(`/api/ozon-plugin/postings/${encodeURIComponent(postingNumber)}/action`, { method: 'POST', body: JSON.stringify({ action }) }),
  },
  cdekPlugin: {
    get: (): Promise<any> => fetchApi('/api/cdek-plugin'),
    save: (data: any) => fetchApi('/api/cdek-plugin', { method: 'POST', body: JSON.stringify(data) }),
    test: (data?: any) => fetchApi('/api/cdek-plugin/test', { method: 'POST', body: JSON.stringify(data ?? {}) }),
  },
  wordpressPlugin: {
    get: (): Promise<any> => fetchApi('/api/wordpress-plugin'),
    save: (data: any) => fetchApi('/api/wordpress-plugin', { method: 'POST', body: JSON.stringify(data) }),
    test: (data?: any) => fetchApi('/api/wordpress-plugin/test', { method: 'POST', body: JSON.stringify(data ?? {}) }),
  },
  wordpress: {
    syncProducts: (): Promise<any> => fetchApi('/api/wordpress/sync/products', { method: 'POST' }),
    syncOrders: (): Promise<any> => fetchApi('/api/wordpress/sync/orders', { method: 'POST' }),
    state: (): Promise<any> => fetchApi('/api/wordpress/state'),
    products: (limit = 200): Promise<any> => fetchApi(`/api/wordpress/products?limit=${limit}`),
    orders: (limit = 100): Promise<any> => fetchApi(`/api/wordpress/orders?limit=${limit}`),
    ordersSite: (status = '', page = 1): Promise<any> => fetchApi(`/api/wordpress/orders-site?status=${encodeURIComponent(status)}&page=${page}`),
    setOrderStatus: (id: number, status: string): Promise<any> => fetchApi(`/api/wordpress/orders-site/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
  },
  cdek: {
    shipments: (params?: { dealId?: string; contactId?: string }): Promise<any[]> =>
      fetchApi(`/api/cdek/shipments?${params?.dealId ? `dealId=${params.dealId}&` : ''}${params?.contactId ? `contactId=${params.contactId}` : ''}`),
    shipment: (id: string): Promise<any> => fetchApi(`/api/cdek/shipments/${id}`),
    createShipment: (data: any) => fetchApi('/api/cdek/shipments', { method: 'POST', body: JSON.stringify(data) }),
    importShipment: (cdekNumber: string) => fetchApi('/api/cdek/shipments/import', { method: 'POST', body: JSON.stringify({ cdekNumber }) }),
    refreshShipment: (id: string) => fetchApi(`/api/cdek/shipments/${id}/refresh`, { method: 'POST' }),
    deleteShipment: (id: string) => fetchApi(`/api/cdek/shipments/${id}`, { method: 'DELETE' }),
    label: (id: string, filename: string) => downloadBlob(`/api/cdek/shipments/${id}/label`, filename),
    calcTariffList: (data: any) => fetchApi('/api/cdek/calculator/tariffList', { method: 'POST', body: JSON.stringify(data) }),
    cities: (name: string): Promise<any[]> => fetchApi(`/api/cdek/cities?name=${encodeURIComponent(name)}`),
    deliveryPoints: (cityCode: number): Promise<any[]> => fetchApi(`/api/cdek/deliverypoints?cityCode=${cityCode}`),
    webhooks: (): Promise<any> => fetchApi('/api/cdek/webhooks'),
    subscribeWebhook: (host?: string) => fetchApi('/api/cdek/webhooks/subscribe', { method: 'POST', body: JSON.stringify(host ? { host } : {}) }),
    unsubscribeWebhook: (uuid: string) => fetchApi(`/api/cdek/webhooks/${uuid}`, { method: 'DELETE' }),
  },
  wbPlugin: {
    get: (): Promise<any> => fetchApi('/api/wb-plugin'),
    save: (data: any) => fetchApi('/api/wb-plugin', { method: 'POST', body: JSON.stringify(data) }),
    sync: (): Promise<any> => fetchApi('/api/wb-plugin/sync', { method: 'POST' }),
    import: (): Promise<{ created: number; linked: number; skipped: number; errors: string[] }> => fetchApi('/api/wb-plugin/import', { method: 'POST' }),
    test: (): Promise<any> => fetchApi('/api/wb-plugin/test', { method: 'POST' }),
    subjects: (): Promise<any[]> => fetchApi('/api/wb-plugin/subjects'),
    subjectCharcs: (id: number): Promise<any[]> => fetchApi(`/api/wb-plugin/subjects/${id}/charcs`),
  },
  diadocPlugin: {
    get: (): Promise<any> => fetchApi('/api/diadoc-plugin'),
    save: (data: any) => fetchApi('/api/diadoc-plugin', { method: 'POST', body: JSON.stringify(data) }),
    test: (data?: any) => fetchApi('/api/diadoc-plugin/test', { method: 'POST', body: JSON.stringify(data ?? {}) }),
    selectBox: (boxId: string) => fetchApi('/api/diadoc-plugin/box', { method: 'POST', body: JSON.stringify({ boxId }) }),
    documents: (type: 'inbound' | 'outbound' | 'requireSignature'): Promise<{ items: any[] }> =>
      fetchApi(`/api/diadoc-plugin/documents?type=${type}`),
    downloadDocument: (messageId: string, entityId: string, fileName: string) =>
      downloadBlob(`/api/diadoc-plugin/documents/${messageId}/${entityId}/content`, fileName || 'document'),
    counteragents: (): Promise<{ items: any[] }> => fetchApi('/api/diadoc-plugin/counteragents'),
    send: (data: { toBoxId?: string; inn?: string; kpp?: string; fileName: string; contentBase64: string }) =>
      fetchApi('/api/diadoc-plugin/send', { method: 'POST', body: JSON.stringify(data) }),
    sign: (data: { messageId: string; entityId: string; confirmCode?: string }): Promise<any> =>
      fetchApi('/api/diadoc-plugin/sign', { method: 'POST', body: JSON.stringify(data) }),
  },
  begetSettings: {
    get: () => fetchApi('/api/beget-settings'),
    save: (data: { login?: string; password?: string; isActive: boolean; isPartner?: boolean; updateTime?: string }) =>
      fetchApi('/api/beget-settings', { method: 'POST', body: JSON.stringify(data) }),
  },
  news: {
    list: (query?: string) => fetchApi(`/api/news${query ? '?' + query : ''}`),
    get: (id: string) => fetchApi(`/api/news/${id}`),
    create: (data: any) => fetchApi('/api/news', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/news/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/news/${id}`, { method: 'DELETE' }),
    drafts: () => fetchApi('/api/news/drafts'),
    newsViewsTop: (period: string, date1?: string, date2?: string) => { const q = new URLSearchParams({ period }); if (date1) q.set('date1', date1); if (date2) q.set('date2', date2); return fetchApi(`/api/news/views/top?${q.toString()}`); },
    pinned: () => fetchApi('/api/news/pinned'),
    categories: () => fetchApi('/api/news/categories/list'),
    createCategory: (data: any) => fetchApi('/api/news/categories', { method: 'POST', body: JSON.stringify(data) }),
    updateCategory: (id: string, data: any) => fetchApi(`/api/news/categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteCategory: (id: string) => fetchApi(`/api/news/categories/${id}`, { method: 'DELETE' }),
    createSubcategory: (data: any) => fetchApi('/api/news/subcategories', { method: 'POST', body: JSON.stringify(data) }),
    updateSubcategory: (id: string, data: any) => fetchApi(`/api/news/subcategories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteSubcategory: (id: string) => fetchApi(`/api/news/subcategories/${id}`, { method: 'DELETE' }),
    tags: () => fetchApi('/api/news/tags/list'),
    createTag: (data: any) => fetchApi('/api/news/tags', { method: 'POST', body: JSON.stringify(data) }),
    updateTag: (id: string, data: any) => fetchApi(`/api/news/tags/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteTag: (id: string) => fetchApi(`/api/news/tags/${id}`, { method: 'DELETE' }),
    history: (id: string) => fetchApi(`/api/news/${id}/history`),
    restoreHistory: (id: string, historyId: string) => fetchApi(`/api/news/${id}/history/${historyId}/restore`, { method: 'POST' }),
    publishToVk: (id: string) => fetchApi(`/api/news/${id}/publish-to-vk`, { method: 'POST' }),
    setReaction: (id: string, type: 'like' | 'dislike' | null) => fetchApi(`/api/news/${id}/reaction`, { method: 'POST', body: JSON.stringify({ type }) }),
    comments: (id: string) => fetchApi(`/api/news/${id}/comments`),
    addComment: (id: string, content: string) => fetchApi(`/api/news/${id}/comments`, { method: 'POST', body: JSON.stringify({ content }) }),
    deleteComment: (id: string, commentId: string) => fetchApi(`/api/news/${id}/comments/${commentId}`, { method: 'DELETE' }),
  },
  tochka: {
    accounts: () => fetchApi('/api/tochka/accounts'),
    customer: () => fetchApi('/api/tochka/customer'),
    status: () => fetchApi('/api/tochka/status'),
    authUrl: () => fetchApi('/api/tochka/auth-url'),
  },
  vkAuthSettings: { get: () => fetchApi('/api/vk-auth-settings'), save: (data: any) => fetchApi('/api/vk-auth-settings', { method: 'POST', body: JSON.stringify(data) }), delete: () => fetchApi('/api/vk-auth-settings', { method: 'DELETE' }), },
  vkMarketSettings: { get: () => fetchApi('/api/vk-market-settings'), save: (data: any) => fetchApi('/api/vk-market-settings', { method: 'POST', body: JSON.stringify(data) }), delete: () => fetchApi('/api/vk-market-settings', { method: 'DELETE' }), import: () => fetchApi('/api/vk-market-settings/import', { method: 'POST' }), export: () => fetchApi('/api/vk-market-settings/export', { method: 'POST' }), },
  avitoMessagesSettings: { get: () => fetchApi('/api/avito-messages-settings'), save: (data: any) => fetchApi('/api/avito-messages-settings', { method: 'POST', body: JSON.stringify(data) }) },
  avitoSettings: { get: () => fetchApi('/api/avito-settings'), autoloadReport: () => fetchApi('/api/avito-settings/autoload-report'), save: (data: any) => fetchApi('/api/avito-settings', { method: 'POST', body: JSON.stringify(data) }), import: () => fetchApi('/api/avito-settings/import', { method: 'POST' }), export: () => fetchApi('/api/avito-settings/export', { method: 'POST' }), syncPrices: () => fetchApi('/api/avito-settings/sync/prices', { method: 'POST' }), syncStocks: () => fetchApi('/api/avito-settings/sync/stocks', { method: 'POST' }), },
  yandexMarket: {
    get: () => fetchApi('/api/yandex-market-settings'),
    save: (data: any) => fetchApi('/api/yandex-market-settings', { method: 'POST', body: JSON.stringify(data) }),
    test: () => fetchApi('/api/yandex-market-settings/test', { method: 'POST' }),
    campaigns: () => fetchApi('/api/yandex-market-settings/campaigns'),
    syncPrices: () => fetchApi('/api/yandex-market-settings/sync/prices', { method: 'POST' }),
    syncStocks: () => fetchApi('/api/yandex-market-settings/sync/stocks', { method: 'POST' }),
    syncOrders: () => fetchApi('/api/yandex-market-settings/sync/orders', { method: 'POST' }),
    orders: (days = 7) => fetchApi(`/api/yandex-market-settings/orders?days=${days}`),
  },
  rssSettings: { get: () => fetchApi('/api/rss-settings'), save: (data: any) => fetchApi('/api/rss-settings', { method: 'POST', body: JSON.stringify(data) }), delete: () => fetchApi('/api/rss-settings', { method: 'DELETE' }), sync: () => fetchApi('/api/rss-settings/sync', { method: 'POST' }), googleNewsSync: () => fetchApi('/api/rss-settings/google-news-sync', { method: 'POST' }), },
  vkCommunitySettings: { get: () => fetchApi('/api/vk-community-settings'), save: (data: any) => fetchApi('/api/vk-community-settings', { method: 'POST', body: JSON.stringify(data) }), delete: () => fetchApi('/api/vk-community-settings', { method: 'DELETE' }), }, camera: {
    getSettings: () => fetchApi('/api/camera/settings'),
    getCamera: (id: string) => fetchApi(`/api/camera/settings/${id}`),
    createCamera: (data: any) => fetchApi('/api/camera/settings', { method: 'POST', body: JSON.stringify(data) }),
    saveCamera: (id: string, data: any) => fetchApi(`/api/camera/settings/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteCamera: (id: string) => fetchApi(`/api/camera/settings/${id}`, { method: 'DELETE' }),
  },
  taskFinances: {
    get: (taskId: string): Promise<TaskFinances> => fetchApi(`/api/tasks/${taskId}/finances`),
    update: (taskId: string, data: { budget?: number; price?: number }) => fetchApi(`/api/tasks/${taskId}/finances`, { method: 'PATCH', body: JSON.stringify(data) }),
    createTransaction: (taskId: string, data: Partial<TaskTransaction>) => fetchApi(`/api/tasks/${taskId}/transactions`, { method: 'POST', body: JSON.stringify(data) }),
    updateTransaction: (taskId: string, txId: string, data: Partial<TaskTransaction>) => fetchApi(`/api/tasks/${taskId}/transactions/${txId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteTransaction: (taskId: string, txId: string) => fetchApi(`/api/tasks/${taskId}/transactions/${txId}`, { method: 'DELETE' }),
  },
  contactTypes: {
    list: (): Promise<any[]> => fetchApi('/api/contact-types'),
    create: (data: any) => fetchApi('/api/contact-types', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/contact-types/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/contact-types/${id}`, { method: 'DELETE' }),
  },
  contactCustomFields: {
    list: (): Promise<any[]> => fetchApi('/api/contact-custom-fields'),
    create: (data: any) => fetchApi('/api/contact-custom-fields', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/contact-custom-fields/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/contact-custom-fields/${id}`, { method: 'DELETE' }),
    getValues: (contactId: string): Promise<Record<string, string>> => fetchApi(`/api/contact-custom-fields/values?contactId=${contactId}`),
    saveValues: (contactId: string, values: Record<string, unknown>) => fetchApi('/api/contact-custom-fields/values', { method: 'PUT', body: JSON.stringify({ contactId, values }) }),
  },
  contactDataGroups: {
    list: (): Promise<any[]> => fetchApi('/api/contact-data-groups'),
    create: (data: any) => fetchApi('/api/contact-data-groups', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/contact-data-groups/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/contact-data-groups/${id}`, { method: 'DELETE' }),
  },
  contactAccessDirections: {
    list: (): Promise<any[]> => fetchApi('/api/contact-access-directions'),
    create: (data: any) => fetchApi('/api/contact-access-directions', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/contact-access-directions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/contact-access-directions/${id}`, { method: 'DELETE' }),
  },
  accessDirectionFields: {
    list: (directionId?: string): Promise<any[]> => fetchApi(`/api/access-direction-fields${directionId ? `?directionId=${directionId}` : ''}`),
    create: (data: any) => fetchApi('/api/access-direction-fields', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/access-direction-fields/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/access-direction-fields/${id}`, { method: 'DELETE' }),
  },
  deviceTypes: {
    list: (): Promise<any[]> => fetchApi('/api/device-types'),
    create: (data: any) => fetchApi('/api/device-types', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => fetchApi(`/api/device-types/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/device-types/${id}`, { method: 'DELETE' }),
  },
  notes: {
    list: (q?: string): Promise<Note[]> => fetchApi(`/api/notes${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    get: (id: string): Promise<Note> => fetchApi(`/api/notes/${id}`),
    create: (data: Partial<Note>) => fetchApi('/api/notes', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Note>) => fetchApi(`/api/notes/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/notes/${id}`, { method: 'DELETE' }),
  },
  reminders: {
    list: (params?: { q?: string; statusId?: string; filter?: string; from?: string; to?: string; taskId?: string }): Promise<Reminder[]> => {
      const qs = new URLSearchParams();
      if (params?.q) qs.set('q', params.q);
      if (params?.statusId) qs.set('statusId', params.statusId);
      if (params?.filter) qs.set('filter', params.filter);
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.taskId) qs.set('taskId', params.taskId);
      const str = qs.toString();
      return fetchApi(`/api/reminders${str ? `?${str}` : ''}`);
    },
    get: (id: string): Promise<Reminder> => fetchApi(`/api/reminders/${id}`),
    create: (data: Partial<Reminder>) => fetchApi('/api/reminders', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Reminder>) => fetchApi(`/api/reminders/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/reminders/${id}`, { method: 'DELETE' }),
    complete: (id: string) => fetchApi(`/api/reminders/${id}/complete`, { method: 'POST' }),
    reopen: (id: string) => fetchApi(`/api/reminders/${id}/reopen`, { method: 'POST' }),
  },
  // Расписание (календарь): кабинеты, смены, записи клиентов. Чтение — все, запись — админ.
  schedule: {
    rooms: {
      list: (all = false): Promise<any[]> => fetchApi(`/api/schedule/rooms${all ? '?all=1' : ''}`),
      create: (data: any): Promise<any> => fetchApi('/api/schedule/rooms', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: any): Promise<any> => fetchApi(`/api/schedule/rooms/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
      remove: (id: string): Promise<any> => fetchApi(`/api/schedule/rooms/${id}`, { method: 'DELETE' }),
    },
    templates: {
      list: (): Promise<any[]> => fetchApi('/api/schedule/templates'),
      create: (data: any): Promise<any> => fetchApi('/api/schedule/templates', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: any): Promise<any> => fetchApi(`/api/schedule/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
      remove: (id: string): Promise<any> => fetchApi(`/api/schedule/templates/${id}`, { method: 'DELETE' }),
    },
    shifts: {
      list: (from: string, to: string): Promise<any[]> => fetchApi(`/api/schedule/shifts?from=${from}&to=${to}`),
      create: (data: any): Promise<any> => fetchApi('/api/schedule/shifts', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: any): Promise<any> => fetchApi(`/api/schedule/shifts/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
      remove: (id: string): Promise<any> => fetchApi(`/api/schedule/shifts/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    },
    appointments: {
      list: (from: string, to: string): Promise<any[]> => fetchApi(`/api/schedule/appointments?from=${from}&to=${to}`),
      create: (data: any): Promise<any> => fetchApi('/api/schedule/appointments', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: any): Promise<any> => fetchApi(`/api/schedule/appointments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
      remove: (id: string): Promise<any> => fetchApi(`/api/schedule/appointments/${id}`, { method: 'DELETE' }),
    },
    day: (date: string): Promise<any> => fetchApi(`/api/schedule/day?date=${date}`),
    month: (year: number, month: number): Promise<any> => fetchApi(`/api/schedule/month?year=${year}&month=${month}`),
    // Настройки страницы: собственные названия кнопок (Настройки → Расписание)
    settings: {
      get: (): Promise<{ roomsLabel: string; shiftsLabel: string }> => fetchApi('/api/schedule/settings'),
      save: (data: { roomsLabel: string; shiftsLabel: string }): Promise<any> => fetchApi('/api/schedule/settings', { method: 'PUT', body: JSON.stringify(data) }),
    },
  },
  handlerSettings: {
    get: (): Promise<{ greeting: string; completion: string; rules: string; contactTags: string[]; contactTypes: { name: string; label: string }[]; userId: string | null; user?: { id: string; name: string } | null }> => fetchApi("/api/handler-settings"),
    save: (data: { greeting: string; completion: string; rules: string; userId: string | null }) => fetchApi("/api/handler-settings", { method: "PUT", body: JSON.stringify(data) }),
  },
  seoSettings: {
    get: (): Promise<{ title: string; description: string; canonical: string; robots: string; lang: string; viewport: string; keywords: string; yandexMetrika: string }> => fetchApi("/api/seo-settings"),
    save: (data: { title: string; description: string; canonical: string; robots: string; lang: string; viewport: string; keywords: string; yandexMetrika: string }) => fetchApi("/api/seo-settings", { method: "PUT", body: JSON.stringify(data) }),
  },
  menuLinks: {
    get: (): Promise<MenuLinkItem[]> => fetchApi("/api/menu-links"),
    save: (items: MenuLinkItem[]) => fetchApi("/api/menu-links", { method: "PUT", body: JSON.stringify(items) }),
  },
  headerMenuLinks: {
    get: (): Promise<MenuLinkItem[]> => fetchApi("/api/header-menu-links"),
    save: (items: MenuLinkItem[]) => fetchApi("/api/header-menu-links", { method: "PUT", body: JSON.stringify(items) }),
  },
  autoReplySettings: {
    get: (): Promise<{ userId: string | null; user?: { id: string; name: string } | null; triggers: AutoReplyTrigger[] }> => fetchApi("/api/auto-reply-settings"),
    saveUser: (userId: string | null) => fetchApi("/api/auto-reply-settings", { method: "PUT", body: JSON.stringify({ userId }) }),
    addTrigger: (data: { word: string; answer: string }) => fetchApi("/api/auto-reply-settings/triggers", { method: "POST", body: JSON.stringify(data) }),
    updateTrigger: (id: string, data: Partial<{ word: string; answer: string; isActive: boolean }>) => fetchApi(`/api/auto-reply-settings/triggers/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteTrigger: (id: string) => fetchApi(`/api/auto-reply-settings/triggers/${id}`, { method: "DELETE" }),
  },
  files: {
    tabs: () => fetchApi("/api/files/tabs"),
    updateTab: (tabKey: string, url: string, path: string) => fetchApi(`/api/files/tabs/${tabKey}`, { method: "POST", body: JSON.stringify({ url, path }) }),
    browse: (tab: string, filePath: string) => fetchApi(`/api/files/browse?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(filePath)}`),
    previewFile: (tab: string, filePath: string, thumbnail = false): Promise<Blob> => fetchBlob(`/api/files/preview?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(filePath)}${thumbnail ? "&thumb=1" : ""}`),
    downloadFile: (tab: string, filePath: string) => downloadNative(`/api/files/download?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(filePath)}`),
    downloadFolder: (tab: string, folderPath: string) => downloadNative(`/api/files/download-folder?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(folderPath)}`),
    downloadGameFile: (path: string) => downloadNative(`/api/files/games/download?path=${encodeURIComponent(path)}`),
    downloadGameFolder: (path: string) => downloadNative(`/api/files/games/download-folder?path=${encodeURIComponent(path)}`),
    hidden: (): Promise<{ names: string; theme?: string; viewMode?: string }> => fetchApi("/api/files/hidden"),
    saveHidden: (names: string, theme: string, viewMode: string) => fetchApi("/api/files/hidden", { method: "POST", body: JSON.stringify({ names, theme, viewMode }) }),
    createShare: (tab: string, filePath: string, isFolder: boolean, expiresInHours: number | null) => fetchApi("/api/files/share", { method: "POST", body: JSON.stringify({ tabKey: tab, path: filePath, isFolder, expiresInHours }) }),
    getShare: (tab: string, filePath: string) => fetchApi(`/api/files/share/existing?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(filePath)}`),
    updateShare: (id: string, expiresInHours: number | null) => fetchApi(`/api/files/share/${id}`, { method: "PATCH", body: JSON.stringify({ expiresInHours }) }),
    deleteShare: (id: string) => fetchApi(`/api/files/share/${id}`, { method: "DELETE" }),
    mkdir: (tab: string, folderPath: string, name: string) => fetchApi("/api/files/mkdir", { method: "POST", body: JSON.stringify({ tabKey: tab, path: folderPath, name }) }),
    rename: (tab: string, itemPath: string, newName: string) => fetchApi("/api/files/rename", { method: "POST", body: JSON.stringify({ tabKey: tab, path: itemPath, newName }) }),
    deleteItem: (tab: string, itemPath: string) => fetchApi(`/api/files/item?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(itemPath)}`, { method: "DELETE" }),
    copy: (tab: string, from: string, to: string) => fetchApi("/api/files/copy", { method: "POST", body: JSON.stringify({ tabKey: tab, from, to }) }),
    move: (tab: string, from: string, to: string) => fetchApi("/api/files/move", { method: "POST", body: JSON.stringify({ tabKey: tab, from, to }) }),
    zip: (tab: string, itemPath: string) => fetchApi("/api/files/zip", { method: "POST", body: JSON.stringify({ tabKey: tab, path: itemPath }) }),
    unzip: (tab: string, itemPath: string) => fetchApi("/api/files/unzip", { method: "POST", body: JSON.stringify({ tabKey: tab, path: itemPath }) }),
    createFile: (tab: string, folderPath: string, name: string) => fetchApi("/api/files/create-file", { method: "POST", body: JSON.stringify({ tabKey: tab, path: folderPath, name }) }),
    textContent: (tab: string, path: string) => fetchApi(`/api/files/text?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(path)}`),
    nfsList: () => fetchApi("/api/files/nfs"),
    nfsCreate: (data: { label: string; host: string; export: string; readOnly: boolean; allowedRoles?: string[] }) => fetchApi("/api/files/nfs", { method: "POST", body: JSON.stringify(data) }),
    nfsUpdate: (id: string, data: { label?: string; host?: string; export?: string; readOnly?: boolean; allowedRoles?: string[] }) => fetchApi(`/api/files/nfs/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    nfsRemove: (id: string) => fetchApi(`/api/files/nfs/${id}`, { method: "DELETE" }),
    transfer: (mode: "copy" | "move", sourceTab: string, sourcePath: string, targetTab: string, targetPath: string) => fetchApi("/api/files/transfer", { method: "POST", body: JSON.stringify({ mode, sourceTab, sourcePath, targetTab, targetPath }) }),
    transferStatus: (jobId: string) => fetchApi(`/api/files/transfer/${jobId}`),
    usage: (tab: string) => fetchApi(`/api/files/usage?tab=${encodeURIComponent(tab)}`),
    saveText: (tab: string, path: string, content: string, encoding?: string) => fetchApi("/api/files/text", { method: "PUT", body: JSON.stringify({ tabKey: tab, path, content, encoding }) }),
    upload: (tab: string, folderPath: string, formData: FormData) => fetch(`/api/files/upload?tab=${encodeURIComponent(tab)}&path=${encodeURIComponent(folderPath)}`, { method: "POST", headers: { "X-Auth-Token": getToken()! }, body: formData }).then(r => r.json()),
  },
  stockDocs: {
    list: (): Promise<any[]> => fetchApi('/api/stock-docs'),
    create: (body: any): Promise<any> => fetchApi('/api/stock-docs', { method: 'POST', body: JSON.stringify(body) }),
    pdfUrl: (id: string): string => `/api/stock-docs/${id}/pdf`,
    pdfBlob: async (id: string): Promise<Blob> => {
      const res = await fetch(`/api/stock-docs/${id}/pdf`, { headers: { ...(getToken() ? { 'X-Auth-Token': getToken()! } : {}) } });
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || `HTTP ${res.status}`); }
      return res.blob();
    },
    status: (id: string, status: string): Promise<any> => fetchApi(`/api/stock-docs/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
    update: (id: string, body: any): Promise<any> => fetchApi(`/api/stock-docs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    supplierNomenclature: {
      list: (): Promise<any[]> => fetchApi('/api/stock-docs/supplier-nomenclature'),
      update: (id: string, productId: string): Promise<any> => fetchApi(`/api/stock-docs/supplier-nomenclature/${id}`, { method: 'PUT', body: JSON.stringify({ productId }) }),
      remove: (id: string): Promise<any> => fetchApi(`/api/stock-docs/supplier-nomenclature/${id}`, { method: 'DELETE' }),
    },
    // Загрузка файла поступления (XLSX/PDF): FormData, без JSON Content-Type
    parseSupply: async (file: File): Promise<any> => {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/stock-docs/supply-parse', {
        method: 'POST',
        headers: { ...(localStorage.getItem('token') ? { 'X-Auth-Token': localStorage.getItem('token')! } : {}) },
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    // Инвентаризация по Excel: разбор файла, сопоставление с остатками склада и проведение выравнивания
    parseInventory: async (file: File, opts?: { map?: Record<string, number>; headerRow?: number; sheetName?: string }): Promise<any> => {
      const fd = new FormData();
      fd.append('file', file);
      if (opts?.map) {
        for (const [k, v] of Object.entries(opts.map)) fd.append(`col_${k}`, String(v));
      }
      if (opts?.headerRow !== undefined) fd.append('headerRow', String(opts.headerRow));
      if (opts?.sheetName) fd.append('sheetName', opts.sheetName);
      const sentToken = getToken();
      const res = await fetch(`${API_URL}/api/stock-docs/inventory-parse`, {
        method: 'POST',
        headers: { ...(sentToken ? { 'X-Auth-Token': sentToken } : {}) },
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    matchInventory: (body: any): Promise<any> => fetchApi('/api/stock-docs/inventory-match', { method: 'POST', body: JSON.stringify(body) }),
    applyInventory: (body: any): Promise<any> => fetchApi('/api/stock-docs/inventory-apply', { method: 'POST', body: JSON.stringify(body) }),
  },
  products: {
    list: (params?: string | { q?: string; categoryId?: string; noCategory?: boolean; kind?: string; division?: 'sale' | 'production' }): Promise<Product[]> => {
      const p = typeof params === 'string' ? { q: params } : (params ?? {});
      const qs = new URLSearchParams();
      if (p.q) qs.set('q', p.q);
      if (p.categoryId) qs.set('categoryId', p.categoryId);
      if (p.noCategory) qs.set('noCategory', '1');
      if (p.kind) qs.set('kind', p.kind);
      if (p.division) qs.set('division', p.division);
      const str = qs.toString();
      return fetchApi(`/api/products${str ? `?${str}` : ''}`);
    },
    // Инвентаризация за период: приход/расход/остаток в закупочной цене по контурам
    inventory: (dateFrom: string, dateTo: string): Promise<{ items: InventoryItem[]; totals: { sale: { qty: number; sum: number }; production: { qty: number; sum: number } } }> =>
      fetchApi(`/api/products/meta/inventory?dateFrom=${encodeURIComponent(dateFrom)}&dateTo=${encodeURIComponent(dateTo)}`),
    categories: {
      list: (division?: 'sale' | 'production'): Promise<ProductCategory[]> => fetchApi(`/api/products/meta/categories${division ? `?division=${division}` : ''}`),
      create: (data: Partial<ProductCategory>) => fetchApi('/api/products/meta/categories', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Partial<ProductCategory>) => fetchApi(`/api/products/meta/categories/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
      delete: (id: string, moveTo?: string) => fetchApi(`/api/products/meta/categories/${id}${moveTo ? `?moveTo=${encodeURIComponent(moveTo)}` : ''}`, { method: 'DELETE' }),
    },
    vitrine: (): Promise<Product[]> => fetchApi('/api/products/vitrine'),
    vitrineCategories: (): Promise<ProductCategory[]> => fetchApi('/api/products/vitrine/categories'),
    tags: (): Promise<string[]> => fetchApi('/api/products/meta/tags'),
    brands: (): Promise<string[]> => fetchApi('/api/products/meta/brands'),
    nameTemplates: {
      list: (): Promise<{ id: string; name: string; pattern: string; sortOrder: number }[]> => fetchApi('/api/products/meta/name-templates'),
      save: (templates: { id?: string; name: string; pattern: string }[]): Promise<{ id: string; name: string; pattern: string; sortOrder: number }[]> =>
        fetchApi('/api/products/meta/name-templates', { method: 'PUT', body: JSON.stringify({ templates }) }),
    },
    bulkRename: (items: { id: string; name: string }[]): Promise<{ success: boolean; updated: number; totalMatched: number; skipped: number }> =>
      fetchApi('/api/products/bulk-rename', { method: 'POST', body: JSON.stringify({ items }) }),
    get: (id: string): Promise<Product> => fetchApi(`/api/products/${id}`),
    create: (data: Partial<Product>) => fetchApi('/api/products', { method: 'POST', body: JSON.stringify(data) }),
    // Названия доп. расходов разборки (справочник для выбора в модалке)
    assemblyExpenseTypes: (): Promise<{ items: string[] }> => fetchApi('/api/products/assembly-expense-types'),
    // Цена последнего прихода (закупочная) — подсказки в модалке разборки «по площади»
    productPurchasePrice: (id: string): Promise<{ price: number | null; source?: string }> => fetchApi(`/api/products/${id}/purchase-price`),
    // История сборок/разборок (виджет «Инвентаризация»)
    assembleHistory: (limit = 50): Promise<{ items: AssemblyOperation[] }> => fetchApi(`/api/products/assemble/history?limit=${limit}`),
    // Изменение операции сборки/разборки (откат старой + проведение новой)
    assembleUpdate: (id: string, data: { kind: 'assemble' | 'disassemble'; productId: string; quantity: number; warehouseId: string; warehouseToId?: string; date?: string; components: { productId: string; quantity: number }[]; pricingMode?: 'quantity' | 'area'; expenses?: { name: string; amount: number }[] }): Promise<{ movements: number; cost: number | null }> => fetchApi(`/api/products/assemble/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    // Удаление операции с откатом движений
    assembleDelete: (id: string): Promise<{ ok: boolean }> => fetchApi(`/api/products/assemble/${id}`, { method: 'DELETE' }),
    // Аналоги: карточки с единым складским остатком
    analogs: {
      get: (productId: string): Promise<AnalogGroupInfo> => fetchApi(`/api/products/analogs/${productId}`),
      link: (productId: string, analogId: string, resetBalance = false): Promise<{ groupId: string }> => fetchApi('/api/products/analogs/link', { method: 'POST', body: JSON.stringify({ productId, analogId, resetBalance }) }),
      unlink: (productId: string): Promise<{ ok: boolean }> => fetchApi(`/api/products/analogs/${productId}`, { method: 'DELETE' }),
      // Объединить карточки в группу аналогов: общий остаток = наибольший из выбранных
      merge: (ids: string[]): Promise<{ groupId: string; stockProductId: string; keptQty: number }> => fetchApi('/api/products/analogs/merge', { method: 'POST', body: JSON.stringify({ ids }) }),
    },
    // Сборка / разборка изделия в контуре «Производство»
    assemble: (data: { kind: 'assemble' | 'disassemble'; productId: string; quantity: number; warehouseId: string; warehouseToId?: string; date?: string; components: { productId: string; quantity: number }[]; pricingMode?: 'quantity' | 'area'; expenses?: { name: string; amount: number }[] }) => fetchApi('/api/products/assemble', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: Partial<Product>) => fetchApi(`/api/products/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/products/${id}`, { method: 'DELETE' }),
    merge: (groups: { keepId: string; mergeIds: string[] }[]): Promise<{ merged: number; deactivated: number; errors: string[] }> => fetchApi('/api/products/merge', { method: 'POST', body: JSON.stringify({ groups }) }),
    bulkDelete: (ids: string[]) => fetchApi('/api/products/bulk-delete', { method: 'POST', body: JSON.stringify({ ids }) }),
    bulkCategory: (ids: string[], categoryId: string | null) => fetchApi('/api/products/bulk-category', { method: 'POST', body: JSON.stringify({ ids, categoryId }) }),
    bulkFlags: (ids: string[], flag: 'vitrine' | 'vk' | 'ozon' | 'wb' | 'avito' | 'yandexmarket') => fetchApi('/api/products/bulk-flags', { method: 'POST', body: JSON.stringify({ ids, flag }) }),
    bulkTags: (ids: string[], tag: string) => fetchApi('/api/products/bulk-tags', { method: 'POST', body: JSON.stringify({ ids, tag }) }),
    createMovement: (id: string, data: Partial<StockMovement>) => fetchApi(`/api/products/${id}/movements`, { method: 'POST', body: JSON.stringify(data) }),
    setPrice: (id: string, priceTypeId: string, price: number, priceFrom?: boolean) => fetchApi(`/api/products/${id}/prices`, { method: 'PUT', body: JSON.stringify({ priceTypeId, price, ...(priceFrom !== undefined ? { priceFrom } : {}) }) }), importXlsTemplate: () => downloadBlob('/api/products/import-xls/template', 'wecrm-prices-template.xlsx'), importXlsParse: (file: File): Promise<{ columns: string[]; rows: { row: number; cells: unknown[] }[] }> => { const fd = new FormData(); fd.append('file', file); return fetch('/api/products/import-xls/parse', { method: 'POST', headers: { 'X-Auth-Token': getToken()! }, body: fd }).then(r => r.ok ? r.json() : r.json().then(e => Promise.reject(new Error(e.error || 'Ошибка разбора файла')))); }, importXlsPreview: (data: any) => fetchApi('/api/products/import-xls/preview', { method: 'POST', body: JSON.stringify(data) }), importXlsApply: (data: any) => fetchApi('/api/products/import-xls/apply', { method: 'POST', body: JSON.stringify(data) }),
    variantFields: (): Promise<{ key: string; label: string }[]> => fetchApi('/api/products/variants/fields'),
    variantGroupFor: (productId: string): Promise<any> => fetchApi(`/api/products/variants/groups/for/${productId}`),
    variantGroupCreate: (data: { keyField?: string; keyFields?: string[]; productIds: string[]; mainProductId?: string; name?: string }) => fetchApi('/api/products/variants/groups', { method: 'POST', body: JSON.stringify(data) }),
    variantGroupUpdate: (id: string, data: { keyField?: string; mainProductId?: string; name?: string }) => fetchApi(`/api/products/variants/groups/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    variantGroupAddMembers: (id: string, productIds: string[]) => fetchApi(`/api/products/variants/groups/${id}/members`, { method: 'POST', body: JSON.stringify({ productIds }) }),
    variantGroupRemoveMember: (id: string, productId: string) => fetchApi(`/api/products/variants/groups/${id}/members/${productId}`, { method: 'DELETE' }),
    variantGroupDelete: (id: string) => fetchApi(`/api/products/variants/groups/${id}`, { method: 'DELETE' }),
    variantGroupSetPrice: (id: string, data: { priceTypeId: string; mode: 'percent' | 'fixed'; value: number }) => fetchApi(`/api/products/variants/groups/${id}/price`, { method: 'POST', body: JSON.stringify(data) }),
    variantGroupPriceHistory: (id: string): Promise<any[]> => fetchApi(`/api/products/variants/groups/${id}/price-history`),
    priceHistory: (id: string): Promise<PriceHistory[]> => fetchApi(`/api/products/${id}/history`),
    vkStatus: (): Promise<{ configured: boolean; groupId: number | null; hasMarketToken: boolean }> => fetchApi('/api/products/meta/vk-status'),
    vkImport: (): Promise<{ created: number; linked: number; skipped: number; errors: string[] }> => fetchApi('/api/products/meta/vk-import', { method: 'POST' }),
    vkSync: (): Promise<{ created: number; updated: number; failed: number; errors: string[] }> => fetchApi('/api/products/meta/vk-sync', { method: 'POST' }),
    ozonSync: (): Promise<{ created: number; updated: number; failed: number; errors: string[] }> => fetchApi('/api/products/meta/ozon-sync', { method: 'POST' }),
    addImage: (id: string, attachmentId: string): Promise<ProductImage> => fetchApi(`/api/products/${id}/images`, { method: 'POST', body: JSON.stringify({ attachmentId }) }),
    addImageByUrl: (id: string, url: string): Promise<ProductImage> => fetchApi(`/api/products/${id}/images/url`, { method: 'POST', body: JSON.stringify({ url }) }),
    deleteImage: (id: string, imageId: string) => fetchApi(`/api/products/${id}/images/${imageId}`, { method: 'DELETE' }),
    movements: (params?: { productId?: string; warehouseId?: string; dateFrom?: string; dateTo?: string; limit?: number; offset?: number }): Promise<StockMovementsPage> => {
      const qs = new URLSearchParams();
      if (params?.productId) qs.set('productId', params.productId);
      if (params?.warehouseId) qs.set('warehouseId', params.warehouseId);
      if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
      if (params?.dateTo) qs.set('dateTo', params.dateTo);
      if (params?.limit != null) qs.set('limit', String(params.limit));
      if (params?.offset != null) qs.set('offset', String(params.offset));
      const str = qs.toString();
      return fetchApi(`/api/products/meta/movements${str ? `?${str}` : ''}`);
    },
    // Виджеты «Самые продаваемые» и «Самые активные» (limit = max из выбранных ТОПов, опционально период)
    statsTop: (limit: number, params?: { dateFrom?: string; dateTo?: string }): Promise<{ topSellers: TopSellerItem[]; mostActive: MostActiveItem[] }> => {
      const qs = new URLSearchParams();
      qs.set('limit', String(limit));
      if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
      if (params?.dateTo) qs.set('dateTo', params.dateTo);
      return fetchApi(`/api/products/meta/stats/top?${qs.toString()}`);
    },
    // Виджет «Цена склада»: закупочная (последняя цена прихода × остаток) и розничная (остаток × цена isRetail)
    stockValue: (): Promise<{ buySum: number; retailSum: number; hasRetail: boolean; inPos: number; inUnits: number; outPos: number }> => {
      return fetchApi('/api/products/meta/stock-value');
    },
    warehouses: {
      list: (division?: 'sale' | 'production'): Promise<Warehouse[]> => fetchApi(`/api/products/meta/warehouses${division ? `?division=${division}` : ''}`),
      create: (data: Partial<Warehouse>) => fetchApi('/api/products/meta/warehouses', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Partial<Warehouse>) => fetchApi(`/api/products/meta/warehouses/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
      delete: (id: string) => fetchApi(`/api/products/meta/warehouses/${id}`, { method: 'DELETE' }),
    },
    priceTypes: {
      list: (division?: 'sale' | 'production'): Promise<PriceType[]> => fetchApi(`/api/products/meta/price-types${division ? `?division=${division}` : ''}`),
      create: (data: Partial<PriceType>) => fetchApi('/api/products/meta/price-types', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Partial<PriceType>) => fetchApi(`/api/products/meta/price-types/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
      delete: (id: string) => fetchApi(`/api/products/meta/price-types/${id}`, { method: 'DELETE' }),
    },
  },
  emailFilters: {
    list: (spam?: boolean): Promise<EmailFilter[]> => fetchApi(`/api/email-filters${spam ? '?spam=1' : ''}`),
    logs: (): Promise<EmailFilterLog[]> => fetchApi('/api/email-filters/logs'),
    create: (data: Partial<EmailFilter>) => fetchApi('/api/email-filters', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: Partial<EmailFilter>) => fetchApi(`/api/email-filters/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => fetchApi(`/api/email-filters/${id}`, { method: 'DELETE' }),
  },
  calls: {
    list: (limit?: number): Promise<WebCall[]> => fetchApi(`/api/calls${limit ? `?limit=${limit}` : ''}`),
    active: (): Promise<{ call: WebCall; role: 'caller' | 'callee' } | null> => fetchApi('/api/calls/active'),
    initiate: (calleeId: string, type: 'audio' | 'video'): Promise<WebCall> => fetchApi('/api/calls', { method: 'POST', body: JSON.stringify({ calleeId, type }) }),
    accept: (id: string): Promise<WebCall> => fetchApi(`/api/calls/${id}/accept`, { method: 'POST' }),
    reject: (id: string): Promise<WebCall> => fetchApi(`/api/calls/${id}/reject`, { method: 'POST' }),
    cancel: (id: string): Promise<WebCall> => fetchApi(`/api/calls/${id}/cancel`, { method: 'POST' }),
    end: (id: string): Promise<WebCall> => fetchApi(`/api/calls/${id}/end`, { method: 'POST' }),
    conference: {
      start: (chatId: string, type: 'audio' | 'video' = 'video'): Promise<CallConference> =>
        fetchApi('/api/calls/conference', { method: 'POST', body: JSON.stringify({ chatId, type }) }),
      accept: (id: string): Promise<CallConference> => fetchApi(`/api/calls/conference/${id}/accept`, { method: 'POST' }),
      decline: (id: string): Promise<{ success: boolean }> => fetchApi(`/api/calls/conference/${id}/decline`, { method: 'POST' }),
      leave: (id: string): Promise<{ success: boolean }> => fetchApi(`/api/calls/conference/${id}/leave`, { method: 'POST' }),
      end: (id: string): Promise<{ success: boolean }> => fetchApi(`/api/calls/conference/${id}/end`, { method: 'POST' }),
      active: (): Promise<{ conference: CallConference; role: 'host' | 'invitee'; myStatus: 'invited' | 'joined' } | null> =>
        fetchApi('/api/calls/conference/active'),
      history: (): Promise<CallConference[]> => fetchApi('/api/calls/conference/history'),
      activeForChat: (chatId: string): Promise<{ conference: CallConference; myStatus: string | null; isCreator: boolean } | null> =>
        fetchApi(`/api/calls/conference/chat/${chatId}/active`),
      activeGroups: (): Promise<Array<{ chatId: string; conferenceId: string; status: string; participantCount: number; joinedUserIds: string[] }>> =>
        fetchApi('/api/calls/conference/active-groups'),
      joinActive: (id: string): Promise<CallConference> =>
        fetchApi(`/api/calls/conference/${id}/join-active`, { method: 'POST' }),
      requestJoin: (id: string): Promise<{ ok: boolean }> =>
        fetchApi(`/api/calls/conference/${id}/request-join`, { method: 'POST' }),
      pendingRequests: (): Promise<Array<{ conferenceId: string; chatName: string; user: { id: string; name: string; avatar?: string | null } }>> =>
        fetchApi('/api/calls/conference/pending-requests'),
      respondJoin: (id: string, userId: string, allow: boolean): Promise<{ ok: boolean }> =>
        fetchApi(`/api/calls/conference/${id}/respond-join`, { method: 'POST', body: JSON.stringify({ userId, allow }) }),
      cancelJoinRequest: (id: string): Promise<{ ok: boolean }> =>
        fetchApi(`/api/calls/conference/${id}/cancel-join-request`, { method: 'POST' }),
    },
  },
  // === Мультитенантность платформы (организации) ===
  security: {
    authEvents: (page = 1, ipList: 'new' | 'all' | 'white' | 'black' = 'all'): Promise<{ items: any[]; total: number; page: number; pageSize: number; totalPages: number }> =>
      fetchApi(`/api/security/auth-events?page=${page}${ipList === 'all' ? '' : `&ipList=${ipList}`}`),
    ipInfo: (ip: string): Promise<{ ip: string; country: string | null; city: string | null; registrationCountry: string | null; organization: string | null }> =>
      fetchApi(`/api/security/ip-info?ip=${encodeURIComponent(ip)}`),
    ipRules: (): Promise<{ items: any[]; autoBlockThreshold: number }> => fetchApi('/api/security/ip-rules'),
    updateIpSettings: (failureThreshold: number): Promise<{ failureThreshold: number }> =>
      fetchApi('/api/security/ip-settings', { method: 'PATCH', body: JSON.stringify({ failureThreshold }) }),
    addIpRule: (ipAddress: string, listType: 'white' | 'black'): Promise<any> =>
      fetchApi('/api/security/ip-rules', { method: 'POST', body: JSON.stringify({ ipAddress, listType }) }),
    deleteIpRule: (id: string): Promise<{ ok: boolean }> =>
      fetchApi(`/api/security/ip-rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
  platform: {
    register: (data: { name: string; slug: string; adminName: string; adminEmail: string; adminPassword: string }): Promise<{ ok: boolean; status: string; subdomain: string; message: string }> => fetchApi('/api/platform/register', { method: 'POST', body: JSON.stringify(data) }),
    me: (): Promise<{ name: string; slug: string; isMain: boolean; status: string }> => fetchApi('/api/platform/me'),
    tenants: (): Promise<any[]> => fetchApi('/api/platform/tenants'),
    updateTenant: (id: string, data: any): Promise<any> => fetchApi(`/api/platform/tenants/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    tariffs: (): Promise<any[]> => fetchApi('/api/platform/tariffs'),
    activate: (id: string): Promise<any> => fetchApi(`/api/platform/tenants/${id}/activate`, { method: 'POST' }),
    suspend: (id: string): Promise<any> => fetchApi(`/api/platform/tenants/${id}/suspend`, { method: 'POST' }),
    resume: (id: string): Promise<any> => fetchApi(`/api/platform/tenants/${id}/resume`, { method: 'POST' }),
    extend: (id: string): Promise<any> => fetchApi(`/api/platform/tenants/${id}/extend`, { method: 'POST' }),
    deleteTenant: (id: string, slug: string): Promise<any> => fetchApi(`/api/platform/tenants/${id}?confirm=${encodeURIComponent(slug)}`, { method: 'DELETE' }),
    resetPassword: (id: string, password: string): Promise<any> => fetchApi(`/api/platform/tenants/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ password }) }),
    // «Сменить тенант»: JWT для входа в организацию под её главным администратором (призрачная сессия)
    impersonate: (id: string): Promise<{ url: string; token: string; tenantName: string; adminName: string }> => fetchApi(`/api/platform/tenants/${id}/impersonate`, { method: 'POST' }),
    diskReport: (): Promise<any> => fetchApi('/api/platform/disk-report'),
    dockerCleanup: (): Promise<any> => fetchApi('/api/platform/docker-cleanup', { method: 'POST' }),
    dockerCleanupResult: (): Promise<any> => fetchApi('/api/platform/docker-cleanup-result'),
  },
  // Справочный центр: чтение — все авторизованные; запись — главный админ платформы
  help: {
    list: (): Promise<any[]> => fetchApi('/api/help/articles'),
    create: (data: any): Promise<any> => fetchApi('/api/help/articles', { method: 'POST', body: JSON.stringify(data) }),
    update: (slug: string, data: any): Promise<any> => fetchApi(`/api/help/articles/${encodeURIComponent(slug)}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (slug: string): Promise<any> => fetchApi(`/api/help/articles/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
    reset: (slug: string): Promise<any> => fetchApi(`/api/help/articles/${encodeURIComponent(slug)}/reset`, { method: 'POST' }),
  },
  // === Запросы организаций в поддержку платформы ===
  tenantSupport: {
    create: (data: { subject: string; message: string; attachmentIds?: string[] }): Promise<any> => fetchApi('/api/tenant-support', { method: 'POST', body: JSON.stringify(data) }),
    list: (): Promise<any[]> => fetchApi('/api/tenant-support'),
    get: (id: string): Promise<any> => fetchApi(`/api/tenant-support/${id}`),
    reply: (id: string, body: string, attachmentIds?: string[]): Promise<any> => fetchApi(`/api/tenant-support/${id}/reply`, { method: 'POST', body: JSON.stringify({ body, attachmentIds }) }),
    adminList: (status?: string): Promise<any[]> => fetchApi(`/api/tenant-support/admin/list${status ? `?status=${status}` : ''}`),
    diskReport: (): Promise<any> => fetchApi('/api/platform/disk-report'),
    adminGet: (id: string): Promise<any> => fetchApi(`/api/tenant-support/admin/${id}`),
    adminReply: (id: string, body: string, attachmentIds?: string[]): Promise<any> => fetchApi(`/api/tenant-support/admin/${id}/reply`, { method: 'POST', body: JSON.stringify({ body, attachmentIds }) }),
    adminStatus: (id: string, status: string): Promise<any> => fetchApi(`/api/tenant-support/admin/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
    adminDelete: (id: string): Promise<any> => fetchApi(`/api/tenant-support/admin/${id}`, { method: 'DELETE' }),
    // Вложения запросов: загрузка черновика, скачивание (blob с токеном), удаление
    uploadAttachment: (file: File): Promise<any> => {
      const form = new FormData();
      form.append('file', file);
      return fetch(`${API_URL}/api/tenant-support/attachments`, { method: 'POST', headers: { ...(getToken() ? { 'X-Auth-Token': getToken()! } : {}) }, body: form })
        .then(async (r) => { if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || `HTTP ${r.status}`); } return r.json(); });
    },
    downloadAttachment: (id: string): Promise<Blob> =>
      fetch(`${API_URL}/api/tenant-support/attachments/${id}/download`, { headers: { ...(getToken() ? { 'X-Auth-Token': getToken()! } : {}) } })
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); }),
    deleteAttachment: (id: string): Promise<any> => fetchApi(`/api/tenant-support/attachments/${id}`, { method: 'DELETE' }),
  },
  get: (path: string): Promise<any> => fetchApi(path),
  // === Модуль «Бухгалтерия по почте» ===
  accounting: {
    getSettings: (): Promise<AccountingEmailSettings | null> => fetchApi('/api/accounting/settings'),
    saveSettings: (data: Partial<AccountingEmailSettings>) => fetchApi('/api/accounting/settings', { method: 'PUT', body: JSON.stringify(data) }),
    testSettings: (): Promise<{ ok?: boolean; error?: string }> => fetchApi('/api/accounting/settings/test', { method: 'POST', body: JSON.stringify({}) }),
    rules: {
      list: (): Promise<AccountingRule[]> => fetchApi('/api/accounting/rules'),
      create: (data: Partial<AccountingRule>) => fetchApi('/api/accounting/rules', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: Partial<AccountingRule>) => fetchApi(`/api/accounting/rules/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
      delete: (id: string) => fetchApi(`/api/accounting/rules/${id}`, { method: 'DELETE' }),
    },
    documents: (params?: { type?: string; direction?: string; status?: string; matchStatus?: string; contactId?: string; taskId?: string; dealId?: string; from?: string; to?: string; search?: string; page?: number; limit?: number }): Promise<{ items: FinanceDocument[]; total: number; page: number; limit: number }> => {
      const qs = new URLSearchParams();
      if (params) Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') qs.set(k, String(v)); });
      const str = qs.toString();
      return fetchApi(`/api/accounting/documents${str ? `?${str}` : ''}`);
    },
    getDocument: (id: string): Promise<FinanceDocument> => fetchApi(`/api/accounting/documents/${id}`),
    createDocument: (data: Partial<FinanceDocument>): Promise<FinanceDocument> => fetchApi('/api/accounting/documents', { method: 'POST', body: JSON.stringify(data) }),
    updateDocument: (id: string, data: Partial<FinanceDocument>): Promise<FinanceDocument> => fetchApi(`/api/accounting/documents/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteDocument: (id: string) => fetchApi(`/api/accounting/documents/${id}`, { method: 'DELETE' }),
    analytics: (params?: { from?: string; to?: string }): Promise<AccountingAnalytics> => {
      const qs = new URLSearchParams();
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const str = qs.toString();
      return fetchApi(`/api/accounting/analytics${str ? `?${str}` : ''}`);
    },
    // Экспорт Excel: скачивание через fetch→blob с заголовком X-Auth-Token
    exportExcel: (params?: { from?: string; to?: string }) => {
      const qs = new URLSearchParams();
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      const str = qs.toString();
      return downloadBlob(`/api/accounting/analytics/export${str ? `?${str}` : ''}`, `accounting_${new Date().toISOString().slice(0, 10)}.xlsx`);
    },
    bankSync: (): Promise<{ synced: number; new: number }> => fetchApi('/api/accounting/bank/sync', { method: 'POST', body: JSON.stringify({}) }),
    bankPayments: (params?: { matched?: 'all' | 'yes' | 'no'; from?: string; to?: string; page?: number; limit?: number }): Promise<{ items: BankPayment[]; total: number }> => {
      const qs = new URLSearchParams();
      if (params) Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') qs.set(k, String(v)); });
      const str = qs.toString();
      return fetchApi(`/api/accounting/bank/payments${str ? `?${str}` : ''}`);
    },
    reconciliation: (): Promise<ReconciliationResponse> => fetchApi('/api/accounting/reconciliation'),
    reconciliationAuto: (): Promise<{ matched: number }> => fetchApi('/api/accounting/reconciliation/auto', { method: 'POST', body: JSON.stringify({}) }),
    reconciliationMatch: (documentId: string, paymentId: string) => fetchApi('/api/accounting/reconciliation/match', { method: 'POST', body: JSON.stringify({ documentId, paymentId }) }),
    reconciliationUnmatch: (documentId: string) => fetchApi('/api/accounting/reconciliation/unmatch', { method: 'POST', body: JSON.stringify({ documentId }) }),
  },

  // Реквизиты организации (Настройки → Системные → Реквизиты)
  requisites: {
    uploadStamp: async (file: File): Promise<{ stampUrl: string }> => {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch(`${API_URL}/api/requisites/stamp`, { method: 'POST', headers: { 'X-Auth-Token': getToken()! }, body: fd });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Ошибка загрузки штампа');
      return r.json();
    },
    get: (): Promise<Record<string, string>> => fetchApi('/api/requisites'),
    save: (data: Record<string, string>) => fetchApi('/api/requisites', { method: 'PUT', body: JSON.stringify(data) }),
    innLookup: (inn: string): Promise<Record<string, string>> => fetchApi(`/api/requisites/inn-lookup?inn=${encodeURIComponent(inn)}`),
    bikLookup: (bik: string): Promise<Record<string, string>> => fetchApi(`/api/requisites/bik-lookup?bik=${encodeURIComponent(bik)}`),
  },

  // Публичные юридические документы (доступны до авторизации; запись — только admin)
  legal: {
    get: (slug: 'offer' | 'privacy' | 'cookies'): Promise<{ slug: string; title: string; content: string; updatedAt: string | null }> => fetchApi(`/api/legal/${slug}`),
    save: (slug: 'offer' | 'privacy' | 'cookies', content: string) => fetchApi(`/api/legal/${slug}`, { method: 'PUT', body: JSON.stringify({ content }) }),
  },

  // Почтовый клиент (страница /mail, только для админов)
  mail: {
    accounts: (): Promise<any[]> => fetchApi('/api/mail/accounts'),
    createAccount: (data: any) => fetchApi('/api/mail/accounts', { method: 'POST', body: JSON.stringify(data) }),
    updateAccount: (id: string, data: any) => fetchApi(`/api/mail/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteAccount: (id: string) => fetchApi(`/api/mail/accounts/${id}`, { method: 'DELETE' }),
    testAccount: (id: string, signal?: AbortSignal): Promise<{ imap: string; smtp: string }> => fetchApi(`/api/mail/accounts/${id}/test`, { method: 'POST', signal }),
    folders: (accountId: string, signal?: AbortSignal): Promise<any[]> => fetchApi(`/api/mail/folders?accountId=${accountId}`, { signal }),
    createFolder: (accountId: string, parent: string, name: string): Promise<{ path: string }> => fetchApi('/api/mail/folders', { method: 'POST', body: JSON.stringify({ accountId, parent, name }) }),
    messages: (accountId: string, folder: string, page: number, signal?: AbortSignal, q?: string): Promise<{ total: number; messages: any[] }> => fetchApi(`/api/mail/messages?accountId=${accountId}&folder=${encodeURIComponent(folder)}&page=${page}${q ? `&q=${encodeURIComponent(q)}` : ''}`, { signal }),
    message: (accountId: string, folder: string, uid: number, signal?: AbortSignal): Promise<any> => fetchApi(`/api/mail/message?accountId=${accountId}&folder=${encodeURIComponent(folder)}&uid=${uid}`, { signal }),
    markRead: (accountId: string, folder: string, uid: number) => fetchApi('/api/mail/message/read', { method: 'POST', body: JSON.stringify({ accountId, folder, uid }) }),
    markUnread: (accountId: string, folder: string, uid: number) => fetchApi('/api/mail/message/unread', { method: 'POST', body: JSON.stringify({ accountId, folder, uid }) }),
    deleteMessage: (accountId: string, folder: string, uid: number) => fetchApi('/api/mail/message', { method: 'DELETE', body: JSON.stringify({ accountId, folder, uid }) }),
    moveMessages: (accountId: string, folder: string, uids: number[], destination: string) => fetchApi('/api/mail/messages/move', { method: 'POST', body: JSON.stringify({ accountId, folder, uids, destination }) }),
    deleteMessages: (accountId: string, folder: string, uids: number[]) => fetchApi('/api/mail/messages', { method: 'DELETE', body: JSON.stringify({ accountId, folder, uids }) }),
    emptyFolder: (accountId: string, folder: string) => fetchApi('/api/mail/messages/all', { method: 'DELETE', body: JSON.stringify({ accountId, folder }) }),
    send: async (formData: FormData): Promise<any> => {
      const res = await fetch('/api/mail/send', { method: 'POST', headers: { 'X-Auth-Token': getToken()! }, body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      return data;
    },
  },
};
