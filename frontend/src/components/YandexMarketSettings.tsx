// ===== Настройки плагина «Яндекс Маркет» =====
// Структура — по образцу AvitoSettings.tsx: подключение по OAuth-токену,
// выбор магазина (кампании), режимы и расписание синхронизации, импорт заказов.
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { PasswordField } from './PasswordField';

interface YmData {
  hasToken: boolean;
  campaignId: string;
  campaigns: { id: string; domain: string; clientId: string; business: { id: string; name: string } | null }[] | null;
  isActive: boolean;
  autoSync: boolean;
  importOrders: boolean;
  pricesMode: 'to_ym' | 'from_ym';
  stocksMode: 'to_ym';
  pricesIntervalMinutes: number;
  stocksIntervalMinutes: number;
  ordersIntervalMinutes: number;
  defaultAssigneeId: string | null;
  lastSyncAt: string | null;
  lastSyncResult: any;
  lastOrdersSyncAt: string | null;
  lastOrdersSyncResult: any;
  productsFlagged: number;
  productsSynced: number;
}

const fieldLabel: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4, display: 'block' };
const sectionTitle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--border-color)', paddingBottom: 4, margin: '18px 0 10px' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14, background: '#fff' };
const btnPrimary: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: 'none', background: 'var(--accent, #2563eb)', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' };
const btnGhost: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'transparent', fontSize: 14, cursor: 'pointer' };

function formatSync(at: string | null, result: any): string {
  if (!at) return '—';
  const d = new Date(at);
  const time = d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  let details = '';
  if (result && typeof result === 'object') {
    const parts: string[] = [];
    if (typeof result.updated === 'number') parts.push(`обновлено: ${result.updated}`);
    if (typeof result.failed === 'number' && result.failed > 0) parts.push(`ошибок: ${result.failed}`);
    if (typeof result.tasks === 'number') parts.push(`задач: ${result.tasks}`);
    if (typeof result.comments === 'number') parts.push(`комментариев: ${result.comments}`);
    if (typeof result.orders === 'number') parts.push(`заказов: ${result.orders}`);
    details = parts.length ? ` (${parts.join(', ')})` : '';
  }
  return time + details;
}

