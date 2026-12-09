// ===== Настройки плагина «Авито» =====
// Структура — по образцу VkMarketSettings.tsx: подключение по API-ключам приложения
// (client_credentials, пользовательский токен не нужен), режимы и расписание
// авто-синхронизации, импорт/экспорт.
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { PasswordField } from './PasswordField';

interface AvitoSettingsData {
  hasClientSecret: boolean;
  clientId: string;
  isActive: boolean;
  autoSync: boolean;
  productsMode: 'to_avito' | 'from_avito';
  pricesMode: 'to_avito' | 'from_avito';
  stocksMode: 'to_avito';
  productsIntervalMinutes: number;
  pricesIntervalMinutes: number;
  stocksIntervalMinutes: number;
  lastSyncAt: string | null;
  lastSyncResult: any;
  productsFlagged: number;
  productsSynced: number;
  feedUrl: string;
  feedCategory: string;
  feedCity: string;
  feedGoodsType: string;
  hasUserToken: boolean;
  account: { id: number; name: string; email: string; phone?: string } | null;
}

const fieldLabel: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4, display: 'block' };
const sectionTitle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--border-color)', paddingBottom: 4, margin: '18px 0 10px' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14, background: '#fff' };
const btnPrimary: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: 'none', background: 'var(--accent, #2563eb)', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' };
const btnGhost: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'transparent', fontSize: 14, cursor: 'pointer' };

function formatLastSync(lastSyncAt: string | null, lastSyncResult: any): string {
  if (!lastSyncAt) return '—';
  const d = new Date(lastSyncAt);
  const time = d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  let details = '';
  if (lastSyncResult && typeof lastSyncResult === 'object') {
    const parts: string[] = [];
    if (typeof lastSyncResult.created === 'number') parts.push(`создано: ${lastSyncResult.created}`);
    if (typeof lastSyncResult.updated === 'number') parts.push(`обновлено: ${lastSyncResult.updated}`);
    if (typeof lastSyncResult.linked === 'number') parts.push(`привязано: ${lastSyncResult.linked}`);
    if (typeof lastSyncResult.failed === 'number' && lastSyncResult.failed > 0) parts.push(`ошибок: ${lastSyncResult.failed}`);
    if (typeof lastSyncResult.errors === 'number' && lastSyncResult.errors > 0) parts.push(`ошибок: ${lastSyncResult.errors}`);
    details = parts.length ? ` (${parts.join(', ')})` : '';
  }
  return time + details;
}

