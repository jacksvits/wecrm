import { useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useIsMobile } from '../hooks/useIsMobile';
import { api } from '../api/client';
import { Avatar } from './Avatar';
import { ChatImageViewer } from './ChatImageViewer';
import { ChatRoom } from './ChatRoom';
import { TelegramClient } from './TelegramClient';
import { useRealtime } from '../hooks/useRealtime';
import { useSearchParams } from 'react-router-dom';
import { useCall } from '../context/CallContext';
import { useConference } from '../context/ConferenceContext';
import type { ChatSummary, ChatMessage, User } from '../types';

// Отображаемое имя чата: личный — имя собеседника; поддержка (с флагом «все обращения») — имя заявителя
export function chatDisplayName(chat: ChatSummary, myId?: string, canSeeAllSupport?: boolean): string {
  if (chat.type === 'global') return 'Общий чат';
  if (chat.type === 'support') {
    const appellant = chat.members[0]?.user;
    if (canSeeAllSupport && appellant && appellant.id !== myId) return `Поддержка: ${appellant.name}`;
    return 'Поддержка WeLANS';
  }
  if (chat.type === 'group') return chat.title || 'Группа';
  const peer = chat.members.find(m => m.user.id !== myId)?.user;
  return peer?.name || 'Личный чат';
}

// «1 участник» / «3 участника» / «8 участников»
function pluralParticipants(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} участник`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} участника`;
  return `${n} участников`;
}

// Время превью: «18:27» / «Вчера» / «12.11»
function formatPreviewTime(date: string) {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  if (sameDay(d, yesterday)) return 'Вчера';
  return d.toLocaleDateString('ru', { day: 'numeric', month: 'numeric' });
}

// «был(а) в сети …» для шапки чата
function formatLastSeen(date: string | null | undefined): string {
  if (!date) return 'давно не был в сети';
  const d = new Date(date);
  const now = new Date();
  const diffMin = (now.getTime() - d.getTime()) / 60000;
  if (diffMin < 2) return 'онлайн';
  const hm = d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return `был в сети сегодня в ${hm}`;
  if (sameDay(d, yesterday)) return `был в сети вчера в ${hm}`;
  return `был в сети ${d.toLocaleDateString('ru')} в ${hm}`;
}

const MUTE_PRESETS: Array<{ label: string; until: () => Date }> = [
  { label: 'На 1 час', until: () => new Date(Date.now() + 3600e3) },
  { label: 'На 8 часов', until: () => new Date(Date.now() + 8 * 3600e3) },
  { label: 'На неделю', until: () => new Date(Date.now() + 7 * 86400e3) },
  { label: 'Всегда', until: () => new Date('2099-01-01') },
];

