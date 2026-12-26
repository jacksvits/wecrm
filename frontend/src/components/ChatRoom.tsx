import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { useIsMobile } from '../hooks/useIsMobile';
import { Avatar } from './Avatar';
import { LinkifyText } from './LinkifyText';
import { ChatImageViewer } from './ChatImageViewer';
import { EmojiPicker } from './EmojiPicker';
import { LottieSticker } from './LottieSticker';
import { VideoNoteRecorder } from './VideoNoteRecorder';
import { VideoNotePlayer } from './GlobalChat';
import { useRealtime } from '../hooks/useRealtime';
import { startViewingChatRoom } from '../lib/notificationSuppress';
import { isMobileKeyboard, shouldSendOnEnter } from '../lib/keyboard';
import type { ChatMessage, ChatSummary, ChatRead, FileAttachment, Task } from '../types';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

// Контурные SVG-иконки композера (Lucide-style) — рисуются в цвет кнопки отправки
const svgIcon = (path: React.ReactNode) => (
  <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>{path}</svg>
);
const IconPoll = () => svgIcon(<><line x1='18' y1='20' x2='18' y2='10'/><line x1='12' y1='20' x2='12' y2='4'/><line x1='6' y1='20' x2='6' y2='14'/></>);
const IconMic = () => svgIcon(<><path d='M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z'/><path d='M19 10v2a7 7 0 0 1-14 0v-2'/><line x1='12' y1='19' x2='12' y2='23'/><line x1='8' y1='23' x2='16' y2='23'/></>);
const IconVideoNote = () => svgIcon(<><circle cx='12' cy='12' r='10'/><polygon points='10 8 16 12 10 16 10 8' fill='currentColor' stroke='none'/></>);
const IconSend = () => svgIcon(<><line x1='22' y1='2' x2='11' y2='13'/><polygon points='22 2 15 22 11 13 2 9 22 2'/></>);

interface ChatRoomProps {
  chat: ChatSummary; // мета комнаты (участники, закреп, mute)
  wallpaper?: boolean;
  onChatEvent?: (event: { type: 'message' | 'edited' | 'poll' | 'pinned'; chatId: string; message?: ChatMessage; pinnedMessage?: ChatSummary['pinnedMessage'] }) => void;
  onReadsChange?: (chatId: string, reads: ChatRead[]) => void;
  onUserClick?: (user: { id: string; name: string; avatar?: string }) => void;
  // Передали состояние набора в шапку чата — тогда строка «печатает…» над
  // композером не рисуется (используется на /chat; панель поддержки без
  // пропса продолжает показывать индикатор снизу)
  onTypingChange?: (typing: { id: string; name: string }[]) => void;
  isStaff?: boolean;
  onlineIds?: Set<string>;
}

const PAGE_SIZE = 10;
const TYPING_TTL_MS = 3000;

// Формат времени сообщения: «05.10.2026 13:23»
const formatTime = (date: string) => {
  const d = new Date(date);
  return `${d.toLocaleDateString('ru')} ${d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}`;
};

// Метка разделителя дня: «Сегодня», «Вчера», «12 ноября»
const formatDayLabel = (date: string) => {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(d, today)) return 'Сегодня';
  if (sameDay(d, yesterday)) return 'Вчера';
  return d.toLocaleDateString('ru', { day: 'numeric', month: 'long' });
};

// Служебное сообщение о звонке — текст от лица текущего пользователя
function callMessageText(msg: ChatMessage, isMe: boolean): string {
  const typeWord = msg.callType === 'video' ? 'видеозвонок' : 'звонок';
  const icon = msg.callType === 'video' ? '📹' : '📞';
  const dirWord = isMe ? 'Исходящий' : 'Входящий';
  const fmt = (sec: number) => `${Math.floor(sec / 60)} мин ${sec % 60} сек`;
  switch (msg.callStatus) {
    case 'ended':
      return `${icon} ${dirWord} ${typeWord} · ${fmt(msg.callDurationSec || 0)}`;
    case 'missed':
      return isMe ? `📵 Пропущенный исходящий ${typeWord}` : `📵 Пропущенный входящий ${typeWord}`;
    case 'rejected':
      return isMe ? `📵 ${typeWord} отклонён абонентом` : `📵 Отклонён входящий ${typeWord}`;
    case 'cancelled':
      return isMe ? `📵 Отменён исходящий ${typeWord}` : `📵 Пропущенный входящий ${typeWord}`;
    case 'busy':
      return isMe ? `📵 Абонент занят` : `📵 Звонок прерван: вы заняты`;
    default:
      return msg.content;
  }
}

