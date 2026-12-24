import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { PasswordField } from './PasswordField';
import ReactQuill from './LazyQuill';

function StatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '4px 12px', borderRadius: 10, fontSize: 13, fontWeight: 600,
      background: isActive ? '#dcfce7' : '#fee2e2',
      color: isActive ? '#16a34a' : '#dc2626',
    }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />
      {isActive ? 'Подключено' : 'Не подключено'}
    </span>
  );
}

const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, marginBottom: 6, marginTop: 16, display: 'block' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border-color, #e5e5e5)', fontSize: 14, background: 'var(--bg-input, #f9f9f9)', color: 'var(--text-primary, #1a1a1a)', boxSizing: 'border-box' };
const btnPrimary: React.CSSProperties = { padding: '10px 18px', borderRadius: 12, border: 'none', background: 'var(--accent-color, #111827)', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' };
const btnSecondary: React.CSSProperties = { ...btnPrimary, background: 'var(--bg-card, #fff)', color: 'var(--accent-color, #111827)', border: '1px solid var(--border-color, #e5e5e5)' };

const WOO_STATUSES = [
  { key: 'pending', label: 'Ожидает оплаты' },
  { key: 'processing', label: 'В обработке' },
  { key: 'on-hold', label: 'На удержании' },
  { key: 'completed', label: 'Выполнен' },
  { key: 'cancelled', label: 'Отменён' },
  { key: 'refunded', label: 'Возврат' },
];


export default function WordpressSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [warehouses, setWarehouses] = useState<{ id: string; name: string }[]>([]);
  // Этапы воронки сделок тенанта — как на странице «Сделки»
  const [dealStages, setDealStages] = useState<{ key: string; label: string }[]>([]);

  const [form, setForm] = useState({
    isActive: false,
    siteUrl: '',
    consumerKey: '',
    consumerSecret: '',
    warehouseId: '' as string,
    pullProducts: true,
    pushProducts: true,
    syncPrice: true,
    syncStock: true,
    importOrders: true,
    orderStatusMap: {} as Record<string, string>,
    orderSyncMinutes: 15,
    productSyncMinutes: 15,
    descriptionTemplate: '',
  });
  const [lastSync, setLastSync] = useState<{ products: string | null; orders: string | null }>({ products: null, orders: null });
  const [syncingProducts, setSyncingProducts] = useState(false);
  const [syncingOrders, setSyncingOrders] = useState(false);
  const [syncResult, setSyncResult] = useState<{ kind: string; ok: boolean; text: string } | null>(null);
  const [links, setLinks] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);

  useEffect(() => { load(); }, []);

  useEffect(() => {
    setTestResult(null);
    setError('');
  }, [form]);

  async function load() {
    try {
      const [data, wh, st] = await Promise.all([
        api.wordpressPlugin.get(),
        api.products.warehouses.list().catch(() => []),
        api.statuses.list('deal').catch(() => []),
      ]);
      setDealStages((Array.isArray(st) ? st : []).filter((x: any) => x.isActive !== false).map((x: any) => ({ key: x.name, label: x.label })));
      setWarehouses(Array.isArray(wh) ? wh : []);
      setForm({
        isActive: data.isActive ?? false,
        siteUrl: data.siteUrl ?? '',
        consumerKey: data.consumerKey ?? '',
        consumerSecret: '',
        warehouseId: data.warehouseId ?? '',
        pullProducts: data.pullProducts ?? true,
        pushProducts: data.pushProducts ?? true,
        syncPrice: data.syncPrice ?? true,
        syncStock: data.syncStock ?? true,
        importOrders: data.importOrders ?? false,
        orderStatusMap: data.orderStatusMap ?? {},
        orderSyncMinutes: data.orderSyncMinutes ?? 15,
        productSyncMinutes: data.productSyncMinutes ?? 15,
        descriptionTemplate: data.descriptionTemplate ?? '',
      });
      setLastSync({ products: data.lastProductSyncAt ?? null, orders: data.lastOrderSyncAt ?? null });
      if (data.isActive) loadJournal();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadJournal() {
    try {
      const [st, prods, ords] = await Promise.all([api.wordpress.state(), api.wordpress.products(100), api.wordpress.orders(20)]);
      setLinks(prods.items ?? []);
      setOrders(ords.items ?? []);
    } catch { /* журнал недоступен без активной интеграции */ }
  }

  async function handleSave() {
    setSaving(true); setError(''); setSaved(false); setTestResult(null);
    try {
      await api.wordpressPlugin.save({
        isActive: form.isActive,
        siteUrl: form.siteUrl,
        consumerKey: form.consumerKey,
        consumerSecret: form.consumerSecret,
        warehouseId: form.warehouseId || null,
        pullProducts: form.pullProducts,
        pushProducts: form.pushProducts,
        syncPrice: form.syncPrice,
        syncStock: form.syncStock,
        importOrders: form.importOrders,
        orderStatusMap: form.orderStatusMap,
        orderSyncMinutes: Number(form.orderSyncMinutes) || 0,
        productSyncMinutes: Number(form.productSyncMinutes) || 0,
        descriptionTemplate: form.descriptionTemplate,
      });
      setSaved(true);
      setForm(f => ({ ...f, consumerSecret: '' }));
      if (form.isActive) loadJournal();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true); setError(''); setTestResult(null);
    try {
      const res = await api.wordpressPlugin.test({
        siteUrl: form.siteUrl,
        consumerKey: form.consumerKey,
        consumerSecret: form.consumerSecret,
      });
      setTestResult({ ok: true, message: `Соединение установлено (${res.baseUrl ?? ''})` });
    } catch (e: any) {
      setTestResult({ ok: false, message: e.data?.error ?? e.message });
    } finally {
      setTesting(false);
    }
  }

  function fmtStats(stats: any, errors: string[]) {
    const parts = Object.entries(stats ?? {}).filter(([, v]) => typeof v === 'number' && (v as number) > 0).map(([k, v]) => `${k}: ${v}`);
    const err = (errors ?? []).length ? ` Ошибки: ${errors.slice(0, 3).join('; ')}${errors.length > 3 ? '…' : ''}` : '';
    return (parts.join(', ') || 'без изменений') + err;
  }

  async function handleSyncProducts() {
    setSyncingProducts(true); setSyncResult(null); setError('');
    try {
      const res = await api.wordpress.syncProducts();
      setSyncResult({ kind: 'Товары', ok: true, text: fmtStats(res.stats, res.errors) });
      setLastSync(s => ({ ...s, products: new Date().toISOString() }));
      loadJournal();
    } catch (e: any) {
      setSyncResult({ kind: 'Товары', ok: false, text: e.data?.error ?? e.message });
    } finally {
      setSyncingProducts(false);
    }
  }

  async function handleSyncOrders() {
    setSyncingOrders(true); setSyncResult(null); setError('');
    try {
      const res = await api.wordpress.syncOrders();
      setSyncResult({ kind: 'Заказы', ok: true, text: fmtStats(res.stats, res.errors) });
      setLastSync(s => ({ ...s, orders: new Date().toISOString() }));
      loadJournal();
    } catch (e: any) {
      setSyncResult({ kind: 'Заказы', ok: false, text: e.data?.error ?? e.message });
    } finally {
      setSyncingOrders(false);
    }
  }

  if (loading) return <div style={{ padding: 20 }}>Загрузка…</div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 20 }}>WordPress (WooCommerce)</h2>
        <StatusBadge isActive={form.isActive} />
      </div>
      <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-secondary, #666666)' }}>
        Двусторонняя синхронизация с интернет-магазином на WordPress: товары, цены, остатки и заказы.
        Ключи REST API создаются в админке сайта: WooCommerce → Настройки → Дополнительно → REST API → «Добавить ключ» (права — «Чтение/Запись»).
      </p>

      <label style={labelStyle}>Адрес сайта</label>
      <input value={form.siteUrl} onChange={e => setForm({ ...form, siteUrl: e.target.value })} style={inputStyle} placeholder="https://shop.example.com" />

      <label style={labelStyle}>Consumer Key (ключ)</label>
      <input value={form.consumerKey} onChange={e => setForm({ ...form, consumerKey: e.target.value })} style={inputStyle} placeholder="ck_xxxxxxxxxxxxxxxx" />

      <label style={labelStyle}>Consumer Secret (секрет)</label>
      <PasswordField value={form.consumerSecret} onChange={e => setForm({ ...form, consumerSecret: e.target.value })} style={inputStyle} placeholder="Оставьте пустым, чтобы не менять сохранённый ключ" />

      <label style={labelStyle}>Склад для остатков</label>
      <select value={form.warehouseId} onChange={e => setForm({ ...form, warehouseId: e.target.value })} style={inputStyle}>
        <option value="">— Не выбран —</option>
        {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>

      <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border-color)' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Синхронизация товаров</h3>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 400 }}>
          <input type="checkbox" checked={form.pullProducts} onChange={e => setForm({ ...form, pullProducts: e.target.checked })} />
          С сайта в CRM: новые карточки, цены и остатки из магазина
        </label>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 400 }}>
          <input type="checkbox" checked={form.pushProducts} onChange={e => setForm({ ...form, pushProducts: e.target.checked })} />
          Из CRM на сайт: отмеченные товары (признак «WordPress» в карточке) выгружаются в магазин
        </label>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 400 }}>
          <input type="checkbox" checked={form.syncPrice} onChange={e => setForm({ ...form, syncPrice: e.target.checked })} />
          Синхронизировать цены (вид цен с опцией «для WordPress»)
        </label>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 400 }}>
          <input type="checkbox" checked={form.syncStock} onChange={e => setForm({ ...form, syncStock: e.target.checked })} />
          Синхронизировать остатки
        </label>
        <label style={labelStyle}>Автосинхронизация товаров, минут (0 — только вручную)</label>
        <input
          value={String(form.productSyncMinutes)}
          onChange={e => setForm({ ...form, productSyncMinutes: Number(e.target.value.replace(/[^\d]/g, '')) })}
          style={{ ...inputStyle, maxWidth: 160 }}
          inputMode="numeric"
        />
      </div>

      <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border-color)' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Синхронизация заказов</h3>
        <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 400 }}>
          <input type="checkbox" checked={form.importOrders} onChange={e => setForm({ ...form, importOrders: e.target.checked })} />
          Импортировать заказы сайта как сделки с контактом покупателя
        </label>
        <label style={labelStyle}>Автосинхронизация заказов, минут (0 — только вручную)</label>
        <input
          value={String(form.orderSyncMinutes)}
          onChange={e => setForm({ ...form, orderSyncMinutes: Number(e.target.value.replace(/[^\d]/g, '')) })}
          style={{ ...inputStyle, maxWidth: 160 }}
          inputMode="numeric"
        />
        <label style={labelStyle}>Статусы заказа → этап сделки</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 16px' }}>
          {WOO_STATUSES.map(ws => (
            <div key={ws.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, fontSize: 13 }}>{ws.label} ({ws.key})</span>
              <select
                value={form.orderStatusMap[ws.key] ?? ''}
                onChange={e => setForm({ ...form, orderStatusMap: { ...form.orderStatusMap, [ws.key]: e.target.value } })}
                style={{ ...inputStyle, flex: 1, padding: '6px 10px' }}
              >
                <option value="">— этап по умолчанию воронки</option>
                {dealStages.map(st => <option key={st.key} value={st.key}>{st.label}</option>)}
              </select>
            </div>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border-color)' }}>
        <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Шаблон описания товара на сайте</h3>
        <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-secondary, #666666)' }}>
          Переменные: {'{{name}}'} — название, {'{{sku}}'} — артикул, {'{{description}}'} — описание из карточки товара.
        </p>
        <ReactQuill theme="snow" value={form.descriptionTemplate} onChange={(html: string) => setForm({ ...form, descriptionTemplate: html })} style={{ background: 'var(--bg-card)' }} />
      </div>

      <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
        <input type="checkbox" checked={form.isActive} onChange={e => setForm({ ...form, isActive: e.target.checked })} />
        Интеграция активна
      </label>

      <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
        <button onClick={handleSave} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.6 : 1 }}>
          {saving ? 'Сохранение…' : 'Сохранить'}
        </button>
        <button onClick={handleTest} disabled={testing} style={{ ...btnSecondary, opacity: testing ? 0.6 : 1 }}>
          {testing ? 'Проверка…' : 'Проверить подключение'}
        </button>
      </div>

      {saved && <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: '#dcfce7', color: '#16a34a', fontSize: 13 }}>Настройки сохранены</div>}
      {error && <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: '#fee2e2', color: '#dc2626', fontSize: 13 }}>{error}</div>}
      {testResult && (
        <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: testResult.ok ? '#dcfce7' : '#fee2e2', color: testResult.ok ? '#16a34a' : '#dc2626', fontSize: 13 }}>
          {testResult.ok ? '✅ ' : '❌ '}{testResult.message}
        </div>
      )}

      {form.isActive && (
        <div style={{ marginTop: 28, paddingTop: 20, borderTop: '1px solid var(--border-color)' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 16 }}>Синхронизация</h3>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary, #666666)' }}>
            Товары: {lastSync.products ? new Date(lastSync.products).toLocaleString('ru-RU') : 'не синхронизировались'}
            {' · '}Заказы: {lastSync.orders ? new Date(lastSync.orders).toLocaleString('ru-RU') : 'не синхронизировались'}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button onClick={handleSyncProducts} disabled={syncingProducts} style={{ ...btnPrimary, opacity: syncingProducts ? 0.6 : 1 }}>
              {syncingProducts ? 'Синхронизация товаров…' : 'Синхронизировать товары'}
            </button>
            <button onClick={handleSyncOrders} disabled={syncingOrders} style={{ ...btnSecondary, opacity: syncingOrders ? 0.6 : 1 }}>
              {syncingOrders ? 'Синхронизация заказов…' : 'Синхронизировать заказы'}
            </button>
          </div>
          {syncResult && (
            <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: syncResult.ok ? '#dcfce7' : '#fee2e2', color: syncResult.ok ? '#16a34a' : '#dc2626', fontSize: 13 }}>
              {syncResult.ok ? '✅' : '❌'} {syncResult.kind}: {syncResult.text}
            </div>
          )}

          {orders.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Последние заказы сайта</h4>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: 'var(--text-secondary, #666)' }}>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>№</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Статус</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Сумма</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Контакт</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Сделка</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map(o => (
                      <tr key={o.id}>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>#{o.number || o.wooOrderId}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{o.status}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{Number(o.total).toLocaleString('ru-RU')} {o.currency}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{o.contact?.name ?? '—'}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{o.deal?.title ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {links.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Связанные товары ({links.length})</h4>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: 'var(--text-secondary, #666)' }}>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Товар CRM</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>SKU</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Цена на сайте</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Остаток на сайте</th>
                      <th style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>Синхронизирован</th>
                    </tr>
                  </thead>
                  <tbody>
                    {links.map(l => (
                      <tr key={l.id}>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{l.product?.name ?? '—'}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{l.wooSku || '—'}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{Number(l.wooPrice).toLocaleString('ru-RU')} ₽</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{Number(l.wooStock)}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-color)' }}>{new Date(l.lastSyncAt).toLocaleString('ru-RU')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
