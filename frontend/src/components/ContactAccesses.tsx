import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useRealtime } from '../hooks/useRealtime';
import { ContactAccess } from '../types';
import ReactQuill from './LazyQuill' ;
import { safeHtml } from '../lib/safeHtml';

const quillModules = {
  toolbar: [
    ['bold', 'italic', 'underline', 'strike'],
    [{ list: 'ordered' }, { list: 'bullet' }],
    ['link'],
    ['clean'],
  ],
};

const quillFormats = ['bold', 'italic', 'underline', 'strike', 'list', 'bullet', 'link'];

// Легаси-направления — фолбэк, если справочник в настройках пуст или недоступен
const LEGACY_DIRECTIONS: { key: string; label: string; bg: string; text: string }[] = [
  { key: 'videoregistrator', label: 'Видеорегистратор', bg: '#e3f2fd', text: '#1565c0' },
  { key: 'cloud', label: 'Облачное хранилище', bg: '#e8f5e9', text: '#2e7d32' },
  { key: 'remote', label: 'Удалённое управление', bg: '#f3e5f5', text: '#7b1fa2' },
  { key: 'site_admin', label: 'Админка сайта', bg: '#fff3e0', text: '#e65100' },
  { key: 'server', label: 'Сервер', bg: '#eceff1', text: '#455a64' },
  { key: 'account', label: 'Учётная запись', bg: '#e0f7fa', text: '#00838f' },
  { key: 'router', label: 'Роутер', bg: '#fffde7', text: '#f9a825' },
];

// Ключи, значения которых лежат в выделенных колонках contact_accesses
const LEGACY_KEYS = ['description', 'comment', 'url', 'login', 'password'];

interface DirectionInfo { key: string; label: string; color: string; textColor: string; id: string }
interface FieldDef {
  id: string;
  directionId: string;
  key: string;
  label: string;
  type: string;
  options: string[];
  required: boolean;
  placeholder: string;
  sortOrder: number;
  isActive: boolean;
}

interface Props {
  contactId: string;
  canEdit: boolean;
  canDelete?: boolean;
  // Когда задано (вкладка направления в карточке контакта) — показываем и создаём
  // записи только этого направления, без выбора направления в форме.
  directionFilter?: string;
  // Когда задано (вкладка группы в карточке контакта) — только направления и записи этой группы.
  groupFilter?: string;
}