export function ChatRoom({ chat, wallpaper, onChatEvent, onReadsChange, onUserClick, onTypingChange, isStaff, onlineIds }: ChatRoomProps) {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [isDark] = useState(() => localStorage.getItem('darkTheme') === 'true');

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [reads, setReads] = useState<ChatRead[]>([]);
  const [loading, setLoading] = useState(true);
  // Модальный просмотр изображений со слайдами (ChatImageViewer)
  const [imageViewer, setImageViewer] = useState<{ images: { id: string; path: string; originalName?: string }[]; index: number } | null>(null);
  // Панель эмодзи/стикеров (кнопка слева от микрофона)
  const [emojiOpen, setEmojiOpen] = useState(false);
  // Наборы стикеров для панели
  const [stickerPacks, setStickerPacks] = useState<any[]>([]);
  useEffect(() => {
    if (!emojiOpen) return;
    api.stickers.list().then(setStickerPacks).catch(() => {});
  }, [emojiOpen]);

  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [text, setText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [pendingAttachments, setPendingAttachments] = useState<FileAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sendingAttachment, setSendingAttachment] = useState<'' | 'voice' | 'video'>('');
  const [sending, setSending] = useState(false);
  const [showReactsFor, setShowReactsFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [pinnedDismissed, setPinnedDismissed] = useState(false);

  // «Печатает…»
  const [typingUsers, setTypingUsers] = useState<Array<{ id: string; name: string; until: number }>>([]);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  // Сообщаем родителю (шапке чата), кто сейчас печатает
  useEffect(() => {
    onTypingChange?.(typingUsers.map(t => ({ id: t.id, name: t.name })));
  }, [typingUsers, onTypingChange]);

  // Упоминания
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIds, setMentionIds] = useState<string[]>([]);

  // Модалки
  const [pollComposer, setPollComposer] = useState<{ question: string; options: string[]; multiple: boolean } | null>(null);
  const [forwardFor, setForwardFor] = useState<ChatMessage | null>(null);
  const [forwardTargets, setForwardTargets] = useState<string[]>([]);
  const [forwardChats, setForwardChats] = useState<ChatSummary[]>([]);
  const [reminderFor, setReminderFor] = useState<ChatMessage | null>(null);
  const [reminderAt, setReminderAt] = useState<string>('');
  const [taskPickerOpen, setTaskPickerOpen] = useState(false);
  const [taskList, setTaskList] = useState<Task[]>([]);
  const [taskFilter, setTaskFilter] = useState('');

  // Голосовые сообщения
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Видеокружки
  const [videoReplyFor, setVideoReplyFor] = useState<ChatMessage | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const skipNextScroll = useRef(false);
  const readTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);

  // Закрытие меню сообщения и панели реакций по клику вне них
  useEffect(() => {
    if (!menuFor && !showReactsFor) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.('[data-msg-actions]')) {
        setMenuFor(null);
        setShowReactsFor(null);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuFor, showReactsFor]);

  // Участники чата (кроме меня) — для упоминаний и галочек
  const members = chat.members.map(m => m.user).filter(u => u.id !== user?.id);
  const othersCount = members.length;

  // Прочтения собеседниками для исходящего сообщения
  const readByOthers = useCallback((msg: ChatMessage) => {
    return members.filter(m => {
      const r = reads.find(x => x.userId === m.id);
      return r && new Date(r.lastReadAt) >= new Date(msg.createdAt);
    });
  }, [members, reads]);

  // Загрузка сообщений
  const load = useCallback(async (beforeId?: string) => {
    if (beforeId) skipNextScroll.current = true; // подгрузка истории вверх — не скроллить вниз
    try {
      const data = await api.chat.messages(chat.id, beforeId);
      if (beforeId) {
        setMessages(prev => [...data.messages, ...prev]);
      } else {
        setMessages(data.messages);
      }
      setHasMore(data.hasMore);
      setReads(data.reads);
    } catch { /* тихо */ }
    setLoading(false);
  }, [chat.id]);

  useEffect(() => {
    setLoading(true);
    setMessages([]);
    setPinnedDismissed(false);
    setMentionIds([]);
    setText('');
    setReplyTo(null);
    setEditing(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id]);

  // SSE: новые сообщения, правки, реакции, опросы, pin, прочтения, typing
  const handleSse = useCallback((event: any) => {
      const a = event.action;
      if (a === 'new_message' && event.message?.chatId === chat.id) {
        const m = event.message;
        setMessages(prev => prev.some(x => x.id === m.id) ? prev : [...prev, m]);
        onChatEvent?.({ type: 'message', chatId: chat.id, message: m });
        scheduleMarkRead();
      } else if (a === 'delete_message' && event.chatId === chat.id) {
        setMessages(prev => prev.map(x => (x.id === event.messageId ? { ...x, deletedAt: new Date().toISOString(), content: '[удалено]' } : x)));
      } else if ((a === 'edit_message' || a === 'update_reaction' || a === 'update_poll') && event.message?.chatId === chat.id) {
        setMessages(prev => prev.map(x => (x.id === event.message.id ? { ...event.message } : x)));
        if (a === 'edit_message') onChatEvent?.({ type: 'edited', chatId: chat.id, message: event.message });
        if (a === 'update_poll') onChatEvent?.({ type: 'poll', chatId: chat.id, message: event.message });
      } else if (a === 'chat_pinned' && event.chatId === chat.id) {
        onChatEvent?.({ type: 'pinned', chatId: chat.id, pinnedMessage: event.pinnedMessage });
        setPinnedDismissed(false);
      } else if (a === 'chat_read' && event.chatId === chat.id) {
        setReads(prev => {
          const next = prev.filter(r => r.userId !== event.userId);
          next.push({ userId: event.userId, lastReadAt: event.lastReadAt });
          onReadsChange?.(chat.id, next);
          return next;
        });
      } else if (a === 'chat_typing' && event.chatId === chat.id) {
        const u = event.user;
        if (!u || u.id === user?.id) return;
        setTypingUsers(prev => [...prev.filter(t => t.id !== u.id), { id: u.id, name: u.name, until: Date.now() + TYPING_TTL_MS }]);
        if (typingTimers.current[u.id]) clearTimeout(typingTimers.current[u.id]);
        typingTimers.current[u.id] = setTimeout(() => {
          setTypingUsers(prev => prev.filter(t => t.id !== u.id));
        }, TYPING_TTL_MS);
      }
    // onChatEvent/onReadsChange — в deps: иначе handleSse навсегда держит первую
    // версию пропа со старым selectedId родителя и пилюля списка чатов растёт,
    // когда сообщение приходит в открытую на экране комнату
    }, [chat.id, user?.id, onChatEvent, onReadsChange]);
  useRealtime(['chat'], handleSse);

  // «Смотрю этот чат на экране»: регистрация для пилюль меню + heartbeat на
  // сервер — пока комната открыта, сервер не шлёт по ней push-уведомления
  useEffect(() => {
    const stopViewing = startViewingChatRoom(chat.id);
    const ping = () => api.chat.viewing(chat.id).catch(() => {});
    ping();
    const timer = setInterval(ping, 25_000);
    return () => {
      clearInterval(timer);
      stopViewing();
      api.chat.viewing(null).catch(() => {});
    };
  }, [chat.id]);

  // Автопрочтение открытого чата (по фокусу окна, с задержкой)
  const scheduleMarkRead = useCallback(() => {
    if (readTimer.current) clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => {
      if (document.visibilityState === 'visible') {
        api.chat.markChatRead(chat.id).then((r: any) => {
          setReads(prev => {
            const next = prev.filter(x => x.userId !== user?.id);
            next.push({ userId: user?.id || '', lastReadAt: r.lastReadAt });
            onReadsChange?.(chat.id, next);
            return next;
          });
        }).catch(() => {});
      }
    }, 1200);
  }, [chat.id, user?.id]);

  useEffect(() => {
    if (!loading && messages.length) scheduleMarkRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, loading]);

  // Автоскролл к последнему сообщению (но не при подгрузке старых)
  useEffect(() => {
    if (skipNextScroll.current) { skipNextScroll.current = false; return; }
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length]);

  // Подгрузка старых сообщений
  const handleScroll = () => {
    const el = scrollRef.current;
    if (el && el.scrollTop === 0 && hasMore && !loading && messages.length) {
      load(messages[0].id);
    }
  };

  // Действия
  const handleReact = async (messageId: string, emoji: string) => {
    setShowReactsFor(null);
    try { await api.chat.react(messageId, emoji); } catch { /* тихо */ }
  };

  const handlePin = async (msg: ChatMessage) => {
    setMenuFor(null);
    try { await api.chat.pinMessage(chat.id, msg.id); } catch { /* тихо */ }
  };

  const handleEditStart = (msg: ChatMessage) => {
    setMenuFor(null);
    setEditing(msg);
    setText(msg.content);
  };

  const handleEditSave = async () => {
    if (!editing || !text.trim()) return;
    try {
      await api.chat.editMessage(chat.id, editing.id, text.trim());
      setEditing(null);
      setText('');
    } catch { /* тихо */ }
  };

  const handleDelete = async (msg: ChatMessage) => {
    setMenuFor(null);
    setMessages(prev => prev.map(x => (x.id === msg.id ? { ...x, deletedAt: new Date().toISOString(), content: '[удалено]' } : x)));
    try { await api.chat.delete(msg.id); } catch { /* тихо */ }
  };

  const openTaskPicker = async () => {
    setTaskPickerOpen(true);
    setTaskFilter('');
    try {
      // Все задачи кроме неактивных (Завершена, СПАМ)
      const all = await api.tasks.list();
      setTaskList((all || []).filter(t => t.status !== 'cancelled' && t.status !== 'spam'));
    } catch { setTaskList([]); }
  };

  const sendTaskMessage = async (t: Task) => {
    setTaskPickerOpen(false);
    try {
      await api.chat.sendTo(chat.id, { content: `#${t.ticketNumber ?? t.id} ${t.title}` });
    } catch (e: any) {
      window.alert('Не удалось отправить: ' + (e?.message || 'ошибка'));
    }
  };

  const openForward = async (msg: ChatMessage) => {
    setMenuFor(null);
    setForwardFor(msg);
    setForwardTargets([]);
    try { setForwardChats((await api.chat.chats()).filter(c => c.id !== chat.id)); } catch { setForwardChats([]); }
  };

  const doForward = async () => {
    if (!forwardFor || !forwardTargets.length) return;
    try {
      await api.chat.forwardMessage(chat.id, forwardFor.id, forwardTargets);
      setForwardFor(null);
    } catch { /* тихо */ }
  };

  const doTaskFromMessage = async (msg: ChatMessage) => {
    setMenuFor(null);
    try {
      const { taskId } = await api.chat.messageToTask(chat.id, msg.id);
      navigate(`/tasks/${taskId}`);
    } catch { /* тихо */ }
  };

  const openReminder = (msg: ChatMessage) => {
    setMenuFor(null);
    setReminderFor(msg);
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    setReminderAt(d.toISOString().slice(0, 16));
  };

  const doReminder = async () => {
    if (!reminderFor || !reminderAt) return;
    const plain = reminderFor.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const title = (plain.length > 80 ? plain.slice(0, 80) + '…' : plain) || 'Напоминание из чата';
    try {
      await api.reminders.create({
        title,
        content: `Из чата «${chatTitle(chat)}»:\n\n${reminderFor.content}`,
        remindAt: new Date(reminderAt).toISOString(),
      });
      setReminderFor(null);
    } catch { /* тихо */ }
  };

  // Голосование в опросе
  const handleVote = async (optionId: string) => {
    try { await api.chat.votePoll(optionId); } catch { /* тихо */ }
  };

  const jumpToMessage = (m: ChatMessage) => {
    const el = document.getElementById(`chat-msg-${m.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.style.transition = 'background 0s';
      el.style.background = 'var(--bg-hover)';
      setTimeout(() => { el.style.background = ''; }, 1200);
    } else {
      // Сообщения нет в загруженной истории — используем как контекст (ответ)
      setReplyTo(m);
    }
  };

  // Отправка стикера: файл уже лежит в /uploads/stickers/… — прогоняем его
  // через обычный пайплайн вложений и шлём как сообщение с одной картинкой
  const sendSticker = async (path: string) => {
    setEmojiOpen(false);
    try {
      const isTgs = path.toLowerCase().endsWith('.tgs');
      const blob = await fetch(path).then(r => r.blob());
      const name = decodeURIComponent(path.split('/').pop() || (isTgs ? 'sticker.tgs' : 'sticker.webp'));
      const file = new File([blob], name, { type: blob.type || (isTgs ? 'application/gzip' : 'image/webp') });
      const uploaded = await api.uploads.upload(file, 'chat', 'new', isTgs ? 'file' : 'image');
      await doSend([uploaded.id], '', true); // без подписи — frameless-отображение в чате
    } catch { /* тихо */ }
  };

  const uploadStickerPack = (title: string, files: File[]) => {
    api.stickers.upload(title, files)
      .then(() => api.stickers.list().then(setStickerPacks))
      .catch(() => {});
  };

  const deleteStickerPack = (id: string) => {
    api.stickers.remove(id)
      .then(() => api.stickers.list().then(setStickerPacks))
      .catch(() => {});
  };

  // Вставка эмодзи из панели — в позицию курсора (или в конец), фокус возвращается в поле
  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart ?? text.length : text.length;
    const end = el ? el.selectionEnd ?? start : start;
    const next = text.slice(0, start) + emoji + text.slice(end);
    handleTextChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = start + emoji.length;
    });
  };

  // Упоминания: всплывашка при вводе «@»
  const handleTextChange = (value: string) => {
    setText(value);
    // Токен после последнего «@» в тексте
    const match = value.match(/@([^\s@]{0,20})$/);
    setMentionQuery(match ? match[1].toLowerCase() : null);
    // Троттлинг индикатора «печатает»
    const now = Date.now();
    if (now - lastTypingSent.current > 2500 && value !== '') {
      lastTypingSent.current = now;
      api.chat.typing(chat.id).catch(() => {});
    }
  };

  const insertMention = (name: string, id: string) => {
    const ta = textareaRef.current;
    const pos = ta ? ta.selectionStart : text.length;
    const before = text.slice(0, pos).replace(/@[^\s@]{0,20}$/, `@${name} `);
    const next = before + text.slice(pos);
    setText(next);
    setMentionQuery(null);
    setMentionIds(prev => [...new Set([...prev, id])]);
    requestAnimationFrame(() => {
      if (ta) { ta.focus(); ta.selectionStart = ta.selectionEnd = before.length; }
    });
  };

  // Финальный список упоминаний: из popup + поиск «@Имя Фамилия» в тексте
  const resolveMentions = (): string[] => {
    const plain = text;
    const ids = new Set(mentionIds);
    for (const m of chat.members) {
      if (plain.includes(`@${m.user.name}`)) ids.add(m.user.id);
    }
    return [...ids];
  };

  // Вложения
  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      try {
        const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'file';
        const uploaded = await api.uploads.upload(file, 'chat', 'new', kind);
        setPendingAttachments(prev => [...prev, uploaded]);
      } catch { /* тихо */ }
    }
    setUploading(false);
  };

  // Голосовое сообщение
  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        setRecording(false);
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size < 200) return; // слишком короткое — игнор
        setUploading(true);
        setSendingAttachment('voice');
        try {
          const file = new File([blob], `Голосовое сообщение (${new Date().toLocaleString('ru')}).webm`, { type: blob.type });
          const uploaded = await api.uploads.upload(file, 'chat', 'new', 'file');
          await doSend([uploaded.id], '🎤 Голосовое сообщение');
        } catch { /* тихо */ }
        setSendingAttachment('');
        setUploading(false);
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
      setRecordingSec(0);
      recordTimerRef.current = setInterval(() => setRecordingSec(s => s + 1), 1000);

    } catch { /* нет доступа к микрофону */ }
  };

  const doSend = async (voiceAttachmentIds?: string[], voiceLabel?: string, noCaption = false) => {
    let content = text.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').trim();
    const attachIds = [...pendingAttachments.map(a => a.id), ...(voiceAttachmentIds || [])];
    if (!content && !attachIds.length && !pollComposer) return;
    // Подпись вложения без текста — по типу, а не всегда «голосовое»;
    // noCaption (стикеры) — сообщение без подписи, отображается без рамки вложения
    let autoContent = '';
    if (attachIds.length && !content && !noCaption) {
      if (voiceLabel) autoContent = voiceLabel;
      else {
        const mimes = pendingAttachments.map(a => a.mimeType || '');
        if (mimes.some(m => m.startsWith('image/'))) autoContent = '📷 Фото';
        else if (mimes.some(m => m.startsWith('video/'))) autoContent = '🎥 Видео';
        else if (mimes.some(m => m.startsWith('audio/'))) autoContent = '🎤 Голосовое сообщение';
        else autoContent = '📎 Вложение';
      }
    }
    setSending(true);
    try {
      if (pollComposer) {
        await api.chat.sendTo(chat.id, {
          poll: { question: pollComposer.question, options: pollComposer.options.filter(o => o.trim()), multiple: pollComposer.multiple },
        });
        setPollComposer(null);
      } else {
        await api.chat.sendTo(chat.id, {
          content: content || autoContent,
          replyToId: replyTo?.id,
          attachmentIds: attachIds,
          mentionIds: resolveMentions(),
        });
      }
      setText('');
      setMentionIds([]);
      setMentionQuery(null);
      setReplyTo(null);
      setEditing(null);
      setPendingAttachments([]);
      scheduleMarkRead();
    } catch { /* тихо */ }
    setSending(false);
  };

  // Вспомогательные элементы рендера
  // Видеокружки распознаём по имени/пути независимо от MIME (у части файлов text/plain)
  const isVideoNote = (a: any) => (a.path || '').includes('/video_notes/') || ((a.originalName || a.filename || '') as string).startsWith('video_note');

  const renderAttachments = (msg: ChatMessage) => {
    const atts = msg.attachments || [];
    if (!atts.length) return null;
    const videoNotes = atts.filter(isVideoNote);
    const rest = atts.filter(a => !videoNotes.includes(a));
    // .tgs (анимированные Telegram-стикеры) показываем как картинки — рендер Lottie
    const images = rest.filter(a => (a.mimeType || '').startsWith('image/') || (a.path || '').endsWith('.tgs'));
    const videos = rest.filter(a => (a.mimeType || '').startsWith('video/'));
    const audios = rest.filter(a => (a.mimeType || '').startsWith('audio/'));
    const files = rest.filter(a => !images.includes(a) && !videos.includes(a) && !audios.includes(a));
    return (
      <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {images.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {images.map((a, idx) => (
              (a.path || '').endsWith('.tgs') ? (
                <LottieSticker key={a.id} path={a.path} size={200} />
              ) : (
                <img
                  key={a.id}
                  src={a.path}
                  alt={a.originalName}
                  onClick={() => setImageViewer({ images, index: idx })}
                  title='Открыть просмотр'
                  style={{ maxWidth: 220, maxHeight: 220, borderRadius: 10, display: 'block', cursor: 'zoom-in' }}
                />
              )
            ))}
          </div>
        )}
        {videoNotes.map(a => (
          <VideoNotePlayer key={a.id} src={a.path} />
        ))}
        {videos.map(a => (
          <video key={a.id} src={a.path} controls style={{ maxWidth: '100%', borderRadius: 10 }} />
        ))}
        {audios.map(a => (
          <audio key={a.id} src={a.path} controls style={{ maxWidth: '100%', minWidth: 220 }} />
        ))}
        {files.map(a => (
          <a key={a.id} href={a.path} target='_blank' rel='noopener noreferrer'
            style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', textDecoration: 'none', fontSize: 13, wordBreak: 'break-all' }}>
            📎 {a.originalName || a.filename}
          </a>
        ))}
      </div>
    );
  };

  const renderPoll = (msg: ChatMessage) => {
    const poll = msg.poll;
    if (!poll) return null;
    const totalVotes = poll.options.reduce((s, o) => s + o.votes.length, 0);
    const myVotes = new Set(poll.options.filter(o => o.votes.some(v => v.userId === user?.id)).map(o => o.id));
    return (
      <div style={{ minWidth: 220, maxWidth: 320 }}>
        <div style={{ fontWeight: 600, marginBottom: 8 }}>{poll.question}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {poll.options.map(o => {
            const pct = totalVotes ? Math.round((o.votes.length / totalVotes) * 100) : 0;
            const mine = myVotes.has(o.id);
            return (
              <button key={o.id} onClick={() => handleVote(o.id)} disabled={!!msg.deletedAt}
                title={o.votes.length ? `Голосовали: ${o.votes.length}` : 'Голосовать'}
                style={{
                  position: 'relative', textAlign: 'left', padding: '7px 10px', borderRadius: 8,
                  border: `1px solid ${mine ? 'var(--accent-color)' : 'var(--border-color)'}`,
                  background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', overflow: 'hidden',
                }}>
                <span style={{ position: 'absolute', inset: 0, width: `${pct}%`, background: 'var(--accent-color)', opacity: 0.18 }} />
                <span style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                  <span>{mine ? '✓ ' : ''}{o.text}</span>
                  <span style={{ opacity: 0.75 }}>{pct}% · {o.votes.length}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }}>
          {poll.multiple ? 'Можно выбрать несколько' : 'Один вариант'} · {totalVotes} голосов
        </div>
      </div>
    );
  };

  // Исходящее: ✓ / ✓✓ + кто прочитал
  const renderReceipts = (msg: ChatMessage) => {
    if (msg.authorId !== user?.id || msg.deletedAt) return null;
    const readers = readByOthers(msg);
    const allRead = othersCount > 0 && readers.length >= othersCount;
    const title = readers.length
      ? `Прочитали: ${readers.map(r => r.name).join(', ')}`
      : 'Отправлено';
    return (
      <span title={title} style={{ color: allRead ? 'var(--accent-color)' : 'inherit', fontSize: 11 }}>
        {allRead ? '✓✓' : readers.length ? '✓✓' : '✓'}
      </span>
    );
  };

  const pinned = pinnedDismissed ? null : chat.pinnedMessage;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Панель закреплённого сообщения */}
      {pinned && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', flexShrink: 0,
          background: 'var(--bg-hover)', borderBottom: '1px solid var(--border-color)', cursor: 'pointer',
        }} onClick={() => jumpToMessage(pinned as ChatMessage)}>
          <span>📌</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, color: 'var(--accent-color)' }}>{pinned.author?.name || 'Закреплено'}</div>
            <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {(pinned.content || '').replace(/<[^>]+>/g, ' ')}
            </div>
          </div>
          <button onClick={e => { e.stopPropagation(); setPinnedDismissed(true); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14 }}>✕</button>
        </div>
      )}

      {/* Область сообщений */}
      <div ref={scrollRef} onScroll={handleScroll}
        className={'no-scrollbar' + (wallpaper ? ' chat-wallpaper' : '')}
        style={{ flex: 1, overflowY: 'auto', padding: '8px 16px' }}>
        {loading && (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 20 }}>Загрузка…</div>
        )}
        {!loading && hasMore && (
          <div style={{ textAlign: 'center', marginBottom: 8 }}>
            <button onClick={() => load(messages[0]?.id)}
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, padding: '4px 14px', fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              Загрузить ранее
            </button>
          </div>
        )}
        {!loading && messages.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, padding: 24 }}>
            Нет сообщений. Напишите первое!
          </div>
        )}
        {messages.map((msg, idx) => {
          const isMe = msg.authorId === user?.id;
          // Стикер или фото единственным вложением без текста — без пузыря и рамки,
          // как в Telegram (в т.ч. анимированные .tgs)
          const stickerOnly = (() => {
            const atts = msg.attachments || [];
            return atts.length === 1 && !(msg.content || '').trim() && !msg.deletedAt
              && ((atts[0].mimeType || '').startsWith('image/') || (atts[0].path || '').endsWith('.tgs'));
          })();
          const isSupport = msg.author?.id && chat.type === 'support' && msg.author.name === 'Поддержка WeLANS';
          const showDateChip = idx === 0
            || new Date(messages[idx - 1].createdAt).toDateString() !== new Date(msg.createdAt).toDateString();
          const bubbleBg = msg.deletedAt
            ? 'var(--bg-input)'
            : isMe
              ? 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)'
              : 'linear-gradient(135deg, #4ec93c 0%, #2c9c1f 100%)';
          const textColor = msg.deletedAt ? 'var(--text-primary)' : '#fff';

          if (msg.kind === 'call') {
            return (
              <div key={msg.id}>
                {showDateChip && (
                  <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0' }}>
                    <span style={{ background: 'rgba(0, 0, 0, 0.06)', padding: '3px 12px', borderRadius: '12px', fontSize: '12px', color: 'var(--text-secondary)' }}>{formatDayLabel(msg.createdAt)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0 10px' }}>
                  <span style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '4px 12px', fontSize: 12, color: 'var(--text-secondary)', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', textAlign: 'center' }}>
                    {callMessageText(msg, isMe)}
                  </span>
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} id={`chat-msg-${msg.id}`}>
              {showDateChip && (
                <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0 4px' }}>
                  <span style={{
                    background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 8,
                    padding: '4px 14px', fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.10)',
                  }}>
                    {formatDayLabel(msg.createdAt)}
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: isMe ? 'flex-end' : 'flex-start', marginBottom: 10, position: 'relative', zIndex: (menuFor === msg.id || showReactsFor === msg.id) ? 30 : undefined }}
>
                {/* В личке имя собеседника не показываем — достаточно аватарки */}
                {!isMe && chat.type !== 'direct' && (idx === 0 || messages[idx - 1].authorId !== msg.authorId) && (
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 2, color: 'var(--text-secondary)', paddingLeft: 2 }}>
                    {msg.author?.name || 'Пользователь'}
                  </div>
                )}
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, maxWidth: '75%' }}>
                  {!isMe && (
                    <div style={{ width: 28, height: 28, flexShrink: 0, marginBottom: 2 }}>
                      {(idx === 0 || messages[idx - 1].authorId !== msg.authorId)
                        ? <span onClick={() => msg.author && onUserClick?.(msg.author)} style={{ cursor: 'pointer' }} title={msg.author?.name}><Avatar name={msg.author?.name || '?'} avatar={msg.author?.avatar} size={28} online={onlineIds?.has(msg.author?.id || '')} /></span>
                        : <div style={{ width: 28 }} />}
                    </div>
                  )}
                  <div style={{
                    background: stickerOnly ? 'transparent' : bubbleBg,
                    color: stickerOnly ? 'var(--text-primary)' : textColor,
                    borderRadius: 12, padding: stickerOnly ? 0 : '8px 12px 6px',
                    boxShadow: stickerOnly ? 'none' : '0 1px 2px rgba(0,0,0,0.12)', minWidth: 60,
                  }}>
                    {msg.replyTo && (
                      <div style={{
                        background: 'rgba(255,255,255,0.18)', borderRadius: 10, padding: '5px 10px', marginBottom: 6,
                        fontSize: 12, opacity: 0.95, color: '#fff',
                      }}>
                        <b>{msg.replyTo.author?.name}</b>: {(msg.replyTo.content || '').replace(/<[^>]+>/g, ' ').slice(0, 80)}
                      </div>
                    )}
                    {msg.deletedAt ? (
                      <div style={{ fontStyle: 'italic', opacity: 0.6, fontSize: 13 }}>Сообщение удалено</div>
                    ) : (
                      <>
                        {/* Пометка пересланного сообщения (автор оригинала) */}
                        {(msg as any).forwardedFromName && (
                          <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 3, fontStyle: 'italic' }}>
                            Пересланное сообщение от {(msg as any).forwardedFromName}
                          </div>
                        )}
                        {(msg.content || '').trim() && !msg.poll && (
                          <LinkifyText text={msg.content} style={{ fontSize: 14, lineHeight: 1.45, wordBreak: 'break-word' }} />
                        )}
                        {renderPoll(msg)}
                        {renderAttachments(msg)}
                      </>
                    )}
                    {/* Подвал пузыря одной строкой: реакции слева (на уровне
                        времени, без переноса), время + статус прочитанности
                        справа */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11, marginTop: 6 }}>
                      <div style={{ display: 'flex', gap: 4, minWidth: 0, overflow: 'hidden', opacity: 0.9 }}>
                        {!msg.deletedAt && msg.reactions && msg.reactions.length > 0 && (
                          <>
                            {msg.reactions.slice(0, 3).map((r: any, i: number) => (
                              <span key={i} title={r.users?.join(', ')}
                                style={{
                                  background: 'rgba(255,255,255,0.18)', borderRadius: 10, padding: '1px 7px',
                                  fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap', color: '#fff',
                                }}
                                onClick={() => handleReact(msg.id, r.emoji)}>
                                {r.emoji} {r.users?.length > 1 ? r.users.length : ''}
                              </span>
                            ))}
                            {msg.reactions.length > 3 && (
                              <span style={{ background: 'rgba(255,255,255,0.18)', borderRadius: 10, padding: '1px 7px', fontSize: 12, whiteSpace: 'nowrap', color: '#fff' }}>
                                +{msg.reactions.length - 3}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, opacity: 0.65, color: textColor }}>
                        {msg.editedAt && !msg.deletedAt && <span>ред. ·</span>}
                        {formatTime(msg.createdAt)}
                        {isMe && renderReceipts(msg)}
                      </div>
                    </div>
                  </div>

              </div>
              {!msg.deletedAt && (
                <div data-msg-actions style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap', position: 'relative', alignSelf: isMe ? 'flex-end' : 'flex-start' }}>
                  <button onClick={() => setReplyTo(msg)} title='Ответить' style={{ ...underBtn, padding: '4px 8px', display: 'inline-flex', alignItems: 'center' }}>
                    <svg width='15' height='15' viewBox='0 0 24 24' fill='currentColor'>
                      <path d='M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z' />
                    </svg>
                  </button>
                  <button title='Реакция' onClick={() => setShowReactsFor(showReactsFor === msg.id ? null : msg.id)} style={underBtn}>🙂</button>
                  <button title='Ещё' onClick={() => setMenuFor(menuFor === msg.id ? null : msg.id)} style={underBtn}>⋯</button>

                  {/* Панель реакций */}
                  {showReactsFor === msg.id && (
                    <div style={{ position: 'absolute', bottom: '110%', left: 0, zIndex: 25, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 14, padding: '4px 8px', display: 'flex', gap: 4, boxShadow: '0 6px 20px rgba(0,0,0,0.25)' }}>
                      {REACTION_EMOJIS.map(e => (
                        <span key={e} onClick={() => handleReact(msg.id, e)} style={{ cursor: 'pointer', fontSize: 17, padding: '0 3px' }}>{e}</span>
                      ))}
                    </div>
                  )}

                  {/* Меню сообщения */}
                  {menuFor === msg.id && (
                    <div style={{ position: 'absolute', bottom: '110%', left: 0, zIndex: 26, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '6px 0', minWidth: 190, boxShadow: '0 8px 24px rgba(0,0,0,0.25)' } as any}>
                      {isMe && (
                        <MenuItem onClick={() => handleEditStart(msg)}>✏️ Редактировать</MenuItem>
                      )}
                      {isStaff && (
                        <MenuItem onClick={() => handlePin(msg)}>📌 Закрепить / открепить</MenuItem>
                      )}
                      <MenuItem onClick={() => openForward(msg)}>↪ Переслать</MenuItem>
                      {isStaff && (
                        <MenuItem onClick={() => doTaskFromMessage(msg)}>✅ Сделать задачей</MenuItem>
                      )}
                      <MenuItem onClick={() => {
                        setMenuFor(null);
                        navigator.clipboard?.writeText(msg.content.replace(/<[^>]+>/g, ' ')).catch(() => {});
                      }}>📋 Копировать текст</MenuItem>
                      {isMe && (
                        <div onClick={() => handleDelete(msg)}
                          style={{ padding: '8px 14px', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap', color: '#ff3b30' }}
                          onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                          onMouseLeave={e => (e.currentTarget.style.background = '')}>
                          🗑 Удалить
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          );
        })}
      </div>

      {/* Панель ответа / редактирования */}
      {(replyTo || editing) && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', flexShrink: 0,
          borderTop: '1px solid var(--border-color)', background: 'var(--bg-hover)',
        }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
            <b>{editing ? 'Редактирование сообщения' : `Ответить ${replyTo?.author?.name || ''}`}</b>
            {!editing && <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{(replyTo?.content || '').replace(/<[^>]+>/g, ' ')}</div>}
          </div>
          <button onClick={() => { setReplyTo(null); setEditing(null); setText(''); }}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 15 }}>✕</button>
        </div>
      )}

      {/* Индикатор отправки голосового/видеокружка после записи */}
      {sendingAttachment && (
        <div className="sending-attachment-chip" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 12px 0', padding: '4px 10px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 8, fontSize: 12, color: 'var(--text-muted)', flexShrink: 0, width: 'fit-content' }}>
          <span className="sending-attachment-icon">⏳</span>
          {sendingAttachment === 'voice' ? '🎤 Отправка голосового сообщения…' : '🎥 Отправка видеокружка…'}
        </div>
      )}

      {/* Предпросмотр вложений */}
      {pendingAttachments.length > 0 && (
        <div style={{ display: 'flex', gap: 6, padding: '6px 12px', flexWrap: 'wrap', flexShrink: 0 }}>
          {pendingAttachments.map(a => (
            <div key={a.id} style={{ position: 'relative' }}>
              {(a.mimeType || '').startsWith('image/') ? (
                <img src={a.path} alt={a.originalName} style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} />
              ) : (
                <div style={{ padding: '6px 10px', background: 'var(--bg-card)', borderRadius: 8, fontSize: 12, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  📎 {a.originalName || a.filename}
                </div>
              )}
              <button onClick={() => setPendingAttachments(prev => prev.filter(x => x.id !== a.id))}
                style={{ position: 'absolute', top: -6, right: -6, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '50%', width: 18, height: 18, fontSize: 10, cursor: 'pointer', lineHeight: 1 }}>✕</button>
            </div>
          ))}
        </div>
      )}

      {/* «Печатает…» — тонкая строка над полем ввода; на /chat индикатор
          показывает шапка (onTypingChange), здесь его не дублируем */}
      {!onTypingChange && typingUsers.length > 0 && (
        <div style={{ padding: '0 18px 2px', fontSize: 12, color: 'var(--accent-color)', flexShrink: 0 }}>
          {typingUsers.map(t => t.name).join(', ')} {typingUsers.length === 1 ? 'печатает' : 'печатают'}…
        </div>
      )}

      {/* Композер (как в обсуждениях задач) */}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, padding: '8px 12px', flexShrink: 0 }}>
        <div style={{
          flex: 1, display: 'flex', alignItems: 'center', gap: 4,
          border: '1px solid var(--border-color)', borderRadius: 22,
          background: 'var(--bg-input)', padding: '10px 8px 10px 12px', minWidth: 0,
        }}>
        <label title='Прикрепить файл'
          style={{ fontSize: 22, fontWeight: 300, lineHeight: 1, cursor: 'pointer', color: 'var(--accent-color)', padding: '0 4px', userSelect: 'none' }}>
          +
          <input type='file' multiple style={{ display: 'none' }}
            onChange={e => { handleFiles(e.target.files); e.target.value = ''; }} />
        </label>
        {isStaff && (
          <button title='Отправить номер задачи' onClick={openTaskPicker}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 19, fontWeight: 700, color: 'var(--accent-color)', padding: '0 4px' }}>#</button>
        )}
        <button title='Опрос' onClick={() => setPollComposer({ question: '', options: ['', ''], multiple: false })}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', color: 'var(--accent-color)', display: 'inline-flex', alignItems: 'center' }}><IconPoll /></button>
        <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
          <textarea
            ref={textareaRef}
            value={text}
            onChange={e => handleTextChange(e.target.value)}
            onKeyDown={(e: React.KeyboardEvent) => {
              // Отправка по Enter или только кнопкой — настройка пользователя для мобильной/десктопной версии
              if (e.key === 'Enter' && !e.shiftKey && shouldSendOnEnter(user)) {
                e.preventDefault();
                if (editing) handleEditSave(); else doSend();
              }
              if (e.key === 'Escape' && editing) { setEditing(null); setText(''); }
            }}
            enterKeyHint={shouldSendOnEnter(user) ? "send" : "enter"}
            placeholder={editing ? 'Отредактируйте сообщение…' : 'Написать сообщение…'}
            rows={Math.min(4, Math.max(1, text.split('\n').length))}
            style={{
              width: '100%', resize: 'none', padding: '4px 2px', borderRadius: 0,
              border: 'none', background: 'transparent',
              color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', outline: 'none',
              boxSizing: 'border-box', maxHeight: 110, lineHeight: 1.4,
            }}
          />
          {/* Подсказка упоминаний */}
          {mentionQuery !== null && (
            <div style={{
              position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, zIndex: 30,
              background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 10,
              boxShadow: '0 8px 24px rgba(0,0,0,0.25)', minWidth: 200, overflow: 'hidden',
            }}>
              {members
                .filter(m => m.name.toLowerCase().includes(mentionQuery))
                .slice(0, 5)
                .map(m => (
                  <div key={m.id} onClick={() => insertMention(m.name, m.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', cursor: 'pointer', fontSize: 13 }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                    onMouseLeave={e => (e.currentTarget.style.background = '')}>
                    <Avatar name={m.name} avatar={m.avatar} size={22} online={onlineIds?.has(m.id)} /> {m.name}
                  </div>
                ))}
            </div>
          )}
        </div>
        {/* Эмодзи/стикеры — кнопка слева от микрофона */}
        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
          {emojiOpen && <div style={{ position: 'fixed', inset: 0, zIndex: 1299 }} onClick={() => setEmojiOpen(false)} />}
          <button onClick={() => setEmojiOpen(v => !v)} title='Эмодзи и стикеры'
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-color)' }}>
            <svg width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round'>
              <circle cx='12' cy='12' r='9' />
              <path d='M8.5 14.2c.9 1.1 2.1 1.7 3.5 1.7s2.6-.6 3.5-1.7' />
              <path d='M9 9.6h.01M15 9.6h.01' />
            </svg>
          </button>
          {emojiOpen && (
            <EmojiPicker
              onEmoji={insertEmoji}
              packs={stickerPacks}
              onSticker={sendSticker}
              canManage={user?.role === 'admin' && !isMobile}
              onUploadPack={uploadStickerPack}
              onDeletePack={deleteStickerPack}
            />
          )}
        </div>
        <button title={recording ? 'Остановить запись' : 'Голосовое сообщение'} onClick={toggleRecording}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, width: recording ? 'auto' : 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: recording ? '#ff3b30' : 'var(--accent-color)' }}>
          {recording ? <span style={{ fontSize: 14, whiteSpace: 'nowrap' }}>⏺ {recordingSec}с</span> : <IconMic />}
        </button>
        <button title='Видеокружок' onClick={() => setVideoReplyFor({ id: 'new' } as ChatMessage)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, width: 32, height: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-color)' }}><IconVideoNote /></button>
        <button onClick={() => (editing ? handleEditSave() : doSend())}
          disabled={sending || uploading || (!text.trim() && !pendingAttachments.length && !pollComposer)}
          title={editing ? 'Сохранить' : 'Отправить'}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--accent-color)', flexShrink: 0, padding: 0, width: 32, height: 32,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            opacity: sending || uploading ? 0.5 : 1,
          }}>
          <IconSend />
        </button>
        </div>
      </div>

      {/* Модалка опроса */}
      {pollComposer && (
        <div style={modalOverlay} onClick={() => setPollComposer(null)}>
          <div style={modalBox} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Новый опрос</div>
            <input autoFocus value={pollComposer.question} placeholder='Вопрос'
              onChange={e => setPollComposer({ ...pollComposer, question: e.target.value })}
              style={modalInput} />
            {pollComposer.options.map((opt, i) => (
              <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                <input value={opt} placeholder={`Вариант ${i + 1}`}
                  onChange={e => {
                    const options = [...pollComposer.options];
                    options[i] = e.target.value;
                    setPollComposer({ ...pollComposer, options });
                  }}
                  style={{ ...modalInput, marginBottom: 0 }} />
                {pollComposer.options.length > 2 && (
                  <button onClick={() => setPollComposer({ ...pollComposer, options: pollComposer.options.filter((_, x) => x !== i) })}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>✕</button>
                )}
              </div>
            ))}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '8px 0 14px' }}>
              <button onClick={() => setPollComposer({ ...pollComposer, options: [...pollComposer.options, ''] })}
                style={{ background: 'none', border: '1px dashed var(--border-color)', borderRadius: 8, padding: '5px 10px', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 13 }}>
                + Вариант
              </button>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input type='checkbox' checked={pollComposer.multiple}
                  onChange={e => setPollComposer({ ...pollComposer, multiple: e.target.checked })} />
                Несколько вариантов
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button onClick={() => setPollComposer(null)} style={modalBtnSecondary}>Отмена</button>
              <button
                onClick={() => doSend()}
                disabled={!pollComposer.question.trim() || pollComposer.options.filter(o => o.trim()).length < 2}
                style={modalBtnPrimary}>
                Создать опрос
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Модалка пересылки */}
      {forwardFor && (
        <div style={modalOverlay} onClick={() => setForwardFor(null)}>
          <div style={modalBox} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Переслать сообщение</div>
            <div style={{ maxHeight: 280, overflowY: 'auto' }} className='no-scrollbar'>
              {forwardChats.length === 0 && (
                <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 8 }}>Других чатов нет</div>
              )}
              {forwardChats.map(c => (
                <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 4px', cursor: 'pointer', fontSize: 14 }}>
                  <input type='checkbox' checked={forwardTargets.includes(c.id)}
                    onChange={e => setForwardTargets(prev => e.target.checked ? [...prev, c.id] : prev.filter(x => x !== c.id))} />
                  {chatDisplayName(c, user?.id)}
                </label>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button onClick={() => setForwardFor(null)} style={modalBtnSecondary}>Отмена</button>
              <button onClick={doForward} disabled={!forwardTargets.length} style={modalBtnPrimary}>
                Переслать ({forwardTargets.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Модалка напоминания */}
      {reminderFor && (
        <div style={modalOverlay} onClick={() => setReminderFor(null)}>
          <div style={{ ...modalBox, maxWidth: 360 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>Напомнить о сообщении</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12, wordBreak: 'break-word' }}>
              {(reminderFor.content || '').replace(/<[^>]+>/g, ' ').slice(0, 120)}
            </div>
            <input type='datetime-local' value={reminderAt} onChange={e => setReminderAt(e.target.value)} style={modalInput} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button onClick={() => setReminderFor(null)} style={modalBtnSecondary}>Отмена</button>
              <button onClick={doReminder} disabled={!reminderAt} style={modalBtnPrimary}>Создать</button>
            </div>
          </div>
        </div>
      )}

      {/* Выбор задачи для отправки #номера */}
      {taskPickerOpen && (
        <div style={modalOverlay} onClick={() => setTaskPickerOpen(false)}>
          <div style={{ ...modalBox, maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 10 }}>Отправить номер задачи</div>
            <input autoFocus value={taskFilter} onChange={e => setTaskFilter(e.target.value)} placeholder='Поиск по задачам…' style={modalInput} />
            <div style={{ maxHeight: 320, overflowY: 'auto' }} className='no-scrollbar'>
              {taskList.filter(t => {
                const num = String(t.ticketNumber ?? '');
                return !taskFilter || t.title.toLowerCase().includes(taskFilter.toLowerCase()) || num.includes(taskFilter);
              }).length === 0 && (
                <div style={{ padding: 12, fontSize: 13, color: 'var(--text-muted)' }}>Задач не найдено</div>
              )}
              {taskList
                .filter(t => {
                  const num = String(t.ticketNumber ?? '');
                  return !taskFilter || t.title.toLowerCase().includes(taskFilter.toLowerCase()) || num.includes(taskFilter);
                })
                .map(t => (
                  <div key={t.id} onClick={() => sendTaskMessage(t)}
                    style={{ padding: '9px 6px', cursor: 'pointer', borderRadius: 8, display: 'flex', gap: 8, alignItems: 'baseline' }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                    onMouseLeave={e => (e.currentTarget.style.background = '')}>
                    <span style={{ color: 'var(--accent-color)', fontWeight: 700, fontSize: 13, flexShrink: 0 }}>#{t.ticketNumber ?? t.id}</span>
                    <span style={{ fontSize: 14, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
                  </div>
                ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
              <button onClick={() => setTaskPickerOpen(false)} style={modalBtnSecondary}>Отмена</button>
            </div>
          </div>
        </div>
      )}

      {videoReplyFor && (
        <VideoNoteRecorder
          isDark={isDark}
          onSend={async (file: File) => {
            setVideoReplyFor(null);
            setUploading(true);
            setSendingAttachment('video');
            try {
              const uploaded = await api.uploads.upload(file, 'chat', 'new', 'video_note');
              await doSend([uploaded.id], '🎥 Видеокружок');
            } catch { /* тихо */ }
            setSendingAttachment('');
            setUploading(false);
          }}
          onClose={() => setVideoReplyFor(null)}
        />
      )}
      {imageViewer && (
        <ChatImageViewer
          images={imageViewer.images}
          index={imageViewer.index}
          onClose={() => setImageViewer(null)}
        />
      )}
    </div>
  );
}

// Имя чата для отображения (личный — имя собеседника)
function chatDisplayName(chat: ChatSummary, myId?: string): string {
  if (chat.type === 'global') return 'Общий чат';
  if (chat.type === 'support') return 'Поддержка WeLANS';
  if (chat.type === 'group') return chat.title || 'Группа';
  const peer = chat.members.find(m => m.user.id !== myId)?.user;
  return peer?.name || 'Личный чат';
}

function chatTitle(chat: ChatSummary): string {
  return chatDisplayName(chat, undefined);
}

const underBtn: React.CSSProperties = {
  background: 'var(--bg-input)', border: '1px solid var(--border-color)', borderRadius: 14,
  padding: '4px 12px', fontSize: 13, cursor: 'pointer', color: 'var(--text-primary)',
};

function MenuItem({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <div onClick={onClick}
      style={{ padding: '8px 14px', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' }}
      onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
      onMouseLeave={e => (e.currentTarget.style.background = '')}>
      {children}
    </div>
  );
}

const modalOverlay: React.CSSProperties = {
  position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 100,
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
};
const modalBox: React.CSSProperties = {
  background: 'var(--bg-card)', borderRadius: 14, padding: 18, width: '100%', maxWidth: 420,
  boxShadow: '0 16px 48px rgba(0,0,0,0.35)',
};
const modalInput: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 8, marginBottom: 8,
  border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)',
  fontSize: 14, outline: 'none', boxSizing: 'border-box',
};
const modalBtnPrimary: React.CSSProperties = {
  background: 'var(--accent-color)', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 16px',
  cursor: 'pointer', fontSize: 14, opacity: 1,
};
const modalBtnSecondary: React.CSSProperties = {
  background: 'var(--bg-input)', color: 'var(--text-primary)', border: '1px solid var(--border-color)',
  borderRadius: 8, padding: '8px 16px', cursor: 'pointer', fontSize: 14,
};
