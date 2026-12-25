import { useEffect, useState, useRef } from 'react';
import { formatPhoneInput, displayPhone } from '../lib/phone';
import { stripHtml } from '../lib/stripHtml';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ReactQuill from './LazyQuill' ;
import { api } from '../api/client';
import { useRealtime } from '../hooks/useRealtime';
import { Contact, Project } from '../types';

interface ContactType {
  id: string;
  name: string;
  label: string;
  color: string;
  textColor: string;
  sortOrder: number;
  isActive: boolean;
}

const kindLabels: Record<string, string> = {
  contact: 'Контакт',
  organization: 'Организация',
};

const kindColors: Record<string, { bg: string; text: string }> = {
  contact: { bg: '#e3f2fd', text: '#1565c0' },
  organization: { bg: '#e8f5e9', text: '#2e7d32' },
};

const fmtPts = (v: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(v || 0);

// Ячейка баллов с редактированием прямо в строке без открытия карточки контакта
function PointsCell({ balance, canEdit, onSave }: { balance: number; canEdit: boolean; onSave: (nextBalance: number) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const skipBlurRef = useRef(false);

  const openEdit = () => {
    if (!canEdit || busy) return;
    skipBlurRef.current = false;
    setVal(String(balance));
    setErr('');
    setEditing(true);
  };
  const save = async () => {
    if (skipBlurRef.current || busy) return;
    const n = Number(String(val).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) { setErr('Некорректная сумма'); return; }
    if (Math.abs(n - balance) < 0.001) { setEditing(false); return; }
    setBusy(true); setErr('');
    try {
      await onSave(Math.round(n * 100) / 100);
      setEditing(false);
    } catch (e: any) {
      setErr(e?.message || 'Не удалось изменить баллы');
    } finally {
      setBusy(false);
    }
  };

  if (!editing) {
    return (
      <div onClick={openEdit} title={canEdit ? 'Нажмите, чтобы изменить баллы' : 'Баллы кошелька'} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, cursor: canEdit ? 'pointer' : 'default' }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: balance > 0 ? '#16a34a' : 'var(--text-secondary)' }}>{fmtPts(balance)}</span>
        {canEdit && (
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--text-muted)', opacity: 0.7 }}><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
        )}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <input
        type="number"
        autoFocus
        value={val}
        disabled={busy}
        onFocus={e => e.target.select()}
        onChange={e => setVal(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); void save(); }
          if (e.key === 'Escape') { e.preventDefault(); skipBlurRef.current = true; setEditing(false); }
        }}
        onBlur={() => { if (!skipBlurRef.current) void save(); }}
        style={{ width: '100%', maxWidth: 96, padding: '4px 6px', borderRadius: 8, border: '1px solid #007AFF', fontSize: 13, fontWeight: 600, textAlign: 'center', boxSizing: 'border-box', outline: 'none' }}
      />
      {err && <div style={{ fontSize: 10, color: '#dc2626', lineHeight: 1.2, maxWidth: 150 }} title={err}>{err}</div>}
      {busy && <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>…</div>}
    </div>
  );
}