export default function YandexMarketSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [data, setData] = useState<YmData | null>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(false);
  const [form, setForm] = useState({
    accessToken: '',
    campaignId: '',
    isActive: false,
    autoSync: true,
    importOrders: true,
    pricesMode: 'to_ym' as 'to_ym' | 'from_ym',
    pricesIntervalMinutes: 60,
    stocksIntervalMinutes: 60,
    ordersIntervalMinutes: 15,
    defaultAssigneeId: '' as string,
  });

  const load = async () => {
    const d: any = await api.yandexMarket.get();
    setData(d);
    setForm(f => ({
      ...f,
      campaignId: d.campaignId || '',
      isActive: !!d.isActive,
      autoSync: !!d.autoSync,
      importOrders: !!d.importOrders,
      pricesMode: d.pricesMode || 'to_ym',
      pricesIntervalMinutes: d.pricesIntervalMinutes || 60,
      stocksIntervalMinutes: d.stocksIntervalMinutes || 60,
      ordersIntervalMinutes: d.ordersIntervalMinutes || 15,
      defaultAssigneeId: d.defaultAssigneeId || '',
    }));
  };

  useEffect(() => {
    (async () => {
      try {
        await load();
        try { const users: any = await (api as any).users?.list?.(); if (Array.isArray(users)) setEmployees(users); } catch { /* список сотрудников недоступен — поле останется пустым */ }
      } catch (e: any) {
        setError(e.message || 'Ошибка загрузки настроек');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async (patch: Partial<typeof form>) => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const next = { ...form, ...patch };
      await api.yandexMarket.save({
        accessToken: next.accessToken || undefined,
        campaignId: next.campaignId,
        isActive: next.isActive,
        autoSync: next.autoSync,
        importOrders: next.importOrders,
        pricesMode: next.pricesMode,
        pricesIntervalMinutes: next.pricesIntervalMinutes,
        stocksIntervalMinutes: next.stocksIntervalMinutes,
        ordersIntervalMinutes: next.ordersIntervalMinutes,
        defaultAssigneeId: next.defaultAssigneeId || null,
      });
      setSuccess('Сохранено');
      await load();
      setForm(f => ({ ...f, accessToken: '' }));
    } catch (e: any) {
      setError(e.message || 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    setError(null);
    setSuccess(null);
    try {
      const r: any = await api.yandexMarket.test();
      if (r.ok) setSuccess(`Подключение установлено. Доступно магазинов: ${r.campaigns}.`);
      else setError(r.error || 'Подключение не установлено');
      await load();
    } catch (e: any) {
      setError(e.message || 'Ошибка проверки подключения');
    } finally {
      setTesting(false);
    }
  };

  const refreshCampaigns = async () => {
    setCampaignsLoading(true);
    setError(null);
    try {
      await save({});
      const r: any = await api.yandexMarket.campaigns();
      setData((d: any) => d ? { ...d, campaigns: r.items } : d);
      setSuccess('Список магазинов обновлён');
    } catch (e: any) {
      setError(e.message || 'Не удалось загрузить список магазинов');
    } finally {
      setCampaignsLoading(false);
    }
  };

  const runSync = async (kind: 'prices' | 'stocks' | 'orders') => {
    if (!confirm(kind === 'orders'
      ? 'Импортировать заказы Яндекс Маркета? Новые заказы станут задачами, смены статусов — комментариями.'
      : kind === 'prices' ? 'Синхронизировать цены с Яндекс Маркетом?' : 'Синхронизировать остатки с Яндекс Маркетом?')) return;
    setSyncing(kind);
    setError(null);
    setSuccess(null);
    try {
      const r: any = kind === 'prices' ? await api.yandexMarket.syncPrices()
        : kind === 'stocks' ? await api.yandexMarket.syncStocks()
        : await api.yandexMarket.syncOrders();
      setSuccess(kind === 'orders'
        ? `Готово: заказов ${r.orders ?? 0}, задач создано ${r.tasks ?? 0}, комментариев ${r.comments ?? 0}${r.errors?.length ? `, ошибок: ${r.errors.length}` : ''}`
        : `Готово: обновлено ${r.updated ?? 0}, ошибок ${r.failed ?? 0}`);
      await load();
    } catch (e: any) {
      setError(e.message || 'Ошибка синхронизации');
    } finally {
      setSyncing(null);
    }
  };

  if (loading) return <div style={{ padding: 16 }}>Загрузка…</div>;

  return (
    <div style={{ maxWidth: 720 }}>
      <div style={{ marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Яндекс Маркет</h3>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Синхронизация с Яндекс Маркетом через Partner API: выгрузка цен и складских остатков
          отмеченных товаров, импорт заказов (новый заказ — задача, смена статуса — комментарий).
          OAuth-токен выпускается в кабинете Маркета: «Настройки» → «API ключи» → OAuth-токен для Partner API.
          Отметка товаров для выгрузки — флаг «Яндекс Маркет» в карточке товара или массовыми действиями в каталоге.
          Вид цен для выгрузки: «Розничная» (или последний по порядку вид цен).
        </div>
      </div>

      {error && <div style={{ padding: '10px 12px', borderRadius: 10, background: '#fee2e2', color: '#b91c1c', fontSize: 14, marginBottom: 12 }}>{error}</div>}
      {success && <div style={{ padding: '10px 12px', borderRadius: 10, background: '#dcfce7', color: '#166534', fontSize: 14, marginBottom: 12 }}>{success}</div>}

      <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.isActive} onChange={e => save({ isActive: e.target.checked })} disabled={saving} style={{ width: 16, height: 16 }} />
          Интеграция активна
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.autoSync} onChange={e => save({ autoSync: e.target.checked })} disabled={saving} style={{ width: 16, height: 16 }} />
          Автоматическая синхронизация по расписанию
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.importOrders} onChange={e => save({ importOrders: e.target.checked })} disabled={saving} style={{ width: 16, height: 16 }} />
          Импорт заказов как задач
        </label>
      </div>

      <div style={sectionTitle}>Подключение</div>
      <div style={{ marginBottom: 10 }}>
        <label style={fieldLabel}>OAuth-токен</label>
        <PasswordField style={inputStyle}  value={form.accessToken} onChange={e => setForm({ ...form, accessToken: e.target.value })}
          placeholder={data?.hasToken ? 'Сохранён — введите новый, чтобы заменить' : 'OAuth-токен из кабинета Маркета'} />
      </div>
      <div style={{ marginBottom: 10 }}>
        <label style={fieldLabel}>Магазин (кампания)</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select style={{ ...inputStyle, flex: 1, minWidth: 260 }} value={form.campaignId}
            onChange={e => save({ campaignId: e.target.value })} disabled={saving || !data?.campaigns?.length}>
            <option value="">{data?.campaigns?.length ? '— выберите магазин —' : 'Сначала сохраните токен и обновите список'}</option>
            {(data?.campaigns || []).map(c => (
              <option key={c.id} value={c.id}>
                {c.business?.name ? `${c.business.name} · ` : ''}{c.domain || c.id}{c.clientId ? ` (клиент ${c.clientId})` : ''}
              </option>
            ))}
          </select>
          <button style={btnGhost} onClick={refreshCampaigns} disabled={campaignsLoading || saving}>{campaignsLoading ? 'Загрузка…' : 'Обновить список'}</button>
        </div>
      </div>
      <div style={{ marginBottom: 10 }}>
        <label style={fieldLabel}>Исполнитель задач из заказов по умолчанию</label>
        <select style={inputStyle} value={form.defaultAssigneeId} onChange={e => save({ defaultAssigneeId: e.target.value })} disabled={saving}>
          <option value="">— по умолчанию из настроек задач —</option>
          {employees.map((u: any) => (
            <option key={u.id} value={u.id}>{u.name || u.email || u.id}</option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={btnPrimary} onClick={() => save({})} disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
        <button style={btnGhost} onClick={runTest} disabled={testing}>{testing ? 'Проверка…' : 'Проверить подключение'}</button>
      </div>

      <div style={sectionTitle}>Синхронизация цен</div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input type="radio" name="ym-prices-mode" checked={form.pricesMode === 'to_ym'} onChange={() => save({ pricesMode: 'to_ym' })} disabled={saving} />
          В Маркет (выгружать цены из CRM)
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input type="radio" name="ym-prices-mode" checked={form.pricesMode === 'from_ym'} onChange={() => save({ pricesMode: 'from_ym' })} disabled={saving} />
          С Маркета (записывать цены в CRM)
        </label>
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 14 }}>Интервал, мин</label>
        <input type="number" min={5} max={1440} style={{ ...inputStyle, width: 90 }} value={form.pricesIntervalMinutes}
          onChange={e => setForm({ ...form, pricesIntervalMinutes: Number(e.target.value) })} />
        <button style={btnGhost} onClick={() => save({})} disabled={saving}>Применить</button>
      </div>

      <div style={sectionTitle}>Синхронизация остатков (только «В Маркет»)</div>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
        На Маркет выгружается суммарный складской остаток по каждой отмеченной позиции.
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 14 }}>Интервал, мин</label>
        <input type="number" min={5} max={1440} style={{ ...inputStyle, width: 90 }} value={form.stocksIntervalMinutes}
          onChange={e => setForm({ ...form, stocksIntervalMinutes: Number(e.target.value) })} />
        <button style={btnGhost} onClick={() => save({})} disabled={saving}>Применить</button>
      </div>

      <div style={sectionTitle}>Импорт заказов</div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 14 }}>Интервал, мин</label>
        <input type="number" min={1} max={1440} style={{ ...inputStyle, width: 90 }} value={form.ordersIntervalMinutes}
          onChange={e => setForm({ ...form, ordersIntervalMinutes: Number(e.target.value) })} />
        <button style={btnGhost} onClick={() => save({})} disabled={saving}>Применить</button>
      </div>

      <div style={sectionTitle}>Действия</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={btnGhost} onClick={() => runSync('prices')} disabled={!!syncing}>{syncing === 'prices' ? 'Синхронизация…' : '⇅ Синхронизировать цены'}</button>
        <button style={btnGhost} onClick={() => runSync('stocks')} disabled={!!syncing}>{syncing === 'stocks' ? 'Синхронизация…' : '⇅ Синхронизировать остатки'}</button>
        <button style={btnGhost} onClick={() => runSync('orders')} disabled={!!syncing}>{syncing === 'orders' ? 'Импорт…' : '⬇ Импортировать заказы'}</button>
      </div>

      <div style={sectionTitle}>Статистика</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data?.productsFlagged ?? 0}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Товаров с отметкой «Яндекс Маркет»</div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data?.productsSynced ?? 0}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Привязано к Маркету (offerId)</div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{formatSync(data?.lastSyncAt || null, data?.lastSyncResult)}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Последняя синхронизация цен/остатков</div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{formatSync(data?.lastOrdersSyncAt || null, data?.lastOrdersSyncResult)}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Последний импорт заказов</div>
        </div>
      </div>
    </div>
  );
}