export function Chat() {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const [search, setSearch] = useState('');
  const [plusOpen, setPlusOpen] = useState(false);
  const [newMode, setNewMode] = useState<'direct' | 'group' | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [muteFor, setMuteFor] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  // Модалка чата: вкладки «Пользователи» / «Файлы» (клик по картинке чата в шапке)
  const [chatFilesOpen, setChatFilesOpen] = useState(false);
  const [inviteLinkUrl, setInviteLinkUrl] = useState('');
  const [inviteLinkCopied, setInviteLinkCopied] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [groupTitleSaving, setGroupTitleSaving] = useState(false);
  const [chatFilesTab, setChatFilesTab] = useState<'users' | 'files'>('users');
  // Личный чат «Telegram Web» (только сотрудникам): веб-версия через прокси tg.welans.cc
  const [tgChatOpen, setTgChatOpen] = useState(false);
  const [tgUnread, setTgUnread] = useState(0);
  const tgPrevUnreadRef = useRef<Record<string, number>>({});
  const tgFirstPollRef = useRef(true);
  const tgActiveDialogRef = useRef<string | null>(null);
  useEffect(() => {
    const req = () => {
      try { if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission(); } catch { }
    };
    window.addEventListener('click', req, { once: true });
    return () => window.removeEventListener('click', req);
  }, []);
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    let timer: any;
    const tick = async () => { try {
      const h = { 'X-Auth-Token': token };
      const s = await fetch('/api/telegram-client/session', { headers: h });
      if (!s.ok) return;
      const sj = await s.json().catch(() => null);
      if (!sj || !sj.loggedIn) return;
      const r = await fetch('/api/telegram-client/dialogs', { headers: h });
      if (!r.ok) return;
      const list = await r.json();
      const total = (list as any[]).reduce((a: number, d: any) => a + (d.unread || 0), 0);
      setTgUnread(total);
      if (!tgFirstPollRef.current) {
        const bg = document.hidden || !document.hasFocus();
        for (const d of list as any[]) {
          const prev = tgPrevUnreadRef.current[d.id] || 0;
          if ((d.unread || 0) > prev && d.lastMessage && (bg || d.id !== tgActiveDialogRef.current)) {
            try {
              if ('Notification' in window && Notification.permission === 'granted') {
                const n = new Notification(d.name, { body: String(d.lastMessage).slice(0, 140) });
                n.onclick = () => { try { window.focus(); } catch { } };
                setTimeout(() => { try { n.close(); } catch { } }, 8000);
              }
            } catch { }
          }
        }
      }
      tgFirstPollRef.current = false;
      tgPrevUnreadRef.current = Object.fromEntries((list as any[]).map((d: any) => [d.id, d.unread || 0]));
    } catch { } };
    tick();
    timer = setInterval(tick, 25000);
    return () => clearInterval(timer);
  }, []);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [chatFiles, setChatFiles] = useState<any[] | null>(null);
  // Полные данные пользователей (должность, lastActiveAt) для вкладки «Пользователи»
  const [usersMap, setUsersMap] = useState<Record<string, any>>({});
  // Слайдер просмотра медиа из «Файлов чата»: картинки, видео, голосовые
  const [chatFilesViewer, setChatFilesViewer] = useState<{ items: { id: string; path: string; originalName?: string; kind?: 'image' | 'video' | 'audio' }[]; index: number } | null>(null);
  const [userActivity, setUserActivity] = useState<Record<string, string>>({});
  const [infoChat, setInfoChat] = useState<ChatSummary | null>(null);
  const [userInfo, setUserInfo] = useState<{ id: string; name: string; avatar?: string } | null>(null);
  // Модалка чата (пользователи/файлы) — открывается по клику на картинку чата в шапке
  const openChatFiles = () => {
    if (!selected) return;
    setChatFilesTab('users');
    setChatFiles(null); // файлы подгрузятся при первом переходе на вкладку «Файлы»
    setInviteLinkUrl('');
    setInviteLinkCopied(false);
    setGroupTitleDraft(selected.title || '');
    if (selected.type === 'group' && selected.createdById === user?.id) {
      api.chat.inviteLink(selected.id)
        .then(r => setInviteLinkUrl(window.location.origin + r.path))
        .catch(() => setInviteLinkUrl(''));
    }
    setChatFilesOpen(true);
    // свежие должности/lastActiveAt для вкладки «Пользователи»
    api.users.list().then(us => setUsersMap(Object.fromEntries((us || []).map((u: any) => [u.id, u])))).catch(() => {});
  };
  // Кто сейчас печатает в открытой комнате (для строки «печатает…» в шапке)
  const [typingInRoom, setTypingInRoom] = useState<Array<{ id: string; name: string }>>([]);
  // Кто печатает в каждом чате (для статуса «печатает…» в списке чатов).
  // Записи живут 6 секунд — сервер шлёт события при каждом нажатии клавиш.
  const [typingByChat, setTypingByChat] = useState<Record<string, Array<{ id: string; name: string; until: number }>>>({});
  useEffect(() => {
    const iv = setInterval(() => {
      const now = Date.now();
      setTypingByChat(prev => {
        let changed = false;
        const next: Record<string, Array<{ id: string; name: string; until: number }>> = {};
        for (const [chatId, users] of Object.entries(prev)) {
          const alive = users.filter(u => u.until > now);
          if (alive.length !== users.length) changed = true;
          if (alive.length) next[chatId] = alive;
        }
        return changed ? next : prev;
      });
    }, 2000);
    return () => clearInterval(iv);
  }, []);
  // Звонки: 1-на-1 — из карточки пользователя; конференция — из шапки группы
  const { startCall } = useCall();
  const { startConference, joinActiveConference, phase: confPhase } = useConference();
  // Карта идущих видеоконференций по групповым чатам пользователя: chatId -> { conferenceId, participantCount }
  const [activeGroupConfs, setActiveGroupConfs] = useState<Record<string, { conferenceId: string; participantCount: number }>>({});
  const loadActiveGroupConfs = useCallback(async () => {
    try {
      const list = await api.calls.conference.activeGroups();
      const map: Record<string, { conferenceId: string; participantCount: number }> = {};
      for (const x of (list || [])) map[x.chatId] = { conferenceId: x.conferenceId, participantCount: x.participantCount };
      setActiveGroupConfs(map);
    } catch { /* тихо */ }
  }, []);

  const userRole = typeof user?.role === 'string' ? null : user?.role;
  const canAccessChat = userRole?.canAccessChat !== false;
  const meStaff = userRole?.isEmployee === true || (user as any)?.role === 'admin';

  const loadChats = useCallback(async () => {
    try {
      const list = await api.chat.chats();
      setChats(list);
      setSelectedId(prev => (prev && list.some(c => c.id === prev) ? prev : list[0]?.id || null));
    } catch { /* тихо */ }
  }, []);

  useEffect(() => {
    if (!canAccessChat) return;
    loadChats();
  }, [canAccessChat, loadChats]);

  // Индикация идущих конференций: опрос раз в 20 с + мгновенные обновления по SSE (conference_state)
  useEffect(() => {
    if (!canAccessChat) return;
    loadActiveGroupConfs();
    const t = setInterval(loadActiveGroupConfs, 20000);
    const onFocus = () => loadActiveGroupConfs();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [canAccessChat, loadActiveGroupConfs]);

  // Обновляем баннер/значки сразу после входа или выхода из конференции с этого устройства
  useEffect(() => { loadActiveGroupConfs(); }, [confPhase, loadActiveGroupConfs]);

  // Онлайн-статусы: раз в 30 секунд (heartbeat фронта обновляет lastActiveAt на бэке)
  useEffect(() => {
    if (!canAccessChat) return;
    let alive = true;
    const loadOnline = async () => {
      try {
        const list = await api.users.online();
        if (!alive) return;
        setOnlineIds(new Set((list || []).map((u: any) => u.id)));
        // онлайн-пользователей обновляем поверх общей мапы — свежие lastActiveAt
        setUserActivity(prev => ({ ...prev, ...Object.fromEntries((list || []).map((u: any) => [u.id, u.lastActiveAt])) }));
      } catch { /* тихо */ }
    };
    loadOnline();
    const t = setInterval(loadOnline, 30000);
    // Одноразово подгружаем lastActiveAt ВСЕХ пользователей: карточка пользователя
    // показывает реальное «был(а) в сети …», а не «давно не был в сети» —
    // /online содержит только текущее 3-минутное окно
    api.users.list().then(users => {
      if (!alive) return;
      setUserActivity(prev => ({ ...Object.fromEntries((users || []).map((u: any) => [u.id, u.lastActiveAt])), ...prev }));
      setUsersMap(Object.fromEntries((users || []).map((u: any) => [u.id, u])));
    }).catch(() => {});
    return () => { alive = false; clearInterval(t); };
  }, [canAccessChat]);

  // Пункт меню «Тех. поддержка» открывает сразу чат поддержки (/chat?open=support)
  useEffect(() => {
    if (!canAccessChat || searchParams.get('open') !== 'support') return;
    api.chat.chats().then(list => {
      setChats(list);
      const sup = list.find(c => c.type === 'support');
      if (sup) {
        setSelectedId(sup.id);
        if (isMobile) setMobileView('chat');
      }
      setSearchParams({}, { replace: true });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccessChat]);

  // Обновление списка при изменениях в чатах
  const handleListSse = useCallback((event: any) => {
    if (event.action === 'conference_state') loadActiveGroupConfs();
    if (['chats_changed', 'new_message', 'edit_message', 'chat_pinned', 'delete_message'].includes(event.action)) {
      loadChats();
    }
    // «печатает…» у чата в списке — личные переписки без имени, группы — с именами
    if (event.action === 'chat_typing' && event.user && event.user.id !== user?.id) {
      const chatId = event.chatId as string;
      setTypingByChat(prev => {
        const cur = (prev[chatId] || []).filter(u => u.id !== event.user.id);
        return { ...prev, [chatId]: [...cur, { id: event.user.id, name: event.user.name, until: Date.now() + 6000 }] };
      });
    }
    // Пришло сообщение — индикатор печати этого автора в этом чате снимаем
    if (event.action === 'new_message' && event.message?.chatId && event.message?.user?.id) {
      const chatId = event.message.chatId as string;
      const authorId = event.message.user.id as string;
      setTypingByChat(prev => {
        const cur = prev[chatId];
        if (!cur) return prev;
        const alive = cur.filter(u => u.id !== authorId);
        if (alive.length === cur.length) return prev;
        const next = { ...prev };
        if (alive.length) next[chatId] = alive;
        else delete next[chatId];
        return next;
      });
    }
  }, [loadChats, user?.id, loadActiveGroupConfs]);
  useRealtime(['chat'], handleListSse);

  const openNew = async (mode: 'direct' | 'group') => {
    setPlusOpen(false);
    setNewMode(mode);
    setPicked([]);
    setGroupTitle('');
    try {
      const all = await api.users.list();
      const meStaff = userRole?.isEmployee === true;
      setUsers(all.filter(u => {
        const role = typeof u.role === 'string' ? null : u.role;
        if (role?.canAccessChat === false) return false;
        if (u.id === user?.id) return false;
        if (u.email === 'support@platform.welans.local') return false;
        // Клиенты (не сотрудники) могут писать только сотрудникам и не видят других пользователей
        if (!meStaff && role?.isEmployee !== true) return false;
        return true;
      }));
    } catch { setUsers([]); }
  };

  const createChat = async () => {
    if (!newMode || !picked.length) return;
    try {
      const chat = await api.chat.createChat(newMode, picked, newMode === 'group' ? groupTitle.trim() : undefined);
      setNewMode(null);
      await loadChats();
      setSelectedId(chat.id);
      if (isMobile) setMobileView('chat');
    } catch { /* тихо */ }
  };

  const setMute = async (chatId: string, until: Date | null) => {
    setMuteFor(null);
    try {
      await api.chat.muteChat(chatId, until ? until.toISOString() : null);
      setChats(prev => prev.map(c => c.id === chatId ? { ...c, myMutedUntil: until ? until.toISOString() : null } : c));
    } catch { /* тихо */ }
  };

  const doClearChat = async (chat: ChatSummary, scope: 'me' | 'all') => {
    setMuteFor(null);
    if (scope === 'all' && !window.confirm('Очистить историю чата для ВСЕХ участников?')) return;
    try {
      await api.chat.clearChat(chat.id, scope);
      await loadChats();
    } catch { /* тихо */ }
  };

  const doLeaveChat = async (chat: ChatSummary) => {
    setMuteFor(null);
    if (!window.confirm('Покинуть этот чат?')) return;
    try {
      await api.chat.leaveChat(chat.id);
      await loadChats();
    } catch { /* тихо */ }
  };

  const doDeleteChat = async (chat: ChatSummary) => {
    setMuteFor(null);
    if (!window.confirm('Удалить чат полностью для всех участников?')) return;
    try {
      await api.chat.deleteChat(chat.id);
      await loadChats();
    } catch { /* тихо */ }
  };

  const openDirectWith = async (userId: string) => {
    try {
      const chat = await api.chat.createChat('direct', [userId]);
      setUserInfo(null);
      setInfoChat(null);
      await loadChats();
      setSelectedId(chat.id);
      if (isMobile) setMobileView('chat');
    } catch { /* тихо */ }
  };

  // События от открытого ChatRoom: обновляем сводку выбранного чата
  // Стабильный колбэк для ChatRoom: пересчёт «печатает…» в шапке без лишних ререндеров
  const handleTypingChange = useCallback((list: Array<{ id: string; name: string }>) => {
    setTypingInRoom(prev => {
      const same = prev.length === list.length && prev.every((p, i) => p.id === list[i].id && p.name === list[i].name);
      return same ? prev : list;
    });
  }, []);
  // При смене чата старое состояние набора неактуально
  useEffect(() => { setTypingInRoom([]); }, [selectedId]);

  const handleRoomEvent = (e: { type: string; chatId: string; message?: ChatMessage; pinnedMessage?: ChatSummary['pinnedMessage'] }) => {
    setChats(prev => prev.map(c => {
      if (c.id !== e.chatId) return c;
      if (e.type === 'message' && e.message) {
        return { ...c, lastMessage: e.message, unreadCount: e.chatId === selectedId ? 0 : c.unreadCount + 1 };
      }
      if ((e.type === 'edited' || e.type === 'poll') && e.message && c.lastMessage?.id === e.message.id) {
        return { ...c, lastMessage: e.message };
      }
      if (e.type === 'pinned') {
        return { ...c, pinnedMessage: e.pinnedMessage ?? null };
      }
      return c;
    }).sort((a, b) => {
      const rank = (t: string) => (t === 'global' ? 0 : t === 'support' ? 1 : 2);
      if (rank(a.type) !== rank(b.type)) return rank(a.type) - rank(b.type);
      const ta = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
      const tb = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
      return tb - ta;
    }));
  };

  const allowGeneral = userRole?.canAccessChat !== false;
  const allowSupport = userRole?.canAccessSupportChat !== false;
  const canSeeAllSupport = userRole?.canSeeAllSupportTickets === true;
  if (!allowGeneral && !allowSupport) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)' }}>
        Доступ к чату запрещён
      </div>
    );
  }

  // Поиск по именам и тексту сообщений — на сервере, с дебаунсом
  useEffect(() => {
    if (!canAccessChat) return;
    const t = setTimeout(() => {
      api.chat.chats(search.trim()).then(setChats).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const visibleChats = chats.filter(c => c.type === 'support' ? allowSupport : (allowGeneral || (c.type === 'direct' && c.peerIsStaff === true)));
  const selected = visibleChats.find(c => c.id === selectedId) || null;

  // Загружаем список пользователей для выбора (users заполняется только
  // в openNew, поэтому в модалке группы его нужно догрузить)
  const openAddMember = async () => {
    setAddMemberOpen(true);
    setMemberSearch('');
    try {
      const all = await api.users.list();
      const meStaff = userRole?.isEmployee === true;
      setUsers(all.filter((u: any) => {
        const role = typeof u.role === 'string' ? null : u.role;
        if (role?.canAccessChat === false) return false;
        if (u.id === user?.id) return false;
        if (u.email === 'support@platform.welans.local') return false;
        if (!meStaff && role?.isEmployee !== true) return false;
        return true;
      }));
    } catch { /* оставим текущий список, если он уже был загружен */ }
  };
  // Добавление/удаление участников группы (право имеет любой её участник)
  const addMember = async (userId: string) => {
    if (!selected) return;
    try {
      await api.chat.updateChat(selected.id, { addMemberIds: [userId] });
      setAddMemberOpen(false);
      setMemberSearch('');
      await loadChats();
    } catch (e: any) {
      alert(e.message || 'Не удалось добавить участника');
    }
  };
  const removeMember = async (userId: string, name: string) => {
    if (!selected) return;
    if (!window.confirm(`Удалить ${name} из группы?`)) return;
    try {
      await api.chat.updateChat(selected.id, { removeMemberIds: [userId] });
      await loadChats();
    } catch (e: any) {
      alert(e.message || 'Не удалось удалить участника');
    }
  };
  // Кандидаты на добавление: все пользователи, кроме уже состоящих в группе
  const memberCandidates = (users || []).filter((u) =>
    selected && !(selected.members || []).some((m: any) => (m.user?.id || m.userId) === u.id) &&
    (!memberSearch || u.name.toLowerCase().includes(memberSearch.toLowerCase()))
  );

  const previewText = (chat: ChatSummary): string => {
    const m = chat.lastMessage;
    if (!m) return 'Нет сообщений';
    const plain = (m.content || '').replace(/<[^>]+>/g, ' ').trim();
    const author = m.author?.id === user?.id ? 'Вы' : (m.author?.name?.split(' ')[0] || '');
    const body = m.poll ? `📊 Опрос: ${m.poll.question}` : plain || '📎 Вложение';
    return `${author ? author + ': ' : ''}${body}`;
  };

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0, background: 'var(--bg-body)' }}>
      {/* Левая панель — список чатов */}
      {(!isMobile || mobileView === 'list') && (
        <aside style={{
          width: isMobile ? '100%' : 340, flexShrink: 0, display: 'flex', flexDirection: 'column',
          minHeight: 0, background: 'var(--bg-sidebar)',
          borderRight: isMobile ? 'none' : '1px solid var(--border-color)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 12px 10px' }}>
            <span style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', paddingLeft: 6 }}>Чаты</span>
            {allowGeneral && (
            <div style={{ position: 'relative' }}>
              <button onClick={() => setPlusOpen(o => !o)} title='Новый чат'
                style={{
                  width: 34, height: 34, borderRadius: '50%', border: 'none', cursor: 'pointer',
                  background: 'var(--accent-color)', color: '#fff', fontSize: 22, fontWeight: 300, lineHeight: 1,
                }}>+</button>
              {plusOpen && (
                <div style={{
                  position: 'absolute', right: 0, top: '110%', zIndex: 40, background: 'var(--bg-card)',
                  border: '1px solid var(--border-color)', borderRadius: 12, padding: '6px 0', minWidth: 180,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                }}>
                  <div onClick={() => openNew('direct')} style={plusItem}>💬 Новый чат</div>
                  <div onClick={() => openNew('group')} style={plusItem}>👥 Новая группа</div>
                </div>
              )}
            </div>
            )}
          </div>
          <div style={{ padding: '0 12px 10px' }}>
            <input type='text' value={search} onChange={e => setSearch(e.target.value)} placeholder='Найти'
              style={{
                width: '100%', padding: '9px 14px', borderRadius: 10, border: '1px solid var(--border-color)',
                background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box',
              }} />
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 12px' }} className='no-scrollbar'>
            {visibleChats.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                {search.trim() ? 'Ничего не найдено' : 'Чатов пока нет'}
              </div>
            )}
            {user?.canAccessTelegramClient !== false && (
              <div
                onClick={() => { setTgChatOpen(true); if (isMobile) setMobileView('chat'); }}
                title='Веб-версия Telegram (личный, только сотрудникам)'
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', cursor: 'pointer', background: tgChatOpen ? 'var(--bg-hover)' : 'transparent', borderBottom: '1px solid var(--border-color)' }}
              >
                <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#2AABEE', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 700, flexShrink: 0 }}>TG</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)' }}>Telegram Web</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Веб-версия Telegram · личный</div>
                </div>
                {tgUnread > 0 && (
                  <div style={{ marginLeft: 'auto', background: 'var(--accent-color)', color: '#fff', borderRadius: '50%', minWidth: 20, height: 20, fontSize: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px', flexShrink: 0 }}>{tgUnread}</div>
                )}
              </div>
            )}
            {visibleChats.map(chat => {
              const active = chat.id === selectedId;
              const name = chatDisplayName(chat, user?.id, canSeeAllSupport);
              return (
                <div key={chat.id}
                  onClick={() => { setTgChatOpen(false); setSelectedId(chat.id); if (isMobile) setMobileView('chat'); }}
                  style={{
                    display: 'flex', gap: 12, alignItems: 'center', padding: '11px 12px',
                    borderRadius: 12, marginBottom: 2, cursor: 'pointer',
                    background: active ? 'var(--bg-hover)' : 'transparent',
                  }}>
                  {chat.type === 'direct' ? (
                    <Avatar name={chat.members.find(m => m.user.id !== user?.id)?.user.name || '?'}
                      avatar={chat.members.find(m => m.user.id !== user?.id)?.user.avatar} size={48}
                      online={onlineIds.has(chat.members.find(m => m.user.id !== user?.id)?.user.id || '')} />
                  ) : chat.avatar ? (
                    <img src={chat.avatar} alt='' style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                  ) : (
                    <div style={{
                      width: 48, height: 48, borderRadius: '50%', flexShrink: 0, color: '#fff',
                      background: chat.type === 'support'
                        ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)'
                        : 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20,
                    }}>
                      {chat.type === 'support' ? '🛟' : '👥'}
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
                        <span style={{
                          fontSize: 15, fontWeight: 600, color: 'var(--text-primary)',
                          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        }}>
                          {name}
                        </span>
                        {chat.type === 'group' && activeGroupConfs[chat.id] && (
                          <span title='В группе идёт видеоконференция' style={{ display: 'inline-flex', alignItems: 'center', color: '#34c759', flexShrink: 0 }}>
                            <svg width='16' height='16' viewBox='0 0 24 24' fill='currentColor'>
                              <path d='M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z' />
                            </svg>
                          </span>
                        )}
                        {chat.myMutedUntil && new Date(chat.myMutedUntil) > new Date() && (
                          <span title='Уведомления выключены' style={{ fontSize: 11, flexShrink: 0 }}>🔕</span>
                        )}
                      </div>
                      {chat.lastMessage && (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>
                          {formatPreviewTime(chat.lastMessage.createdAt)}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 3 }}>
                      <span style={{
                        fontSize: 13, color: 'var(--text-secondary)',
                        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      }}>
                        {(() => {
                          const typers = typingByChat[chat.id];
                          if (typers && typers.length > 0) {
                            return (
                              <span style={{ color: 'var(--accent-color)' }}>
                                {chat.type === 'direct' ? 'печатает…' : `${typers.map(t => t.name).join(', ')} печатает…`}
                              </span>
                            );
                          }
                          return previewText(chat);
                        })()}
                      </span>
                      {chat.unreadCount > 0 && (
                        <span style={{
                          background: 'var(--accent-color)', color: '#fff', borderRadius: 10,
                          padding: '1px 7px', fontSize: 11, flexShrink: 0, fontWeight: 600,
                        }}>
                          {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                    <div style={{ position: 'relative' }}>
                    <button onClick={e => { e.stopPropagation(); setMuteFor(muteFor === chat.id ? null : chat.id); }}
                      title='Уведомления'
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13, padding: '4px 2px' }}>
                      ⋯
                    </button>
                    {muteFor === chat.id && (
                      <div style={{
                        position: 'absolute', right: 0, top: '100%', zIndex: 40, background: 'var(--bg-card)',
                        border: '1px solid var(--border-color)', borderRadius: 12, padding: '6px 0', minWidth: 160,
                        boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                      }}
                        onClick={e => e.stopPropagation()}>
                        <div style={{ padding: '6px 14px', fontSize: 12, color: 'var(--text-muted)' }}>Не беспокоить</div>
                        {MUTE_PRESETS.map(p => (
                          <div key={p.label} onClick={() => setMute(chat.id, p.until())} style={plusItem}>🔕 {p.label}</div>
                        ))}
                        <div onClick={() => setMute(chat.id, null)} style={plusItem}>🔔 Включить звук</div>
                        <div style={{ borderTop: '1px solid var(--border-color)', margin: '4px 0' }} />
                        <div onClick={() => doClearChat(chat, 'me')} style={plusItem}>🧹 Очистить у себя</div>
                        {chat.type !== 'global' && chat.type !== 'support' && chat.createdById === user?.id && (
                          <div onClick={() => doClearChat(chat, 'all')} style={plusItem}>🧹 Очистить для всех</div>
                        )}
                        {chat.type !== 'global' && chat.type !== 'support' && !(chat.type === 'group' && chat.createdById === user?.id) && (
                          <div onClick={() => doLeaveChat(chat)} style={plusItem}>🚪 Покинуть чат</div>
                        )}
                        {chat.type !== 'global' && chat.type !== 'support' && chat.createdById === user?.id && (
                          <div onClick={() => doDeleteChat(chat)} style={{ ...plusItem, color: '#ff3b30' }}>🗑 Удалить чат</div>
                        )}
                      </div>
                    )}
                    </div>
                    {(() => {
                      const lm = chat.lastMessage;
                      if (!lm || lm.authorId !== user?.id) return null;
                      const others = (chat.members || []).filter(m => m.user.id !== user?.id);
                      if (!others.length) return null;
                      const read = others.some(m => m.lastReadAt && new Date(m.lastReadAt).getTime() >= new Date(lm.createdAt).getTime());
                      return (
                        <span title={read ? 'Прочитано' : 'Отправлено'} style={{ fontSize: 12, lineHeight: 1, padding: '0 4px 2px', color: read ? '#53bdeb' : 'var(--text-muted)' }}>
                          {read ? '✓✓' : '✓'}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Правая колонка — выбранный чат */}
      {(!isMobile || mobileView === 'chat') && (
        <section style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {selected ? (
            <>
              {!tgChatOpen && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px',
                background: 'var(--bg-header)', borderBottom: '1px solid var(--border-color)', flexShrink: 0,
              }}>
                {isMobile && (
                  <button onClick={() => setMobileView('list')} aria-label='Назад к списку чатов'
                    style={{ background: 'none', border: 'none', fontSize: 22, lineHeight: 1, cursor: 'pointer', color: 'var(--text-primary)', padding: '4px 6px' }}>
                    ←
                  </button>
                )}
                {/* Клик по аватарке (картинке) чата открывает все файлы переписки;
                    информация о чате — по клику на имя в списке чатов */}
                <span onClick={openChatFiles} title='Файлы чата'
                  style={{ cursor: 'pointer', display: 'flex', flexShrink: 0, alignItems: 'center' }}>
                  {selected.type === 'direct' ? (
                    <Avatar name={selected.members.find(m => m.user.id !== user?.id)?.user.name || '?'}
                      avatar={selected.members.find(m => m.user.id !== user?.id)?.user.avatar} size={40}
                      online={onlineIds.has(selected.members.find(m => m.user.id !== user?.id)?.user.id || '')} />
                  ) : selected.avatar ? (
                    <img src={selected.avatar} alt='' style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                  ) : (
                    <div style={{
                      width: 40, height: 40, borderRadius: '50%', flexShrink: 0, color: '#fff',
                      background: selected.type === 'support'
                        ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)'
                        : 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17,
                    }}>
                      {selected.type === 'support' ? '🛟' : '👥'}
                    </div>
                  )}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div
                    onClick={selected.type === 'group' ? openChatFiles : undefined}
                    title={selected.type === 'group' ? 'Информация о группе' : undefined}
                    style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', cursor: selected.type === 'group' ? 'pointer' : 'default' }}>
                    {chatDisplayName(selected, user?.id, canSeeAllSupport)}
                  </div>
                  {(() => {
                    // «печатает…» живёт в шапке — рядом со статусом онлайн, а не под полем ввода
                    // В личных переписках имя не дублируем — оно уже в заголовке
                    const typingLabel = typingInRoom.length > 0
                      ? selected.type === 'direct'
                        ? 'печатает…'
                        : `${typingInRoom.map(t => t.name).join(', ')} ${typingInRoom.length === 1 ? 'печатает' : 'печатают'}…`
                      : null;
                    return (
                      <div style={{ fontSize: 12, color: typingLabel ? 'var(--accent-color)' : 'var(--text-muted)' }}>
                        {typingLabel
                          || (selected.type === 'direct'
                            ? (() => {
                                const peer = selected.members.find(m => m.user.id !== user?.id);
                                const role = peer?.roleName || '';
                                const lastSeen = onlineIds.has(peer?.user.id || '')
                                  ? 'онлайн'
                                  : formatLastSeen(peer?.user.lastActiveAt);
                                return `${role ? role + ' · ' : ''}${lastSeen}`;
                              })()
                            : selected.type === 'support'
                              ? 'ответим в ближайшее время'
                              : selected.type === 'global' && !meStaff
                                ? 'общий чат'
                                : pluralParticipants(selected.members.length))}
                      </div>
                    );
                  })()}
                </div>
                {selected.type === 'group' && (
                  <button
                    onClick={() => activeGroupConfs[selected.id]
                      ? joinActiveConference({ id: selected.id, title: chatDisplayName(selected, user?.id, canSeeAllSupport) })
                      : startConference({ id: selected.id, title: chatDisplayName(selected, user?.id, canSeeAllSupport) })}
                    title={activeGroupConfs[selected.id] ? 'Вступить в идущую конференцию' : 'Видеоконференция'}
                    style={{
                      marginLeft: 'auto', flexShrink: 0, display: 'flex', alignItems: 'center',
                      borderRadius: 8, cursor: 'pointer', padding: 4,
                      background: activeGroupConfs[selected.id] ? 'rgba(52,199,89,0.15)' : 'none',
                      border: 'none',
                      color: activeGroupConfs[selected.id] ? '#34c759' : 'var(--accent-color)',
                    }}>
                    <svg width='22' height='22' viewBox='0 0 24 24' fill='currentColor'>
                      <path d='M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z' />
                    </svg>
                  </button>
                )}
                {selected.type === 'direct' && (() => {
                  const peer = selected.members.find(m => m.user.id !== user?.id)?.user;
                  if (!peer) return null;
                  return (
                    <button
                      onClick={() => startCall({ id: peer.id, name: peer.name, avatar: peer.avatar }, 'video')}
                      title='Видеозвонок'
                      style={{
                        marginLeft: 'auto', flexShrink: 0, display: 'flex', alignItems: 'center',
                        background: 'none', border: 'none', cursor: 'pointer', padding: 4,
                        color: 'var(--accent-color)',
                      }}>
                      <svg width='22' height='22' viewBox='0 0 24 24' fill='currentColor'>
                        <path d='M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z' />
                      </svg>
                    </button>
                  );
                })()}
              </div>
              )}
              {selected.type === 'group' && activeGroupConfs[selected.id] && confPhase !== 'active' && (
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
                  padding: '8px 14px', background: 'rgba(52,199,89,0.12)', borderBottom: '1px solid var(--border-color)', flexShrink: 0,
                }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#34c759', display: 'inline-block', flexShrink: 0 }} />
                    <span>В группе идёт видеоконференция{activeGroupConfs[selected.id].participantCount > 0 ? ` · в звонке: ${activeGroupConfs[selected.id].participantCount}` : ''}</span>
                  </div>
                  <button type='button'
                    onClick={() => joinActiveConference({ id: selected.id, title: chatDisplayName(selected, user?.id, canSeeAllSupport) })}
                    style={{
                      background: 'var(--accent-color)', color: '#fff', border: 'none', borderRadius: 8,
                      padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
                    }}>
                    Вступить в конференцию
                  </button>
                </div>
              )}
              {tgChatOpen ? (
                <TelegramClient onClose={() => setTgChatOpen(false)} onUnread={setTgUnread} onActiveDialog={(id) => { tgActiveDialogRef.current = id; }} />
              ) : (
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <ChatRoom key={selected.id + ':' + (selected.members.find(m => m.user.id === user?.id)?.clearedAt || '')} chat={selected} wallpaper isStaff={meStaff} onlineIds={onlineIds} onChatEvent={handleRoomEvent} onUserClick={setUserInfo} onTypingChange={handleTypingChange} />
              </div>
              )}
            </>
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
              Выберите чат слева
            </div>
          )}
        </section>
      )}

      {/* Модалка создания чата / группы */}
      {newMode && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 100,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }} onClick={() => setNewMode(null)}>
          <div style={{
            background: 'var(--bg-card)', borderRadius: 14, padding: 18, width: '100%', maxWidth: 420,
            boxShadow: '0 16px 48px rgba(0,0,0,0.35)', maxHeight: '80vh', display: 'flex', flexDirection: 'column',
          }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
              {newMode === 'direct' ? 'Новый чат' : 'Новая группа'}
            </div>
            {newMode === 'group' && (
              <input autoFocus value={groupTitle} onChange={e => setGroupTitle(e.target.value)} placeholder='Название группы'
                style={{
                  width: '100%', padding: '9px 12px', borderRadius: 8, marginBottom: 10,
                  border: '1px solid var(--border-color)', background: 'var(--bg-input)',
                  color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box',
                }} />
            )}
            <div style={{ flex: 1, overflowY: 'auto', minHeight: 120 }} className='no-scrollbar'>
              {users.length === 0 && (
                <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 8 }}>Нет доступных пользователей</div>
              )}
              {users.map(u => (
                <label key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', cursor: 'pointer', fontSize: 14 }}>
                  <input
                    type={newMode === 'direct' ? 'radio' : 'checkbox'}
                    name='chat-member'
                    checked={picked.includes(u.id)}
                    onChange={() => {
                      if (newMode === 'direct') setPicked([u.id]);
                      else setPicked(prev => prev.includes(u.id) ? prev.filter(x => x !== u.id) : [...prev, u.id]);
                    }}
                  />
                  <Avatar name={u.name} avatar={u.avatar} size={32} />
                  <span style={{ color: 'var(--text-primary)' }}>{u.name}</span>
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button onClick={() => setNewMode(null)}
                style={{
                  background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-color)',
                  borderRadius: 8, padding: '8px 16px', cursor: 'pointer', fontSize: 14,
                }}>
                Отмена
              </button>
              <button onClick={createChat}
                disabled={!picked.length || (newMode === 'group' && !groupTitle.trim())}
                style={{
                  background: 'var(--accent-color)', color: '#fff', border: 'none', borderRadius: 8,
                  padding: '8px 16px', cursor: 'pointer', fontSize: 14,
                }}>
                {newMode === 'direct' ? 'Начать чат' : 'Создать группу'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Информация о чате */}
      {infoChat && (
        <ChatInfoModal
          chat={chats.find(c => c.id === infoChat.id) || infoChat}
          meId={user?.id}
          onlineIds={onlineIds}
          isAdmin={(user as any)?.role === 'admin'}
          isStaff={meStaff}
          onClose={() => setInfoChat(null)}
          onChanged={loadChats}
          onUserClick={u => setUserInfo(u)}
          onOpenDirect={openDirectWith}
        />
      )}

      {/* Модалка чата: вкладки «Пользователи» / «Файлы» */}
      {chatFilesOpen && selected && (
        <div onClick={() => setChatFilesOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: 540, maxWidth: '100%', maxHeight: '80vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-card)', borderRadius: 16, border: '1px solid var(--border-color)', boxShadow: '0 20px 60px rgba(0,0,0,0.3)', color: 'var(--text-primary)' }}>
            {selected.type === 'group' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px 10px' }}>
                <div style={{ position: 'relative', width: 58, height: 58, flexShrink: 0 }}>
                  {selected.avatar ? (
                    <img src={selected.avatar} alt='' style={{ width: 58, height: 58, borderRadius: '50%', objectFit: 'cover', display: 'block' }} />
                  ) : (
                    <div style={{ width: 58, height: 58, borderRadius: '50%', color: '#fff', background: 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 25 }}>👥</div>
                  )}
                  {selected.createdById === user?.id && (
                    <label title='Сменить аватар группы' style={{
                      position: 'absolute', right: -2, bottom: -2, width: 23, height: 23, borderRadius: '50%',
                      background: 'var(--accent-color)', color: '#fff', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', fontSize: 12, cursor: avatarUploading ? 'default' : 'pointer',
                      border: '2px solid var(--bg-card)', boxSizing: 'border-box', opacity: avatarUploading ? 0.6 : 1,
                    }}>
                      📷
                      <input type='file' accept='image/*' style={{ display: 'none' }} onChange={async e => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || avatarUploading) return;
                        setAvatarUploading(true);
                        try {
                          const uploaded = await api.uploads.upload(file, 'chat_avatar', selected.id, 'image');
                          await api.chat.updateChat(selected.id, { avatar: uploaded.path });
                          await loadChats();
                        } catch (err: any) {
                          window.alert('Не удалось сменить аватар группы: ' + (err?.message || 'ошибка'));
                        } finally {
                          setAvatarUploading(false);
                        }
                      }} />
                    </label>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {selected.createdById === user?.id ? (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input value={groupTitleDraft} maxLength={60} placeholder='Название группы'
                        onChange={e => setGroupTitleDraft(e.target.value)}
                        onKeyDown={async e => {
                          if (e.key !== 'Enter' || !groupTitleDraft.trim() || groupTitleSaving) return;
                          setGroupTitleSaving(true);
                          try { await api.chat.updateChat(selected.id, { title: groupTitleDraft.trim() }); await loadChats(); }
                          catch { window.alert('Не удалось изменить название группы'); }
                          finally { setGroupTitleSaving(false); }
                        }}
                        style={{ flex: 1, minWidth: 0, padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)', color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, outline: 'none' }} />
                      <button type='button'
                        disabled={groupTitleSaving || !groupTitleDraft.trim() || groupTitleDraft.trim() === (selected.title || '')}
                        onClick={async () => {
                          const next = groupTitleDraft.trim();
                          if (!next || next === (selected.title || '')) return;
                          setGroupTitleSaving(true);
                          try { await api.chat.updateChat(selected.id, { title: next }); await loadChats(); }
                          catch { window.alert('Не удалось изменить название группы'); }
                          finally { setGroupTitleSaving(false); }
                        }}
                        style={{ background: 'var(--accent-color)', border: 'none', color: '#fff', fontFamily: 'inherit', fontSize: 12, fontWeight: 600, padding: '7px 12px', borderRadius: 8, flexShrink: 0, cursor: 'pointer', opacity: (groupTitleSaving || !groupTitleDraft.trim() || groupTitleDraft.trim() === (selected.title || '')) ? 0.5 : 1 }}>
                        OK
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{chatDisplayName(selected, user?.id, canSeeAllSupport)}</div>
                  )}
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    {pluralParticipants(selected.members.length)}{selected.createdById === user?.id ? ' · вы создатель' : ''}
                  </div>
                </div>
              </div>
            )}
            <div style={{ padding: '14px 16px 0', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 18 }}>
                {(['users', 'files'] as const).map(t => (
                  <button key={t} onClick={() => {
                    setChatFilesTab(t);
                    // файлы подгружаются лениво — при первом переходе на вкладку
                    if (t === 'files' && chatFiles === null) {
                      setChatFiles([]);
                      api.chat.chatFiles(selected.id).then(setChatFiles).catch(() => setChatFiles(null));
                    }
                  }}
                    style={{
                      background: 'none', border: 'none', cursor: 'pointer', fontSize: 15, fontWeight: 700,
                      padding: '0 2px 12px', fontFamily: 'inherit',
                      color: chatFilesTab === t ? 'var(--text-primary)' : 'var(--text-muted)',
                      borderBottom: chatFilesTab === t ? '2px solid var(--accent, #2e7d6b)' : '2px solid transparent',
                    }}>
                    {t === 'users' ? 'Пользователи' : `Файлы${chatFiles && chatFiles.length ? ` (${chatFiles.length})` : ''}`}
                  </button>
                ))}
              </div>
              <button onClick={() => setChatFilesOpen(false)} title='Закрыть' style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: 'var(--text-muted)', padding: 4, marginBottom: 8 }}>✕</button>
            </div>
            <div style={{ overflowY: 'auto', padding: 8, minHeight: 180 }}>
              {chatFilesTab === 'users' && selected?.type === 'group' && selected.createdById === user?.id && inviteLinkUrl && (
                <div style={{ margin: '0 0 12px', padding: 10, borderRadius: 10, background: 'var(--bg-hover)', border: '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>Ссылка-приглашение в группу</div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input readOnly value={inviteLinkUrl} onFocus={e => e.currentTarget.select()}
                      style={{ flex: 1, minWidth: 0, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 12, outline: 'none' }} />
                    <button type='button' onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(inviteLinkUrl);
                      } catch {
                        const ta = document.createElement('textarea');
                        ta.value = inviteLinkUrl; document.body.appendChild(ta); ta.select();
                        try { document.execCommand('copy'); } catch { /* ignore */ }
                        document.body.removeChild(ta);
                      }
                      setInviteLinkCopied(true);
                      setTimeout(() => setInviteLinkCopied(false), 2000);
                    }} style={{ background: 'var(--accent-color)', border: 'none', color: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 600, padding: '7px 12px', borderRadius: 8, flexShrink: 0 }}>
                      {inviteLinkCopied ? 'Скопировано ✓' : 'Копировать'}
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
                    По ссылке можно вступить в группу без регистрации в CRM — нужно только указать имя.
                  </div>
                </div>
              )}
              {chatFilesTab === 'users' && selected?.type === 'group' && selected.createdById === user?.id && (
                <div style={{ margin: '0 0 6px' }}>
                  {!addMemberOpen ? (
                    <button
                      type='button'
                      onClick={() => openAddMember()}
                      style={{ padding: '5px 10px', borderRadius: 8, border: '1px dashed var(--border-color)', background: 'transparent', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer', width: '100%' }}
                    >+ Добавить участника</button>
                  ) : (
                    <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 6 }}>
                      <input
                        autoFocus
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder='Поиск по имени…'
                        style={{ width: '100%', boxSizing: 'border-box', padding: '6px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-primary)', fontSize: 13, outline: 'none' }}
                      />
                      <div style={{ maxHeight: 180, overflowY: 'auto', marginTop: 4 }}>
                        {memberCandidates.length === 0 && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px' }}>Все пользователи уже в группе</div>
                        )}
                        {memberCandidates.map((u) => (
                          <div
                            key={u.id}
                            onClick={() => addMember(u.id)}
                            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 2px', cursor: 'pointer', borderRadius: 6 }}
                          >
                            <Avatar name={u.name} avatar={u.avatar} size={28} />
                            <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {chatFilesTab === 'users' ? (
                (() => {
                  const members = (selected.members || []).filter(m => m.user.id !== user?.id);
                  if (!members.length) {
                    return <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Нет участников</div>;
                  }
                  // Группировка по ролям: название — role.label из настроек ролей,
                  // порядок групп — по sortOrder роли (как в админке ролей);
                  // «Без роли» — в конец. Внутри группы онлайн первыми, далее по имени
                  const groups = new Map<string, { members: typeof members; sort: number; color?: string }>();
                  for (const m of members) {
                    // Внешние гости по ссылке отсутствуют в общем списке пользователей CRM — выводим их отдельной группой
                    const isGuestMember = !usersMap[m.user.id] && m.user.id !== user?.id;
                    const r = usersMap[m.user.id]?.role;
                    const roleName = isGuestMember ? 'Гости группы' : (r?.label || r?.name || 'Без роли');
                    if (!groups.has(roleName)) groups.set(roleName, { members: [], sort: isGuestMember ? 10000 : (typeof r?.sortOrder === 'number' ? r.sortOrder : 9999), color: r?.color });
                    groups.get(roleName)!.members.push(m);
                  }
                  return [...groups.entries()]
                    .sort((a, b) => a[1].sort - b[1].sort || a[0].localeCompare(b[0], 'ru'))
                    .flatMap(([roleName, g]) => {
                    const sorted = [...g.members].sort((a, b) =>
                      Number(onlineIds.has(b.user.id)) - Number(onlineIds.has(a.user.id)) || a.user.name.localeCompare(b.user.name, 'ru'));
                    return [
                      <div key={`h:${roleName}`} style={{ padding: '10px 10px 4px', fontSize: 11, fontWeight: 700, color: g.color || 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                        {roleName} · {sorted.length}
                      </div>,
                      ...sorted.map(m => {
                        const u = usersMap[m.user.id] || {};
                        const online = onlineIds.has(m.user.id);
                        return (
                          <div key={m.user.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10 }}>
                            <Avatar name={m.user.name} avatar={m.user.avatar} size={40} online={online} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.user.name}</div>
                            </div>
                            <div style={{ fontSize: 11, color: online ? '#4cd964' : 'var(--text-muted)', flexShrink: 0 }}>
                              {online ? 'онлайн' : formatLastSeen(u.lastActiveAt || m.user.lastActiveAt || userActivity[m.user.id])}
                            </div>
                            {selected?.type === 'group' && selected.createdById === user?.id && (
                              <button
                                type='button'
                                title='Удалить из группы'
                                onClick={() => removeMember(m.user.id, m.user.name)}
                                style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', flexShrink: 0 }}
                              >✕</button>
                            )}
                          </div>
                        );
                      }),
                    ];
                  });
                })()
              ) : chatFiles === null ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Загрузка файлов…</div>
              ) : chatFiles.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Файлов в чате пока нет</div>
              ) : (() => {
                // Медиа (картинки/видео/аудио) открываются в слайдере с пролистыванием
                const media = chatFiles
                  .filter(f => f.mimeType?.startsWith('image/') || f.mimeType?.startsWith('video/') || f.mimeType?.startsWith('audio/'))
                  .map(f => ({
                    id: f.id, path: f.path, originalName: f.originalName,
                    kind: (f.mimeType?.startsWith('video/') ? 'video' : f.mimeType?.startsWith('audio/') ? 'audio' : 'image') as 'image' | 'video' | 'audio',
                  }));
                return chatFiles.map(f => {
                  const isImage = f.mimeType?.startsWith('image/');
                  const isVideo = f.mimeType?.startsWith('video/');
                  const isAudio = f.mimeType?.startsWith('audio/');
                  const icon = isImage ? '🖼️' : isVideo ? '🎥' : isAudio ? '🎵' : '📎';
                  const size = f.size > 1048576 ? `${(f.size / 1048576).toFixed(1)} МБ` : f.size > 1024 ? `${Math.round(f.size / 1024)} КБ` : `${f.size} Б`;
                  const open = (e: React.MouseEvent) => {
                    e.preventDefault();
                    // Медиа — слайдер, остальное — в новой вкладке как раньше
                    if (isImage || isVideo || isAudio) {
                      const idx = media.findIndex(m => m.id === f.id);
                      if (idx >= 0) setChatFilesViewer({ items: media, index: idx });
                    } else {
                      window.open(f.path, '_blank');
                    }
                  };
                  return (
                    <a key={f.id} href={f.path} onClick={open} title={isImage || isVideo || isAudio ? 'Смотреть в слайдере' : 'Открыть файл'}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, textDecoration: 'none', color: 'var(--text-primary)' }}>
                      <span style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 10, overflow: 'hidden', background: 'rgba(127,127,127,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20 }}>
                        {isImage ? (
                          <img src={f.path} alt='' loading='lazy' style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : isVideo ? (
                          <video src={f.path} muted preload='metadata' style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          icon
                        )}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.originalName}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{size} · {new Date(f.createdAt).toLocaleString('ru-RU')} · {f.author?.name || '—'}</div>
                      </div>
                    </a>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Слайдер медиа из «Файлов чата»: картинки, видео и голосовые */}
      {chatFilesViewer && (
        <ChatImageViewer
          images={chatFilesViewer.items}
          index={chatFilesViewer.index}
          onClose={() => setChatFilesViewer(null)}
        />
      )}

      {/* Карточка пользователя */}
      {userInfo && (
        <UserInfoModal user={userInfo} meId={user?.id} onlineIds={onlineIds} lastSeenAt={userActivity[userInfo.id]} onClose={() => setUserInfo(null)} onOpenDirect={openDirectWith} />
      )}
    </div>
  );
}

const plusItem: React.CSSProperties = {
  padding: '9px 16px', fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap', color: 'var(--text-primary)',
};

// Модалка «Информация о чате»: участники, переименование группы, добавление/удаление участников
function ChatInfoModal({ chat, meId, isAdmin, isStaff, onlineIds, onClose, onChanged, onUserClick, onOpenDirect }: {
  chat: ChatSummary;
  meId?: string;
  onlineIds?: Set<string>;
  isAdmin?: boolean;
  isStaff?: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onUserClick: (u: { id: string; name: string; avatar?: string }) => void;
  onOpenDirect: (userId: string) => Promise<void>;
}) {
  const isCreator = chat.createdById === meId;
  // Аватар группы меняет только её создатель; общий чат — админ
  const canChangeAvatar = (chat.type === 'group' && isCreator) || (chat.type === 'global' && isAdmin);
  const [title, setTitle] = useState(chat.title || '');
  const [users, setUsers] = useState<User[]>([]);
  const [addId, setAddId] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [inviteCopied, setInviteCopied] = useState(false);

  useEffect(() => {
    if (chat.type !== 'group' || !isCreator) return;
    api.chat.inviteLink(chat.id)
      .then(r => setInviteUrl(window.location.origin + r.path))
      .catch(() => {});
  }, [chat.id, chat.type, isCreator]);

  useEffect(() => {
    api.users.list().then(all => setUsers(all.filter(u => {
      const role = typeof u.role === 'string' ? null : u.role;
      return role?.canAccessChat !== false;
    }))).catch(() => {});
  }, []);

  const memberIds = chat.members.map(m => m.user.id);
  const candidates = users.filter(u => !memberIds.includes(u.id));

  const saveTitle = async () => {
    if (!title.trim() || title.trim() === chat.title) return;
    try { await api.chat.updateChat(chat.id, { title: title.trim() }); await onChanged(); } catch { /* тихо */ }
  };
  const addMember = async () => {
    if (!addId) return;
    try { await api.chat.updateChat(chat.id, { addMemberIds: [addId] }); setAddId(''); await onChanged(); } catch { /* тихо */ }
  };
  const removeMember = async (id: string) => {
    try { await api.chat.updateChat(chat.id, { removeMemberIds: [id] }); await onChanged(); } catch { /* тихо */ }
  };

  return (
    <div style={overlay} onClick={onClose}>
      <div style={box} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, position: 'relative' }}>
          {chat.type === 'direct' ? (
            <Avatar name={chat.members.find(m => m.user.id !== meId)?.user.name || '?'} avatar={chat.members.find(m => m.user.id !== meId)?.user.avatar} size={52} />
          ) : chat.avatar ? (
            <img src={chat.avatar} alt='' style={{ width: 52, height: 52, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
          ) : (
            <div style={{
              width: 52, height: 52, borderRadius: '50%', color: '#fff', flexShrink: 0,
              background: chat.type === 'support' ? 'linear-gradient(135deg, #34c759 0%, #248a3d 100%)' : 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
            }}>{chat.type === 'support' ? '🛟' : '👥'}</div>
          )}
          {canChangeAvatar && (
            <>
              <label title='Сменить аватар группы' style={{
                position: 'absolute', left: 34, top: 32, width: 22, height: 22, borderRadius: '50%',
                background: 'var(--accent-color)', color: '#fff', display: 'flex', alignItems: 'center',
                justifyContent: 'center', fontSize: 12, cursor: 'pointer',
              }}>
                📷
                <input type='file' accept='image/*' style={{ display: 'none' }} onChange={async e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const uploaded = await api.uploads.upload(file, 'chat_avatar', chat.id, 'image');
                    await api.chat.updateChat(chat.id, { avatar: uploaded.path });
                    await onChanged();
                  } catch (e: any) {
                    window.alert('Не удалось сменить аватар: ' + (e?.message || 'ошибка'));
                  }
                }} />
              </label>
            </>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            {chat.type === 'group' && isCreator ? (
              <div style={{ display: 'flex', gap: 6 }}>
                <input value={title} onChange={e => setTitle(e.target.value)} maxLength={60}
                  style={{ ...input, marginBottom: 0, flex: 1 }} />
                <button onClick={saveTitle} disabled={!title.trim()} style={btnPrimary}>OK</button>
              </div>
            ) : (
              <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>{chatDisplayName(chat, meId)}</div>
            )}
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {chat.type === 'direct' ? 'личный чат' : chat.type === 'support' ? 'поддержка WeLANS' : chat.type === 'global' && !isStaff ? 'общий чат' : `${chat.members.length} участников`}
            </div>
          </div>
        </div>

        {chat.type === 'group' && isCreator && inviteUrl && (
          <div style={{ marginBottom: 14, padding: 10, borderRadius: 10, background: 'var(--bg-hover)', border: '1px solid var(--border-color)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>Ссылка-приглашение в группу</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input readOnly value={inviteUrl} onFocus={e => e.currentTarget.select()}
                style={{ ...input, marginBottom: 0, flex: 1, fontSize: 12 }} />
              <button type='button' onClick={async () => {
                try {
                  await navigator.clipboard.writeText(inviteUrl);
                } catch {
                  const ta = document.createElement('textarea');
                  ta.value = inviteUrl; document.body.appendChild(ta); ta.select();
                  try { document.execCommand('copy'); } catch { /* ignore */ }
                  document.body.removeChild(ta);
                }
                setInviteCopied(true);
                setTimeout(() => setInviteCopied(false), 2000);
              }} style={btnPrimary}>{inviteCopied ? 'Скопировано ✓' : 'Копировать'}</button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
              По ссылке можно вступить без регистрации в CRM, указав своё имя.
            </div>
          </div>
        )}
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 }}>УЧАСТНИКИ</div>
        <div style={{ maxHeight: 260, overflowY: 'auto', marginBottom: 10 }} className='no-scrollbar'>
          {chat.members.map(m => (
            <div key={m.user.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 2px' }}>
              <span onClick={() => { onClose(); onUserClick(m.user); }} style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                <Avatar name={m.user.name} avatar={m.user.avatar} size={34} online={onlineIds?.has(m.user.id)} />
                <span style={{ fontSize: 14, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {m.user.name}{m.user.id === meId ? ' (вы)' : ''}
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>
                    {onlineIds?.has(m.user.id) ? 'онлайн' : ''}
                  </span>
                </span>
              </span>
              {chat.type === 'group' && isCreator && m.user.id !== meId && (
                <button onClick={() => removeMember(m.user.id)} title='Удалить из группы'
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ff3b30', fontSize: 15 }}>✕</button>
              )}
            </div>
          ))}
        </div>

        {chat.type === 'group' && isCreator && candidates.length > 0 && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            <select value={addId} onChange={e => setAddId(e.target.value)} style={{ ...input, marginBottom: 0, flex: 1 }}>
              <option value=''>Добавить участника…</option>
              {candidates.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <button onClick={addMember} disabled={!addId} style={btnPrimary}>Добавить</button>
          </div>
        )}

        {chat.type === 'direct' && (
          <button onClick={() => onOpenDirect(chat.members.find(m => m.user.id !== meId)?.user.id || '')} style={{ ...btnSecondary, width: '100%', marginBottom: 8 }}>
            ✉️ Написать сообщение
          </button>
        )}
        <button onClick={onClose} style={{ ...btnSecondary, width: '100%' }}>Закрыть</button>
      </div>
    </div>
  );
}

// Карточка пользователя
function UserInfoModal({ user, meId, onlineIds, lastSeenAt, onClose, onOpenDirect }: {
  user: { id: string; name: string; avatar?: string };
  meId?: string;
  onlineIds?: Set<string>;
  lastSeenAt?: string;
  onClose: () => void;
  onOpenDirect: (userId: string) => Promise<void>;
}) {
  const { startCall } = useCall();
  const [details, setDetails] = useState<User | null>(null);
  useEffect(() => {
    api.users.list().then(all => setDetails(all.find(u => u.id === user.id) || null)).catch(() => {});
  }, [user.id]);

  const roleName = details && typeof details.role !== 'string' && details.role ? ((details.role as any).label || (details.role as any).name || '') : '';

  return (
    <div style={overlay} onClick={onClose}>
      <div style={{ ...box, maxWidth: 340, textAlign: 'center' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
          <Avatar name={user.name} avatar={user.avatar} size={84} />
        </div>
        <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>{user.name}</div>
        {roleName && <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 4 }}>{roleName}</div>}
        {(details as any)?.phone && <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 4 }}>📞 {(details as any).phone}</div>}
        <div style={{ fontSize: 13, color: onlineIds?.has(user.id) ? '#4cd964' : 'var(--text-muted)', marginBottom: 4 }}>
          {onlineIds?.has(user.id) ? '🟢 онлайн' : formatLastSeen(lastSeenAt)}
        </div>
        {user.id !== meId && (
          <>
            <button onClick={() => onOpenDirect(user.id)} style={{ ...btnPrimary, width: '100%', marginTop: 12 }}>✉️ Написать сообщение</button>
            <button
              onClick={() => { onClose(); startCall({ id: user.id, name: user.name, avatar: user.avatar }, 'video'); }}
              style={{ ...btnPrimary, width: '100%', marginTop: 8 }}>
              📹 Видеозвонок
            </button>
          </>
        )}
        <button onClick={onClose} style={{ ...btnSecondary, width: '100%', marginTop: 8 }}>Закрыть</button>
      </div>
    </div>
  );
}

const overlay: React.CSSProperties = {
  position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 100,
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
};
const box: React.CSSProperties = {
  background: 'var(--bg-card)', borderRadius: 14, padding: 18, width: '100%', maxWidth: 400,
  boxShadow: '0 16px 48px rgba(0,0,0,0.35)', maxHeight: '85vh', overflowY: 'auto',
};
const input: React.CSSProperties = {
  padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border-color)',
  background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 14, outline: 'none', boxSizing: 'border-box',
};
const btnPrimary: React.CSSProperties = {
  background: 'var(--accent-color)', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 16px',
  cursor: 'pointer', fontSize: 14, flexShrink: 0,
};
const btnSecondary: React.CSSProperties = {
  background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-color)',
  borderRadius: 8, padding: '9px 16px', cursor: 'pointer', fontSize: 14,
};
