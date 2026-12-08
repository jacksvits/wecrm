// Настройки плагина «Дром BAZA» (baza.drom.ru) — синхронизация прайс-листа.
// API-ключ запрашивается у менеджера Дрома; id прайс-листа — из URL кабинета
// (baza.drom.ru/good/packet/edit/<packetId>). Ключ в запрос уходит только как sha512.
import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useLang } from '../i18n';

export default function DromBazaSettings() {
  const { t } = useLang();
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
      setMsg(t('common.saved') || 'Сохранено');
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

  return (
    <div className="settings-section">
      <div className="section-header">
        <h3>Дром BAZA</h3>
        <p className="section-desc">Инкрементальная синхронизация прайс-листа с baza.drom.ru: позиция в файле — добавить/изменить, количество 0 — снять с сайта.</p>
      </div>
      <div className="field">
        <label>Id прайс-листа (packetId)</label>
        <input type="text" value={packetId} onChange={e => setPacketId(e.target.value)} placeholder="например 1234567890" />
        <small>Из URL карточки прайс-листа в кабинете BAZA: …/good/packet/edit/&lt;id&gt;</small>
      </div>
      <div className="field">
        <label>API-ключ</label>
        <input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder={apiKeyMasked ? `Сохранён: ${apiKeyMasked}` : 'Запросить у менеджера Дрома'} autoComplete="new-password" />
        <small>В запросах уходит только sha512(ключа). Оставьте пустым, чтобы не менять.</small>
      </div>
      <div className="field">
        <label>Вид цен для выгрузки</label>
        <select value={priceView} onChange={e => setPriceView(e.target.value)}>
          <option value="base">Базовый (розничный)</option>
          <option value="for_drom">Вид цен с флагом «Дром BAZA»</option>
        </select>
      </div>
      <div className="field checkbox">
        <label><input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} /> Активен</label>
      </div>
      <div className="field checkbox">
        <label><input type="checkbox" checked={autoSync} onChange={e => setAutoSync(e.target.checked)} /> Автосинхронизация при изменении товара</label>
      </div>
      {lastSyncAt && (
        <div className="field">
          <label>Последняя синхронизация</label>
          <div>{new Date(lastSyncAt).toLocaleString()} — {lastSyncResult}</div>
        </div>
      )}
      {msg && <div className="success-message">{msg}</div>}
      {err && <div className="error-message">{err}</div>}
      {syncSummary && <div className="success-message">{syncSummary}</div>}
      <div className="actions">
        <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить'}</button>
        <button className="btn-secondary" onClick={sync} disabled={syncing || !isActive}>{syncing ? 'Синхронизация…' : 'Синхронизировать сейчас'}</button>
        <button className="btn-secondary" onClick={() => api.dromBazaPlugin.price()} disabled={!isActive}>Скачать прайс (полное обновление раз в 14 дней)</button>
      </div>
      <p className="section-hint">В выгрузку попадают товары с включённым флагом «Дром BAZA» (карточка товара → синхронизация). Документация API: baza.drom.ru/help/API</p>
    </div>
  );
}