const inputStyle: React.CSSProperties = { padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', fontSize: 14, width: '100%', boxSizing: 'border-box', background: 'var(--bg-card)', color: 'var(--text-color)' };
const labelStyle: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', marginBottom: 4, display: 'block' };

function parseExtra(raw: string | undefined): Record<string, any> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function ContactAccesses({ contactId, canEdit, canDelete, directionFilter, groupFilter }: Props) {
  const [accesses, setAccesses] = useState<ContactAccess[]>([]);
  const [directions, setDirections] = useState<DirectionInfo[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [allFields, setAllFields] = useState<FieldDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null); // null | 'new' | id
  const [direction, setDirection] = useState<string>('videoregistrator');
  const [values, setValues] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [visiblePasswords, setVisiblePasswords] = useState<Set<string>>(new Set());
  // Режим вкладки группы: только направления и записи этой группы
  const groupId = groupFilter ? (groups.find((g: any) => g.key === groupFilter)?.id ?? null) : null;
  const visibleDirections = groupFilter ? directions.filter((d: any) => (d as any).groupId === groupId) : directions;
  const effDirection = visibleDirections.some(d => d.key === direction) ? direction : (visibleDirections[0]?.key ?? direction);
  const visibleAccesses = groupFilter
    ? accesses.filter(a => visibleDirections.some(d => d.key === a.direction))
    : (directionFilter ? accesses.filter(a => a.direction === directionFilter) : accesses);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (directionFilter) setDirection(directionFilter);
  }, [directionFilter]);

  const loadDicts = () => {
    api.contactAccessDirections.list()
      .then((list: any[]) => setDirections(list.length > 0 ? list : LEGACY_DIRECTIONS.map(d => ({ id: '', key: d.key, label: d.label, color: d.bg, textColor: d.text }))))
      .catch(() => setDirections(LEGACY_DIRECTIONS.map(d => ({ id: '', key: d.key, label: d.label, color: d.bg, textColor: d.text }))));
    api.accessDirectionFields.list()
      .then(setAllFields)
      .catch(() => {});
    api.contactDataGroups.list()
      .then(setGroups)
      .catch(() => {});
  };
  useEffect(() => { loadDicts(); }, []);
  // Обновление справочников в реальном времени
  useRealtime(['dictionaries'], () => loadDicts());

  const fieldsOf = (directionKey: string): FieldDef[] => {
    const dir = directions.find(d => d.key === directionKey);
    if (!dir || !dir.id) return [];
    return allFields.filter(f => f.directionId === dir.id && f.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
  };

  const getDirection = (value: string) => {
    const d = directions.find(x => x.key === value);
    if (d) return { label: d.label, bg: d.color, text: d.textColor };
    const legacy = LEGACY_DIRECTIONS.find(x => x.key === value);
    if (legacy) return { label: legacy.label, bg: legacy.bg, text: legacy.text };
    return { label: value, bg: '#f5f5f5', text: '#999' };
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.contactAccesses.list(contactId);
      setAccesses(data);
    } catch (e: any) {
      setError(e.message || 'Не удалось загрузить доступы');
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, [contactId]);

  const resetForm = () => {
    setEditingId(null);
    setDirection(visibleDirections[0]?.key || 'videoregistrator');
    setValues({});
    setError('');
  };

  const startEdit = (access: ContactAccess) => {
    setEditingId(access.id);
    setDirection(access.direction);
    const extra = parseExtra(access.extra);
    const init: Record<string, any> = {};
    for (const f of fieldsOf(access.direction)) {
      if (LEGACY_KEYS.includes(f.key)) {
        init[f.key] = (access as any)[f.key] ?? '';
      } else {
        init[f.key] = extra[f.key] ?? (f.type === 'checkbox' ? false : f.type === 'multiselect' ? [] : '');
      }
    }
    setValues(init);
    setError('');
  };

  const openNew = () => {
    const dir = visibleDirections[0]?.key || 'videoregistrator';
    setEditingId('new');
    setDirection(dir);
    const init: Record<string, any> = {};
    for (const f of fieldsOf(dir)) {
      init[f.key] = f.type === 'checkbox' ? false : f.type === 'multiselect' ? [] : '';
    }
    setValues(init);
    setError('');
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      if (editingId === 'new') {
        await api.contactAccesses.create({ contactId, direction: effDirection, values });
      } else if (editingId) {
        await api.contactAccesses.update(editingId, { direction: effDirection, values });
      }
      resetForm();
      await load();
    } catch (e: any) {
      setError(e.message || 'Ошибка сохранения');
    }
    setSaving(false);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Удалить доступ?')) return;
    try {
      await api.contactAccesses.delete(id);
      await load();
    } catch (e: any) {
      setError(e.message || 'Ошибка удаления');
    }
  };

  const togglePassword = (id: string) => {
    setVisiblePasswords(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const copyToClipboard = (value: string, key: string) => {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(''), 1500);
    }).catch(() => {});
  };

  const setVal = (key: string, v: any) => setValues(prev => ({ ...prev, [key]: v }));

  const renderInput = (f: FieldDef) => {
    const v = values[f.key];
    switch (f.type) {
      case 'richtext':
      case 'textarea':
        if (f.type === 'textarea') {
          return <textarea value={String(v ?? '')} onChange={(e) => setVal(f.key, e.target.value)} placeholder={f.placeholder} rows={3} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />;
        }
        return <ReactQuill theme="snow" value={String(v ?? '')} onChange={(val) => setVal(f.key, val)} modules={quillModules} formats={quillFormats} style={{ background: 'var(--bg-card)' }} />;
      case 'number':
        return <input type="number" value={String(v ?? '')} onChange={(e) => setVal(f.key, e.target.value)} placeholder={f.placeholder} style={inputStyle} />;
      case 'money':
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="number" value={String(v ?? '')} onChange={(e) => setVal(f.key, e.target.value)} placeholder={f.placeholder} style={inputStyle} />
          </div>
        );
      case 'date':
        return <input type="date" value={String(v ?? '')} onChange={(e) => setVal(f.key, e.target.value)} style={inputStyle} />;
      case 'checkbox':
        return <input type="checkbox" checked={Boolean(v)} onChange={(e) => setVal(f.key, e.target.checked)} style={{ width: 18, height: 18, cursor: 'pointer' }} />;
      case 'select':
        return (
          <select value={String(v ?? '')} onChange={(e) => setVal(f.key, e.target.value)} style={{ ...inputStyle, cursor: 'pointer' }}>
            <option value="">— не выбрано —</option>
            {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        );
      case 'multiselect':
        return (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {(f.options || []).map((o) => {
              const arr = Array.isArray(v) ? v : [];
              const on = arr.includes(o);
              return (
                <label key={o} style={{ fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}>
                  <input type="checkbox" checked={on} onChange={() => setVal(f.key, on ? arr.filter((x: string) => x !== o) : [...arr, o])} />
                  {o}
                </label>
              );
            })}
          </div>
        );
      case 'password':
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type={visiblePasswords.has(`form-${f.key}`) ? 'text' : 'password'}
              value={String(v ?? '')}
              onChange={(e) => setVal(f.key, e.target.value)}
              placeholder={f.placeholder}
              style={inputStyle}
            />
            <button type="button" onClick={() => togglePassword(`form-${f.key}`)} title={visiblePasswords.has(`form-${f.key}`) ? 'Скрыть' : 'Показать'} style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>
              {visiblePasswords.has(`form-${f.key}`) ? '🙈' : '👁'}
            </button>
          </div>
        );
      case 'url':
        return <input value={String(v ?? '')} onChange={(e) => setVal(f.key, e.target.value)} placeholder={f.placeholder || 'https://'} style={inputStyle} />;
      default:
        return <input value={String(v ?? '')} onChange={(e) => setVal(f.key, e.target.value)} placeholder={f.placeholder} style={inputStyle} />;
    }
  };

  const valueOf = (access: ContactAccess, f: FieldDef): any => {
    if (LEGACY_KEYS.includes(f.key)) return (access as any)[f.key];
    return parseExtra(access.extra)[f.key];
  };

  const isEmptyVal = (v: any) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || v === false;

  const renderValue = (access: ContactAccess, f: FieldDef) => {
    const v = valueOf(access, f);
    if (isEmptyVal(v)) return null;
    const copyKey = `${f.key}-${access.id}`;
    switch (f.type) {
      case 'richtext':
        return (
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 2 }}>{f.label}</div>
            <div className="rich-text" dangerouslySetInnerHTML={{ __html: safeHtml(String(v)) }} />
          </div>
        );
      case 'url':
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>{f.label}</span>
            <a href={String(v)} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: '#1565c0', fontWeight: 500, textDecoration: 'none', wordBreak: 'break-all' }}>{String(v)}</a>
            <button onClick={() => copyToClipboard(String(v), copyKey)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 11 }}>{copied === copyKey ? '✓' : '📋'}</button>
          </div>
        );
      case 'password':
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>{f.label}</span>
            <span style={{ fontSize: 13, fontFamily: 'monospace' }}>{visiblePasswords.has(access.id) ? String(v) : '••••••••'}</span>
            <button onClick={() => togglePassword(access.id)} title={visiblePasswords.has(access.id) ? 'Скрыть' : 'Показать'} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 11 }}>{visiblePasswords.has(access.id) ? '🙈' : '👁'}</button>
            <button onClick={() => copyToClipboard(String(v), copyKey)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 11 }}>{copied === copyKey ? '✓' : '📋'}</button>
          </div>
        );
      case 'checkbox':
        return (
          <div style={{ display: 'flex', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>{f.label}</span>
            <span style={{ fontSize: 13 }}>Да</span>
          </div>
        );
      case 'multiselect':
        return (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>{f.label}</span>
            {(v as string[]).map((o) => (
              <span key={o} style={{ padding: '2px 10px', borderRadius: 8, fontSize: 12, background: 'var(--bg-body)', border: '1px solid var(--border-color)' }}>{o}</span>
            ))}
          </div>
        );
      case 'date':
        return (
          <div style={{ display: 'flex', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>{f.label}</span>
            <span style={{ fontSize: 13 }}>{String(v)}</span>
          </div>
        );
      default:
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>{f.label}</span>
            <span style={{ fontSize: 13 }}>{String(v)}</span>
          </div>
        );
    }
  };

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Загрузка...</div>;

  const activeFields = fieldsOf(effDirection);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {canEdit && editingId === null && (
        <button onClick={openNew} style={{ padding: '10px 16px', borderRadius: 12, border: '1px dashed var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 14, color: '#1565c0', alignSelf: 'flex-start' }}>+ Добавить доступ</button>
      )}

      {editingId !== null && (
        <div style={{ padding: 16, borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{editingId === 'new' ? 'Новый доступ' : 'Редактирование доступа'}</div>
          {!directionFilter && (
            <div>
              <label style={labelStyle}>Направление</label>
              <select
                value={effDirection}
                onChange={(e) => {
                  const d = e.target.value;
                  setDirection(d);
                  const init: Record<string, any> = {};
                  for (const f of fieldsOf(d)) {
                    init[f.key] = f.type === 'checkbox' ? false : f.type === 'multiselect' ? [] : '';
                  }
                  setValues(init);
                }}
                style={{ ...inputStyle, cursor: 'pointer' }}
              >
                {visibleDirections.map(d => <option key={d.key} value={d.key}>{d.label}</option>)}
              </select>
            </div>
          )}
          {activeFields.length > 0 ? (
            activeFields.map((f) => (
              <div key={f.id}>
                <label style={labelStyle}>{f.label}{f.required && <span style={{ color: '#dc2626' }}> *</span>}</label>
                {renderInput(f)}
              </div>
            ))
          ) : (
            <>
              <div>
                <label style={labelStyle}>Описание</label>
                <ReactQuill theme="snow" value={String(values.description ?? '')} onChange={(val) => setVal('description', val)} modules={quillModules} formats={quillFormats} style={{ background: 'var(--bg-card)' }} />
              </div>
              <div>
                <label style={labelStyle}>Комментарий</label>
                <ReactQuill theme="snow" value={String(values.comment ?? '')} onChange={(val) => setVal('comment', val)} modules={quillModules} formats={quillFormats} style={{ background: 'var(--bg-card)' }} />
              </div>
              <div>
                <label style={labelStyle}>Ссылка</label>
                <input value={String(values.url ?? '')} onChange={(e) => setVal('url', e.target.value)} placeholder="https://..." style={inputStyle} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={labelStyle}>Логин</label>
                  <input value={String(values.login ?? '')} onChange={(e) => setVal('login', e.target.value)} style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Пароль</label>
                  <input value={String(values.password ?? '')} onChange={(e) => setVal('password', e.target.value)} style={inputStyle} />
                </div>
              </div>
            </>
          )}
          {error && <div style={{ color: '#c62828', fontSize: 13 }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={handleSave} disabled={saving} style={{ padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1565c0', color: '#fff', cursor: 'pointer', fontSize: 14, opacity: saving ? 0.6 : 1 }}>{saving ? 'Сохранение...' : 'Сохранить'}</button>
            <button onClick={resetForm} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', fontSize: 14 }}>Отмена</button>
          </div>
        </div>
      )}

      {visibleAccesses.length > 0 ? visibleAccesses.map((access) => {
        const dir = getDirection(access.direction);
        const fields = fieldsOf(access.direction);
        return (
          <div key={access.id} style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <span style={{ padding: '3px 10px', borderRadius: 10, fontSize: 12, fontWeight: 500, background: dir.bg, color: dir.text }}>{dir.label}</span>
              {(canEdit || canDelete) && (
                <div style={{ display: 'flex', gap: 6 }}>
                  {canEdit && (
                    <button onClick={() => startEdit(access)} style={{ padding: '4px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>✏️</button>
                  )}
                  {canDelete && (
                    <button onClick={() => handleDelete(access.id)} style={{ padding: '4px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>🗑</button>
                  )}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {fields.length > 0 ? (
                fields.map((f) => {
                  const node = renderValue(access, f);
                  return node ? <div key={f.id}>{node}</div> : null;
                })
              ) : (
                <>
                  {access.description && (
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 2 }}>Описание</div>
                      <div className="rich-text" dangerouslySetInnerHTML={{ __html: safeHtml(access.description) }} />
                    </div>
                  )}
                  {access.comment && (
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 2 }}>Комментарий</div>
                      <div className="rich-text" dangerouslySetInnerHTML={{ __html: safeHtml(access.comment) }} />
                    </div>
                  )}
                  {access.url && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>Ссылка</span>
                      <a href={access.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: '#1565c0', fontWeight: 500, textDecoration: 'none', wordBreak: 'break-all' }}>{access.url}</a>
                      <button onClick={() => copyToClipboard(access.url!, `url-${access.id}`)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 11 }}>{copied === `url-${access.id}` ? '✓' : '📋'}</button>
                    </div>
                  )}
                  {access.login && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>Логин</span>
                      <span style={{ fontSize: 13, fontFamily: 'monospace' }}>{access.login}</span>
                      <button onClick={() => copyToClipboard(access.login!, `login-${access.id}`)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 11 }}>{copied === `login-${access.id}` ? '✓' : '📋'}</button>
                    </div>
                  )}
                  {access.password && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 70 }}>Пароль</span>
                      <span style={{ fontSize: 13, fontFamily: 'monospace' }}>{visiblePasswords.has(access.id) ? access.password : '••••••••'}</span>
                      <button onClick={() => togglePassword(access.id)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 11 }}>{visiblePasswords.has(access.id) ? '🙈' : '👁'}</button>
                      <button onClick={() => copyToClipboard(access.password!, `pass-${access.id}`)} style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 11 }}>{copied === `pass-${access.id}` ? '✓' : '📋'}</button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      }) : (
        editingId === null && <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Нет сохранённых доступов</div>
      )}
      {error && editingId === null && <div style={{ color: '#c62828', fontSize: 13 }}>{error}</div>}
    </div>
  );
}