export function ContactList() {
  const navigate = useNavigate();
  const location = useLocation();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [organizations, setOrganizations] = useState<Contact[]>([]);
  // Поле «Организация» — поиск с автодополнением, как поле поиска контакта в новой задаче
  const [orgText, setOrgText] = useState('');
  const [showOrgDropdown, setShowOrgDropdown] = useState(false);
  const orgDropdownRef = useRef<HTMLDivElement>(null);

  // Закрывать выпадающий список организаций при клике вне него
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (orgDropdownRef.current && !orgDropdownRef.current.contains(event.target as Node)) {
        setShowOrgDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOrganizations = organizations.filter((o) => {
    if (!orgText.trim()) return true;
    const q = orgText.toLowerCase();
    return (
      o.name.toLowerCase().includes(q) ||
      (o.inn || '').toLowerCase().includes(q) ||
      (o.phone || '').toLowerCase().includes(q) ||
      (o.phones || []).some((p: string) => p.toLowerCase().includes(q))
    );
  });
  const [projects, setProjects] = useState<Project[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState('createdAtDesc');
  const [search, setSearch] = useState('');
  // Список разделён на контакты и организации; вкладка «Скрытые» показывает
  // только скрытые типы (спам, рассылка, чёрный список)
  const [kindFilter, setKindFilter] = useState<'contact' | 'organization' | 'all'>(() => {
    const saved = localStorage.getItem('contactsKindFilter');
    return saved === 'organization' || saved === 'all' ? saved : 'contact';
  });
  const [viewMode, setViewMode] = useState<'cards' | 'list'>(() => {
    const saved = localStorage.getItem('contactsViewMode');
    if (saved === 'cards' || saved === 'list') return saved;
    return window.innerWidth <= 768 ? 'cards' : 'list';
  });

  // Колонки списка (десктоп): видимость и ширины сохраняются в localStorage
  const LIST_COLUMNS = [
    { key: 'kind', label: 'Вид', defaultVisible: true, defaultWidth: 110 },
    { key: 'type', label: 'Тип', defaultVisible: true, defaultWidth: 130 },
    { key: 'position', label: 'Должность', defaultVisible: false, defaultWidth: 170 },
    { key: 'organization', label: 'Компания', defaultVisible: false, defaultWidth: 190 },
    { key: 'phones', label: 'Телефоны', defaultVisible: true, defaultWidth: 180 },
    { key: 'emails', label: 'Email', defaultVisible: true, defaultWidth: 220 },
    { key: 'telegram', label: 'Telegram', defaultVisible: false, defaultWidth: 150 },
    { key: 'vk', label: 'ВКонтакте', defaultVisible: false, defaultWidth: 180 },
    { key: 'tags', label: 'Теги', defaultVisible: true, defaultWidth: 180 },
    { key: 'address', label: 'Адрес', defaultVisible: false, defaultWidth: 220 },
    { key: 'birthDate', label: 'Дата рождения', defaultVisible: false, defaultWidth: 140 },
    { key: 'notes', label: 'Заметки', defaultVisible: false, defaultWidth: 220 },
    { key: 'tasks', label: 'Задачи', defaultVisible: true, defaultWidth: 80 },
    { key: 'deals', label: 'Сделки', defaultVisible: true, defaultWidth: 80 },
    { key: 'points', label: 'Баллы', defaultVisible: true, defaultWidth: 115 },
    { key: 'income', label: 'Доходы', defaultVisible: true, defaultWidth: 115 },
    { key: 'maxIcon', label: 'MAX', defaultVisible: true, defaultWidth: 66 },
    { key: 'tgIcon', label: 'TG', defaultVisible: true, defaultWidth: 62 },
    { key: 'vkIcon', label: 'VK', defaultVisible: true, defaultWidth: 62 },
  ];
  const NAME_COLUMN_KEY = '__name';
  const NAME_COLUMN_WIDTH = 260;
  const [hiddenColumns, setHiddenColumns] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem('contactsHiddenColumns');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed.filter((k: string) => LIST_COLUMNS.some(c => c.key === k));
      }
    } catch { }
    return LIST_COLUMNS.filter(c => !c.defaultVisible).map(c => c.key);
  });
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => {
    try {
      const stored = localStorage.getItem('contactsColumnWidths');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch { }
    return {};
  });
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const resizeRef = useRef<{ key: string; startX: number; startWidth: number } | null>(null);
  const [columnOrder, setColumnOrder] = useState<string[]>(() => {
    const def = LIST_COLUMNS.map(c => c.key);
    try {
      const stored = JSON.parse(localStorage.getItem('contactsColumnOrder') || 'null');
      if (Array.isArray(stored)) {
        const valid = stored.filter((k: any) => def.includes(k));
        return [...valid, ...def.filter(k => !valid.includes(k))];
      }
    } catch { }
    return def;
  });
  const orderedColumns = [
    ...columnOrder.map(k => LIST_COLUMNS.find(c => c.key === k)).filter((c): c is (typeof LIST_COLUMNS)[number] => !!c),
    ...LIST_COLUMNS.filter(c => !columnOrder.includes(c.key)),
  ];
  const visibleColumns = orderedColumns.filter(c => !hiddenColumns.includes(c.key));
  const moveColumnOrder = (key: string, dir: -1 | 1) => {
    setColumnOrder(prev => {
      const next = [...prev];
      const idx = next.indexOf(key);
      const to = idx + dir;
      if (idx < 0 || to < 0 || to >= next.length) return prev;
      const tmp = next[idx]; next[idx] = next[to]; next[to] = tmp;
      return next;
    });
  };
  const dropColumnBefore = (fromKey: string, toKey: string) => {
    if (!fromKey || fromKey === toKey) return;
    setColumnOrder(prev => {
      const next = prev.filter(k => k !== fromKey);
      const to = next.indexOf(toKey);
      next.splice(to < 0 ? next.length : to, 0, fromKey);
      return next;
    });
  };
  useEffect(() => {
    try { localStorage.setItem('contactsColumnOrder', JSON.stringify(columnOrder)); } catch { }
  }, [columnOrder]);
  const resetColumnOrder = () => {
    setColumnOrder(LIST_COLUMNS.map(c => c.key));
  };
  const [dragColKey, setDragColKey] = useState<string | null>(null);
  const colWidth = (key: string, def: number) => columnWidths[key] || def;
  const nameColWidth = colWidth(NAME_COLUMN_KEY, NAME_COLUMN_WIDTH);
  const gridColsTemplate = ['40px', `${nameColWidth}px`, ...visibleColumns.map(c => `${colWidth(c.key, c.defaultWidth)}px`), '80px'].join(' ');
  const listMinWidth = 40 + nameColWidth + visibleColumns.reduce((sum, c) => sum + colWidth(c.key, c.defaultWidth), 0) + 80 + (visibleColumns.length + 2) * 12;

  const toggleColumn = (key: string) => {
    setHiddenColumns(prev => {
      const next = prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key];
      localStorage.setItem('contactsHiddenColumns', JSON.stringify(next));
      return next;
    });
  };

  const startColumnResize = (e: React.PointerEvent, key: string, defWidth: number) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { key, startX: e.clientX, startWidth: colWidth(key, defWidth) };
    const handleMove = (ev: PointerEvent) => {
      const st = resizeRef.current;
      if (!st) return;
      const w = Math.max(60, st.startWidth + ev.clientX - st.startX);
      setColumnWidths(prev => ({ ...prev, [st.key]: w }));
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      setColumnWidths(prev => {
        localStorage.setItem('contactsColumnWidths', JSON.stringify(prev));
        return prev;
      });
      resizeRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const ResizeHandle = ({ colKey, defWidth }: { colKey: string; defWidth: number }) => (
    <span
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => startColumnResize(e, colKey, defWidth)}
      style={{ position: 'absolute', top: 0, right: -6, width: 10, height: '100%', cursor: 'col-resize', zIndex: 2 }}
    />
  );

  const [typeSavingId, setTypeSavingId] = useState<string | null>(null);
  const [typeError, setTypeError] = useState('');
  const changeContactType = async (contact: Contact, nextType: string) => {
    if (!nextType || nextType === contact.type) return;
    const prevType = contact.type;
    setTypeSavingId(contact.id);
    setTypeError('');
    // Оптимистично обновляем строку
    setContacts(prev => prev.map(c => (c.id === contact.id ? { ...c, type: nextType } : c)));
    try {
      await api.contacts.update(contact.id, {
        type: nextType,
        // Важно: PATCH без organizationId отвязывает контакт от организации — передаём текущую
        organizationId: (contact as any).organizationId || contact.organization?.id || '',
      } as any);
    } catch (e: any) {
      setContacts(prev => prev.map(c => (c.id === contact.id ? { ...c, type: prevType } : c)));
      setTypeError(e?.message || 'Не удалось изменить тип контакта');
      setTimeout(() => setTypeError(''), 4000);
    } finally {
      setTypeSavingId(null);
    }
  };

  // Сортировка кликом по заголовку колонки
  const [colSort, setColSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(() => {
    try {
      const s = JSON.parse(localStorage.getItem('contactsColSort') || 'null');
      if (s && typeof s.key === 'string' && (s.dir === 'asc' || s.dir === 'desc')) return s;
    } catch { }
    return null;
  });
  useEffect(() => {
    try {
      if (colSort) localStorage.setItem('contactsColSort', JSON.stringify(colSort));
      else localStorage.removeItem('contactsColSort');
    } catch { }
  }, [colSort]);

  const numericSortKeys = ['tasks', 'deals', 'points', 'income', 'maxIcon', 'tgIcon', 'vkIcon', 'birthDate'];
  const toggleHeaderSort = (key: string) => {
    setColSort(prev => {
      if (prev && prev.key === key) return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
      return { key, dir: numericSortKeys.includes(key) ? 'desc' : 'asc' };
    });
  };
  const getSortValue = (contact: Contact, key: string): string | number => {
    switch (key) {
      case NAME_COLUMN_KEY:
      case 'name': return contact.name || '';
      case 'kind': return kindLabels[contact.kind] || contact.kind || '';
      case 'type': return getTypeLabel(contact.type);
      case 'position': return contact.position || '';
      case 'organization': return contact.organization?.name || '';
      case 'phones': return (contact.phones || []).filter(Boolean)[0] || contact.phone || '';
      case 'emails': return (contact.emails || [])[0] || contact.email || '';
      case 'telegram': return contact.telegramUsername || '';
      case 'vk': return contact.vkProfileUrl || (contact.vkUserId ? String(contact.vkUserId) : '');
      case 'tags': return (contact.tags || []).join(', ');
      case 'address': return contact.address || '';
      case 'birthDate': return contact.birthDate ? new Date(contact.birthDate).getTime() : 0;
      case 'notes': return contact.notes ? stripHtml(contact.notes) : '';
      case 'tasks': return Number(contact._count?.tasks || 0);
      case 'deals': return Number(contact._count?.deals || 0);
      case 'points': return Number(pointsMap[contact.id] ?? 0);
      case 'income': return incomeMap[contact.id] == null ? -1 : Number(incomeMap[contact.id]);
      case 'maxIcon': return contact.maxUserId || contact.maxChatId ? 1 : 0;
      case 'tgIcon': {
        const u = contact.telegramUsername ? String(contact.telegramUsername).replace(/^@/, '') : '';
        return u || (contact.telegramUserId || contact.telegramChatId ? String(contact.telegramUserId || contact.telegramChatId) : '');
      }
      case 'vkIcon': return contact.vkProfileUrl || (contact.vkUserId ? String(contact.vkUserId) : '');
      default: return '';
    }
  };

  const renderListColumn = (contact: Contact, key: string) => {
    const tc = getTypeColor(contact.type);
    const ellipsis: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
    switch (key) {
      case 'kind': {
        const kc = kindColors[contact.kind] || { bg: '#f5f5f5', text: '#999' };
        return <span style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 500, background: kc.bg, color: kc.text, justifySelf: 'start' }}>{kindLabels[contact.kind] || contact.kind}</span>;
      }
      case 'type': {
        if (!canEdit) return <span style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 500, background: tc.bg, color: tc.text, justifySelf: 'start' }}>{getTypeLabel(contact.type)}</span>;
        const busy = typeSavingId === contact.id;
        const opts = contactTypes.filter(t => t.isActive || t.name === contact.type).sort((a, b) => a.sortOrder - b.sortOrder);
        return (
          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', maxWidth: '100%' }} onClick={e => e.stopPropagation()}>
            <select
              value={contact.type}
              disabled={busy}
              title="Нажмите, чтобы быстро изменить тип контакта"
              aria-label={`Тип контакта ${contact.name}`}
              onChange={e => changeContactType(contact, e.target.value)}
              style={{
                appearance: 'none', WebkitAppearance: 'none', MozAppearance: 'none',
                padding: '4px 24px 4px 10px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                background: tc.bg, color: tc.text, border: '1px solid rgba(0,0,0,0.06)',
                cursor: busy ? 'wait' : 'pointer', outline: 'none', maxWidth: '100%',
                opacity: busy ? 0.6 : 1, boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
              }}
            >
              {!opts.some(t => t.name === contact.type) && <option value={contact.type}>{getTypeLabel(contact.type)}</option>}
              {opts.map(t => <option key={t.name} value={t.name}>{t.label}</option>)}
            </select>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={tc.text} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'absolute', right: 7, pointerEvents: 'none', opacity: 0.8 }}><path d="m6 9 6 6 6-6"/></svg>
          </div>
        );
      }
      case 'position':
        return <span style={{ fontSize: 13, color: 'var(--text-secondary)', ...ellipsis }}>{contact.position || '—'}</span>;
      case 'organization':
        return <span style={{ fontSize: 13, color: 'var(--text-secondary)', ...ellipsis }}>{contact.organization?.name || '—'}</span>;
      case 'phones':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {(contact.phones || []).filter(Boolean).slice(0, 2).map((p, i) => <span key={i} style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{displayPhone(p)}</span>)}
            {!(contact.phones || []).filter(Boolean).length && contact.phone && <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{displayPhone(contact.phone)}</span>}
            {(contact.phones || []).filter(Boolean).length > 2 && <span style={{ fontSize: 11, color: '#bbb' }}>+{(contact.phones || []).filter(Boolean).length - 2}</span>}
          </div>
        );
      case 'emails':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {(contact.emails || []).slice(0, 2).map((em, i) => <span key={i} style={{ fontSize: 13, color: 'var(--text-secondary)', ...ellipsis }}>{em}</span>)}
            {!contact.emails?.length && contact.email && <span style={{ fontSize: 13, color: 'var(--text-secondary)', ...ellipsis }}>{contact.email}</span>}
            {(contact.emails || []).length > 2 && <span style={{ fontSize: 11, color: '#bbb' }}>+{contact.emails.length - 2}</span>}
          </div>
        );
      case 'telegram':
        return contact.telegramUsername
          ? <a href={`https://t.me/${contact.telegramUsername}`} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#1565c0', textDecoration: 'none', ...ellipsis, display: 'block' }}>@{contact.telegramUsername}</a>
          : <span style={{ fontSize: 13, color: '#bbb' }}>—</span>;
      case 'vk': {
        const vkUrl = contact.vkProfileUrl;
        const vkLabel = vkUrl ? vkUrl.replace(/^https?:\/\/(www\.)?vk\.com\//, '') : '';
        return vkUrl
          ? <a href={vkUrl} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#1565c0', textDecoration: 'none', ...ellipsis, display: 'block' }}>{vkLabel || vkUrl}</a>
          : <span style={{ fontSize: 13, color: '#bbb' }}>—</span>;
      }
      case 'tags':
        return (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {(contact.tags || []).slice(0, 2).map(tag => (
              <span key={tag} style={{ padding: '2px 8px', borderRadius: 10, fontSize: 11, background: '#f0f0f0', color: 'var(--text-secondary)' }}>{tag}</span>
            ))}
            {(contact.tags || []).length > 2 && <span style={{ fontSize: 11, color: '#bbb' }}>+{contact.tags.length - 2}</span>}
          </div>
        );
      case 'address':
        return <span style={{ fontSize: 13, color: 'var(--text-secondary)', ...ellipsis }}>{contact.address || '—'}</span>;
      case 'birthDate':
        return <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{contact.birthDate ? new Date(contact.birthDate).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</span>;
      case 'notes':
        return <span style={{ fontSize: 13, color: 'var(--text-secondary)', ...ellipsis }} title={contact.notes ? stripHtml(contact.notes) : ''}>{contact.notes ? stripHtml(contact.notes).slice(0, 80) : '—'}</span>;
      case 'tasks':
        return <span onClick={() => navigate(`/tasks?contactId=${contact.id}`)} style={{ textAlign: 'center', fontSize: 13, fontWeight: 500, color: '#1565c0', cursor: 'pointer' }}>{contact._count?.tasks || 0}</span>;
      case 'deals':
        return <span onClick={() => navigate(`/deals?contactId=${contact.id}`)} style={{ textAlign: 'center', fontSize: 13, fontWeight: 500, color: '#2e7d32', cursor: 'pointer' }}>{contact._count?.deals || 0}</span>;
      case 'points':
        return <PointsCell balance={pointsMap[contact.id] ?? 0} canEdit={canEditPoints} onSave={v => savePoints(contact.id, v)} />;
      case 'income': {
        const inc = incomeMap[contact.id];
        return inc === null || inc === undefined
          ? <div style={{ textAlign: 'center', fontSize: 13, color: '#bbb' }}>—</div>
          : <div style={{ textAlign: 'center', fontSize: 13, fontWeight: 600, color: '#10b981', whiteSpace: 'nowrap' }} title="Сумма доходов по транзакциям задач контакта">{fmtPts(inc)} ₽</div>;
      }
      case 'maxIcon': {
        const hasMax = !!(contact.maxUserId || contact.maxChatId);
        return hasMax ? (
          <div style={{ display: 'flex', justifyContent: 'center' }} title={`MAX${contact.maxUserId ? ' · id ' + contact.maxUserId : ''}`}>
            <img src="/icons/max.png" alt="MAX" style={{ width: 26, height: 26, borderRadius: 7, display: 'block' }} />
          </div>
        ) : <div style={{ textAlign: 'center', fontSize: 13, color: '#d1d5db' }}>—</div>;
      }
      case 'tgIcon': {
        const uname = contact.telegramUsername ? String(contact.telegramUsername).replace(/^@/, '') : '';
        const hasTg = !!(uname || contact.telegramUserId || contact.telegramChatId);
        if (!hasTg) return <div style={{ textAlign: 'center', fontSize: 13, color: '#d1d5db' }}>—</div>;
        const icon = <img src="/icons/tg.png" alt="Telegram" style={{ width: 26, height: 26, borderRadius: '50%', display: 'block' }} />;
        return (
          <div style={{ display: 'flex', justifyContent: 'center' }} title={uname ? `Telegram @${uname}` : 'Telegram'}>
            {uname
              ? <a href={`https://t.me/${uname}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>{icon}</a>
              : icon}
          </div>
        );
      }
      case 'vkIcon': {
        const hasVk = !!(contact.vkUserId || contact.vkProfileUrl);
        if (!hasVk) return <div style={{ textAlign: 'center', fontSize: 13, color: '#d1d5db' }}>—</div>;
        const icon = <img src="/icons/vk.png" alt="ВКонтакте" style={{ width: 26, height: 26, borderRadius: '50%', display: 'block' }} />;
        return (
          <div style={{ display: 'flex', justifyContent: 'center' }} title={contact.vkProfileUrl || 'ВКонтакте'}>
            {contact.vkProfileUrl
              ? <a href={contact.vkProfileUrl} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>{icon}</a>
              : icon}
          </div>
        );
      }
      default:
        return null;
    }
  };

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const PAGE_SIZE = 50;
  // Сентинел для автоподгрузки: когда он попадает в зону видимости,
  // подгружается следующая порция контактов (бесконечная прокрутка)
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [showKindModal, setShowKindModal] = useState(false);
  const [bulkKind, setBulkKind] = useState<'contact' | 'organization'>('contact');
  const [changingKind, setChangingKind] = useState(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [duplicateContacts, setDuplicateContacts] = useState<any[]>([]);
  const [duplicateTargetId, setDuplicateTargetId] = useState<string>('');
  const [pendingCreateData, setPendingCreateData] = useState<any>(null);
  const [duplicateSaving, setDuplicateSaving] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFormat, setImportFormat] = useState<'vcf' | 'csv' | 'xlsx'>('vcf');
  const [importData, setImportData] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string>('');
  const { user } = useAuth();
  // Гостевой доступ: создание контактов недоступно
  const isGuest = (user as any)?.isGuest === true;
  const isAdmin = user?.role === 'admin';
  const isManager = user?.role === 'manager';
  const canEdit = isAdmin || isManager;
  const canDelete = isAdmin;
  const canImport = isAdmin;

  const [isMobile, setIsMobile] = useState(false);
  const [contactTypes, setContactTypes] = useState<ContactType[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [taskFilter, setTaskFilter] = useState<'all' | 'with' | 'without'>(() => {
    const sv = localStorage.getItem('contactsTaskFilter');
    return sv === 'with' || sv === 'without' ? sv : 'all';
  });
  const selectTaskFilter = (v: 'with' | 'without') => {
    const next = taskFilter === v ? 'all' : v;
    setTaskFilter(next);
    localStorage.setItem('contactsTaskFilter', next);
  };
  const [pointsMap, setPointsMap] = useState<Record<string, number>>({});
  const [incomeMap, setIncomeMap] = useState<Record<string, number | null>>({});
  const statsLoadedRef = useRef<Set<string>>(new Set());
  const canEditPoints = isAdmin || isManager || !!(user as any)?.stockAccess;
  useEffect(() => {
    const missing = contacts.map(c => c.id).filter(id => !statsLoadedRef.current.has(id));
    if (!missing.length) return;
    missing.forEach(id => statsLoadedRef.current.add(id));
    void (async () => {
      try {
        for (let i = 0; i < missing.length; i += 500) {
          const res = await api.contacts.statsBatch(missing.slice(i, i + 500));
          setPointsMap(prev => { const n = { ...prev }; for (const k of Object.keys(res)) n[k] = res[k].points; return n; });
          setIncomeMap(prev => { const n = { ...prev }; for (const k of Object.keys(res)) n[k] = res[k].income; return n; });
        }
      } catch { /* показатели опциональны — список продолжает работать */ }
    })();
  }, [contacts]);

  const savePoints = async (contactId: string, nextBalance: number) => {
    const cur = pointsMap[contactId] ?? 0;
    const delta = Math.round((nextBalance - cur) * 100) / 100;
    if (delta === 0) return;
    const res = await api.wallet.adjust(contactId, { amount: delta, comment: 'Изменение из списка контактов' });
    setPointsMap(prev => ({ ...prev, [contactId]: res.balance }));
  };

  useEffect(() => {
    loadContactTypes();
    loadAllTags();
  }, []);

  const loadAllTags = async () => {
    try {
      const data = await api.contacts.list('limit=9999');
      const contactsArray = Array.isArray(data) ? data : ((data as any).contacts || []);
      const tags = new Set<string>();
      contactsArray.forEach((c: Contact) => c.tags?.forEach((t: string) => tags.add(t)));
      setAllTags(Array.from(tags).sort());
    } catch (err) {
      console.error('Failed to load tags:', err);
    }
  };

  const loadContactTypes = async () => {
    try {
      const data = await api.contactTypes.list();
      setContactTypes(data);
    } catch (err) {
      console.error('Failed to load contact types:', err);
    }
  };

  const getTypeLabel = (name: string) => contactTypes.find(t => t.name === name)?.label || name;
  const getTypeColor = (name: string) => {
    const t = contactTypes.find(t => t.name === name);
    return t ? { bg: t.color, text: t.textColor } : { bg: '#f5f5f5', text: '#999' };
  };

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const [lookupBusy, setLookupBusy] = useState<'inn' | 'bik' | null>(null);

  const [form, setForm] = useState({
    name: '',
    emails: [''],
    phones: [''],
    type: 'client' as const,
    kind: 'contact' as 'contact' | 'organization',
    tags: '',
    notes: '',
    inn: '',
    kpp: '',
    ogrn: '',
    legalAddress: '',
    account: '',
    bik: '',
    corrAccount: '',
    bankName: '',
    position: '',
    birthDate: '',
    address: '',
    telegramUsername: '',
    organizationId: '',
    projectIds: [] as string[],
  });

  useEffect(() => {
    loadContacts(true);
    loadOrganizations();
    api.projects.list('flat=true').then(setProjects);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadContacts(true);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const loadContacts = async (reset = false) => {
    const params = new URLSearchParams();
    if (kindFilter === 'all') {
      // Вкладка «Скрытые»: только скрытые типы (спам, рассылка, чёрный список)
      params.set('onlyHidden', '1');
    } else {
      params.set('kind', kindFilter);
    }
    if (selectedTag) params.set('tag', selectedTag);
    if (taskFilter !== 'all') params.set('taskFilter', taskFilter);
    const searching = search.trim().length > 0;
    if (searching) {
      // При поиске загружаем все совпадения целиком (клиентский фильтр ищет по тегам, сервер — нет)
      params.set('search', search.trim());
      setLoading(true);
      try {
        const data: any = await api.contacts.list(params.toString());
        setContacts(Array.isArray(data) ? data : data.contacts);
        setTotalCount(0);
        setPage(1);
        setHasMore(false);
      } finally {
        setLoading(false);
      }
      return;
    }
    const nextPage = reset ? 1 : page + 1;
    params.set('page', String(nextPage));
    params.set('limit', String(PAGE_SIZE));
    setLoading(true);
    try {
      const data: any = await api.contacts.list(params.toString());
      const list: Contact[] = Array.isArray(data) ? data : data.contacts;
      const total: number = Array.isArray(data) ? list.length : data.totalCount;
      setContacts(prev => reset ? list : [...prev, ...list.filter(c => !prev.some(p => p.id === c.id))]);
      setTotalCount(total);
      setPage(nextPage);
      setHasMore(nextPage * PAGE_SIZE < total);
    } finally {
      setLoading(false);
    }
  };

  const loadOrganizations = () => {
    api.contacts.list('kind=organization').then(setOrganizations);
  };

  // Автоподгрузка следующей порции при прокрутке списка к концу.
  // Не срабатывает во время загрузки и при активном поиске (при поиске
  // все совпадения загружаются одним запросом без пагинации).
  // rootMargin подгружает порцию чуть раньше, чем пользователь долистает до конца.
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasMore || loading || search.trim()) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) {
        loadContacts(false);
      }
    }, { rootMargin: '400px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, search, contacts.length, kindFilter, selectedTag]);

  useEffect(() => {
    loadContacts(true);
  }, [kindFilter, selectedTag, taskFilter]);

  useEffect(() => {
    const editingId = location.state?.editingId;
    if (!editingId) return;
    const contact = contacts.find(c => c.id === editingId);
    if (contact) {
      openEdit(contact);
    } else {
      // контакт может быть не загружен (пагинация/фильтры) — подгружаем напрямую
      api.contacts.get(editingId).then(openEdit).catch(() => {});
    }
    navigate(location.pathname, { replace: true });
  }, [contacts, location.state]);

  useRealtime(["contacts"], (data) => {
    if (data.entity === "contact") {
      loadContacts(true);
      loadOrganizations();
    }
  });

  const openCreate = () => {
    setEditingId(null);
    setForm({
      name: '', emails: [''], phones: [''], type: 'client', kind: kindFilter === 'organization' ? 'organization' : 'contact',
      tags: '', notes: '', inn: '', kpp: '', ogrn: '', legalAddress: '', account: '', bik: '', corrAccount: '', bankName: '', position: '', birthDate: '', address: '', telegramUsername: '', organizationId: '',
      projectIds: [],
    });
    setOrgText('');
    setShowModal(true);
  };

  const openEdit = (contact: Contact) => {
    setEditingId(contact.id);
    setForm({
      name: contact.name,
      emails: contact.emails?.length ? contact.emails : contact.email ? [contact.email] : [''],
      phones: contact.phones?.length ? contact.phones : contact.phone ? [contact.phone] : [''],
      type: contact.type as any,
      kind: contact.kind as 'contact' | 'organization',
      tags: contact.tags.join(', '),
      notes: contact.notes || '',
      inn: contact.inn || '',
      kpp: contact.kpp || '',
      ogrn: contact.ogrn || '',
      legalAddress: contact.legalAddress || '',
      account: contact.account || '',
      bik: contact.bik || '',
      corrAccount: contact.corrAccount || '',
      bankName: contact.bankName || '',
      position: contact.position || '',
      birthDate: contact.birthDate ? contact.birthDate.slice(0, 10) : '',
      address: contact.address || '',
      telegramUsername: contact.telegramUsername || '',
      organizationId: contact.organizationId || '',
      projectIds: contact.projects?.map(p => p.project.id) || [],
    });
    setOrgText(organizations.find(o => o.id === contact.organizationId)?.name || contact.organization?.name || '');
    setShowModal(true);
  };

  const fillByInn = async () => {
    const inn = form.inn.replace(/\D/g, '');
    if (inn.length !== 10 && inn.length !== 12) {
      alert('Введите ИНН (10 цифр для организации, 12 для ИП)');
      return;
    }
    setLookupBusy('inn');
    try {
      const r = await api.requisites.innLookup(inn);
      setForm((d) => ({
        ...d,
        name: r.fullName || d.name,
        inn: r.inn || d.inn,
        kpp: r.kpp || d.kpp,
        ogrn: r.ogrn || d.ogrn,
        legalAddress: r.legalAddress || d.legalAddress,
      }));
      alert('Данные из ФНС получены. Проверьте их и нажмите «Сохранить»');
    } catch (e: any) {
      alert('Ошибка: ' + (e.message || 'Не удалось получить данные из ФНС'));
    } finally {
      setLookupBusy(null);
    }
  };

  const fillByBik = async () => {
    const bik = form.bik.replace(/\D/g, '');
    if (bik.length !== 9) {
      alert('Введите БИК (9 цифр)');
      return;
    }
    setLookupBusy('bik');
    try {
      const r = await api.requisites.bikLookup(bik);
      setForm((d) => ({ ...d, bik, bankName: r.bankName || d.bankName }));
    } catch (e: any) {
      alert('Ошибка: ' + (e.message || 'Не удалось получить данные из справочника ЦБ'));
    } finally {
      setLookupBusy(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const data: any = {
      ...form,
      emails: form.emails.filter(Boolean),
      phones: form.phones.filter(Boolean),
      tags: form.tags.split(',').map(t => t.trim()).filter(Boolean),
      projectIds: form.projectIds,
    };
    if (form.kind === 'organization') {
      data.position = null;
      data.birthDate = null;
      data.address = null;
      data.telegramUsername = null;
      data.organizationId = null;
    } else {
      data.inn = null;
      data.kpp = null;
      data.ogrn = null;
      data.legalAddress = null;
      data.account = null;
      data.bik = null;
      data.corrAccount = null;
      data.bankName = null;
      data.birthDate = form.birthDate || null;
      data.address = form.address || null;
      data.telegramUsername = form.telegramUsername || null;
    }
    if (editingId) {
      await api.contacts.update(editingId, data);
    } else {
      const check = await api.contacts.checkDuplicates(data);
      if (check.duplicates?.length) {
        setPendingCreateData(data);
        setDuplicateContacts(check.duplicates);
        setDuplicateTargetId(check.duplicates[0].id);
        setShowDuplicateModal(true);
        return;
      }
      await api.contacts.create(data);
    }
    setShowModal(false);
    loadContacts(true);
  };

  const confirmMergeDuplicate = async () => {
    if (!pendingCreateData || !duplicateTargetId) return;
    setDuplicateSaving(true);
    try {
      await api.contacts.mergeNew(duplicateTargetId, pendingCreateData);
      setShowDuplicateModal(false);
      setShowModal(false);
      setPendingCreateData(null);
      loadContacts(true);
    } catch (err: any) {
      alert('Ошибка: ' + (err.message || 'Не удалось объединить контакты'));
    } finally {
      setDuplicateSaving(false);
    }
  };

  const createDespiteDuplicates = async () => {
    if (!pendingCreateData) return;
    setDuplicateSaving(true);
    try {
      await api.contacts.create(pendingCreateData);
      setShowDuplicateModal(false);
      setShowModal(false);
      setPendingCreateData(null);
      loadContacts(true);
    } catch (err: any) {
      alert('Ошибка: ' + (err.message || 'Не удалось создать контакт'));
    } finally {
      setDuplicateSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Удалить контакт?')) return;
    await api.contacts.delete(id);
    loadContacts(true);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    if (selectedIds.size === sortedContacts.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(sortedContacts.map(c => c.id)));
    }
  };

  const handleMerge = async () => {
    if (selectedIds.size < 2) {
      alert('Выберите минимум 2 контакта для объединения');
      return;
    }
    const ids = Array.from(selectedIds);
    setMergeTargetId(ids[0]);
    setShowMergeModal(true);
  };

  // Массовая смена типа выбранных карточек: контакт <-> организация
  const handleBulkChangeKind = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setChangingKind(true);
    try {
      const res = await api.contacts.changeKind(ids, bulkKind);
      alert(`Тип изменён для ${res.updated} карточек`);
      setShowKindModal(false);
      setSelectedIds(new Set());
      loadContacts(true);
    } catch (err: any) {
      alert('Ошибка: ' + err.message);
    } finally {
      setChangingKind(false);
    }
  };

  const handleImport = async () => {
    if (!importData.trim()) {
      alert('Вставьте данные для импорта');
      return;
    }
    setImporting(true);
    setImportResult('');
    try {
      const res = await api.contacts.import(importFormat, importData);
      setImportResult(`Импортировано: ${res.imported} контактов`);
      setImportData('');
      loadContacts(true);
      setTimeout(() => { setShowImportModal(false); setImportResult(''); }, 2000);
    } catch (err: any) {
      setImportResult('Ошибка: ' + (err.message || 'Неизвестная ошибка'));
    } finally {
      setImporting(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    const format = ext === 'csv' ? 'csv' : ext === 'xlsx' ? 'xlsx' : 'vcf';
    setImportFormat(format);
    if (format === 'xlsx') {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = (reader.result as string).split(',')[1];
        setImportData(base64);
      };
      reader.readAsDataURL(file);
    } else {
      const text = await file.text();
      setImportData(text);
    }
  };

  const confirmMerge = async () => {
    const sourceIds = Array.from(selectedIds).filter(id => id !== mergeTargetId);
    if (sourceIds.length === 0) {
      alert('Выберите контакты для объединения (кроме целевого)');
      return;
    }
    try {
      await api.contacts.merge(mergeTargetId, sourceIds);
      alert('Контакты объединены');
      setShowMergeModal(false);
      setSelectedIds(new Set());
      loadContacts(true);
    } catch (err: any) {
      alert('Ошибка: ' + err.message);
    }
  };

  const sortedContacts = [...contacts]
    .sort((a, b) => {
      if (colSort) {
        const va = getSortValue(a, colSort.key);
        const vb = getSortValue(b, colSort.key);
        const mul = colSort.dir === 'asc' ? 1 : -1;
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mul;
        return String(va).localeCompare(String(vb), 'ru', { numeric: true, sensitivity: 'base' }) * mul;
      }
      switch (sortBy) {
        case 'nameAsc': return a.name.localeCompare(b.name);
        case 'nameDesc': return b.name.localeCompare(a.name);
        case 'createdAtAsc': return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case 'createdAtDesc': return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case 'type': return a.type.localeCompare(b.type);
        default: return 0;
      }
    })
    .filter(c =>
      !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.email || '').toLowerCase().includes(search.toLowerCase()) ||
      (c.phone || '').toLowerCase().includes(search.toLowerCase()) ||
      (c.inn || '').toLowerCase().includes(search.toLowerCase()) ||
      c.emails.some(e => e.toLowerCase().includes(search.toLowerCase())) ||
      c.phones.some(p => p.toLowerCase().includes(search.toLowerCase())) ||
      c.tags.some(t => t.toLowerCase().includes(search.toLowerCase()))
    );

  const addEmail = () => setForm(prev => ({ ...prev, emails: [...prev.emails, ''] }));
  const removeEmail = (idx: number) => setForm(prev => ({ ...prev, emails: prev.emails.filter((_, i) => i !== idx) }));
  const updateEmail = (idx: number, val: string) => setForm(prev => ({ ...prev, emails: prev.emails.map((e, i) => i === idx ? val : e) }));

  const addPhone = () => setForm(prev => ({ ...prev, phones: [...prev.phones, ''] }));
  const removePhone = (idx: number) => setForm(prev => ({ ...prev, phones: prev.phones.filter((_, i) => i !== idx) }));
  const updatePhone = (idx: number, val: string) => setForm(prev => ({ ...prev, phones: prev.phones.map((p, i) => i === idx ? val : p) }));

  const TaskFilterToggle = () => {
    const btnStyle = (active: boolean) => ({
      padding: '6px 10px',
      borderRadius: 8,
      border: 'none',
      background: active ? '#fff' : 'transparent',
      color: active ? '#1a1a1a' : '#999',
      fontSize: 13,
      cursor: 'pointer',
      fontWeight: 500,
      boxShadow: active ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
    });
    return (
      <div style={{ display: 'flex', gap: 2, padding: 2, borderRadius: 10, background: 'var(--bg-body)', border: '1px solid var(--border-color)' }}>
        <button type="button" onClick={() => selectTaskFilter('with')} style={btnStyle(taskFilter === 'with')} title="Контакты, у которых есть задачи (повторный клик — сброс)">С задачами</button>
        <button type="button" onClick={() => selectTaskFilter('without')} style={btnStyle(taskFilter === 'without')} title="Контакты без задач (повторный клик — сброс)">Без задач</button>
      </div>
    );
  };

  // Переключатель «Контакты / Организации» в стиле переключателя вида (карточки/список)
  const KindToggle = () => {
    const btnStyle = (active: boolean) => ({
      padding: '6px 10px',
      borderRadius: 8,
      border: 'none',
      background: active ? '#fff' : 'transparent',
      color: active ? '#1a1a1a' : '#999',
      fontSize: 13,
      cursor: 'pointer',
      fontWeight: 500,
      boxShadow: active ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
    });
    const select = (kind: 'contact' | 'organization' | 'all') => {
      setKindFilter(kind);
      localStorage.setItem('contactsKindFilter', kind);
    };
    return (
      <div style={{ display: 'flex', gap: 2, padding: 2, borderRadius: 10, background: 'var(--bg-body)', border: '1px solid var(--border-color)' }}>
        <button onClick={() => select('contact')} style={btnStyle(kindFilter === 'contact')}>👤 Контакты</button>
        <button onClick={() => select('organization')} style={btnStyle(kindFilter === 'organization')}>🏢 Организации</button>
        <button onClick={() => select('all')} style={btnStyle(kindFilter === 'all')}>🙈 Скрытые</button>
      </div>
    );
  };

  const ViewToggle = () => (
    <div style={{ display: 'flex', gap: 2, padding: 2, borderRadius: 10, background: 'var(--bg-body)', border: '1px solid var(--border-color)' }}>
      <button onClick={() => { setViewMode('cards'); localStorage.setItem('contactsViewMode', 'cards'); }} style={{ padding: '6px 10px', borderRadius: 8, border: 'none', background: viewMode === 'cards' ? '#fff' : 'transparent', color: viewMode === 'cards' ? '#1a1a1a' : '#999', fontSize: 13, cursor: 'pointer', fontWeight: 500, boxShadow: viewMode === 'cards' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>⊞ Карточки</button>
      <button onClick={() => { setViewMode('list'); localStorage.setItem('contactsViewMode', 'list'); }} style={{ padding: '6px 10px', borderRadius: 8, border: 'none', background: viewMode === 'list' ? '#fff' : 'transparent', color: viewMode === 'list' ? '#1a1a1a' : '#999', fontSize: 13, cursor: 'pointer', fontWeight: 500, boxShadow: viewMode === 'list' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>☰ Список</button>
    </div>
  );

  // Подзаголовок карточки: привязанная организация (или текстовое поле «Компания») + должность
  const contactSubtitle = (contact: Contact) => {
    const parts = [contact.organization?.name || '', contact.position || ''].filter(Boolean);
    return parts.join(' · ') || '—';
  };

  const CardView = () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
      {sortedContacts.map(contact => {
        const tc = getTypeColor(contact.type);
        const kc = kindColors[contact.kind] || { bg: '#f5f5f5', text: '#999' };
        const isSelected = selectedIds.has(contact.id);
        return (
          <div key={contact.id} style={{
            padding: 16,
            borderRadius: 16,
            border: isSelected ? '2px solid #007AFF' : '1px solid #e5e5e5',
            background: 'var(--bg-card)',
            boxShadow: 'var(--shadow)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            transition: 'all 0.15s',
            cursor: 'pointer',
          }}
            onClick={() => toggleSelect(contact.id)}
            onMouseEnter={e => { if (!isSelected) (e.currentTarget as HTMLElement).style.borderColor = '#ccc'; }}
            onMouseLeave={e => { if (!isSelected) (e.currentTarget as HTMLElement).style.borderColor = '#e5e5e5'; }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => {}}
                onClick={e => { e.stopPropagation(); toggleSelect(contact.id); }}
                style={{ width: 18, height: 18, cursor: 'pointer' }}
              />
              <div style={{
                width: 44, height: 44, borderRadius: '50%', background: tc.bg,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 16, fontWeight: 600, color: tc.text, flexShrink: 0,
                overflow: 'hidden',
              }}>
                {contact.avatarUrl ? (
                  <img src={contact.avatarUrl} alt={contact.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                ) : (
                  contact.name.charAt(0)
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  onClick={() => navigate(`/contacts/${contact.id}`)}
                  style={{ fontSize: 15, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer', color: '#1565c0' }}
                >{contact.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{contactSubtitle(contact)}</div>
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 500, background: kc.bg, color: kc.text }}>{kindLabels[contact.kind] || contact.kind}</span>
              <span style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 500, background: tc.bg, color: tc.text }}>{getTypeLabel(contact.type)}</span>
              {contact.tags.map(tag => <span key={tag} style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, background: 'var(--bg-body)', color: 'var(--text-muted)' }}>{tag}</span>)}
              {(contact._count?.tasks ?? 0) > 0 && (
                <span
                  onClick={(e) => { e.stopPropagation(); navigate(`/tasks?contactId=${contact.id}`); }}
                  style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 500, background: '#e3f2fd', color: '#1565c0', cursor: 'pointer' }}
                >
                  📋 {contact._count?.tasks}
                </span>
              )}
              {(contact._count?.deals ?? 0) > 0 && (
                <span
                  onClick={(e) => { e.stopPropagation(); navigate(`/deals?contactId=${contact.id}`); }}
                  style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, fontWeight: 500, background: '#e8f5e9', color: '#2e7d32', cursor: 'pointer' }}
                >
                  💼 {contact._count?.deals}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: 'var(--text-secondary)' }}>
              {contact.phones?.filter(Boolean).map((p, i) => <span key={i}>📞 {displayPhone(p)}</span>)}
              {!contact.phones?.filter(Boolean).length && contact.phone && <span>📞 {displayPhone(contact.phone)}</span>}
              {contact.emails?.filter(Boolean).map((e, i) => <span key={i}>✉️ {e}</span>)}
              {!contact.emails?.filter(Boolean).length && contact.email && <span>✉️ {contact.email}</span>}
              {contact.telegramUsername && <span>✈️ @{contact.telegramUsername}</span>}
              {contact.inn && <span>🆔 ИНН: {contact.inn}</span>}
              {contact.description && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>📝 {contact.description}</span>}
              {contact.lastActivityTime && <span style={{ color: '#999', fontSize: 11 }}>⏱️ {new Date(contact.lastActivityTime).toLocaleString('ru-RU')}</span>}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: 8, borderTop: '1px solid #f0f0f0' }}>
              <span style={{ fontSize: 11, color: '#bbb' }}>{new Date(contact.createdAt).toLocaleDateString('ru')}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                {canEdit && (
                  <button
                    onClick={e => { e.stopPropagation(); openEdit(contact); }}
                    title="Изменить"
                    style={{width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', color: 'var(--text-color)'}}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></svg>
                  </button>
                )}
                {canDelete && (
                  <button
                    onClick={e => { e.stopPropagation(); handleDelete(contact.id); }}
                    title="Удалить"
                    style={{width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', color: '#dc2626'}}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const mainTableScrollRef = useRef<HTMLDivElement | null>(null);
  const topTableScrollRef = useRef<HTMLDivElement | null>(null);
  const topSpacerRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef(false);
  const syncTableScroll = (from: 'main' | 'top') => {
    if (syncingScrollRef.current) return;
    const src = from === 'main' ? mainTableScrollRef.current : topTableScrollRef.current;
    const dst = from === 'main' ? topTableScrollRef.current : mainTableScrollRef.current;
    if (!src || !dst) return;
    syncingScrollRef.current = true;
    dst.scrollLeft = src.scrollLeft;
    requestAnimationFrame(() => { syncingScrollRef.current = false; });
  };

  const ListView = () => {
    useEffect(() => {
      const syncW = () => {
        if (mainTableScrollRef.current && topSpacerRef.current) {
          topSpacerRef.current.style.width = mainTableScrollRef.current.scrollWidth + 'px';
        }
      };
      syncW();
      const t = setTimeout(syncW, 300);
      window.addEventListener('resize', syncW);
      return () => { clearTimeout(t); window.removeEventListener('resize', syncW); };
    }, [gridColsTemplate, listMinWidth]);
    return (
    <div style={{ borderRadius: 16, border: '1px solid var(--border-color)', background: 'var(--bg-card)', overflow: 'hidden', boxShadow: 'var(--shadow)', maxWidth: '100%' }}>
      <style>{`
        .contacts-table-scroll { scrollbar-width: auto; scrollbar-color: #90a4ae #eef3f6; }
        .contacts-table-scroll::-webkit-scrollbar { height: 12px; width: 12px; }
        .contacts-table-scroll::-webkit-scrollbar-track { background: #eef3f6; border-radius: 6px; }
        .contacts-table-scroll::-webkit-scrollbar-thumb { background: #90a4ae; border-radius: 6px; border: 2px solid #eef3f6; }
        .contacts-table-scroll::-webkit-scrollbar-thumb:hover { background: #78909c; }
      `}</style>
      <div ref={topTableScrollRef} onScroll={() => syncTableScroll('top')} className="contacts-table-scroll" title="Прокрутка таблицы по горизонтали" style={{ overflowX: 'auto', overflowY: 'hidden', height: 16, borderBottom: '1px solid var(--border-color)', background: '#eef3f6' }}>
        <div ref={topSpacerRef} style={{ width: listMinWidth + 32, height: 1 }} />
      </div>
      <div ref={mainTableScrollRef} onScroll={() => syncTableScroll('main')} className="contacts-table-scroll" style={{ overflowX: 'auto', overflowY: 'visible' }}>
      <div style={{
        display: 'grid',
        gridTemplateColumns: gridColsTemplate,
        gap: 12,
        padding: '12px 16px',
        background: 'var(--bg-input)',
        fontSize: 12,
        fontWeight: 600,
        color: 'var(--text-muted)',
        borderBottom: '1px solid var(--border-color)',
        alignItems: 'center',
        minWidth: listMinWidth,
      }}>
        <input type="checkbox" checked={selectedIds.size === sortedContacts.length && sortedContacts.length > 0} onChange={selectAll} style={{ width: 18, height: 18 }} />
        <span onClick={() => toggleHeaderSort(NAME_COLUMN_KEY)} title="Сортировать по имени" style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', userSelect: 'none', color: colSort?.key === NAME_COLUMN_KEY ? '#1565c0' : undefined }}>
          Имя / Компания
          <span style={{ fontSize: 11, opacity: colSort?.key === NAME_COLUMN_KEY ? 1 : 0.45 }}>{colSort?.key === NAME_COLUMN_KEY ? (colSort.dir === 'asc' ? '↑' : '↓') : '↕'}</span>
          <ResizeHandle colKey={NAME_COLUMN_KEY} defWidth={NAME_COLUMN_WIDTH} />
        </span>
        {visibleColumns.map(c => (
          <span
            key={c.key}
            onClick={() => toggleHeaderSort(c.key)}
            title={`Сортировать по колонке «${c.label}»`}
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
              userSelect: 'none',
              color: colSort?.key === c.key ? '#1565c0' : undefined,
              ...(['tasks', 'deals', 'points', 'income', 'maxIcon', 'tgIcon', 'vkIcon'].includes(c.key) ? { justifyContent: 'center' } : {}),
            }}
          >
            {c.label}
            <span style={{ fontSize: 11, opacity: colSort?.key === c.key ? 1 : 0.45 }}>{colSort?.key === c.key ? (colSort.dir === 'asc' ? '↑' : '↓') : '↕'}</span>
            <ResizeHandle colKey={c.key} defWidth={c.defaultWidth} />
          </span>
        ))}
        <span></span>
      </div>
      {sortedContacts.map((contact, idx) => {
        const tc = getTypeColor(contact.type);
        const isSelected = selectedIds.has(contact.id);
        return (
          <div key={contact.id} style={{
            display: 'grid',
            gridTemplateColumns: gridColsTemplate,
            gap: 12,
            padding: '12px 16px',
            alignItems: 'center',
            borderBottom: idx < sortedContacts.length - 1 ? '1px solid #f0f0f0' : 'none',
            transition: 'background 0.15s',
            background: isSelected ? '#f0f7ff' : 'transparent',
            minWidth: listMinWidth,
          }}>
            <input type="checkbox" checked={isSelected} onChange={() => toggleSelect(contact.id)} style={{ width: 18, height: 18, cursor: 'pointer' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div style={{
                width: 32, height: 32, borderRadius: '50%', background: tc.bg,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 600, color: tc.text, flexShrink: 0,
                overflow: 'hidden',
              }}>
                {contact.avatarUrl ? (
                  <img src={contact.avatarUrl} alt={contact.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                ) : (
                  contact.name.charAt(0)
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  onClick={() => navigate(`/contacts/${contact.id}`)}
                  style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer', color: '#1565c0' }}
                >{contact.name}</div>
                <div style={{ fontSize: 12, color: '#bbb', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{contactSubtitle(contact)}</div>
              </div>
            </div>
            {visibleColumns.map(c => (
              <div key={c.key} style={{ minWidth: 0 }}>{renderListColumn(contact, c.key)}</div>
            ))}
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              {canEdit && (
                <button
                  onClick={() => openEdit(contact)}
                  title="Изменить"
                  style={{width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', color: 'var(--text-color)'}}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /></svg>
                </button>
              )}
              {canDelete && (
                <button
                  onClick={() => handleDelete(contact.id)}
                  title="Удалить"
                  style={{width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', color: '#dc2626'}}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>
                </button>
              )}
            </div>
          </div>
        );
      })}
      </div>
    </div>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Контакты</h2>
        {!isGuest && (<button className="btn-action" onClick={openCreate} title="Создать контакт">+</button>)}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
          <input placeholder="Поиск..." value={search} onChange={e => setSearch(e.target.value)} style={{ flex: 1, minWidth: 220, padding: '8px 14px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-color)', fontSize: 14, outline: 'none' }} />
          <KindToggle />
          <TaskFilterToggle />
          <select value={selectedTag} onChange={e => setSelectedTag(e.target.value)} style={{ padding: '6px 12px', borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }}>
            <option value="">Все теги</option>
            {allTags.map(tag => <option key={tag} value={tag}>{tag}</option>)}
          </select>
          <select value={colSort ? '__col' : sortBy} onChange={e => { setColSort(null); setSortBy(e.target.value); }} style={{ padding: '6px 12px', borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }}>
            {colSort && <option value="__col">По колонке: {colSort.dir === 'asc' ? '↑ А-Я / 0-9' : '↓ Я-А / 9-0'}</option>}
            <option value="createdAtDesc">По дате ↓</option>
            <option value="createdAtAsc">По дате ↑</option>
            <option value="nameAsc">По имени А-Я</option>
            <option value="nameDesc">По имени Я-А</option>
            <option value="type">По типу</option>
          </select>
          {!isMobile && <ViewToggle />}
          {!isMobile && viewMode === 'list' && (
            <div style={{ position: 'relative' }}>
              <button
                onClick={() => setColumnsMenuOpen(o => !o)}
                title="Настройки колонок"
                style={{ background: columnsMenuOpen ? 'var(--bg-input)' : 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, padding: '7px 9px', cursor: 'pointer', color: columnsMenuOpen ? 'var(--text-primary)' : 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="3"/>
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
                </svg>
              </button>
              {columnsMenuOpen && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 5 }} onClick={() => setColumnsMenuOpen(false)} />
                  <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 6, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, boxShadow: 'var(--shadow)', minWidth: 265, padding: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px 4px' }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Колонки списка</span>
                      <button type="button" onClick={resetColumnOrder} title="Сбросить порядок колонок по умолчанию" style={{ border: 'none', background: 'transparent', color: '#1565c0', fontSize: 11, cursor: 'pointer', padding: 0 }}>Сбросить</button>
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '0 8px 4px' }}>Порядок — стрелками ↑ ↓ или перетаскиванием</div>
                    <div style={{ maxHeight: '65vh', overflowY: 'auto' }}>
                      {orderedColumns.map((c, idx) => (
                        <div
                          key={c.key}
                          draggable
                          onDragStart={e => { setDragColKey(c.key); try { e.dataTransfer.setData('text/plain', c.key); } catch {} }}
                          onDragOver={e => { e.preventDefault(); }}
                          onDrop={e => { e.preventDefault(); const from = dragColKey || e.dataTransfer.getData('text/plain'); dropColumnBefore(from, c.key); setDragColKey(null); }}
                          onDragEnd={() => setDragColKey(null)}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '4px 6px', borderRadius: 8, fontSize: 13, color: 'var(--text-primary)', background: dragColKey === c.key ? 'var(--bg-input)' : 'transparent' }}
                        >
                          <label style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', flex: 1, minWidth: 0, fontWeight: 400 }}>
                            <input type="checkbox" checked={!hiddenColumns.includes(c.key)} onChange={() => toggleColumn(c.key)} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.label}</span>
                          </label>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                            <button type="button" onClick={e => { e.preventDefault(); e.stopPropagation(); moveColumnOrder(c.key, -1); }} disabled={idx === 0} title="Переместить выше" style={{ width: 24, height: 24, borderRadius: 6, border: 'none', background: 'transparent', cursor: idx === 0 ? 'default' : 'pointer', color: idx === 0 ? '#ddd' : 'var(--text-secondary)', fontSize: 13, padding: 0 }}>↑</button>
                            <button type="button" onClick={e => { e.preventDefault(); e.stopPropagation(); moveColumnOrder(c.key, 1); }} disabled={idx === orderedColumns.length - 1} title="Переместить ниже" style={{ width: 24, height: 24, borderRadius: 6, border: 'none', background: 'transparent', cursor: idx === orderedColumns.length - 1 ? 'default' : 'pointer', color: idx === orderedColumns.length - 1 ? '#ddd' : 'var(--text-secondary)', fontSize: 13, padding: 0 }}>↓</button>
                            <span style={{ cursor: 'grab', color: 'var(--text-muted)', fontSize: 13, padding: '0 2px', userSelect: 'none' }} title="Перетащить колонку">⋮⋮</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

      {typeError && (
        <div style={{ marginBottom: 12, padding: '8px 14px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', fontSize: 13 }}>{typeError}</div>
      )}

      {selectedIds.size > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', marginBottom: 12, borderRadius: 12, background: '#f0f7ff', border: '1px solid #cce5ff' }}>
          <span style={{ fontSize: 14, fontWeight: 500 }}>Выбрано: {selectedIds.size}</span>
          <button onClick={handleMerge} style={{ padding: '6px 14px', borderRadius: 10, border: 'none', background: '#007AFF', color: '#fff', fontSize: 13, cursor: 'pointer', fontWeight: 500 }}>🔗 Объединить</button>
          {canEdit && (
            <button onClick={() => setShowKindModal(true)} style={{ padding: '6px 14px', borderRadius: 10, border: 'none', background: '#007AFF', color: '#fff', fontSize: 13, cursor: 'pointer', fontWeight: 500 }}>🔄 Сменить тип</button>
          )}
          <button onClick={() => setSelectedIds(new Set())} style={{ padding: '6px 14px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-secondary)', fontSize: 13, cursor: 'pointer' }}>Снять выделение</button>
        </div>
      )}

      {isMobile || viewMode === 'cards' ? <CardView /> : <ListView />}

      {/* Сентинел автоподгрузки: пересечение с видимой областью запускает загрузку следующей порции */}
      {hasMore && <div ref={loadMoreRef} style={{ height: 1 }} />}

      {hasMore && (
        <div style={{ textAlign: "center", marginTop: 16, color: 'var(--text-muted)', fontSize: 13 }}>
          {loading ? `Загрузка... (${contacts.length} из ${totalCount})` : `Показано ${contacts.length} из ${totalCount}`}
        </div>
      )}

      {sortedContacts.length === 0 && (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)', fontSize: 14 }}>Контакты не найдены</div>
      )}

      {showModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 'max(16px, env(safe-area-inset-top, 0)) max(16px, env(safe-area-inset-right, 0)) max(16px, env(safe-area-inset-bottom, 0)) max(16px, env(safe-area-inset-left, 0))' }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 520, maxHeight: '90vh', overflow: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 18 }}>{editingId ? 'Редактировать контакт' : 'Новый контакт'}</h3>
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as 'contact' | 'organization' })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }}>
                <option value="contact">Контакт (физ. лицо)</option>
                <option value="organization">Организация (юр. лицо)</option>
              </select>

              <input placeholder={form.kind === 'organization' ? 'Название организации' : 'ФИО'} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }} />

              {form.kind === 'contact' && (
                <>
                  <input placeholder="Должность" value={form.position} onChange={e => setForm({ ...form, position: e.target.value })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }} />
                  {/* Поле поиска организации с выпадающим списком — как поле поиска контакта в новой задаче */}
                  <div ref={orgDropdownRef} style={{ position: 'relative' }}>
                    <input
                      placeholder="Поиск организации..."
                      value={orgText}
                      onChange={e => { setOrgText(e.target.value); setShowOrgDropdown(true); if (!e.target.value) setForm({ ...form, organizationId: '' }); }}
                      onFocus={() => setShowOrgDropdown(true)}
                      style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14, width: '100%', boxSizing: 'border-box' }}
                    />
                    {form.organizationId && (
                      <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)' }}>
                        Выбрано: {organizations.find(o => o.id === form.organizationId)?.name || '—'}
                      </div>
                    )}
                    {showOrgDropdown && (
                      <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, maxHeight: 200, overflow: 'auto', zIndex: 300, boxShadow: '0 4px 20px rgba(0,0,0,0.1)' }}>
                        <div onClick={() => { setForm({ ...form, organizationId: '' }); setOrgText(''); setShowOrgDropdown(false); }} style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>— Без организации —</div>
                        {filteredOrganizations.length === 0 ? (
                          <div style={{ padding: 10, fontSize: 13, color: 'var(--text-muted)' }}>Ничего не найдено</div>
                        ) : (
                          filteredOrganizations.map(org => (
                            <div
                              key={org.id}
                              onClick={() => { setForm({ ...form, organizationId: org.id }); setOrgText(org.name); setShowOrgDropdown(false); }}
                              style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--border-color)', background: form.organizationId === org.id ? 'rgba(0,0,0,0.05)' : undefined }}
                            >
                              <div style={{ fontWeight: 500 }}>{org.name}</div>
                              {org.inn && (
                                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ИНН: {org.inn}</div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6, display: 'block' }}>Дата рождения</label>
                    <input type="date" value={form.birthDate} onChange={e => setForm({ ...form, birthDate: e.target.value })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14, width: '100%', boxSizing: 'border-box' }} />
                  </div>
                  <input placeholder="Адрес" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }} />
                  <input placeholder="Telegram (без @)" value={form.telegramUsername} onChange={e => setForm({ ...form, telegramUsername: e.target.value })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }} />
                </>
              )}

              {form.kind === 'organization' && (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" onClick={fillByInn} disabled={lookupBusy !== null} title="Получить наименование, КПП, ОГРН и адрес из открытых данных ФНС" style={{ padding: '8px 16px', borderRadius: 10, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', cursor: lookupBusy ? 'wait' : 'pointer', fontSize: 14, opacity: lookupBusy ? 0.7 : 1 }}>
                      {lookupBusy === 'inn' ? 'Запрос в ФНС...' : 'Заполнить по ИНН'}
                    </button>
                    <button type="button" onClick={fillByBik} disabled={lookupBusy !== null} title="Получить наименование банка из справочника ЦБ; корреспондентский счёт заполняется вручную" style={{ padding: '8px 16px', borderRadius: 10, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', cursor: lookupBusy ? 'wait' : 'pointer', fontSize: 14, opacity: lookupBusy ? 0.7 : 1 }}>
                      {lookupBusy === 'bik' ? 'Запрос в ЦБ...' : 'Заполнить по БИК'}
                    </button>
                  </div>
                  {([
                    ['inn', 'ИНН'],
                    ['kpp', 'КПП'],
                    ['ogrn', 'ОГРН'],
                    ['legalAddress', 'Юридический адрес'],
                    ['account', 'Расчётный счёт'],
                    ['bik', 'БИК'],
                    ['corrAccount', 'Корреспондентский счёт'],
                    ['bankName', 'Наименование банка'],
                  ] as const).map(([key, label]) => (
                    <div key={key}>
                      <label style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4, display: 'block' }}>{label}</label>
                      <input value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14, width: '100%', boxSizing: 'border-box' }} />
                    </div>
                  ))}
                </>
              )}

              <div>
                <label style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6, display: 'block' }}>Телефоны</label>
                {form.phones.map((phone, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <input placeholder="+7 (___) ___-__-__" value={phone} onChange={e => updatePhone(idx, formatPhoneInput(e.target.value))} style={{ flex: 1, padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }} />
                    {form.phones.length > 1 && (
                      <button type="button" onClick={() => removePhone(idx)} style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: '#dc2626', cursor: 'pointer', fontSize: 13 }}>✕</button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={addPhone} style={{ padding: '6px 12px', borderRadius: 10, border: '1px dashed #ccc', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 13 }}>+ Добавить телефон</button>
              </div>

              <div>
                <label style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6, display: 'block' }}>Email</label>
                {form.emails.map((email, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                    <input placeholder="email@example.com" type="email" value={email} onChange={e => updateEmail(idx, e.target.value)} style={{ flex: 1, padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }} />
                    {form.emails.length > 1 && (
                      <button type="button" onClick={() => removeEmail(idx)} style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: '#dc2626', cursor: 'pointer', fontSize: 13 }}>✕</button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={addEmail} style={{ padding: '6px 12px', borderRadius: 10, border: '1px dashed #ccc', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 13 }}>+ Добавить email</button>
              </div>

              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as any })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }}>
                {contactTypes.filter(t => t.isActive).sort((a, b) => a.sortOrder - b.sortOrder).map(t => (
                  <option key={t.name} value={t.name}>{t.label}</option>
                ))}
              </select>
              <input placeholder="Теги (через запятую)" value={form.tags} onChange={e => setForm({ ...form, tags: e.target.value })} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14 }} />
              <div>
                <label style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6, display: 'block' }}>Проекты</label>
                <select
                  multiple
                  value={form.projectIds}
                  onChange={e => {
                    const options = Array.from(e.target.selectedOptions).map(o => o.value);
                    setForm({ ...form, projectIds: options });
                  }}
                  style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 14, width: '100%', minHeight: 80 }}
                >
                  {projects.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6, display: 'block' }}>Заметки</label>
                <ReactQuill
                  theme="snow"
                  value={form.notes}
                  onChange={(value) => setForm({ ...form, notes: value })}
                  placeholder="Заметки"
                  modules={{
                    toolbar: [
                      [{ header: [1, 2, 3, false] }],
                      ["bold", "italic", "underline", "strike"],
                      [{ list: "ordered" }, { list: "bullet" }],
                      [{ color: [] }, { background: [] }],
                      ["link"],
                      ["clean"],
                    ],
                  }}
                  formats={["header", "bold", "italic", "underline", "strike", "list", "bullet", "color", "background", "link"]}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
                <button type="button" onClick={() => setShowModal(false)} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer' }}>Отмена</button>
                <button type="submit" style={{ padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', cursor: 'pointer' }}>{editingId ? 'Сохранить' : 'Создать'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showMergeModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1001, padding: 'max(16px, env(safe-area-inset-top, 0)) max(16px, env(safe-area-inset-right, 0)) max(16px, env(safe-area-inset-bottom, 0)) max(16px, env(safe-area-inset-left, 0))' }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 480, boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 18 }}>Объединить контакты</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Выбрано {selectedIds.size} контактов. Выберите основной контакт, в который объединить остальные.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 20, maxHeight: 300, overflow: 'auto' }}>
              {sortedContacts.filter(c => selectedIds.has(c.id)).map(contact => (
                <label key={contact.id} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: 10,
                  borderRadius: 10,
                  border: mergeTargetId === contact.id ? '2px solid #007AFF' : '1px solid #e5e5e5',
                  cursor: 'pointer',
                  background: mergeTargetId === contact.id ? '#f0f7ff' : '#fff',
                }}>
                  <input
                    type="radio"
                    name="mergeTarget"
                    checked={mergeTargetId === contact.id}
                    onChange={() => setMergeTargetId(contact.id)}
                    style={{ width: 18, height: 18 }}
                  />
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{contact.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{contactSubtitle(contact)} · {getTypeLabel(contact.type)}</div>
                  </div>
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowMergeModal(false)} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer' }}>Отмена</button>
              <button onClick={confirmMerge} style={{ padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', cursor: 'pointer' }}>Объединить</button>
            </div>
          </div>
        </div>
      )}

      {showKindModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1001, padding: 'max(16px, env(safe-area-inset-top, 0)) max(16px, env(safe-area-inset-right, 0)) max(16px, env(safe-area-inset-bottom, 0)) max(16px, env(safe-area-inset-left, 0))' }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 420, boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 18 }}>Сменить тип карточек</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Выбрано {selectedIds.size} карточек. Выберите новый тип.
            </p>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <button onClick={() => setBulkKind('contact')} style={{ flex: 1, padding: '12px', borderRadius: 10, border: bulkKind === 'contact' ? '2px solid #007AFF' : '1px solid #e5e5e5', background: bulkKind === 'contact' ? '#f0f7ff' : '#fff', cursor: 'pointer', fontSize: 14, fontWeight: 500 }}>👤 Контакт</button>
              <button onClick={() => setBulkKind('organization')} style={{ flex: 1, padding: '12px', borderRadius: 10, border: bulkKind === 'organization' ? '2px solid #007AFF' : '1px solid #e5e5e5', background: bulkKind === 'organization' ? '#f0f7ff' : '#fff', cursor: 'pointer', fontSize: 14, fontWeight: 500 }}>🏢 Организация</button>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 20 }}>
              {bulkKind === 'organization'
                ? 'У карточек будет очищена должность и отвязана родительская организация.'
                : 'У карточек будут очищены ИНН, ОГРН и юридический адрес.'}
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowKindModal(false)} disabled={changingKind} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer' }}>Отмена</button>
              <button onClick={handleBulkChangeKind} disabled={changingKind} style={{ padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', cursor: changingKind ? 'not-allowed' : 'pointer', opacity: changingKind ? 0.7 : 1 }}>
                {changingKind ? 'Сохранение...' : 'Применить'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDuplicateModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1003, padding: 'max(16px, env(safe-area-inset-top, 0)) max(16px, env(safe-area-inset-right, 0)) max(16px, env(safe-area-inset-bottom, 0)) max(16px, env(safe-area-inset-left, 0))' }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 480, boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 18 }}>Контакт уже существует</h3>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Найдены совпадения по имени, телефону или email. Выберите основной контакт для объединения или создайте новый.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 20, maxHeight: 300, overflow: 'auto' }}>
              {duplicateContacts.map(contact => (
                <label key={contact.id} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10,
                  border: duplicateTargetId === contact.id ? '2px solid #007AFF' : '1px solid #e5e5e5',
                  cursor: 'pointer', background: duplicateTargetId === contact.id ? '#f0f7ff' : '#fff',
                }}>
                  <input
                    type="radio"
                    name="duplicateTarget"
                    checked={duplicateTargetId === contact.id}
                    onChange={() => setDuplicateTargetId(contact.id)}
                    style={{ width: 18, height: 18 }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{contact.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {contact.phone || '—'} · {contact.email || '—'} · задач: {contact.tasks}, сделок: {contact.deals}
                    </div>
                  </div>
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowDuplicateModal(false)} disabled={duplicateSaving} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer' }}>Отмена</button>
              <button onClick={createDespiteDuplicates} disabled={duplicateSaving} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer' }}>Создать новый</button>
              <button onClick={confirmMergeDuplicate} disabled={duplicateSaving} style={{ padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', cursor: 'pointer' }}>{duplicateSaving ? 'Сохранение...' : 'Объединить'}</button>
            </div>
          </div>
        </div>
      )}

      {showImportModal && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1002, padding: 'max(16px, env(safe-area-inset-top, 0)) max(16px, env(safe-area-inset-right, 0)) max(16px, env(safe-area-inset-bottom, 0)) max(16px, env(safe-area-inset-left, 0))' }}>
          <div style={{ background: 'var(--bg-card)', borderRadius: 16, padding: 24, width: '100%', maxWidth: 560, maxHeight: '90vh', overflow: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 18 }}>Импорт контактов</h3>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
              Поддерживаются файлы vCard (.vcf) из iOS/Android, CSV из Google Contacts и Excel (.xlsx).
            </p>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <button onClick={() => setImportFormat('vcf')} style={{ flex: 1, padding: '8px 12px', borderRadius: 10, border: importFormat === 'vcf' ? '2px solid #007AFF' : '1px solid #e5e5e5', background: importFormat === 'vcf' ? '#f0f7ff' : '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>vCard (.vcf)</button>
              <button onClick={() => setImportFormat('csv')} style={{ flex: 1, padding: '8px 12px', borderRadius: 10, border: importFormat === 'csv' ? '2px solid #007AFF' : '1px solid #e5e5e5', background: importFormat === 'csv' ? '#f0f7ff' : '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>CSV (Google)</button>
              <button onClick={() => setImportFormat('xlsx')} style={{ flex: 1, padding: '8px 12px', borderRadius: 10, border: importFormat === 'xlsx' ? '2px solid #007AFF' : '1px solid #e5e5e5', background: importFormat === 'xlsx' ? '#f0f7ff' : '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>Excel (.xlsx)</button>
            </div>
            <div style={{ marginBottom: 12 }}>
              <input type="file" accept={importFormat === 'vcf' ? '.vcf' : importFormat === 'csv' ? '.csv' : '.xlsx'} onChange={handleFileUpload} style={{ display: 'none' }} id="import-file" />
              <label htmlFor="import-file" style={{ display: 'block', padding: '20px', borderRadius: 12, border: '2px dashed #ccc', textAlign: 'center', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 14 }}>
                📎 Нажмите или перетащите файл {importFormat === 'vcf' ? '.vcf' : importFormat === 'csv' ? '.csv' : '.xlsx'}
              </label>
            </div>
            <textarea
              placeholder={importFormat === 'vcf' ? 'Или вставьте содержимое vCard здесь...' : importFormat === 'csv' ? 'Или вставьте содержимое CSV здесь...' : 'Или вставьте base64 содержимое Excel здесь...'}
              value={importData}
              onChange={e => setImportData(e.target.value)}
              rows={8}
              style={{ width: '100%', padding: 12, borderRadius: 12, border: '1px solid var(--border-color)', fontSize: 13, fontFamily: 'monospace', resize: 'vertical', marginBottom: 12 }}
            />
            {importResult && (
              <div style={{ padding: 10, borderRadius: 10, background: importResult.includes('Ошибка') ? '#fef2f2' : '#f0fdf4', color: importResult.includes('Ошибка') ? '#dc2626' : '#16a34a', fontSize: 13, marginBottom: 12 }}>
                {importResult}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => { setShowImportModal(false); setImportData(''); setImportResult(''); }} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer' }}>Отмена</button>
              <button onClick={handleImport} disabled={importing} style={{ padding: '8px 16px', borderRadius: 12, border: 'none', background: '#1a1a1a', color: '#fff', cursor: importing ? 'not-allowed' : 'pointer', opacity: importing ? 0.7 : 1 }}>
                {importing ? 'Импорт...' : 'Импортировать'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
