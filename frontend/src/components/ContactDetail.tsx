import ContactWalletSection from './ContactWalletSection';
import { useEffect, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { Contact, Task, Deal } from '../types';
import { useAuth } from '../context/AuthContext';
import { displayPhone } from '../lib/phone';
import { CallButton } from './CallButton';
import { formatDateTime } from '../lib/formatDate';
import { linkifyTaskTagsHtml, useTaskHashtagClick } from '../lib/taskHashtags';
import { ContactAccesses } from './ContactAccesses';
import { useRealtime } from '../hooks/useRealtime';
import { ContactCustomFieldsSection } from './ContactCustomFieldsSection';
import { ContactDevices } from './ContactDevices';
import { safeHtml } from '../lib/safeHtml';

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

export function ContactDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const onTagClick = useTaskHashtagClick();
  const { user } = useAuth();
  const [contact, setContact] = useState<Contact | null>(null);
  // Вкладка может быть задана ссылкой: /contacts/:id?tab=devices&device=<id> (переход из виджета WeAgent)
  const [activeTab, setActiveTab] = useState<string>(searchParams.get('tab') || 'info');
  // Вкладки направлений доступов (show_tab в справочнике)
  const [accessGroupTabs, setAccessGroupTabs] = useState<{ id: string; key: string; label: string }[]>([]);
  // Видимость вкладки «Доступы» — по опции «Отображать в контакте» группы «Доступы»
  const [accessGroups, setAccessGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [contactTypes, setContactTypes] = useState<ContactType[]>([]);
  const loadAccessDicts = () => {
    api.contactDataGroups.list()
      .then((groups: any[]) => {
        // Вкладки создают группы с включённым «Отображать в контакте»;
        // группа «Доступы» — статическая вкладка, её здесь не дублируем.
        setAccessGroupTabs(groups
          .filter((g: any) => g.isActive && g.showInContact && g.id !== 'cdg_accesses')
          .map((g: any) => ({ id: g.id, key: g.key, label: g.label })));
        setAccessGroups(groups);
      })
      .catch(() => {});
  };
  useEffect(() => { loadAccessDicts(); }, []);
  // Обновление справочников в реальном времени (изменения в настройках без перезагрузки страницы)
  useRealtime(['dictionaries'], () => loadAccessDicts());
  const [installerBusy, setInstallerBusy] = useState(false);
  const [installerHint, setInstallerHint] = useState('');
  // Плагин «Учёт компьютеров»: включает блок агента и вкладку «Устройства»
  const [computerPluginActive, setComputerPluginActive] = useState(false);
  useEffect(() => {
    fetch('/api/computer-plugin/status', { headers: { ...(localStorage.getItem('token') ? { 'X-Auth-Token': localStorage.getItem('token')! } : {}) } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) setComputerPluginActive(d.isActive === true) })
      .catch(() => {});
  }, []);

  const [lookupBusy, setLookupBusy] = useState<'inn' | 'bik' | null>(null);
  const [reqBusy, setReqBusy] = useState(false);
  // Подтверждение реквизитов, присланных документом поступления (снимает пометку «есть обновления»)
  const confirmRequisites = async () => {
    if (!contact) return;
    try {
      setReqBusy(true);
      const updated = await api.contacts.confirmRequisites(contact.id);
      setContact((prev) => prev ? { ...prev, requisitesStatus: updated.requisitesStatus } : prev);
    } catch (e: any) {
      alert(e.message || 'Ошибка подтверждения реквизитов');
    } finally {
      setReqBusy(false);
    }
  };

  useEffect(() => {
    api.contactTypes.list().then(setContactTypes).catch(() => {});
  }, []);

  const getTypeLabel = (name: string) => contactTypes.find(t => t.name === name)?.label || name;
  const getTypeColor = (name: string) => {
    const t = contactTypes.find(t => t.name === name);
    return t ? { bg: t.color, text: t.textColor } : { bg: '#f5f5f5', text: '#999' };
  };
  const canEdit = user?.role === 'admin' || user?.role === 'manager';
  // Права на вкладку «Доступы» (настраиваются в роли: чтение/редактирование/удаление)
  const canReadAccesses = user?.role === 'admin' || user?.canReadContactAccesses !== false;
  const canEditAccesses = user?.role === 'admin' || user?.canEditContactAccesses === true;
  const canDeleteAccesses = user?.role === 'admin' || user?.canDeleteContactAccesses === true;

  useEffect(() => {
    if (!id) return;
    api.contacts.get(id).then((data) => {
      setContact(data);
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [id]);

  const handleInstallerDownload = async (contactId?: string) => {
    if (installerBusy) return;
    setInstallerBusy(true);
    setInstallerHint('Формируем установщик… После подготовки браузер начнёт скачивание автоматически.');
    try {
      await api.clientDevices.installer(contactId);
      setInstallerHint('Запрос на скачивание передан браузеру. Прогресс и общий размер видны в списке загрузок браузера.');
    } catch (e: any) {
      setInstallerHint('');
      alert(e.message || 'Не удалось сформировать EXE-установщик');
    } finally {
      setInstallerBusy(false);
    }
  };

  const fillByInn = async () => {
    if (!contact) return;
    const inn = (contact.inn || '').replace(/\D/g, '');
    if (inn.length !== 10 && inn.length !== 12) {
      alert('Сначала укажите ИНН (10 цифр для организации, 12 для ИП) в режиме редактирования');
      return;
    }
    setLookupBusy('inn');
    try {
      const r = await api.requisites.innLookup(inn);
      const patch = {
        name: r.fullName || contact.name,
        inn: r.inn || contact.inn || inn,
        kpp: r.kpp || contact.kpp || '',
        ogrn: r.ogrn || contact.ogrn || '',
        legalAddress: r.legalAddress || contact.legalAddress || '',
      };
      await api.contacts.update(contact.id, patch);
      setContact({ ...contact, ...patch });
      alert('Данные из ФНС получены и сохранены');
    } catch (e: any) {
      alert('Ошибка: ' + (e.message || 'Не удалось получить данные из ФНС'));
    } finally {
      setLookupBusy(null);
    }
  };

  const fillByBik = async () => {
    if (!contact) return;
    const bik = (contact.bik || '').replace(/\D/g, '');
    if (bik.length !== 9) {
      alert('Сначала укажите БИК (9 цифр) в режиме редактирования');
      return;
    }
    setLookupBusy('bik');
    try {
      const r = await api.requisites.bikLookup(bik);
      const patch = { bik, bankName: r.bankName || contact.bankName || '' };
      await api.contacts.update(contact.id, patch);
      setContact({ ...contact, ...patch });
      alert('Наименование банка получено из справочника ЦБ и сохранено');
    } catch (e: any) {
      alert('Ошибка: ' + (e.message || 'Не удалось получить данные из справочника ЦБ'));
    } finally {
      setLookupBusy(null);
    }
  };

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}>Загрузка...</div>;
  if (!contact) return <div style={{ padding: 40, textAlign: 'center' }}>Контакт не найден</div>;

  // Вариант Б: вкладка «Доступы» — только при включённой группе; без группы показываем,
  // только если в контакте есть записи доступов (чтобы данные не стали недоступны)
  const defAccessGroup = accessGroups.find((g: any) => g.key === "accesses" || g.id === "cdg_accesses");
  const accessGroupVisible = defAccessGroup ? !!defAccessGroup.showInContact : ((contact._count?.accesses ?? 0) > 0);
  const tc = getTypeColor(contact.type);
  const kc = kindColors[contact.kind] || kindColors.contact;

  const contactTasks = (contact as any).tasks as Task[] || [];
  const contactDeals = (contact as any).deals as Deal[] || [];
  const employees = (contact as any).employees as Contact[] || [];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {contact.avatarUrl ? <img src={contact.avatarUrl} alt={contact.name} style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }} onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <div style={{ width: 48, height: 48, borderRadius: '50%', background: tc.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 600, color: tc.text }}>{contact.name.charAt(0)}</div>}
          <div>
            <h2 style={{ margin: 0, fontSize: 18, display: 'flex', alignItems: 'center', gap: 8 }}>
              {contact.name}
              {(contact.isSpam || contact.type === 'spam') && (
                <span title="Контакт помечен как СПАМ" style={{ padding: '2px 10px', borderRadius: 10, fontSize: 11, fontWeight: 600, background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', whiteSpace: 'nowrap' }}>☠️ СПАМ</span>
              )}
            </h2>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2, display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ padding: '2px 8px', borderRadius: 8, fontSize: 11, fontWeight: 500, background: kc.bg, color: kc.text }}>{kindLabels[contact.kind] || contact.kind}</span>
              <span>{[contact.organization?.name, contact.position].filter(Boolean).join(' · ') || '—'}</span>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {canEdit && (
            <button onClick={() => navigate(`/contacts`, { state: { editingId: id } })} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', fontSize: 14 }}>✏️ Редактировать</button>
          )}
          <button onClick={() => navigate('/contacts')} style={{ padding: '8px 16px', borderRadius: 12, border: '1px solid var(--border-color)', background: 'var(--bg-card)', cursor: 'pointer', fontSize: 14 }}>← Назад</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid var(--border-color)' }}>
        {[{ key: 'info' as const, label: 'Основная информация' }, ...(computerPluginActive ? [{ key: 'devices' as const, label: `Устройства (${(contact as any).devicesTotal ?? contact._count?.devices ?? 0})` }] : []), { key: 'tasks' as const, label: `Задачи (${contact._count?.tasks || 0})` }, { key: 'deals' as const, label: `Сделки (${contact._count?.deals || 0})` }, { key: 'projects' as const, label: `Проекты (${contact.projects?.length || 0})` }, { key: 'wallet' as const, label: 'Баллы' }, { key: 'accesses' as const, label: `Доступы (${contact._count?.accesses || 0})` },
        ...accessGroupTabs.map(g => ({ key: `accessgroup:${g.key}` as const, label: g.label })),
      ].filter(tab => tab.key !== 'accesses' || (canReadAccesses && accessGroupVisible)).map((tab) => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)} style={{ padding: '10px 20px', border: 'none', borderBottom: activeTab === tab.key ? '2px solid #1565c0' : '2px solid transparent', background: 'transparent', color: activeTab === tab.key ? '#1565c0' : 'var(--text-muted)', fontWeight: activeTab === tab.key ? 600 : 400, cursor: 'pointer', fontSize: 14, transition: 'all 0.15s' }}>{tab.label}</button>
        ))}
      </div>

      {activeTab === 'wallet' && <ContactWalletSection contactId={contact.id} />}
      {activeTab === 'info' && (
        <div style={{ display: 'grid', gap: 12, maxWidth: 600 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Вид</span>
            <span style={{ padding: '2px 10px', borderRadius: 10, fontSize: 12, fontWeight: 500, background: kc.bg, color: kc.text, justifySelf: 'start' }}>{kindLabels[contact.kind] || contact.kind}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Тип</span>
            <span style={{ padding: '2px 10px', borderRadius: 10, fontSize: 12, fontWeight: 500, background: tc.bg, color: tc.text, justifySelf: 'start' }}>{getTypeLabel(contact.type)}</span>
          </div>

          {computerPluginActive && contact.clientKey && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>ID для агента</span>
              <span style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 14 }}>
                <code style={{ background: '#f5f5f5', padding: '2px 8px', borderRadius: 6, fontSize: 13 }}>{contact.clientKey}</code>
                <button
                  onClick={() => { navigator.clipboard.writeText(contact.clientKey!); }}
                  title="Скопировать ID"
                  style={{ padding: '3px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', cursor: 'pointer', fontSize: 12 }}
                >📋 Копировать</button>
                <button
                  onClick={() => handleInstallerDownload(contact.id)}
                  disabled={installerBusy}
                  title="Скачать WeAGENT с предзаполненными адресом сервера и ID контакта"
                  style={{ padding: '3px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', cursor: installerBusy ? 'wait' : 'pointer', fontSize: 12 }}
                >⬇ Скачать агента</button>
                <button
                  onClick={() => handleInstallerDownload()}
                  disabled={installerBusy}
                  title="Скачать универсальный WeAGENT: ID контакта нужно ввести при установке"
                  style={{ padding: '3px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'transparent', cursor: installerBusy ? 'wait' : 'pointer', fontSize: 12 }}
                >⬇ Универсальный EXE</button>
                {installerHint && (
                  <span style={{ flexBasis: '100%', fontSize: 12, lineHeight: 1.4, color: 'var(--text-muted)' }}>{installerHint}</span>
                )}
              </span>
            </div>
          )}

          {contact.kind === 'organization' && (
            <>
              {canEdit && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '4px 0 8px' }}>
                  <button onClick={fillByInn} disabled={lookupBusy !== null} title="Получить и сохранить наименование, КПП, ОГРН и адрес из открытых данных ФНС" style={{ padding: '8px 16px', borderRadius: 10, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', cursor: lookupBusy ? 'wait' : 'pointer', fontSize: 14, opacity: lookupBusy ? 0.7 : 1 }}>
                    {lookupBusy === 'inn' ? 'Запрос в ФНС...' : 'Заполнить по ИНН'}
                  </button>
                  <button onClick={fillByBik} disabled={lookupBusy !== null} title="Получить и сохранить наименование банка из справочника ЦБ; корреспондентский счёт заполняется вручную" style={{ padding: '8px 16px', borderRadius: 10, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', cursor: lookupBusy ? 'wait' : 'pointer', fontSize: 14, opacity: lookupBusy ? 0.7 : 1 }}>
                    {lookupBusy === 'bik' ? 'Запрос в ЦБ...' : 'Заполнить по БИК'}
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '2px 0 6px' }}>
                {contact.requisitesStatus === 'updated' ? (
                  <>
                    <span style={{ padding: '2px 10px', borderRadius: 20, fontSize: 12, background: '#fdf3e3', color: '#b25e09' }}>Есть обновления в реквизитах организации</span>
                    {canEdit && (
                      <button onClick={confirmRequisites} disabled={reqBusy} style={{ padding: '4px 12px', borderRadius: 8, background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', cursor: reqBusy ? 'wait' : 'pointer', fontSize: 13 }}>
                        {reqBusy ? 'Сохранение…' : 'Подтвердить реквизиты'}
                      </button>
                    )}
                  </>
                ) : contact.requisitesStatus === 'actual' ? (
                  <span style={{ padding: '2px 10px', borderRadius: 20, fontSize: 12, background: '#e9f5ea', color: '#2e7d32' }}>Реквизиты организации актуальны</span>
                ) : null}
              </div>
              {([
                ['inn', 'ИНН'],
                ['kpp', 'КПП'],
                ['ogrn', 'ОГРН'],
                ['legalAddress', 'Юр. адрес'],
                ['account', 'Расчётный счёт'],
                ['bik', 'БИК'],
                ['corrAccount', 'Корреспондентский счёт'],
                ['bankName', 'Наименование банка'],
              ] as const).map(([key, label]) => (
                <div key={key} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 180px) minmax(0, 1fr)', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>{label}</span>
                  <span style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{contact[key] || '—'}</span>
                </div>
              ))}
            </>
          )}

          {contact.kind === 'contact' && contact.position && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Должность</span>
              <span style={{ fontSize: 14 }}>{contact.position}</span>
            </div>
          )}

          {contact.kind === 'contact' && contact.birthDate && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Дата рождения</span>
              <span style={{ fontSize: 14 }}>{new Date(contact.birthDate).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })}</span>
            </div>
          )}

          {contact.kind === 'contact' && contact.address && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Адрес</span>
              <span style={{ fontSize: 14 }}>{contact.address}</span>
            </div>
          )}

          {contact.kind === 'contact' && contact.organization && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Организация</span>
              <span onClick={() => navigate(`/contacts/${contact.organization!.id}`)} style={{ fontSize: 14, color: '#1565c0', cursor: 'pointer', fontWeight: 500 }}>{contact.organization.name}</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Телефоны</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {contact.phones?.filter(Boolean).map((p, i) => <span key={i} style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>{displayPhone(p)} <CallButton phone={p} /></span>) || <span style={{ fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{displayPhone(contact.phone || '') || '—'} {contact.phone ? <CallButton phone={contact.phone} /> : null}</span>}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Email</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {contact.emails?.filter(Boolean).map((e, i) => <span key={i} style={{ fontSize: 14 }}>{e}</span>) || <span style={{ fontSize: 14 }}>{contact.email || '—'}</span>}
            </div>
          </div>
          {contact.vkProfileUrl && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Профиль ВК</span>
              <a href={contact.vkProfileUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 14, color: '#1565c0', fontWeight: 500, textDecoration: 'none' }}>{contact.vkProfileUrl}</a>
            </div>
          )}
          {contact.telegramUsername && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Telegram</span>
              <a href={`https://t.me/${contact.telegramUsername}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 14, color: '#1565c0', fontWeight: 500, textDecoration: 'none' }}>@{contact.telegramUsername}</a>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 8, padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Теги</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {contact.tags?.length > 0 ? contact.tags.map(tag => <span key={tag} style={{ padding: '3px 10px', borderRadius: 10, fontSize: 11, background: 'var(--bg-body)', color: 'var(--text-muted)' }}>{tag}</span>) : <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>—</span>}
            </div>
          </div>

          {contact.kind === 'organization' && employees.length > 0 && (
            <div style={{ marginTop: 8, padding: 16, background: 'var(--bg-body)', borderRadius: 12, border: '1px solid var(--border-color)' }}>
              <div style={{ fontWeight: 600, marginBottom: 12, fontSize: 14 }}>Контакты в организации ({employees.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {employees.map(emp => (
                  <div key={emp.id} onClick={() => navigate(`/contacts/${emp.id}`)} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border-color)', cursor: 'pointer', background: 'var(--bg-card)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 500, fontSize: 14 }}>{emp.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{emp.position || '—'} {emp.phone ? '· ' + displayPhone(emp.phone) : ''}</div>
                    </div>
                    <span style={{ fontSize: 12, color: '#1565c0' }}>→</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {contact.notes && (
            <div style={{ marginTop: 8, padding: 16, background: 'var(--bg-body)', borderRadius: 12, border: '1px solid var(--border-color)' }}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 14 }}>Примечания</div>
              <div className="rich-text" onClick={onTagClick} dangerouslySetInnerHTML={{ __html: safeHtml(linkifyTaskTagsHtml(contact.notes)) }} />
            </div>
          )}
          {contact.description && (
            <div style={{ marginTop: 8, padding: 16, background: 'var(--bg-body)', borderRadius: 12, border: '1px solid var(--border-color)' }}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 14 }}>Описание из MAX</div>
              <div style={{ fontSize: 14, lineHeight: 1.6 }}>{contact.description}</div>
            </div>
          )}
          {contact.maxUserId && (
            <div style={{ marginTop: 8, padding: 16, background: 'var(--bg-body)', borderRadius: 12, border: '1px solid var(--border-color)' }}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 14 }}>MAX ID</div>
              <div style={{ fontSize: 14 }}>{contact.maxUserId}</div>
            </div>
          )}
          {contact.lastActivityTime && (
            <div style={{ marginTop: 8, padding: 16, background: 'var(--bg-body)', borderRadius: 12, border: '1px solid var(--border-color)' }}>
              <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 14 }}>Последний раз в MAX</div>
              <div style={{ fontSize: 14 }}>{new Date(contact.lastActivityTime).toLocaleString('ru-RU')}</div>
            </div>
          )}
        <ContactCustomFieldsSection contactId={contact.id} contactType={contact.type} />
      </div>
      )}

      {activeTab === 'devices' && (
        <ContactDevices contactId={contact.id} expandDeviceId={searchParams.get('device') || undefined} />
      )}

      {activeTab === 'tasks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {contactTasks.length > 0 ? contactTasks.map((task) => (
            <div key={task.id} onClick={() => navigate(`/tasks/${task.id}`)} style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border-color)', cursor: 'pointer', background: 'var(--bg-card)', transition: 'background 0.15s' }} onMouseEnter={(e) => e.currentTarget.style.background = '#fafafa'} onMouseLeave={(e) => e.currentTarget.style.background = 'var(--bg-card)'}>
              <div style={{ fontWeight: 500, fontSize: 14 }}>{task.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <span>Статус: {task.status}</span>
                <span>Приоритет: {task.priority}</span>
                {task.dueDate && <span>Срок: {formatDateTime(task.dueDate, user?.timezone)}</span>}
              </div>
            </div>
          )) : <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Нет задач</div>}
        </div>
      )}

      {activeTab === 'deals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {contactDeals.length > 0 ? contactDeals.map((deal) => (
            <div key={deal.id} onClick={() => navigate(`/deals?contactId=${contact.id}`)} style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border-color)', cursor: 'pointer', background: 'var(--bg-card)', transition: 'background 0.15s' }} onMouseEnter={(e) => e.currentTarget.style.background = '#fafafa'} onMouseLeave={(e) => e.currentTarget.style.background = 'var(--bg-card)'}>
              <div style={{ fontWeight: 500, fontSize: 14 }}>{deal.title}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <span>Сумма: ₽{(deal.value || 0).toLocaleString()}</span>
                <span>Этап: {deal.stage}</span>
              </div>
            </div>
          )) : <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Нет сделок</div>}
        </div>
      )}

      {activeTab === 'projects' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {contact.projects && contact.projects.length > 0 ? contact.projects.map((cp) => (
            <div key={cp.project.id} onClick={() => navigate(`/projects?highlight=${cp.project.id}`)} style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border-color)', cursor: 'pointer', background: 'var(--bg-card)', transition: 'background 0.15s' }} onMouseEnter={(e) => e.currentTarget.style.background = '#fafafa'} onMouseLeave={(e) => e.currentTarget.style.background = 'var(--bg-card)'}>
              <div style={{ fontWeight: 500, fontSize: 14 }}>{cp.project.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Статус: {cp.project.status}</div>
            </div>
          )) : <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>Нет проектов</div>}
        </div>
      )}

      {activeTab === 'accesses' && accessGroupVisible && (
        <ContactAccesses contactId={contact.id} canEdit={canEditAccesses} canDelete={canDeleteAccesses} />
      )}

      {activeTab.startsWith('accessgroup:') && canReadAccesses && (
        <ContactAccesses contactId={contact.id} canEdit={canEditAccesses} canDelete={canDeleteAccesses} groupFilter={activeTab.slice('accessgroup:'.length)} />
      )}
    </div>
  );
}
