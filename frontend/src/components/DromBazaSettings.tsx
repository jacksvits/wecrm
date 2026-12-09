// Настройки плагина «Дром BAZA» (baza.drom.ru) — синхронизация прайс-листа.
// API-ключ запрашивается у менеджера Дрома; id прайс-листа — из URL кабинета
// (baza.drom.ru/good/packet/edit/<packetId>). Ключ в запрос уходит только как sha512.
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { PasswordField } from './PasswordField';

export default function DromBazaSettings() {
  const [packetId, setPacketId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiKeyMasked, setApiKeyMasked] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [autoSync, setAutoSync] = useState(true);
  const [priceView, setPriceView] = useState('base');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastSyncResult, setLastSyncResult] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncSummary, setSyncSummary] = useState('');

  const load = async () => {
    try {
      const s = await api.dromBazaPlugin.get();
      setPacketId(s.packetId || '');
      setApiKeyMasked(s.apiKeyMasked || '');
      setIsActive(!!s.isActive);
      setAutoSync(s.autoSync !== false);
      setPriceView(s.priceView || 'base');
      setLastSyncAt(s.lastSyncAt || null);
      setLastSyncResult(s.lastSyncResult || '');
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true); setMsg(''); setErr('');
    try {
      await api.dromBazaPlugin.save({ packetId, apiKey, isActive, autoSync, priceView });
      setApiKey('');
      setMsg('Сохранено');
      setTimeout(() => setMsg(''), 3000);
      await load();
    } catch (e: any) { setErr(e.message); }
    setSaving(false);
  };

  const sync = async () => {
    setSyncing(true); setSyncSummary(''); setErr('');
    try {
      const r = await api.dromBazaPlugin.sync();
      setSyncSummary(`Отправлено: ${r.updated} позиций, снято: ${r.deleted}, пакетов: ${r.packets}` +
        (r.errors?.length ? `. Ошибки: ${r.errors.slice(0, 3).join('; ')}` : ''));
      await load();
    } catch (e: any) { setErr(e.message); }
    setSyncing(false);
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 12px',
    borderRadius: 8,
    border: '1px solid var(--border-color)',
    background: 'var(--bg-input)',
    color: 'var(--text-primary)',
    fontSize: 13,
    outline: 'none',
  };
  const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500 };

  return (
    <div style={{ maxWidth: 600 }}>
      {/* Активация */}
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, cursor: 'pointer' }}>
        <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
        <span style={{ fontSize: 14, fontWeight: 500 }}>Активировать интеграцию с Дром BAZA</span>
      </label>

      {/* Id прайс-листа */}
      <div style={{ marginBottom: 20 }}>
        <label style={labelStyle}>Id прайс-листа (packetId)</label>
        <input
          type="text"
          value={packetId}
          onChange={(e) => setPacketId(e.target.value)}
          style={inputStyle}
          placeholder="например 1234567890"
        />
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
          Из URL карточки прайс-листа в кабинете BAZA: …/good/packet/edit/&lt;id&gt;
        </div>
      </div>

      {/* API-ключ */}
      <div style={{ marginBottom: 20 }}>
        <label style={labelStyle}>API-ключ</label>
        <PasswordField
          
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          style={inputStyle}
          placeholder={apiKeyMasked ? `Сохранён: ${apiKeyMasked}` : 'Запросить у менеджера Дрома'}
          autoComplete="new-password"
        />
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
          В запросах уходит только sha512(ключа). Оставьте пустым, чтобы не менять.
        </div>
      </div>

      {/* Вид цен */}
      <div style={{ marginBottom: 20 }}>
        <label style={labelStyle}>Вид цен для выгрузки</label>
        <select value={priceView} onChange={(e) => setPriceView(e.target.value)} style={inputStyle}>
          <option value="base">Базовый (розничный)</option>
          <option value="for_drom">Вид цен с флагом «Дром BAZA»</option>
        </select>
      </div>

      {/* Автосинхронизация */}
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, cursor: 'pointer' }}>
        <input type="checkbox" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} />
        <span style={{ fontSize: 14, fontWeight: 500 }}>Автосинхронизация при изменении товара</span>
      </label>

      {/* Последняя синхронизация */}
      {lastSyncAt && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20 }}>
          Последняя синхронизация: {new Date(lastSyncAt).toLocaleString()} — {lastSyncResult}
        </div>
      )}

      {/* Кнопки */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button
          onClick={save}
          disabled={saving}
          style={{ padding: '8px 16px', borderRadius: 10, background: '#007AFF', color: '#fff', border: 'none', cursor: saving ? 'default' : 'pointer', fontSize: 14, opacity: saving ? 0.7 : 1 }}
        >
          {saving ? 'Сохранение...' : 'Сохранить'}
        </button>
        <button
          onClick={sync}
          disabled={syncing || !isActive}
          style={{ padding: '8px 16px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, cursor: syncing || !isActive ? 'default' : 'pointer', opacity: syncing || !isActive ? 0.7 : 1 }}
        >
          {syncing ? 'Синхронизация...' : 'Синхронизировать сейчас'}
        </button>
        <button
          onClick={() => api.dromBazaPlugin.price()}
          disabled={!isActive}
          style={{ padding: '8px 16px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, cursor: !isActive ? 'default' : 'pointer', opacity: !isActive ? 0.7 : 1 }}
        >
          Скачать прайс (полное обновление раз в 14 дней)
        </button>
        {msg && <span style={{ fontSize: 13, color: '#16a34a' }}>{msg}</span>}
        {err && <span style={{ fontSize: 13, color: '#dc2626' }}>{err}</span>}
      </div>
      {syncSummary && (
        <div style={{ fontSize: 13, color: '#16a34a', marginTop: 10 }}>{syncSummary}</div>
      )}

      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 16 }}>
        В выгрузку попадают товары с включённым флагом «Дром BAZA» (карточка товара → синхронизация).
        Позиция в файле — добавить/изменить, количество 0 — снять с сайта. Документация API: baza.drom.ru/help/API
      </div>
    </div>
  );
}