export default function AvitoSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState<{
    clientId: string;
    clientSecret: string;
    isActive: boolean;
    autoSync: boolean;
    productsMode: 'to_avito' | 'from_avito';
    pricesMode: 'to_avito' | 'from_avito';
    stocksMode: 'to_avito';
    productsIntervalMinutes: number;
    pricesIntervalMinutes: number;
    stocksIntervalMinutes: number;
    feedCategory: string;
    feedCity: string;
    feedGoodsType: string;
  }>({
    clientId: '',
    clientSecret: '',
    isActive: false,
    autoSync: true,
    productsMode: 'to_avito',
    pricesMode: 'to_avito',
    stocksMode: 'to_avito',
    productsIntervalMinutes: 60,
    pricesIntervalMinutes: 60,
    stocksIntervalMinutes: 60,
    feedCategory: '',
    feedCity: '',
    feedGoodsType: '',
  });
  const [data, setData] = useState<AvitoSettingsData | null>(null);
  const [reportText, setReportText] = useState<string>('');
  const [reportLoading, setReportLoading] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const d: any = await api.avitoSettings.get();
        setData(d);
        setForm({
          clientId: d.clientId || '',
          clientSecret: '',
          isActive: !!d.isActive,
          autoSync: !!d.autoSync,
          productsMode: d.productsMode || 'to_avito',
          pricesMode: d.pricesMode || 'to_avito',
          stocksMode: 'to_avito',
          productsIntervalMinutes: d.productsIntervalMinutes || 60,
          pricesIntervalMinutes: d.pricesIntervalMinutes || 60,
          stocksIntervalMinutes: d.stocksIntervalMinutes || 60,
          feedCategory: d.feedCategory || '',
          feedCity: d.feedCity || '',
          feedGoodsType: d.feedGoodsType || '',
        });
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
      await api.avitoSettings.save({
        clientId: next.clientId,
        clientSecret: next.clientSecret || undefined,
        isActive: next.isActive,
        autoSync: next.autoSync,
        productsMode: next.productsMode,
        pricesMode: next.pricesMode,
        stocksMode: next.stocksMode,
        productsIntervalMinutes: next.productsIntervalMinutes,
        pricesIntervalMinutes: next.pricesIntervalMinutes,
        stocksIntervalMinutes: next.stocksIntervalMinutes,
        feedCategory: next.feedCategory,
        feedCity: next.feedCity,
        feedGoodsType: next.feedGoodsType,
      });
      setSuccess('Сохранено');
      const d: any = await api.avitoSettings.get();
      setData(d);
      setForm(f => ({ ...f, clientSecret: '' }));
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
      await api.avitoSettings.get();
      setSuccess('Подключение настроено. Токен OAuth будет запрошен при первой синхронизации.');
    } catch (e: any) {
      setError(e.message || 'Ошибка проверки подключения');
    } finally {
      setTesting(false);
    }
  };

  const runAutoloadReport = async () => {
    setReportLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const r: any = await (api as any).avitoSettings.autoloadReport();
      if (r.error) throw new Error(r.error);
      setReportText(JSON.stringify(r, null, 2).slice(0, 3000));
    } catch (e: any) {
      setError(e.message || 'Ошибка отчёта');
    } finally {
      setReportLoading(false);
    }
  };

  const runImport = async () => {
    if (!confirm('Импортировать все объявления из Авито в проект? Существующие позиции будут привязаны по id объявления или названию, дубликаты не создаются.')) return;
    setImporting(true);
    setError(null);
    setSuccess(null);
    try {
      const r: any = await api.avitoSettings.import();
      setSuccess(`Импорт завершён: создано ${r.created ?? 0}, привязано ${r.linked ?? 0}, пропущено ${r.skipped ?? 0}${r.errors?.length ? `, ошибок: ${r.errors.length}` : ''}`);
      const d: any = await api.avitoSettings.get();
      setData(d);
    } catch (e: any) {
      setError(e.message || 'Ошибка импорта');
    } finally {
      setImporting(false);
    }
  };

  const runExport = async () => {
    if (!confirm('Обновить XML-фид и цены привязанных объявлений? Создание/снятие объявлений выполняет Автозагрузка Авито по расписанию.')) return;
    setExporting(true);
    setError(null);
    setSuccess(null);
    try {
      const r: any = await api.avitoSettings.export();
      setSuccess(`Готово: в фиде ${r.feedProducts ?? 0} позиций, цен обновлено ${r.priced ?? 0}, ошибок ${r.failed ?? 0}`);
      const d: any = await api.avitoSettings.get();
      setData(d);
    } catch (e: any) {
      setError(e.message || 'Ошибка экспорта');
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <div style={{ padding: 16 }}>Загрузка…</div>;

  return (
    <div style={{ maxWidth: 720 }}>
      <div style={{ marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Авито</h3>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Выгрузка товаров и услуг из витрины на Авито: объявления, цены, скрытие позиций без остатков, импорт объявлений в CRM.
        API-ключи берутся в кабинете partner.avito.ru → «Создать приложение» (тип «Веб-приложение»), нужны Client ID и Client Secret.
        Авторизация по схеме client_credentials — пользовательский токен не требуется.
        Выкладка объявлений у Авито выполняется через Автозагрузку: CRM отдаёт XML-фид по ссылке ниже, а Авито забирает его по расписанию из кабинета и создаёт/обновляет/снимает с публикации объявления (в т.ч. при нулевом остатке). Цены привязанных объявлений обновляются напрямую через API — кнопки синхронизации ниже.
        Отметка товаров для выгрузки — флаг «Авито» в карточке товара или массовыми действиями в каталоге.
        Вид цен для выгрузки: отметьте нужный вид цен опцией «Авито» (иначе используется «Розничная» или последний по порядку).
      </div>
      </div>

      {error && <div style={{ padding: '10px 12px', borderRadius: 10, background: '#fee2e2', color: '#b91c1c', fontSize: 14, marginBottom: 12 }}>{error}</div>}
      {success && <div style={{ padding: '10px 12px', borderRadius: 10, background: '#dcfce7', color: '#166534', fontSize: 14, marginBottom: 12 }}>{success}</div>}

      <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.isActive} onChange={e => save({ isActive: e.target.checked })} disabled={saving} style={{ width: 16, height: 16 }} />
          Интеграция активна
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.autoSync} onChange={e => save({ autoSync: e.target.checked })} disabled={saving} style={{ width: 16, height: 16 }} />
          Автоматическая синхронизация по расписанию
        </label>
      </div>

      {data?.account && (
        <div style={{ marginBottom: 10, fontSize: 13, color: 'var(--text-muted)' }}>
          Аккаунт Авито: <b style={{ color: 'var(--text-color, #111)' }}>{data.account.name}</b> · {data.account.email} · id {data.account.id}
        </div>
      )}

      <div style={{ margin: '10px 0', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Вход в Авито (расширенный доступ)</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
          Нужен для отчёта Автозагрузки и будущего чата. В приложении partner.avito.ru укажите Redirect URI:
          <code style={{ display: 'block', marginTop: 4, fontSize: 12 }}>{window.location.origin}/api/avito-settings/oauth/callback</code>
          <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: '#fef9c3', color: '#854d0e', fontSize: 13 }}>
            Если после нажатия «Подключить вход в Авито» Авито показывает «Что-то пошло не так» — приложение в partner.avito.ru
            ещё не одобрено (статус «Ожидает подтверждения»). Вход заработает после модерации; повторять до одобрения бесполезно.
          </div>
        </div>
        {data?.hasUserToken ? (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ color: '#166534', fontSize: 14 }}>✓ Вход выполнен</span>
            <button style={btnGhost} onClick={runAutoloadReport} disabled={reportLoading}>{reportLoading ? 'Загрузка…' : 'Отчёт Автозагрузки'}</button>
          </div>
        ) : (
          <a href="/api/avito-settings/oauth/start" style={{ ...btnPrimary, display: 'inline-block', textDecoration: 'none' }}>Подключить вход в Авито</a>
        )}
        {reportText && <pre style={{ marginTop: 8, fontSize: 12, whiteSpace: 'pre-wrap', background: '#f6f8fa', padding: 8, borderRadius: 8 }}>{reportText}</pre>}
      </div>

      <div style={sectionTitle}>Подключение</div>
      <div style={{ marginBottom: 10 }}>
        <label style={fieldLabel}>Client ID</label>
        <input style={inputStyle} value={form.clientId} onChange={e => setForm({ ...form, clientId: e.target.value })} placeholder="ID приложения из partner.avito.ru" />
      </div>
      <div style={{ marginBottom: 10 }}>
        <label style={fieldLabel}>Client Secret</label>
        <PasswordField style={inputStyle}  value={form.clientSecret} onChange={e => setForm({ ...form, clientSecret: e.target.value })} placeholder={data?.hasClientSecret ? 'Сохранён — введите новый, чтобы заменить' : 'Секрет приложения из partner.avito.ru'} />
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={btnPrimary} onClick={() => save({})} disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
        <button style={btnGhost} onClick={runTest} disabled={testing}>{testing ? 'Проверка…' : 'Проверить подключение'}</button>
      </div>

      <div style={sectionTitle}>Синхронизация товаров</div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input type="radio" name="avito-products-mode" checked={form.productsMode === 'to_avito'} onChange={() => save({ productsMode: 'to_avito' })} disabled={saving} />
          В Авито (выгружать отмеченные товары)
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input type="radio" name="avito-products-mode" checked={form.productsMode === 'from_avito'} onChange={() => save({ productsMode: 'from_avito' })} disabled={saving} />
          С Авито (импортировать объявления в CRM)
        </label>
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 14 }}>Интервал, мин</label>
        <input type="number" min={5} max={1440} style={{ ...inputStyle, width: 90 }} value={form.productsIntervalMinutes}
          onChange={e => setForm({ ...form, productsIntervalMinutes: Number(e.target.value) })} />
        <button style={btnGhost} onClick={() => save({})} disabled={saving}>Применить</button>
      </div>

      <div style={sectionTitle}>Синхронизация цен</div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input type="radio" name="avito-prices-mode" checked={form.pricesMode === 'to_avito'} onChange={() => save({ pricesMode: 'to_avito' })} disabled={saving} />
          В Авито (выгружать цены из CRM)
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input type="radio" name="avito-prices-mode" checked={form.pricesMode === 'from_avito'} onChange={() => save({ pricesMode: 'from_avito' })} disabled={saving} />
          С Авито (записывать цены объявлений в CRM)
        </label>
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 14 }}>Интервал, мин</label>
        <input type="number" min={5} max={1440} style={{ ...inputStyle, width: 90 }} value={form.pricesIntervalMinutes}
          onChange={e => setForm({ ...form, pricesIntervalMinutes: Number(e.target.value) })} />
        <button style={btnGhost} onClick={() => save({})} disabled={saving}>Применить</button>
      </div>

      <div style={sectionTitle}>Синхронизация остатков (только «В Авито»)</div>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
        Числовых остатков у Авито нет: объявления с нулевым складским остатком скрываются (deactivate), при появлении товара — восстанавливаются (activate).
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 14 }}>Интервал, мин</label>
        <input type="number" min={5} max={1440} style={{ ...inputStyle, width: 90 }} value={form.stocksIntervalMinutes}
          onChange={e => setForm({ ...form, stocksIntervalMinutes: Number(e.target.value) })} />
        <button style={btnGhost} onClick={() => save({})} disabled={saving}>Применить</button>
      </div>

      <div style={sectionTitle}>Автозагрузка (создание и снятие объявлений)</div>
      {data?.feedUrl ? (
        <div style={{ marginBottom: 10 }}>
          <label style={fieldLabel}>Ссылка XML-фида</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input readOnly style={{ ...inputStyle, flex: 1, minWidth: 260 }} value={data.feedUrl} onFocus={e => e.target.select()} />
            <button style={btnGhost} onClick={() => { navigator.clipboard?.writeText(data.feedUrl); setSuccess('Ссылка скопирована'); }}>Копировать</button>
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>
            Кабинет Авито → «Мои объявления» → «Работа с объявлениями» → «Автозагрузка» → «Добавить» → «По ссылке».
            Авито будет забирать фид по расписанию: создавать новые, обновлять изменённые и снимать с публикации
            объявления без остатка. Объявления создаются неактивными — проверьте параметры категории и запустите.
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10 }}>
          Ссылка появится после первого сохранения настроек (если пусто — нажмите «Сохранить» ещё раз).
        </div>
      )}

      <div style={sectionTitle}>Параметры объявлений фида</div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 260px' }}>
          <label style={fieldLabel}>Категория Авито</label>
          <input style={inputStyle} value={form.feedCategory} placeholder="Для дома и дачи"
            onChange={e => setForm({ ...form, feedCategory: e.target.value })} />
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            Обязательна для Автозагрузки. Точное название — по <a href="https://autoload.avito.ru/format/" target="_blank" rel="noreferrer">справочнику категорий</a>; можно указывать подкатегорию.
          </div>
        </div>
        <div style={{ flex: '1 1 180px' }}>
          <label style={fieldLabel}>Город (адрес)</label>
          <input style={inputStyle} value={form.feedCity} placeholder="Псков"
            onChange={e => setForm({ ...form, feedCity: e.target.value })} />
        </div>
        <div style={{ flex: '1 1 220px' }}>
          <label style={fieldLabel}>Вид товара (GoodsType)</label>
          <input style={inputStyle} value={form.feedGoodsType} placeholder="Инструменты"
            onChange={e => setForm({ ...form, feedGoodsType: e.target.value })} />
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
            Обязателен для товарных категорий. Значение — из справочника Авито для выбранной категории.
          </div>
        </div>
        <button style={btnGhost} onClick={() => save({})} disabled={saving}>Применить</button>
      </div>

      <div style={sectionTitle}>Действия</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button style={btnGhost} onClick={runImport} disabled={importing}>{importing ? 'Импорт…' : '⬇ Импорт из Авито'}</button>
        <button style={btnGhost} onClick={runExport} disabled={exporting}>{exporting ? 'Обновление…' : '⬆ Обновить фид и цены'}</button>
      </div>

      <div style={sectionTitle}>Статистика</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data?.productsFlagged ?? 0}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Товаров с отметкой «Авито»</div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 24, fontWeight: 700 }}>{data?.productsSynced ?? 0}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Выгружено в Авито (привязано объявлений)</div>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{formatLastSync(data?.lastSyncAt || null, data?.lastSyncResult)}</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Последняя синхронизация</div>
        </div>
      </div>
    </div>
  );
}
