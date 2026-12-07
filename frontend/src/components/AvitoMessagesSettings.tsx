// ===== Настройки плагина «Авито сообщения» =====
// Активность опроса переписки и исполнитель по умолчанию для задач из Авито.
import { useEffect, useState } from "react";
import { api } from "../api/client";

const fieldLabel: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4, display: 'block' };
const sectionTitle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid var(--border-color)', paddingBottom: 4, margin: '18px 0 10px' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 14, background: '#fff' };
const btnPrimary: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, border: 'none', background: 'var(--accent, #2563eb)', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' };

interface Data {
  isActive: boolean;
  defaultAssigneeId: string;
  hasUserToken: boolean;
  tasksCount: number;
}

export default function AvitoMessagesSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [assigneeId, setAssigneeId] = useState('');
  const [users, setUsers] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const d: any = await (api as any).avitoMessagesSettings.get();
        setData(d);
        setIsActive(!!d.isActive);
        setAssigneeId(d.defaultAssigneeId || '');
        try {
          const u: any = await ((api as any).users?.list ? (api as any).users.list() : Promise.resolve([]));
          setUsers(Array.isArray(u) ? u : (u?.users || []));
        } catch {
          setUsers([]);
        }
      } catch (e: any) {
        setError(e.message || 'Ошибка загрузки настроек');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await (api as any).avitoMessagesSettings.save({ isActive, defaultAssigneeId: assigneeId || null });
      setSuccess('Сохранено');
    } catch (e: any) {
      setError(e.message || 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ padding: 16 }}>Загрузка…</div>;

  return (
    <div style={{ maxWidth: 640 }}>
      <div style={{ marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Авито сообщения</h3>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Переписка с покупателями Авито: новый диалог создаёт задачу, переписка ведётся в обсуждении задачи.
          Ответ сотрудника в обсуждении отправляется покупателю в Авито.
        </div>
      </div>

      {error && <div style={{ padding: '10px 12px', borderRadius: 10, background: '#fee2e2', color: '#b91c1c', fontSize: 14, marginBottom: 12 }}>{error}</div>}
      {success && <div style={{ padding: '10px 12px', borderRadius: 10, background: '#dcfce7', color: '#166534', fontSize: 14, marginBottom: 12 }}>{success}</div>}

      {!data?.hasUserToken && (
        <div style={{ padding: '10px 12px', borderRadius: 10, background: '#fef9c3', color: '#854d0e', fontSize: 13, marginBottom: 12 }}>
          Вход в Авито не выполнен. Сначала откройте плагин «Авито» → «Подключить вход в Авито» —
          мессенджер работает только с пользовательским токеном.
        </div>
      )}

      <div style={{ marginBottom: 14 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
          <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} disabled={saving} style={{ width: 16, height: 16 }} />
          Плагин активен (опрос переписки каждые 60 секунд)
        </label>
      </div>

      <div style={{ marginBottom: 14 }}>
        <label style={fieldLabel}>Исполнитель по умолчанию</label>
        <select style={inputStyle} value={assigneeId} onChange={e => setAssigneeId(e.target.value)} disabled={saving}>
          <option value="">— не назначать —</option>
          {users.map((u: any) => (
            <option key={u.id} value={u.id}>{u.name || u.email || u.id}</option>
          ))}
        </select>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Кому создавать задачу из нового диалога Авито (плюс глобальные исполнители по умолчанию).
        </div>
      </div>

      <button style={btnPrimary} onClick={save} disabled={saving}>{saving ? 'Сохранение…' : 'Сохранить'}</button>

      <div style={sectionTitle}>Статистика</div>
      <div style={{ fontSize: 14 }}>Задач из переписки Авито: <b>{data?.tasksCount ?? 0}</b></div>
    </div>
  );
}
