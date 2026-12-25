import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { api } from "../api/client";
import { YandexMap } from "./YandexMap";
import { DgisMap } from "./DgisMap";
import { useRealtime } from "../hooks/useRealtime";
import { formatDateTime, toDateTimeLocalValue, fromDateTimeLocalValue } from "../lib/formatDate";
import { isMobileKeyboard } from '../lib/keyboard';
import {
  Task,
  Comment,
  FileAttachment,
  Status,
  User,
  TaskHistory,
  TaskFinances,
  TaskTransaction,
} from "../types";
import { AttachmentList, FileUpload } from "./FileUpload";
import { TaskFinanceDocuments } from "./accounting/TaskFinanceDocuments";
import { LinkifyText } from "./LinkifyText";
import { linkifyTaskTagsHtml, useTaskHashtagClick } from "../lib/taskHashtags";
import { userOptionLabel } from "../lib/userOptionLabel";
import { startViewingTaskDiscussion } from "../lib/notificationSuppress";
import { Avatar } from "./Avatar";
import { ContactPicker } from "./ContactPicker";
import { TaskDiscussionContact, DiscussionContact } from "./TaskDiscussionContact";
import { Vitrine } from "./Vitrine";
import ReactQuill from './LazyQuill' ;
import { safeHtml } from '../lib/safeHtml';
import { ReminderModal } from "./ReminderEditor";
const priorityLabels: Record<string, string> = {
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
  urgent: "Срочный",
};

// Карта в задаче: если в настройках включён 2GIS и задан его API-ключ —
// показываем 2GIS, иначе Яндекс.Карты (как раньше)
function TaskMap({ address }: { address: string }) {
  const [provider, setProvider] = useState<"yandex" | "dgis">("yandex");
  useEffect(() => {
    api.dgis
      .getSettings()
      .then((s) => {
        if (s?.isActive && s?.apiKey) setProvider("dgis");
      })
      .catch(() => {});
  }, []);
  return provider === "dgis" ? (
    <DgisMap address={address} />
  ) : (
    <YandexMap address={address} />
  );
}

// Автокомплит выбора связанной сущности (контакт, сделка):
// печатаем несколько букв — под полем выпадает список совпадений,
// клик или Enter выбирает вариант, крестик очищает выбор
function EntityAutocomplete({
  options,
  valueId,
  placeholder,
  onChange,
}: {
  options: { id: string; label: string; hint?: string }[];
  valueId: string;
  placeholder: string;
  onChange: (id: string) => void;
}) {
  const selected = options.find((o) => o.id === valueId);
  const [text, setText] = useState(selected?.label || "");
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);

  // Пока пользователь не печатает — показываем название текущего выбора
  useEffect(() => {
    if (!dirty) setText(selected?.label || "");
  }, [valueId, selected?.label, dirty]);

  // Закрытие списка по клику вне поля
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setDirty(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const q = text.trim().toLowerCase();
  const filtered = (
    q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options
  ).slice(0, 50);

  const pick = (id: string) => {
    const opt = options.find((o) => o.id === id);
    setDirty(false);
    setText(opt?.label || "");
    onChange(id);
    setOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <input
        type="text"
        placeholder={placeholder}
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
          setOpen(true);
          setActiveIndex(-1);
          // Ручной ввод сбрасывает прежний выбор — он восстановится при клике по варианту
          if (valueId) onChange("");
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && open) {
            const target = filtered[activeIndex] || (filtered.length === 1 ? filtered[0] : null);
            if (target) {
              e.preventDefault();
              pick(target.id);
            }
          } else if (e.key === "Escape") {
            setOpen(false);
            setDirty(false);
          }
        }}
        style={{
          padding: 10,
          paddingRight: valueId ? 36 : 10,
          borderRadius: 12,
          border: "1px solid var(--border-color)",
          fontSize: 14,
          width: "100%",
          background: "var(--bg-input)",
          color: "var(--text-primary)",
        }}
      />
      {valueId && (
        <button
          type="button"
          title="Очистить"
          onClick={() => {
            setText("");
            setDirty(false);
            onChange("");
          }}
          style={{
            position: "absolute",
            right: 8,
            top: "50%",
            transform: "translateY(-50%)",
            border: "none",
            background: "transparent",
            color: "var(--text-secondary)",
            fontSize: 18,
            lineHeight: 1,
            cursor: "pointer",
            padding: 2,
          }}
        >
          ×
        </button>
      )}
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            maxHeight: 240,
            overflowY: "auto",
            background: "var(--bg-card)",
            border: "1px solid var(--border-color)",
            borderRadius: 12,
            boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
            zIndex: 30,
          }}
        >
          {filtered.length === 0 ? (
            <div
              style={{
                padding: "10px 12px",
                fontSize: 13,
                color: "var(--text-secondary)",
              }}
            >
              Ничего не найдено
            </div>
          ) : (
            filtered.map((o, i) => (
              <div
                key={o.id}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o.id);
                }}
                onMouseEnter={() => setActiveIndex(i)}
                style={{
                  padding: "9px 12px",
                  fontSize: 14,
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 8,
                  alignItems: "baseline",
                  background:
                    i === activeIndex
                      ? "var(--bg-input)"
                      : o.id === valueId
                        ? "var(--bg-input)"
                        : "transparent",
                  color: "var(--text-primary)",
                }}
              >
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {o.label}
                </span>
                {o.hint && (
                  <span
                    style={{
                      fontSize: 12,
                      color: "var(--text-secondary)",
                      flexShrink: 0,
                    }}
                  >
                    {o.hint}
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;
const formatSize = (bytes: number) => {
  if (!bytes) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
};
const fieldLabels: Record<string, string> = {
  title: "Название",
  description: "Описание",
  status: "Статус",
  priority: "Приоритет",
  dueDate: "Срок",
  startDate: "Начало срока",
  projectId: "Проект",
  contactId: "Контакт",
  dealId: "Сделка",
  parentId: "Родительская задача",
  assignees: "Исполнители",
  task: "Задача",
};
const priorityColors: Record<string, { bg: string; text: string }> = {
  low: { bg: "#e0f2fe", text: "#0369a1" },
  medium: { bg: "#fef3c7", text: "#92400e" },
  high: { bg: "#fee2e2", text: "#dc2626" },
  urgent: { bg: "#fee2e2", text: "#dc2626" },
};
export function TaskDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Якорь комментария из уведомления (#comment-<id>): подсветка и скролл вместо скролла вниз
  const highlightCommentRef = useRef<string | null>(null);
  const onTagClick = useTaskHashtagClick();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canSeeFinances = isAdmin || (user as any)?.showFinancesTab === true;
  const canViewReminders = isAdmin || ((user as any)?.allowedPages || []).includes('/reminders');
  const [task, setTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [taskAttachments, setTaskAttachments] = useState<FileAttachment[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [newComment, setNewComment] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<FileAttachment[]>([]);
  const [isInternalComment, setIsInternalComment] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [taskRemindersCount, setTaskRemindersCount] = useState(0);

  // Количество напоминаний, привязанных к задаче
  const loadTaskReminders = useCallback(() => {
    if (!id) return;
    api.reminders.list({ taskId: id }).then(list => setTaskRemindersCount(list.length)).catch(() => {});
  }, [id]);
  useEffect(() => { loadTaskReminders(); }, [loadTaskReminders]);
  const [pinningCommentId, setPinningCommentId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showSubtaskForm, setShowSubtaskForm] = useState(false);
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [subtaskPriority, setSubtaskPriority] = useState("medium");
  const [subtaskDueDate, setSubtaskDueDate] = useState("");
  const [subtaskAssigneeIds, setSubtaskAssigneeIds] = useState<string[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    title: "",
    description: "",
    priority: "medium",
    dueDate: "",
    startDate: "",
    assigneeIds: [] as string[],
    curatorIds: [] as string[],
    contactId: "",
    dealId: "",
    address: "",
  });
  const [contactText, setContactText] = useState("");
  const [discussionContact, setDiscussionContact] = useState<DiscussionContact | null>(null);
  const discussionSplitRef = useRef<HTMLDivElement>(null);
  const [discussionPaneHeight, setDiscussionPaneHeight] = useState<number | null>(null);
  const [discussionMobile, setDiscussionMobile] = useState<boolean>(
    window.innerWidth <= 1024,
  );

  // Десктопный «лепесток» витрины на странице задачи: показывается только
  // на ширине больше 1024px (на мобильных отсутствует полностью)
  const taskRootRef = useRef<HTMLDivElement>(null);
  const taskTabsRef = useRef<HTMLDivElement>(null);
  // Ширина панели = половина рабочей области задачи (контент справа от сайдбара)
  const [vitrineWidth, setVitrineWidth] = useState<number | null>(null);
  const [vitrineGeom, setVitrineGeom] = useState<{
    top: number;
    height: number;
  } | null>(null);
  const [vitrineDesktop, setVitrineDesktop] = useState<boolean>(
    window.innerWidth > 1024,
  );
  const [vitrineOpen, setVitrineOpen] = useState(false);
  // Панель остаётся смонтированной на время анимации закрытия
  const [vitrineMounted, setVitrineMounted] = useState(false);

  // Сдвиг лепестка «Витрина» от правого края, когда открыта панель камер
  // (режим «В панели» CameraPipOverlay): лепесток прижимается к левому
  // краю панели камер, а не к краю экрана. Те же источники, что у Layout.
  const [camPanelOffset, setCamPanelOffset] = useState<number>(0);
  useEffect(() => {
    const read = () => {
      try {
        const pos = localStorage.getItem('camera_pip_position');
        const ids = JSON.parse(localStorage.getItem('camera_pip_ids') || '[]');
        const w = parseInt(localStorage.getItem('camera_pip_panel_width') || '300', 10);
        const open = (pos === 'panel' && Array.isArray(ids) && ids.length > 0 || localStorage.getItem('call_panel_dock') === '1') && window.innerWidth >= 1024;
        setCamPanelOffset(open && Number.isFinite(w) && w >= 200 ? w : 0);
      } catch { setCamPanelOffset(0); }
    };
    read();
    window.addEventListener('storage', read);
    window.addEventListener('camera-pip-panel', read);
    return () => {
      window.removeEventListener('storage', read);
      window.removeEventListener('camera-pip-panel', read);
    };
  }, []);

  const openVitrinePanel = () => setVitrineMounted(true);
  const closeVitrinePanel = () => {
    setVitrineOpen(false);
    window.setTimeout(() => setVitrineMounted(false), 350);
  };

  // Плавный выезд: сначала монтируем панель, класс open — на следующем кадре
  useEffect(() => {
    if (!vitrineMounted) return;
    const raf = requestAnimationFrame(() => setVitrineOpen(true));
    return () => cancelAnimationFrame(raf);
  }, [vitrineMounted]);

  // Закрытие панели витрины по Escape
  useEffect(() => {
    if (!vitrineMounted) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeVitrinePanel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vitrineMounted]);

  // При переходе на мобильную ширину прячем лепесток и закрываем панель
  useEffect(() => {
    const onResize = () => {
      const desktop = window.innerWidth > 1024;
      setVitrineDesktop(desktop);
      if (!desktop) {
        setVitrineOpen(false);
        setVitrineMounted(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Ширина панели витрины — половина рабочей области страницы задачи.
  // Корневой div страницы тянется на всю область контента (справа от сайдбара),
  // поэтому меряем его; пересчёт при ресайзе и при каждом открытии панели.
  useEffect(() => {
    const measure = () => {
      const el = taskRootRef.current;
      if (!el) return;
      // +16px к половине рабочей области — панель чуть шире середины
      const w = Math.round(el.getBoundingClientRect().width / 2) + 16;
      setVitrineWidth(w > 16 ? w : null);
    };
    // Вертикальная геометрия панели — ровно как у блока обсуждения:
    // меряем сплит обсуждения; если открыта другая вкладка — считаем
    // по нижней границе вкладок той же формулой (viewport - top - 24)
    const measureGeom = () => {
      const split = discussionSplitRef.current;
      if (split) {
        const r = split.getBoundingClientRect();
        setVitrineGeom({
          top: Math.round(r.top),
          height: Math.round(r.height),
        });
        return;
      }
      const tabs = taskTabsRef.current;
      if (tabs) {
        const top = Math.round(tabs.getBoundingClientRect().bottom) + 16;
        setVitrineGeom({
          top,
          height: Math.max(240, window.innerHeight - top - 24),
        });
      }
    };
    measure();
    measureGeom();
    const timer = setTimeout(() => {
      measure();
      measureGeom();
    }, 300);
    const onResize = () => {
      measure();
      measureGeom();
    };
    window.addEventListener("resize", onResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, [vitrineMounted]);
  const [deals, setDeals] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "details" | "comments" | "subtasks" | "history" | "finances" | "files"
  >("comments");
  const [isDark, setIsDark] = useState(false);
  const [modalImage, setModalImage] = useState<string | null>(null);
  const [taskHistory, setTaskHistory] = useState<TaskHistory[]>([]);
  const [finances, setFinances] = useState<TaskFinances | null>(null);
  const [showTxForm, setShowTxForm] = useState(false);
  const [editingTx, setEditingTx] = useState<TaskTransaction | null>(null);
  const [txForm, setTxForm] = useState({
    type: "expense" as "income" | "expense",
    amount: "",
    description: "",
    date: "",
  });
  const [financeLoading, setFinanceLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [taskFiles, setTaskFiles] = useState<{name: string; size: number; createdAt: string; isDirectory?: boolean}[]>([]);
  const [taskFilesPath, setTaskFilesPath] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const commentsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setIsDark(localStorage.getItem("darkTheme") === "true");
  }, []);
  useEffect(() => {
    if (id) {
      loadTask();
      api.users.list().then(setUsers);
      api.statuses.list("task").then(setStatuses);
      api.deals.list().then(setDeals).catch(() => {});
    }
  }, [id]);
  // Якорь комментария из уведомления (#comment-<id>)
  useEffect(() => {
    if (location.hash.startsWith("#comment-")) {
      highlightCommentRef.current = location.hash.slice("#comment-".length);
    }
  }, [location.hash]);
  useEffect(() => {
    const el = commentsRef.current;
    if (!el) return;
    const highlightId = highlightCommentRef.current;
    if (highlightId) {
      highlightCommentRef.current = null;
      // Ждём, чтобы список комментариев успел отрендериться
      setTimeout(() => {
        const target = document.getElementById(`comment-${highlightId}`);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
          target.style.transition = "background 0.5s";
          target.style.background = "rgba(255, 193, 7, 0.18)";
          setTimeout(() => {
            target.style.background = "";
          }, 2500);
        }
      }, 150);
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [comments]);
  useEffect(() => {
    if (activeTab === "history" && id) {
      loadHistory();
    }
    if (canSeeFinances && activeTab === "finances" && id) {
      loadFinances();
    }
  }, [activeTab, id]);
  // Пока открыта вкладка «Обсуждение» и вкладка браузера видима, уведомления
  // о комментариях этой задачи не показываем (см. useNotifications)
  useEffect(() => {
    if (!id || activeTab !== "comments") return;
    return startViewingTaskDiscussion(id);
  }, [id, activeTab]);
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        statusDropdownRef.current &&
        !statusDropdownRef.current.contains(event.target as Node)
      ) {
        setShowStatusDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  const loadTaskFiles = async () => {
    if (!id) return;
    try {
      const files = await api.tasks.files.list(id, taskFilesPath || undefined);
      setTaskFiles(files);
    } catch (err: any) {
      console.error("Failed to load task files:", err);
    }
  };
  // Сброс текущей подпапки и списка файлов при смене задачи
  useEffect(() => { setTaskFilesPath(""); setTaskFiles([]); }, [id]);
  // Перезагрузка списка файлов при смене задачи/подпапки
  useEffect(() => { loadTaskFiles(); }, [id, taskFilesPath]);
  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); setDragOver(true); };
  const handleDragLeave = () => setDragOver(false);
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (!files.length || !id) return;
    for (const file of files) {
      const formData = new FormData();
      formData.append('files', file);
      await api.tasks.files.upload(id, formData, taskFilesPath || undefined);
    }
    loadTaskFiles();
  };
  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !id) return;
    for (const file of files) {
      const formData = new FormData();
      formData.append('files', file);
      await api.tasks.files.upload(id, formData, taskFilesPath || undefined);
    }
    loadTaskFiles();
    e.target.value = '';
  };
  const handleDeleteFile = async (filename: string) => {
    if (!confirm('Удалить файл?')) return;
    await api.tasks.files.delete(id!, filename, taskFilesPath || undefined);
    loadTaskFiles();
  };
  const handleDownloadFile = async (filename: string) => {
    try {
      const response = await api.tasks.files.download(id!, filename, taskFilesPath || undefined);
      if (!response.ok) {
        alert('Ошибка скачивания файла');
        return;
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Отложенный revoke: немедленный отменяет скачивание в iOS Safari/Android WebView
      setTimeout(() => window.URL.revokeObjectURL(url), 60000);
    } catch (err: any) {
      alert('Ошибка скачивания: ' + err.message);
    }
  };
  // Закреплённые сообщения: дублируются компактным блоком поверх всего обсуждения
  const pinnedComments = useMemo(
    () =>
      comments
        .filter((comment) => Boolean(comment.pinnedAt))
        .sort(
          (a, b) =>
            new Date(b.pinnedAt || 0).getTime() -
            new Date(a.pinnedAt || 0).getTime(),
        ),
    [comments],
  );

  // Контакт для правой панели обсуждения (карточка + активность)
  useEffect(() => {
    const contactId = task?.contact?.id || null;
    if (!contactId) {
      setDiscussionContact(null);
      return;
    }
    let cancelled = false;
    api.contacts
      .get(contactId)
      .then((c) => {
        if (!cancelled) setDiscussionContact(c as DiscussionContact);
      })
      .catch(() => {
        if (!cancelled) setDiscussionContact(null);
      });
    return () => {
      cancelled = true;
    };
  }, [task?.contact?.id]);

  // Высота панелей обсуждения — до низа экрана, измеряется один раз
  // при открытии вкладки (и при ресайзе); без пересчёта на скролле,
  // иначе рост блоков порождает скролл страницы
  useEffect(() => {
    if (activeTab !== "comments") return;
    const MIN_HEIGHT = 240;
    const MAX_TRIM = 400; // суммарно не ужимаем блоки больше чем на это
    const measure = () => {
      const el = discussionSplitRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      const isMobile = window.innerWidth <= 1024;
      setDiscussionMobile(isMobile);
      const doc = document.documentElement;
      const viewport = Math.min(window.innerHeight, doc.clientHeight);
      // Мобильная версия: блок обсуждения чуть меньше высоты экрана, но
      // обязан умещаться в видимую область (с учётом шапки/вкладок сверху)
      if (isMobile) {
        if (top < 0) return; // страница прокручена — сохраняем текущую высоту
        // −80px: нижняя навигация приложения + отступ, чтобы поле ввода
        // не перекрывалось таб-баром
        const available = viewport - top - 80;
        setDiscussionPaneHeight(
          Math.max(320, Math.min(Math.round(viewport * 0.85), available)),
        );
        return;
      }
      if (top < 0) return; // страница уже прокручена — не меряем
      // −24px: отступ снизу под блоками
      setDiscussionPaneHeight(Math.max(MIN_HEIGHT, viewport - top - 24));
    };
    measure();
    // повторное измерение после полной отрисовки
    const timer = setTimeout(measure, 300);
    window.addEventListener("resize", measure);
    window.addEventListener("load", measure);
    // Постоянная защита: пока контент выше своего скролл-контейнера —
    // поджимаем блоки ровно на величину переполнения. Скроллится не
    // document, а внутренний контейнер лейаута, поэтому ищем его явно
    let trimmed = 0;
    const scrollerOf = (): HTMLElement => {
      let p = discussionSplitRef.current?.parentElement ?? null;
      while (p && p !== document.body) {
        const oy = getComputedStyle(p).overflowY;
        if (oy === "auto" || oy === "scroll") return p;
        p = p.parentElement;
      }
      return document.documentElement;
    };
    const safety = setInterval(() => {
      const el = discussionSplitRef.current;
      if (!el) return;
      // На мобильных блоки идут друг под другом — скролл страницы легитимен,
      // поджимать высоту не нужно
      if (window.innerWidth <= 1024) return;
      const scroller = scrollerOf();
      const overflow = scroller.scrollHeight - scroller.clientHeight;
      if (overflow > 0 && trimmed < MAX_TRIM) {
        const delta = Math.min(overflow + 1, MAX_TRIM - trimmed);
        trimmed += delta;
        setDiscussionPaneHeight((h) =>
          Math.max(MIN_HEIGHT, (h ?? window.innerHeight) - delta),
        );
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      clearInterval(safety);
      window.removeEventListener("resize", measure);
      window.removeEventListener("load", measure);
    };
  }, [activeTab, task?.id]);

  const loadTask = async () => {
    setLoading(true);
    try {
      const data = await api.tasks.get(id!);
      // Если пришли по хештегу #ticketNumber — подменяем URL на канонический id задачи
      if (data.id !== id) {
        navigate(`/tasks/${data.id}`, { replace: true });
        return;
      }
      setTask(data);
      setComments(data.comments || []);
      // Обсуждение открыто и загружено — сбрасываем бейдж непрочитанных в канбане
      api.comments.markRead(data.id).catch(() => {});
      setTaskAttachments(data.attachments || []);
      loadTaskFiles();
      setEditForm({
        title: data.title,
        description: data.description || "",
        priority: data.priority,
        dueDate: toDateTimeLocalValue(data.dueDate, user?.timezone),
        startDate: toDateTimeLocalValue(data.startDate, user?.timezone),
        assigneeIds: data.assignees?.map((a) => a.user.id) || [],
        curatorIds: data.curators?.map((c) => c.id) || [],
        contactId: data.contact?.id || "",
        dealId: data.deal?.id || "",
        address: data.address || "",
      });
      setContactText(data.contact?.name || "");
    } catch (err: any) {
      if (err.message?.includes('403') || err.message?.includes('Доступ запрещен')) {
        setError('Доступ запрещен: вы не являетесь создателем, исполнителем или куратором этой задачи');
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  };
  // Real-time обновление обсуждения: новые/удалённые комментарии применяем сразу
  // из события без полной перезагрузки задачи (иначе на каждое сообщение — спиннер всей страницы)
  useRealtime(['tasks','comments'], (data) => {
    if ((data.entity !== 'task' && data.entity !== 'comment') || data.id !== id) return;
    if (data.action === 'new_comment' && data.comment) {
      setComments(prev => prev.some(c => c.id === data.comment.id) ? prev : [...prev, data.comment]);
      return;
    }
    if (data.action === 'delete_comment' && data.commentId) {
      setComments(prev => prev.filter(c => c.id !== data.commentId));
      return;
    }
    if (data.action === 'update_comment' && data.comment) {
      setComments(prev =>
        prev.some(c => c.id === data.comment.id)
          ? prev.map(c => (c.id === data.comment.id ? { ...c, ...data.comment } : c))
          : [...prev, data.comment],
      );
      return;
    }
    loadTask();
  });
  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const data = await api.tasks.history(id!);
      setTaskHistory(data);
    } catch (err: any) {
      console.error("Failed to load history:", err);
    } finally {
      setHistoryLoading(false);
    }
  };
  const loadFinances = async () => {
    if (!id) return;
    setFinanceLoading(true);
    try {
      const data = await api.taskFinances.get(id);
      setFinances(data);
    } catch (err: any) {
      console.error("Failed to load finances:", err);
    } finally {
      setFinanceLoading(false);
    }
  };
  const getStatusLabel = (name: string) =>
    statuses.find((s) => s.name === name)?.label || name;
  const getStatusStyle = (name: string) => {
    const s = statuses.find((st) => st.name === name);
    return s
      ? { bg: s.color, text: s.textColor }
      : { bg: "var(--bg-hover)", text: "var(--text-secondary)" };
  };
  const getTaskBackground = (statusColor: string) => {
    const hex = statusColor.replace("#", "");
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, 0.08)`;
  };
  const getTaskBorderLeft = (statusColor: string) => {
    return `3px solid ${statusColor}`;
  };
  // Права роли на смену статуса: опция "Разрешить смену статуса у задач" + список доступных статусов
  const canChangeTaskStatus = isAdmin || (user as any)?.canChangeTaskStatus !== false;
  const allowedTaskStatusNames: string[] = (user as any)?.allowedTaskStatuses || [];
  const visibleStatuses = statuses.filter(
    (s) => allowedTaskStatusNames.length === 0 || allowedTaskStatusNames.includes(s.name)
  );
  const handleStatusChange = async (status: string) => {
    if (!task) return;
    if (!canChangeTaskStatus) {
      alert("Ваша роль не позволяет менять статус задач");
      return;
    }
    try {
      await api.tasks.update(task.id, { status });
      loadTask();
    } catch (err: any) {
      alert(err.message);
    }
  };
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task) return;
    setSaving(true);
    try {
      await api.tasks.update(task.id, {
        title: editForm.title,
        description: editForm.description,
        priority: editForm.priority,
        dueDate: editForm.dueDate ? fromDateTimeLocalValue(editForm.dueDate, user?.timezone) : undefined,
        startDate: editForm.startDate ? fromDateTimeLocalValue(editForm.startDate, user?.timezone) : undefined,
        assigneeIds: editForm.assigneeIds.length
          ? editForm.assigneeIds
          : undefined,
        curatorIds: editForm.curatorIds.length
          ? editForm.curatorIds
          : undefined,
        contactId: editForm.contactId || undefined,
        dealId: editForm.dealId || undefined,
        address: editForm.address || undefined,
      });
      setIsEditing(false);
      loadTask();
      loadFinances();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };
  const handleFileUpload = (attachment: FileAttachment) => {
    setPendingAttachments((prev) => [...prev, attachment]);
  };
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedComment = newComment.trim();
    if (!trimmedComment && !pendingAttachments.length) return;
    try {
      const content = trimmedComment || (pendingAttachments.length ? `📎 ${pendingAttachments.length} файл(ов)` : "");
      const attachmentIds = pendingAttachments.length
        ? pendingAttachments.map((a) => a.id)
        : undefined;
      const comment = await api.comments.create(id!, content, attachmentIds, isLinkedViewer ? false : isInternalComment);
      // SSE-событие new_comment от бэкенда может прийти раньше ответа API
      // (broadcast делается до res.json) — тогда комментарий уже в списке,
      // и без проверки он добавился бы второй раз
      setComments((prev) =>
        prev.some((c) => c.id === comment.id) ? prev : [...prev, comment]
      );
      setNewComment("");
      setPendingAttachments([]);
      // «Инкогнито» не сбрасываем: режим держится, пока пользователь сам его не выключит
    } catch (err: any) {
      alert(err.message);
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    // На телефоне Enter переносит строку, отправка только кнопкой
    if (e.key === "Enter" && !e.shiftKey && !isMobileKeyboard()) {
      e.preventDefault();
      handleAddComment(e as any);
    }
  };
  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await api.tasks.exportPdf(id!);
    } catch (err: any) {
      alert(err?.message || "Не удалось сформировать PDF");
    } finally {
      setExportingPdf(false);
    }
  };
  const handleDeleteComment = async (commentId: string) => {
    if (!confirm("Удалить комментарий?")) return;
    try {
      await api.comments.delete(id!, commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch (err: any) {
      alert(err.message);
    }
  };
  const handleTogglePinComment = async (commentId: string) => {
    if (pinningCommentId === commentId) return;
    setPinningCommentId(commentId);
    try {
      const updated = await api.comments.pin(id!, commentId);
      setComments((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
      );
    } catch (err: any) {
      alert(err.message);
    } finally {
      setPinningCommentId(null);
    }
  };
  const handleCreateSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subtaskTitle.trim()) return;
    try {
      await api.tasks.create({
        title: subtaskTitle,
        priority: subtaskPriority as any,
        dueDate: subtaskDueDate ? fromDateTimeLocalValue(subtaskDueDate, user?.timezone) : undefined,
        assigneeIds: subtaskAssigneeIds.length ? subtaskAssigneeIds : undefined,
        parentId: id!,
      });
      setShowSubtaskForm(false);
      setSubtaskTitle("");
      setSubtaskPriority("medium");
      setSubtaskDueDate("");
      setSubtaskAssigneeIds([]);
      loadTask();
    } catch (err: any) {
      alert(err.message);
    }
  };
  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!confirm("Удалить вложение?")) return;
    try {
      await api.uploads.delete(attachmentId);
      setTaskAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
    } catch (err: any) {
      alert(err.message);
    }
  };
  const formatTime = (date: string) =>
    new Date(date).toLocaleTimeString("ru", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString("ru", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  const formatDateOnly = (date: string) =>
    new Date(date).toLocaleDateString("ru", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  // Дата и время сообщения в обсуждениях: «12 сентября 2026 - 13:32»
  const formatCommentDateTime = (date: string) => {
    const d = new Date(date);
    const datePart = d
      .toLocaleDateString("ru", { day: "numeric", month: "long", year: "numeric" })
      .replace(/\s*г\.?$/, "");
    const timePart = d.toLocaleTimeString("ru", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${datePart} - ${timePart}`;
  };
  if (loading)
    return <div style={{ padding: 40, textAlign: "center" }}>Загрузка...</div>;
  if (error)
    return (
      <div style={{ padding: 40, textAlign: "center", color: "#dc2626" }}>
        {error}
      </div>
    );
  if (!task)
    return (
      <div style={{ padding: 40, textAlign: "center" }}>Задача не найдена</div>
    );
  // Внешний клиент, привязанный к контакту по телефону: только просмотр —
  // без смены статуса, без записи в завершённые задачи, без инкогнито
  // Просмотр от linked-контакта — только если это НЕ сотрудник (у сотрудника может быть связанная контактная карточка)
  const isLinkedViewer = !!(user as any)?.linkedContact && !((user as any)?.role === 'admin' || (typeof (user as any)?.role === 'object' && (user as any)?.role?.isEmployee === true));
  const currentStatus = statuses.find((s) => s.name === task.status);
  const taskCompleted = !!currentStatus && currentStatus.isActive === false;
  const st = getStatusStyle(task.status);
  const tabStyle = (isActive: boolean): React.CSSProperties => ({
    padding: "10px 20px",
    borderRadius: 12,
    border: "none",
    background: isActive ? "var(--text-primary)" : "transparent",
    color: isActive ? "var(--bg-card)" : "var(--text-secondary)",
    fontSize: 14,
    fontWeight: 500,
    cursor: "pointer",
    transition: "all 0.2s",
  });
  const renderHistoryValue = (
    field: string,
    value: string | null | undefined,
  ) => {
    if (!value)
      return (
        <span style={{ color: "var(--text-muted)", fontStyle: "italic" }}>
          пусто
        </span>
      );
    if (field === "status") return <span>{getStatusLabel(value)}</span>;
    if (field === "priority")
      return <span>{priorityLabels[value] || value}</span>;
    return <span>{value}</span>;
  };
  return (
    <div ref={taskRootRef}>
      {" "}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        {" "}
        <button
          onClick={() => navigate("/tasks")}
          style={{
            background: "none",
            border: "none",
            color: "var(--text-secondary)",
            cursor: "pointer",
            fontSize: 14,
          }}
        >
          ← Назад
        </button>{" "}
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {" "}
          {task && !isEditing && (
            <button
              onClick={handleExportPdf}
              disabled={exportingPdf}
              style={{
                padding: "6px 12px",
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                background: "var(--bg-card)",
                cursor: exportingPdf ? "default" : "pointer",
                fontSize: 13,
                color: "var(--text-primary)",
                opacity: exportingPdf ? 0.6 : 1,
              }}
            >
              {exportingPdf ? "⏳ Формируется…" : "📄 PDF"}
            </button>
          )}{" "}
          {task && (isAdmin || task.creatorId === user?.id || (task.curators || []).some(c => c.id === user?.id)) && !isEditing && activeTab === "details" && (
            <button
              onClick={() => setIsEditing(true)}
              title="Редактировать"
              style={{
                width: 34,
                height: 34,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 0,
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                background: "var(--bg-card)",
                cursor: "pointer",
                color: "var(--text-primary)",
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
            </button>
          )}{" "}
          {isAdmin && (
            <button
              onClick={() => {
                if (confirm("Удалить задачу?")) {
                  api.tasks.delete(task.id).then(() => navigate("/tasks"));
                }
              }}
              title="Удалить"
              style={{
                width: 34,
                height: 34,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 0,
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                background: "var(--bg-card)",
                color: "#dc2626",
                cursor: "pointer",
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                <line x1="10" y1="11" x2="10" y2="17" />
                <line x1="14" y1="11" x2="14" y2="17" />
              </svg>
            </button>
          )}{" "}
          {/* Выпадающий список статусов — виден при всех вкладках, расположен справа */}
          <div ref={statusDropdownRef} style={{ position: "relative" }}>
            {isLinkedViewer ? (
              <span
                title="Сменить статус может только сотрудник"
                style={{
                  padding: "6px 12px",
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  background: st.bg,
                  color: st.text,
                  fontSize: 13,
                  fontWeight: 500,
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                {getStatusLabel(task.status)}
              </span>
            ) : (
            <button
              onClick={() => setShowStatusDropdown(!showStatusDropdown)}
              style={{
                padding: "6px 12px",
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                background: st.bg,
                color: st.text,
                cursor: "pointer",
                fontSize: 13,
                fontWeight: 500,
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              {getStatusLabel(task.status)} ▼
            </button>
            )}
            {showStatusDropdown && (
              <div
                style={{
                  position: "absolute",
                  top: "calc(100% + 4px)",
                  right: 0,
                  background: "var(--bg-card)",
                  border: "1px solid var(--border-color)",
                  borderRadius: 12,
                  boxShadow: "var(--shadow)",
                  zIndex: 100,
                  minWidth: 180,
                  overflow: "hidden",
                }}
              >
                {visibleStatuses.map((s) => {
                  const active = task.status === s.name;
                  const style = getStatusStyle(s.name);
                  return (
                    <button
                      key={s.name}
                      onClick={() => {
                        handleStatusChange(s.name);
                        setShowStatusDropdown(false);
                      }}
                      disabled={active}
                      style={{
                        display: "block",
                        width: "100%",
                        padding: "8px 12px",
                        border: "none",
                        borderBottom: "1px solid var(--border-color)",
                        background: active ? style.bg : "transparent",
                        color: active ? style.text : "var(--text-primary)",
                        cursor: active ? "default" : "pointer",
                        fontSize: 13,
                        fontWeight: 500,
                        textAlign: "left",
                      }}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>{" "}
        </div>{" "}
      </div>{" "}
      {isEditing ? (
        <form
          onSubmit={handleSaveEdit}
          style={{
            padding: 24,
            borderRadius: 16,
            border: "1px solid var(--border-color)",
            background: "var(--bg-card)",
            boxShadow: "var(--shadow)",
            marginBottom: 16,
          }}
        >
          {" "}
          <h3
            style={{
              margin: "0 0 16px",
              fontSize: 18,
              color: "var(--text-primary)",
            }}
          >
            Редактировать задачу
          </h3>{" "}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {" "}
            <input
              placeholder="Название"
              value={editForm.title}
              onChange={(e) =>
                setEditForm({ ...editForm, title: e.target.value })
              }
              required
              style={{
                padding: 10,
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                fontSize: 14,
                background: "var(--bg-input)",
                color: "var(--text-primary)",
              }}
            />{" "}
            <ReactQuill
              theme="snow"
              value={editForm.description}
              onChange={(value) =>
                setEditForm({ ...editForm, description: value })
              }
              placeholder="Описание"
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
              formats={[
                "header",
                "bold",
                "italic",
                "underline",
                "strike",
                "list",
                "bullet",
                "color",
                "background",
                "link",
              ]}
            />{" "}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {" "}
              <select
                value={editForm.priority}
                onChange={(e) =>
                  setEditForm({ ...editForm, priority: e.target.value })
                }
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                  flex: 1,
                  background: "var(--bg-input)",
                  color: "var(--text-primary)",
                }}
              >
                {" "}
                <option value="low">Низкий</option>{" "}
                <option value="medium">Средний</option>{" "}
                <option value="high">Высокий</option>{" "}
                <option value="urgent">Срочный</option>{" "}
              </select>{" "}
              <input
                type="datetime-local"
                title="Начало срока"
                value={editForm.startDate}
                onChange={(e) =>
                  setEditForm({ ...editForm, startDate: e.target.value })
                }
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                  flex: 1,
                  background: "var(--bg-input)",
                  color: "var(--text-primary)",
                }}
              />{" "}
              <input
                type="datetime-local"
                title="Срок"
                value={editForm.dueDate}
                onChange={(e) =>
                  setEditForm({ ...editForm, dueDate: e.target.value })
                }
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                  flex: 1,
                  background: "var(--bg-input)",
                  color: "var(--text-primary)",
                }}
              />{" "}
            </div>{" "}
            <input
              type="text"
              placeholder="Адрес (для карты Яндекс)..."
              value={editForm.address}
              onChange={(e) =>
                setEditForm({ ...editForm, address: e.target.value })
              }
              style={{
                padding: 10,
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                fontSize: 14,
                width: "100%",
                background: "var(--bg-input)",
                color: "var(--text-primary)",
              }}
            />{" "}
            {isAdmin && (
              <ContactPicker
                text={contactText}
                onTextChange={(t) => {
                  setContactText(t);
                  if (editForm.contactId)
                    setEditForm({ ...editForm, contactId: "" });
                }}
                selected={
                  editForm.contactId
                    ? { id: editForm.contactId, name: contactText }
                    : null
                }
                onSelect={(c) => {
                  if (c) setContactText(c.name);
                  setEditForm({ ...editForm, contactId: c ? c.id : "" });
                }}
                placeholder="Поиск контакта..."
              />
            )}{" "}
            {isAdmin && (
              <EntityAutocomplete
                options={deals.map((d) => ({
                  id: d.id,
                  label: d.title,
                  hint: `${(d.value || 0).toLocaleString("ru")} ₽`,
                }))}
                valueId={editForm.dealId}
                placeholder="Поиск сделки..."
                onChange={(did) => setEditForm({ ...editForm, dealId: did })}
              />
            )}{" "}
            <select
              multiple
              value={editForm.assigneeIds}
              onChange={(e) =>
                setEditForm({
                  ...editForm,
                  assigneeIds: Array.from(
                    e.target.selectedOptions,
                    (o) => o.value,
                  ),
                })
              }
              style={{
                padding: 10,
                borderRadius: 12,
                border: "1px solid var(--border-color)",
                fontSize: 14,
                minHeight: 80,
                background: "var(--bg-input)",
                color: "var(--text-primary)",
              }}
            >
              {" "}
              {users
                .filter((u) => {
                  const r = typeof u.role === "string" ? null : u.role;
                  return r?.isAssignable !== false;
                })
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {userOptionLabel(u)}
                  </option>
                ))}{" "}
            </select>{" "}
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 13, fontWeight: 500 }}>Кураторы</label>
              <select
                multiple
                value={editForm.curatorIds}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    curatorIds: Array.from(
                      e.target.selectedOptions,
                      (o) => o.value,
                    ),
                  })
                }
                style={{
                  padding: 10,
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  fontSize: 14,
                  minHeight: 80,
                  background: "var(--bg-input)",
                  color: "var(--text-primary)",
                }}
              >
                {users
                  .filter((u) => u.canBeCurator)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </div>{" "}
            <div
              style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}
            >
              {" "}
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                style={{
                  padding: "8px 16px",
                  borderRadius: 12,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  cursor: "pointer",
                  color: "var(--text-primary)",
                }}
              >
                Отмена
              </button>{" "}
              <button
                type="submit"
                disabled={saving}
                style={{
                  padding: "8px 16px",
                  borderRadius: 12,
                  border: "none",
                  background: "var(--text-primary)",
                  color: "var(--bg-card)",
                  cursor: saving ? "not-allowed" : "pointer",
                  opacity: saving ? 0.7 : 1,
                }}
              >
                {saving ? "Сохранение..." : "Сохранить"}
              </button>{" "}
            </div>{" "}
          </div>{" "}
        </form>
      ) : (
        <div>
          {" "}
          <div
            className="task-tabs"
            ref={taskTabsRef}
            style={{
              display: "flex",
              gap: 8,
              marginBottom: 16,
              flexWrap: "wrap",
            }}
          >
            {" "}
            <button
              className="task-tab"
              style={tabStyle(activeTab === "comments")}
              onClick={() => setActiveTab("comments")}
              title="Обсуждение"
            >
              <svg className="task-tab-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
              <span className="task-tab-label">Обсуждение ({comments.length})</span>
              {comments.length > 0 && <span className="task-tab-badge">{comments.length}</span>}
            </button>{" "}
            <button
              className="task-tab"
              style={tabStyle(activeTab === "details")}
              onClick={() => setActiveTab("details")}
              title="Задача"
            >
              <svg className="task-tab-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 11 12 14 22 4" />
                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
              </svg>
              <span className="task-tab-label">Задача</span>
            </button>{" "}
            <button
              className="task-tab"
              style={tabStyle(activeTab === "subtasks")}
              onClick={() => setActiveTab("subtasks")}
              title="Подзадачи"
            >
              <svg className="task-tab-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <line x1="3" y1="6" x2="3.01" y2="6" />
                <line x1="3" y1="12" x2="3.01" y2="12" />
                <line x1="3" y1="18" x2="3.01" y2="18" />
              </svg>
              <span className="task-tab-label">Подзадачи ({task.children?.length || 0})</span>
              {(task.children?.length || 0) > 0 && <span className="task-tab-badge">{task.children?.length}</span>}
            </button>{" "}
            <button
              className="task-tab"
              style={tabStyle(activeTab === "history")}
              onClick={() => setActiveTab("history")}
              title="История"
            >
              <svg className="task-tab-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 3v5h5" />
                <path d="M3.05 13A9 9 0 1 0 6 5.3L3 8" />
                <path d="M12 7v5l4 2" />
              </svg>
              <span className="task-tab-label">История ({taskHistory.length})</span>
              {taskHistory.length > 0 && <span className="task-tab-badge">{taskHistory.length}</span>}
            </button>
            {canSeeFinances && (
            <button
              className="task-tab"
              style={tabStyle(activeTab === "finances")}
              onClick={() => setActiveTab("finances")}
              title="Финансы"
            >
              <svg className="task-tab-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect width="20" height="12" x="2" y="6" rx="2" />
                <circle cx="12" cy="12" r="2" />
                <path d="M6 12h.01M18 12h.01" />
              </svg>
              <span className="task-tab-label">Финансы</span>
            </button>
            )}{" "}
            <button
              className="task-tab"
              style={tabStyle(activeTab === "files")}
              onClick={() => setActiveTab("files")}
              title="Файлы"
            >
              <svg className="task-tab-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 0 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
              <span className="task-tab-label">Файлы ({taskFiles.length})</span>
              {taskFiles.length > 0 && <span className="task-tab-badge">{taskFiles.length}</span>}
            </button>{" "}
          </div>{" "}
          <div>
            {activeTab === "details" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {" "}
              <div
                style={{
                  padding: 24,
                  borderRadius: 16,
                  border: "1px solid var(--border-color)",
                  background: getTaskBackground(st.bg),
                  borderLeft: getTaskBorderLeft(st.bg),
                  boxShadow: "var(--shadow)",
                }}
              >
                {" "}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    marginBottom: 12,
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  {" "}
                  <h1
                    style={{
                      fontSize: 20,
                      fontWeight: 600,
                      margin: 0,
                      flex: 1,
                      color: "var(--text-primary)",
                    }}
                  >
                    #{task.ticketNumber} {task.title}
                  </h1>{" "}
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    {" "}
                    <button
                      type="button"
                      title="Скопировать ссылку на публичный статус заявки для клиента"
                      onClick={(e) => {
                        navigator.clipboard?.writeText(`${window.location.origin}/status/${task.ticketNumber}`).then(() => {
                          const el = e.currentTarget as HTMLButtonElement;
                          const prev = el.textContent;
                          el.textContent = "Скопировано";
                          setTimeout(() => { el.textContent = prev; }, 1500);
                        }).catch(() => {});
                      }}
                      style={{
                        padding: "4px 10px",
                        borderRadius: 10,
                        fontSize: 12,
                        fontWeight: 500,
                        border: "1px solid var(--border-color, #d5dae3)",
                        background: "transparent",
                        color: "var(--text-primary)",
                        cursor: "pointer",
                      }}
                    >
                      Ссылка клиенту
                    </button>{" "}
                    <span
                      style={{
                        padding: "4px 10px",
                        borderRadius: 10,
                        fontSize: 12,
                        background: st.bg,
                        color: st.text,
                        fontWeight: 500,
                      }}
                    >
                      {getStatusLabel(task.status)}
                    </span>{" "}
                    <span
                      style={{
                        padding: "4px 10px",
                        borderRadius: 10,
                        fontSize: 12,
                        background:
                          task.priority === "urgent"
                            ? "#fee2e2"
                            : task.priority === "high"
                              ? "#fef3c7"
                              : "var(--bg-hover)",
                        color:
                          task.priority === "urgent"
                            ? "#dc2626"
                            : task.priority === "high"
                              ? "#92400e"
                              : "var(--text-secondary)",
                        fontWeight: 500,
                      }}
                    >
                      {priorityLabels[task.priority]}
                    </span>{" "}
                  </div>{" "}
                </div>{" "}
                <div
                  className="rich-text"
                  style={{ marginBottom: 16 }}
                  onClick={onTagClick}
                  dangerouslySetInnerHTML={{
                    __html: safeHtml(linkifyTaskTagsHtml(
                      task.description ||
                      "<em style=&#34;color: var(--text-muted)&#34;>Нет описания</em>"
                    )),
                  }}
                />{" "}
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 12,
                    fontSize: 13,
                    color: "var(--text-secondary)",
                  }}
                >
                  {" "}
                  <div>
                    <strong style={{ color: "var(--text-muted)" }}>
                      Начало срока:
                    </strong>{" "}
                    {task.startDate ? formatDateTime(task.startDate, user?.timezone) : "Не указано"}
                  </div>{" "}
                  <div>
                    <strong style={{ color: "var(--text-muted)" }}>
                      Срок:
                    </strong>{" "}
                    {task.dueDate ? formatDateTime(task.dueDate, user?.timezone) : "Не указан"}
                  </div>{" "}
                  <div>
                    <strong style={{ color: "var(--text-muted)" }}>
                      Адрес:
                    </strong>{" "}
                    {task.address || "Не указан"}
                  </div>{" "}
                  <div>
                    <strong style={{ color: "var(--text-muted)" }}>
                      Создано:
                    </strong>{" "}
                    {new Date(task.createdAt).toLocaleDateString("ru")}
                  </div>{" "}
                  <div>
                    <strong style={{ color: "var(--text-muted)" }}>
                      Проект:
                    </strong>{" "}
                    {task.project?.name || "—"}
                  </div>{" "}
                  <div>
                    <strong style={{ color: "var(--text-muted)" }}>
                      Контакт:
                    </strong>{" "}
                    {task.contact ? (
                      <span
                        style={{ color: "#1565c0", cursor: "pointer" }}
                        onClick={() => navigate(`/contacts/${task.contact!.id}`)}
                      >
                        {task.contact.name}
                      </span>
                    ) : (
                      "—"
                    )}
                  </div>{" "}
                </div>{" "}
                {task.address && (
                  <div style={{ marginTop: 12 }}>
                    <TaskMap address={task.address} />
                  </div>
                )}{" "}
                <div style={{ marginTop: 12 }}>
                  {" "}
                  <strong style={{ color: "var(--text-muted)", fontSize: 13 }}>
                    Исполнители:
                  </strong>{" "}
                  {task.assignees?.length ? (
                    task.assignees.map((a) => a.user.name).join(", ")
                  ) : (
                    <span style={{ color: "var(--text-muted)" }}>
                      Не назначены
                    </span>
                  )}{" "}
                </div>{" "}
                {task.curators && task.curators.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <strong style={{ color: "var(--text-muted)", fontSize: 13 }}>
                      Кураторы:
                    </strong>{" "}
                    {task.curators.map((c) => c.name).join(", ")}
                  </div>
                )}{" "}
                <AttachmentList
                  attachments={taskAttachments}
                  onDelete={handleDeleteAttachment}
                />{" "}
              </div>{" "}
            </div>
          )}{" "}
          {activeTab === "subtasks" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {" "}
              <div
                style={{
                  padding: 24,
                  borderRadius: 16,
                  border: "1px solid var(--border-color)",
                  background: getTaskBackground(st.bg),
                  borderLeft: getTaskBorderLeft(st.bg),
                  boxShadow: "var(--shadow)",
                }}
              >
                {" "}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 12,
                  }}
                >
                  {" "}
                  <h3
                    style={{
                      margin: 0,
                      fontSize: 16,
                      color: "var(--text-primary)",
                    }}
                  >
                    Подзадачи
                  </h3>{" "}
                  <button
                    onClick={() => setShowSubtaskForm(!showSubtaskForm)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 10,
                      border: "none",
                      background: "var(--text-primary)",
                      color: "var(--bg-card)",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    {showSubtaskForm ? "Отмена" : "+ Добавить"}
                  </button>{" "}
                </div>{" "}
                {showSubtaskForm && (
                  <form
                    onSubmit={handleCreateSubtask}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                      marginBottom: 16,
                      padding: 16,
                      background: "var(--bg-input)",
                      borderRadius: 12,
                    }}
                  >
                    {" "}
                    <ReactQuill
                      theme="snow"
                      value={subtaskTitle}
                      onChange={(value) =>
                        setSubtaskTitle(value.replace(/<[^>]*>/g, "").trim())
                      }
                      placeholder="Название подзадачи"
                      modules={{ toolbar: false }}
                    />{" "}
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      {" "}
                      <select
                        value={subtaskPriority}
                        onChange={(e) => setSubtaskPriority(e.target.value)}
                        style={{
                          padding: 10,
                          borderRadius: 12,
                          border: "1px solid var(--border-color)",
                          fontSize: 14,
                          flex: 1,
                          background: "var(--bg-input)",
                          color: "var(--text-primary)",
                        }}
                      >
                        {" "}
                        <option value="low">Низкий</option>{" "}
                        <option value="medium">Средний</option>{" "}
                        <option value="high">Высокий</option>{" "}
                        <option value="urgent">Срочный</option>{" "}
                      </select>{" "}
                      <input
                        type="datetime-local"
                        value={subtaskDueDate}
                        onChange={(e) => setSubtaskDueDate(e.target.value)}
                        style={{
                          padding: 10,
                          borderRadius: 12,
                          border: "1px solid var(--border-color)",
                          fontSize: 14,
                          flex: 1,
                          background: "var(--bg-input)",
                          color: "var(--text-primary)",
                        }}
                      />{" "}
                    </div>{" "}
                    <select
                      multiple
                      value={subtaskAssigneeIds}
                      onChange={(e) =>
                        setSubtaskAssigneeIds(
                          Array.from(e.target.selectedOptions, (o) => o.value),
                        )
                      }
                      style={{
                        padding: 10,
                        borderRadius: 12,
                        border: "1px solid var(--border-color)",
                        fontSize: 14,
                        minHeight: 80,
                        background: "var(--bg-input)",
                        color: "var(--text-primary)",
                      }}
                    >
                      {" "}
                      {users
                        .filter((u) => {
                          const r = typeof u.role === "string" ? null : u.role;
                          return r?.isAssignable !== false;
                        })
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}{" "}
                    </select>{" "}
                    <button
                      type="submit"
                      style={{
                        padding: "8px 16px",
                        borderRadius: 12,
                        border: "none",
                        background: "var(--text-primary)",
                        color: "var(--bg-card)",
                        cursor: "pointer",
                        fontSize: 14,
                      }}
                    >
                      Создать подзадачу
                    </button>{" "}
                  </form>
                )}{" "}
                {task.children?.length ? (
                  <div
                    style={{ display: "flex", flexDirection: "column", gap: 8 }}
                  >
                    {" "}
                    {task.children.map((sub) => {
                      const sst = getStatusStyle(sub.status);
                      const subBg = getTaskBackground(sst.bg);
                      const subBorder = getTaskBorderLeft(sst.bg);
                      return (
                        <div
                          key={sub.id}
                          onClick={() => navigate(`/tasks/${sub.id}`)}
                          style={{
                            padding: 12,
                            borderRadius: 12,
                            background: subBg,
                            borderLeft: subBorder,
                            cursor: "pointer",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                          }}
                        >
                          {" "}
                          <span
                            style={{
                              fontSize: 14,
                              color: "var(--text-primary)",
                            }}
                          >
                            {sub.title}
                          </span>{" "}
                          <span
                            style={{
                              padding: "3px 8px",
                              borderRadius: 8,
                              fontSize: 11,
                              background: sst.bg,
                              color: sst.text,
                              fontWeight: 500,
                            }}
                          >
                            {getStatusLabel(sub.status)}
                          </span>{" "}
                        </div>
                      );
                    })}{" "}
                  </div>
                ) : (
                  <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
                    Нет подзадач
                  </div>
                )}{" "}
              </div>{" "}
            </div>
          )}{" "}
          {activeTab === "comments" && (
            <div className="task-discussion-split" ref={discussionSplitRef}>
              {" "}
              <div
                className="task-discussion-pane"
                style={{
                  height: discussionPaneHeight ?? "calc(100vh - 280px)",
                  // на мобильном отключаем flex-растяжение, иначе колонка
                  // игнорирует заданную высоту
                  ...(discussionMobile ? { flex: "0 0 auto" } : {}),
                }}
              >
              {" "}
              <div
                style={{
                  padding: 24,
                  borderRadius: 16,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  boxShadow: "var(--shadow)",
                  display: "flex",
                  flexDirection: "column",
                  height: "100%",
                  minHeight: 300,
                  boxSizing: "border-box",
                }}
              >
                {" "}
                {pinnedComments.length > 0 && (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 14,
                      border: "1px solid rgba(255,193,7,0.40)",
                      background: "rgba(255,193,7,0.08)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                      marginBottom: 8,
                      flexShrink: 0,
                      maxHeight: "35%",
                      overflowY: "auto",
                    }}
                  >
                    {pinnedComments.map((pinnedComment) => (
                      <div
                        key={`pinned-${pinnedComment.id}`}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            flexWrap: "wrap",
                          }}
                        >
                          <Avatar
                            name={pinnedComment.author?.name || "—"}
                            avatar={pinnedComment.author?.avatar}
                            size={18}
                          />
                          <span style={{ flex: 1 }} />
                          <span
                            style={{
                              fontSize: 11,
                              color: "var(--text-muted)",
                            }}
                          >
                            {formatCommentDateTime(pinnedComment.createdAt)}
                          </span>
                          {pinnedComment.editedAt && (
                            <span
                              title={`Отредактировано: ${formatCommentDateTime(pinnedComment.editedAt)}`}
                              style={{ fontSize: 11, color: "var(--text-muted)" }}
                            >
                              (ред.)
                            </span>
                          )}
                          <button
                            onClick={() => handleTogglePinComment(pinnedComment.id)}
                            title={pinnedComment.pinnedAt ? "Открепить сообщение" : "Закрепить сообщение"}
                            disabled={pinningCommentId === pinnedComment.id}
                            style={{
                              background: "none",
                              border: "none",
                              cursor: pinningCommentId === pinnedComment.id ? "default" : "pointer",
                              fontSize: 12,
                              padding: 0,
                              lineHeight: 1,
                              color: "#ffc107",
                              opacity: pinningCommentId === pinnedComment.id ? 0.55 : 1,
                            }}
                          >
                            {pinnedComment.pinnedAt ? "★" : "☆"}
                          </button>
                        </div>
                        <div
                          className="comment-select"
                          style={{
                            fontSize: 14,
                            lineHeight: 1.45,
                            color: "var(--text-primary)",
                            wordBreak: "break-word",
                          }}
                        >
                          {/<[a-z][\s\S]*>/i.test(pinnedComment.content) ? (
                            <div
                              className="rich-text"
                              style={{ fontSize: "inherit", lineHeight: "inherit", color: "inherit" }}
                              onClick={onTagClick}
                              dangerouslySetInnerHTML={{
                                __html: safeHtml(linkifyTaskTagsHtml(pinnedComment.content)),
                              }}
                            />
                          ) : (
                            <LinkifyText text={pinnedComment.content} />
                          )}
                        </div>
                        {pinnedComment.attachments && pinnedComment.attachments.length > 0 && (
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            📎 {pinnedComment.attachments.length}
                          </div>
                        )}
                        <a
                          href={`#comment-${pinnedComment.id}`}
                          style={{ fontSize: 11, color: "var(--text-muted)", textDecoration: "none" }}
                        >
                          Показать в обсуждении
                        </a>
                      </div>
                    ))}
                  </div>
                )}{" "}
                <div
                  ref={commentsRef}
                  style={{
                    flex: 1,
                    overflowY: "auto",
                    overflowX: "hidden",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    padding: "8px 4px",
                  }}
                  className="no-scrollbar"
                >
                  {" "}
                  {comments.length === 0 && (
                    <div
                      style={{
                        textAlign: "center",
                        color: "var(--text-muted)",
                        fontSize: 14,
                        marginTop: 80,
                      }}
                    >
                      Нет сообщений. Напишите первое!
                    </div>
                  )}{" "}
                  {comments.map((c, idx) => {
                    const isMe = c.authorId === user?.id;
                    // Сообщения с аудио-записью растягиваем на всю ширину чата
                    const hasAudio = c.content?.includes("<audio") ?? false;
                    const showName =
                      !isMe &&
                      (idx === 0 || comments[idx - 1].authorId !== c.authorId);
                    return (
                      <div
                        key={c.id}
                        id={`comment-${c.id}`}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: isMe ? "flex-end" : "flex-start",
                          maxWidth: "100%",
                          padding: "2px 8px",
                          scrollMarginTop: 80,
                        }}
                      >
                        {" "}
                        {showName && (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              marginBottom: 4,
                              marginLeft: 8,
                            }}
                          >
                            {" "}
                            <Avatar
                              name={c.author?.name || "—"}
                              avatar={c.author?.avatar}
                              size={18}
                            />{" "}
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 600,
                                color: "var(--text-muted)",
                              }}
                            >
                              {c.author?.name || "Неизвестный"}
                            </span>{" "}
                          </div>
                        )}{" "}
                        <div
                          style={{
                            maxWidth: hasAudio ? "100%" : "78%",
                            minWidth: hasAudio ? 280 : 48,
                            padding: "12px 16px",
                            borderRadius: isMe
                              ? "22px 22px 6px 22px"
                              : "22px 22px 22px 6px",
                            fontSize: 15,
                            lineHeight: 1.45,
                            wordBreak: "break-word",
                            position: "relative",
                            overflow: "hidden",
                            background: c.isInternal
                              ? "linear-gradient(135deg, rgba(255,193,7,0.15) 0%, rgba(255,193,7,0.05) 100%)"
                              : isMe
                                ? "linear-gradient(135deg, #007aff 0%, #5856d6 50%, #af52de 100%)"
                                : "linear-gradient(135deg, var(--bg-hover) 0%, var(--bg-input) 100%)",
                            color: c.isInternal ? "var(--text-primary)" : isMe ? "#fff" : "var(--text-primary)",
                            boxShadow: c.isInternal
                              ? "0 4px 20px rgba(255,193,7,0.20), inset 0 1px 0 rgba(255,255,255,0.50)"
                              : isMe
                                ? "0 4px 20px rgba(0,122,255,0.35), inset 0 1px 0 rgba(255,255,255,0.25)"
                                : "0 4px 20px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.50)",
                            border: c.isInternal
                              ? "1px solid rgba(255,193,7,0.50)"
                              : isMe
                                ? "1px solid rgba(120,180,255,0.40)"
                                : "1px solid var(--border-color)",
                          }}
                        >
                          {" "}
                          <div
                            style={{
                              position: "absolute",
                              top: 0,
                              left: 0,
                              right: 0,
                              height: "50%",
                              borderRadius: "22px 22px 0 0",
                              background:
                                "linear-gradient(180deg, rgba(255,255,255,0.25) 0%, rgba(255,255,255,0) 100%)",
                              pointerEvents: "none",
                            }}
                          />{" "}
                          <div className="comment-select" style={{ position: "relative", zIndex: 1 }}>
                            {" "}
                            {c.isInternal && (
                              <div style={{ fontSize: 11, color: "#ffc107", marginBottom: 4, fontWeight: 600 }}>
                                🔒 Внутреннее сообщение
                              </div>
                            )}
                            <div style={{ marginBottom: 4 }}>
                              {/<[a-z][\s\S]*>/i.test(c.content) ? (
                                <div
                                  className="rich-text"
                                  style={{
                                    fontSize: "inherit",
                                    lineHeight: "inherit",
                                    color: "inherit",
                                  }}
                                  onClick={onTagClick}
                                  dangerouslySetInnerHTML={{
                                    __html: safeHtml(linkifyTaskTagsHtml(c.content)),
                                  }}
                                />
                              ) : (
                                <LinkifyText text={c.content} />
                              )}
                            </div>{" "}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "flex-end",
                                gap: 6,
                              }}
                            >
                              {" "}
                              <span
                                style={{
                                  fontSize: 11,
                                  opacity: isMe ? 0.85 : 0.6,
                                  fontWeight: 500,
                                }}
                              >
                                {formatCommentDateTime(c.createdAt)}
                              </span>
                              {c.editedAt && (
                                <span
                                  title={`Отредактировано: ${formatCommentDateTime(c.editedAt)}`}
                                  style={{
                                    fontSize: 11,
                                    color: isMe ? "rgba(255,255,255,0.75)" : "var(--text-muted)",
                                  }}
                                >
                                  (ред.)
                                </span>
                              )}{" "}
                              <button
                                onClick={() => handleTogglePinComment(c.id)}
                                title={c.pinnedAt ? "Открепить сообщение" : "Закрепить сообщение"}
                                disabled={pinningCommentId === c.id}
                                style={{
                                  background: "none",
                                  border: "none",
                                  cursor: pinningCommentId === c.id ? "default" : "pointer",
                                  fontSize: 12,
                                  padding: 0,
                                  lineHeight: 1,
                                  color: c.pinnedAt
                                    ? "#ffc107"
                                    : isMe
                                      ? "rgba(255,255,255,0.75)"
                                      : "var(--text-muted)",
                                  opacity: pinningCommentId === c.id ? 0.55 : 1,
                                }}
                              >
                                {c.pinnedAt ? "★" : "☆"}
                              </button>{" "}
                              {isMe && (
                                <button
                                  onClick={() => handleDeleteComment(c.id)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    color: "rgba(255,255,255,0.70)",
                                    cursor: "pointer",
                                    fontSize: 11,
                                    padding: 0,
                                  }}
                                >
                                  ✕
                                </button>
                              )}{" "}
                            </div>{" "}
                          </div>{" "}
                          {c.attachments && c.attachments.length > 0 && (
                            <div
                              style={{
                                marginTop: 10,
                                position: "relative",
                                zIndex: 1,
                                display: "flex",
                                flexDirection: "column",
                                gap: 8,
                              }}
                            >
                              {" "}
                              {c.attachments.map((a) => {
                                const origin =
                                  typeof window !== "undefined"
                                    ? window.location.origin
                                    : "";
                                const fileUrl = a.path.startsWith("http")
                                  ? a.path
                                  : `${origin}${a.path}`;
                                const downloadUrl = `${origin}/api/uploads/${a.id}/download?token=${encodeURIComponent(localStorage.getItem('token') || '')}`;
                                const isImage =
                                  a.mimeType?.startsWith("image/");
                                const isVideo =
                                  a.mimeType?.startsWith("video/");
                                if (isImage) {
                                  return (
                                    <div
                                      key={a.id}
                                      onClick={() => setModalImage(fileUrl)}
                                      style={{
                                        cursor: "pointer",
                                        display: "block",
                                      }}
                                    >
                                      {" "}
                                      <img
                                        src={fileUrl}
                                        alt={a.originalName}
                                        style={{
                                          maxWidth: 220,
                                          maxHeight: 180,
                                          borderRadius: 14,
                                          objectFit: "cover",
                                          display: "block",
                                          boxShadow:
                                            "0 4px 16px rgba(0,0,0,0.20)",
                                          border:
                                            "1px solid rgba(255,255,255,0.15)",
                                          cursor: "pointer",
                                          transition: "transform 0.2s ease",
                                        }}
                                        onMouseEnter={(e) => {
                                          (
                                            e.target as HTMLElement
                                          ).style.transform = "scale(1.02)";
                                        }}
                                        onMouseLeave={(e) => {
                                          (
                                            e.target as HTMLElement
                                          ).style.transform = "scale(1)";
                                        }}
                                      />{" "}
                                    </div>
                                  );
                                }
                                if (isVideo) {
                                  return (
                                    <video
                                      key={a.id}
                                      src={fileUrl}
                                      controls
                                      preload="metadata"
                                      style={{
                                        maxWidth: 320,
                                        maxHeight: 240,
                                        borderRadius: 14,
                                        display: "block",
                                        boxShadow: "0 4px 16px rgba(0,0,0,0.20)",
                                        border:
                                          "1px solid rgba(255,255,255,0.15)",
                                        background: "#000",
                                      }}
                                    />
                                  );
                                }
                                return (
                                  <a
                                    key={a.id}
                                    href={downloadUrl}
                                    download={a.originalName}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 6,
                                      padding: "6px 12px",
                                      borderRadius: 12,
                                      background: isMe
                                        ? "rgba(255,255,255,0.15)"
                                        : "var(--bg-hover)",
                                      color: isMe
                                        ? "#fff"
                                        : "var(--text-primary)",
                                      fontSize: 13,
                                      textDecoration: "none",
                                      border: isMe
                                        ? "1px solid rgba(255,255,255,0.20)"
                                        : "1px solid var(--border-color)",
                                      backdropFilter: "blur(10px)",
                                      transition: "all 0.2s ease",
                                      cursor: "pointer",
                                      maxWidth: "100%",
                                    }}
                                    onMouseEnter={(e) => {
                                      (
                                        e.currentTarget as HTMLElement
                                      ).style.background = isMe
                                        ? "rgba(255,255,255,0.25)"
                                        : "var(--bg-body)";
                                    }}
                                    onMouseLeave={(e) => {
                                      (
                                        e.currentTarget as HTMLElement
                                      ).style.background = isMe
                                        ? "rgba(255,255,255,0.15)"
                                        : "var(--bg-hover)";
                                    }}
                                  >
                                    {" "}
                                    <span style={{ fontSize: 16 }}>
                                      📎
                                    </span>{" "}
                                    <span
                                      style={{
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                        whiteSpace: "nowrap",
                                        maxWidth: 140,
                                      }}
                                    >
                                      {a.originalName}
                                    </span>{" "}
                                    <span
                                      style={{
                                        fontSize: 11,
                                        opacity: 0.6,
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      ({(a.size / 1024).toFixed(1)} KB)
                                    </span>{" "}
                                  </a>
                                );
                              })}{" "}
                            </div>
                          )}{" "}
                        </div>{" "}
                      </div>
                    );
                  })}{" "}
                </div>{" "}
                {!(isLinkedViewer && taskCompleted) ? (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    marginTop: 14,
                    padding: "12px 0",
                    borderTop: "1px solid var(--border-color)",
                  }}
                >
                  {/* Toolbar */}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {!isLinkedViewer && (
<button
                      type="button"
                      onClick={() => setIsInternalComment(!isInternalComment)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "5px 12px",
                        borderRadius: 8,
                        border: isInternalComment
                          ? "1px solid rgba(255,193,7,0.60)"
                          : "1px solid var(--border-color)",
                        background: isInternalComment
                          ? "rgba(255,193,7,0.12)"
                          : "var(--bg-input)",
                        color: isInternalComment ? "#b8860b" : "var(--text-secondary)",
                        fontSize: 13,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                        transition: "all 0.2s ease",
                      }}
                    >
                      🥷 Инкогнито
                    </button>
)}
                    {canViewReminders && (
                      <>
                        <div style={{ flex: 1 }} />
                        <button
                          type="button"
                          onClick={() => setShowReminderModal(true)}
                          title='Новое напоминание'
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "5px 12px",
                            borderRadius: 8,
                            border: "1px solid var(--border-color)",
                            background: "var(--bg-input)",
                            color: "var(--text-secondary)",
                            fontSize: 13,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                            transition: "all 0.2s ease",
                          }}
                        >
                          🔔 {taskRemindersCount > 0 ? '+' : 'Новое напоминание'}
                        </button>
                        {taskRemindersCount > 0 && (
                          <button
                            type="button"
                            onClick={() => navigate(`/reminders?taskId=${id}`)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 5,
                              padding: "5px 12px",
                              borderRadius: 8,
                              border: "1px solid var(--border-color)",
                              background: "var(--bg-input)",
                              color: "var(--text-secondary)",
                              fontSize: 13,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                              transition: "all 0.2s ease",
                            }}
                          >
                            Напоминаний: {taskRemindersCount}
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {/* Pending attachments */}
                  {pendingAttachments.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {pendingAttachments.map((att) => (
                        <div
                          key={att.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '6px 12px',
                            borderRadius: 10,
                            background: 'var(--bg-input)',
                            fontSize: 13,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <span>📎 {att.originalName}</span>
                          <button
                            onClick={() => setPendingAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              fontSize: 14,
                              padding: 0,
                            }}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Input row: единое поле на всю ширину — «+», ввод и отправка внутри */}
                  <div style={{
                    flex: 1,
                    minWidth: 0,
                    display: "flex",
                    alignItems: "center",
                    borderRadius: 20,
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-input)",
                    padding: "0 8px 0 4px",
                  }}>
                    <FileUpload
                      entityType="comment"
                      entityId={id!}
                      onUpload={handleFileUpload}
                      isDark={isDark}
                      variant="plain"
                      multiple={true}
                    />
                    <textarea
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                      onKeyDown={handleKeyDown}
                      enterKeyHint="enter"
                      placeholder="Написать сообщение..."
                      rows={1}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        border: "none",
                        outline: "none",
                        background: "transparent",
                        padding: "10px 4px",
                        color: "var(--text-primary)",
                        fontSize: 15,
                        fontFamily: "inherit",
                        lineHeight: "20px",
                        resize: "none",
                        minHeight: 40,
                        maxHeight: 120,
                      }}
                    />
                    <button
                      onClick={handleAddComment}
                      disabled={!newComment.trim() && !pendingAttachments.length}
                      style={{
                        width: 36,
                        height: 36,
                        border: "none",
                        background: "transparent",
                        color:
                          newComment.trim() || pendingAttachments.length
                            ? "#007AFF"
                            : isDark
                              ? "rgba(255,255,255,0.45)"
                              : "rgba(0,0,0,0.35)",
                        fontSize: 22,
                        fontWeight: 300,
                        lineHeight: "36px",
                        textAlign: "center",
                        padding: 0,
                        cursor:
                          newComment.trim() || pendingAttachments.length
                            ? "pointer"
                            : "not-allowed",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        transition: "color 0.2s ease",
                      }}
                    >
                      ➤
                    </button>
                  </div>
                </div>
                ) : (
                  <div style={{ marginTop: 14, padding: "12px 0", borderTop: "1px solid var(--border-color)", fontSize: 14, color: "var(--text-secondary)", textAlign: "center" }}>
                    Обсуждение завершённой задачи доступно только сотрудникам
                  </div>
                )}{" "}
              </div>{" "}
              </div>
              <div
                className="task-discussion-pane"
                style={{ height: discussionMobile ? "auto" : discussionPaneHeight ?? "calc(100vh - 280px)" }}
              >
                <TaskDiscussionContact
                  contact={discussionContact}
                  onUpdate={(updated) => setDiscussionContact(updated)}
                  maxHeight={discussionMobile ? "70vh" : undefined}
                />
              </div>
            </div>
          )}{" "}
          {activeTab === "history" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {" "}
              <div
                style={{
                  padding: 24,
                  borderRadius: 16,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  boxShadow: "var(--shadow)",
                }}
              >
                {" "}
                <h3
                  style={{
                    margin: "0 0 16px",
                    fontSize: 16,
                    color: "var(--text-primary)",
                  }}
                >
                  История изменений
                </h3>{" "}
                {historyLoading ? (
                  <div
                    style={{
                      textAlign: "center",
                      color: "var(--text-muted)",
                      padding: 40,
                    }}
                  >
                    Загрузка...
                  </div>
                ) : taskHistory.length === 0 ? (
                  <div
                    style={{
                      textAlign: "center",
                      color: "var(--text-muted)",
                      fontSize: 14,
                      padding: 40,
                    }}
                  >
                    История изменений пуста
                  </div>
                ) : (
                  <div
                    style={{ display: "flex", flexDirection: "column", gap: 8 }}
                  >
                    {" "}
                    {taskHistory.map((h, idx) => {
                      const prev = taskHistory[idx + 1];
                      const showDate =
                        !prev ||
                        new Date(h.createdAt).toDateString() !==
                          new Date(prev.createdAt).toDateString();
                      return (
                        <div key={h.id}>
                          {" "}
                          {showDate && (
                            <div
                              style={{
                                textAlign: "center",
                                margin: "16px 0 8px",
                              }}
                            >
                              {" "}
                              <span
                                style={{
                                  fontSize: 12,
                                  color: "var(--text-muted)",
                                  background: "var(--bg-body)",
                                  padding: "4px 12px",
                                  borderRadius: 10,
                                }}
                              >
                                {formatDateOnly(h.createdAt)}
                              </span>{" "}
                            </div>
                          )}{" "}
                          <div
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              gap: 12,
                              padding: "10px 12px",
                              borderRadius: 12,
                              background: "var(--bg-input)",
                            }}
                          >
                            {" "}
                            <Avatar
                              name={h.user?.name || "Система"}
                              avatar={h.user?.avatar}
                              size={32}
                            />{" "}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              {" "}
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 8,
                                  flexWrap: "wrap",
                                  marginBottom: 4,
                                }}
                              >
                                {" "}
                                <span
                                  style={{
                                    fontSize: 13,
                                    fontWeight: 600,
                                    color: "var(--text-primary)",
                                  }}
                                >
                                  {h.user?.name || "Система"}
                                </span>{" "}
                                <span
                                  style={{
                                    fontSize: 12,
                                    color: "var(--text-muted)",
                                  }}
                                >
                                  {formatTime(h.createdAt)}
                                </span>{" "}
                              </div>{" "}
                              {h.field === "task" ? (
                                <div
                                  style={{
                                    fontSize: 14,
                                    color: "var(--text-secondary)",
                                  }}
                                >
                                  {" "}
                                  <span
                                    style={{
                                      color: "var(--text-primary)",
                                      fontWeight: 500,
                                    }}
                                  >
                                    {h.newValue}
                                  </span>{" "}
                                </div>
                              ) : (
                                <div
                                  style={{
                                    fontSize: 14,
                                    color: "var(--text-secondary)",
                                  }}
                                >
                                  {" "}
                                  Изменил{" "}
                                  <strong
                                    style={{ color: "var(--text-primary)" }}
                                  >
                                    {fieldLabels[h.field] || h.field}
                                  </strong>
                                  :{" "}
                                  <span
                                    style={{
                                      textDecoration: "line-through",
                                      color: "var(--text-muted)",
                                    }}
                                  >
                                    {renderHistoryValue(h.field, h.oldValue)}
                                  </span>{" "}
                                  →{" "}
                                  <span
                                    style={{
                                      color: "var(--text-primary)",
                                      fontWeight: 500,
                                    }}
                                  >
                                    {renderHistoryValue(h.field, h.newValue)}
                                  </span>{" "}
                                </div>
                              )}{" "}
                            </div>{" "}
                          </div>{" "}
                        </div>
                      );
                    })}{" "}
                  </div>
                )}{" "}
              </div>{" "}
            </div>
          )}{" "}
          {canSeeFinances && activeTab === "finances" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div
                style={{
                  padding: 24,
                  borderRadius: 16,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  boxShadow: "var(--shadow)",
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                    gap: 16,
                    marginBottom: 20,
                  }}
                >
                  <div
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: "var(--bg-input)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        color: "var(--text-muted)",
                        marginBottom: 4,
                      }}
                    >
                      Бюджет
                    </div>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>
                      {(finances?.budget || 0).toLocaleString("ru")} ₽
                    </div>
                  </div>
                  <div
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: "var(--bg-input)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        color: "var(--text-muted)",
                        marginBottom: 4,
                      }}
                    >
                      Доходы
                    </div>
                    <div
                      style={{
                        fontSize: 20,
                        fontWeight: 700,
                        color: "#10b981",
                      }}
                    >
                      {(finances?.totalIncome || 0).toLocaleString("ru")} ₽
                    </div>
                  </div>
                  <div
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: "var(--bg-input)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        color: "var(--text-muted)",
                        marginBottom: 4,
                      }}
                    >
                      Расходы
                    </div>
                    <div
                      style={{
                        fontSize: 20,
                        fontWeight: 700,
                        color: "#dc2626",
                      }}
                    >
                      {(finances?.totalExpense || 0).toLocaleString("ru")} ₽
                    </div>
                  </div>
                  <div
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: "var(--bg-input)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        color: "var(--text-muted)",
                        marginBottom: 4,
                      }}
                    >
                      Прибыль
                    </div>
                    <div
                      style={{
                        fontSize: 20,
                        fontWeight: 700,
                        color: (finances?.profit || 0) >= 0 ? "#10b981" : "#dc2626",
                      }}
                    >
                      {(finances?.profit || 0).toLocaleString("ru")} ₽
                    </div>
                  </div>
                </div>

                {finances?.deal && (
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 12 }}>
                    Бюджет из сделки: {finances.deal.title} — {(finances.deal.value || 0).toLocaleString("ru")} ₽
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 12,
                  }}
                >
                  <h3
                    style={{
                      margin: 0,
                      fontSize: 16,
                      color: "var(--text-primary)",
                    }}
                  >
                    Транзакции
                  </h3>
                  <button
                    onClick={() => {
                      setShowTxForm(!showTxForm);
                      setEditingTx(null);
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 10,
                      border: "none",
                      background: "var(--text-primary)",
                      color: "var(--bg-card)",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    {showTxForm ? "Отмена" : "+ Добавить"}
                  </button>
                </div>

                {showTxForm && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!txForm.amount) return;
                      const payload = {
                        type: txForm.type,
                        amount: parseFloat(txForm.amount),
                        description: txForm.description,
                        date: txForm.date || undefined,
                      };
                      if (editingTx) {
                        await api.taskFinances.updateTransaction(
                          id!,
                          editingTx.id,
                          payload,
                        );
                      } else {
                        await api.taskFinances.createTransaction(
                          id!,
                          payload,
                        );
                      }
                      setShowTxForm(false);
                      setTxForm({
                        type: "expense",
                        amount: "",
                        description: "",
                        date: "",
                      });
                      setEditingTx(null);
                      loadFinances();
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                      marginBottom: 16,
                      padding: 16,
                      background: "var(--bg-input)",
                      borderRadius: 12,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        gap: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <select
                        value={txForm.type}
                        onChange={(e) =>
                          setTxForm({
                            ...txForm,
                            type: e.target.value as "income" | "expense",
                          })
                        }
                        style={{
                          padding: 10,
                          borderRadius: 12,
                          border: "1px solid var(--border-color)",
                          background: "var(--bg-card)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <option value="expense">Расход</option>
                        <option value="income">Доход</option>
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Сумма"
                        value={txForm.amount}
                        onChange={(e) =>
                          setTxForm({ ...txForm, amount: e.target.value })
                        }
                        required
                        style={{
                          padding: 10,
                          borderRadius: 12,
                          border: "1px solid var(--border-color)",
                          background: "var(--bg-card)",
                          color: "var(--text-primary)",
                          flex: 1,
                        }}
                      />
                      <input
                        type="date"
                        value={txForm.date}
                        onChange={(e) =>
                          setTxForm({ ...txForm, date: e.target.value })
                        }
                        style={{
                          padding: 10,
                          borderRadius: 12,
                          border: "1px solid var(--border-color)",
                          background: "var(--bg-card)",
                          color: "var(--text-primary)",
                        }}
                      />
                    </div>
                    <ReactQuill
                      theme="snow"
                      value={txForm.description}
                      onChange={(value) =>
                        setTxForm({ ...txForm, description: value })
                      }
                      placeholder="Описание транзакции"
                      modules={{
                        toolbar: [
                          ["bold", "italic", "underline"],
                          [{ list: "ordered" }, { list: "bullet" }],
                          ["link"],
                          ["clean"],
                        ],
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        justifyContent: "flex-end",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowTxForm(false);
                          setEditingTx(null);
                        }}
                        style={{
                          padding: "8px 16px",
                          borderRadius: 12,
                          border: "1px solid var(--border-color)",
                          background: "var(--bg-card)",
                          cursor: "pointer",
                          color: "var(--text-primary)",
                        }}
                      >
                        Отмена
                      </button>
                      <button
                        type="submit"
                        style={{
                          padding: "8px 16px",
                          borderRadius: 12,
                          border: "none",
                          background: "var(--text-primary)",
                          color: "var(--bg-card)",
                          cursor: "pointer",
                        }}
                      >
                        {editingTx ? "Сохранить" : "Добавить"}
                      </button>
                    </div>
                  </form>
                )}

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  {financeLoading && (
                    <div
                      style={{
                        color: "var(--text-muted)",
                        fontSize: 13,
                      }}
                    >
                      Загрузка...
                    </div>
                  )}
                  {!financeLoading &&
                    finances?.transactions?.length === 0 && (
                      <div
                        style={{
                          color: "var(--text-muted)",
                          fontSize: 13,
                        }}
                      >
                        Нет транзакций
                      </div>
                    )}
                  {finances?.transactions?.map((tx) => (
                    <div
                      key={tx.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        padding: "10px 12px",
                        borderRadius: 10,
                        background: "var(--bg-input)",
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 500,
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: 6,
                              fontSize: 11,
                              background:
                                tx.type === "income"
                                  ? "#dcfce7"
                                  : "#fee2e2",
                              color:
                                tx.type === "income"
                                  ? "#166534"
                                  : "#991b1b",
                            }}
                          >
                            {tx.type === "income" ? "Доход" : "Расход"}
                          </span>
                          <span>
                            {tx.amount.toLocaleString("ru")} ₽
                          </span>
                        </div>
                        {tx.description && (
                          <div
                            className="rich-text"
                            style={{
                              fontSize: 12,
                              color: "var(--text-secondary)",
                              marginTop: 4,
                            }}
                            onClick={onTagClick}
                            dangerouslySetInnerHTML={{
                              __html: safeHtml(linkifyTaskTagsHtml(tx.description)),
                            }}
                          />
                        )}
                        <div
                          style={{
                            fontSize: 11,
                            color: "var(--text-muted)",
                            marginTop: 2,
                          }}
                        >
                          {new Date(tx.date).toLocaleDateString("ru")}
                        </div>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          gap: 6,
                          flexShrink: 0,
                        }}
                      >
                        <button
                          onClick={() => {
                            setEditingTx(tx);
                            setTxForm({
                              type: tx.type,
                              amount: String(tx.amount),
                              description: tx.description || "",
                              date: tx.date
                                ? tx.date.slice(0, 10)
                                : "",
                            });
                            setShowTxForm(true);
                          }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 8,
                            border: "1px solid var(--border-color)",
                            background: "var(--bg-card)",
                            cursor: "pointer",
                            fontSize: 12,
                            color: "var(--text-primary)",
                          }}
                        >
                          ✏️
                        </button>
                        <button
                          onClick={async () => {
                            if (
                              confirm("Удалить транзакцию?")
                            ) {
                              await api.taskFinances.deleteTransaction(
                                id!,
                                tx.id,
                              );
                              loadFinances();
                            }
                          }}
                          style={{
                            padding: "4px 8px",
                            borderRadius: 8,
                            border: "1px solid var(--border-color)",
                            background: "var(--bg-card)",
                            cursor: "pointer",
                            fontSize: 12,
                            color: "#dc2626",
                          }}
                        >
                          🗑
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {/* Секция «Документы» бухгалтерии (документы, привязанные к задаче) */}
              <TaskFinanceDocuments taskId={id!} />
            </div>
          )}{" "}
          {activeTab === "files" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ padding: 24, borderRadius: 16, border: "1px solid var(--border-color)", background: "var(--bg-card)", boxShadow: "var(--shadow)" }}>
                <div style={{ border: `2px dashed ${dragOver ? '#1565c0' : 'var(--border-color)'}`, borderRadius: 12, padding: 40, textAlign: 'center', background: dragOver ? 'rgba(21,101,192,0.05)' : 'var(--bg-input)', transition: 'all 0.2s', cursor: 'pointer', marginBottom: 16 }} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop} onClick={() => fileInputRef.current?.click()}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>📁</div>
                  <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>Перетащите файлы сюда или нажмите для выбора</div>
                  <input ref={fileInputRef} type="file" multiple style={{ display: 'none' }} onChange={handleFileInput} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                  {taskFilesPath && (
                    <button
                      onClick={() => setTaskFilesPath((prev) => prev.split("/").slice(0, -1).join("/"))}
                      style={{
                        padding: '6px 12px', borderRadius: 8, border: '1px solid var(--border-color)',
                        background: 'var(--bg-hover)', color: 'var(--text-primary)', cursor: 'pointer', fontSize: 13,
                      }}
                    >
                      ← Назад
                    </button>
                  )}
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {taskFilesPath ? 'Файлы / ' + taskFilesPath.replace(/\//g, ' / ') : 'Файлы'}
                  </div>
                </div>
                {taskFiles.length === 0 ? (
                  <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 20 }}>Папка пуста</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
                    {[...taskFiles]
                      .sort((a, b) => (Number(b.isDirectory) - Number(a.isDirectory)) || a.name.localeCompare(b.name, 'ru'))
                      .map(file => {
                      const isImage = !file.isDirectory && IMAGE_EXT.test(file.name);
                      const taskCreated = task?.createdAt ? new Date(task.createdAt) : null;
                      const taskYm = taskCreated && !isNaN(taskCreated.getTime())
                        ? `${taskCreated.getFullYear()}/${String(taskCreated.getMonth() + 1).padStart(2, '0')}`
                        : '';
                      const fileUrl = `${window.location.origin}/uploads/tasks/${taskYm ? taskYm + '/' : ''}${task?.ticketNumber}/${taskFilesPath ? taskFilesPath.split('/').map(encodeURIComponent).join('/') + '/' : ''}${encodeURIComponent(file.name)}`;
                      return (
                        <div
                          key={file.name}
                          onClick={() => {
                            if (file.isDirectory) {
                              setTaskFilesPath((prev) => (prev ? prev + "/" + file.name : file.name));
                            } else if (isImage) {
                              setModalImage(fileUrl);
                            } else {
                              handleDownloadFile(file.name);
                            }
                          }}
                          style={{
                            padding: 16, borderRadius: 12, border: '1px solid var(--border-color)',
                            background: 'var(--bg-color)', display: 'flex', alignItems: 'center', gap: 12,
                            cursor: 'pointer', transition: 'all 0.15s', position: 'relative',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = 'var(--bg-hover)';
                            e.currentTarget.style.transform = 'translateY(-2px)';
                            e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = 'var(--bg-color)';
                            e.currentTarget.style.transform = 'translateY(0)';
                            e.currentTarget.style.boxShadow = 'none';
                          }}
                        >
                          {file.isDirectory ? (
                            <div style={{ fontSize: 32, flexShrink: 0 }}>📁</div>
                          ) : isImage ? (
                            <img
                              src={fileUrl}
                              alt={file.name}
                              loading="lazy"
                              style={{ width: 48, height: 48, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                            />
                          ) : (
                            <div style={{ fontSize: 32, flexShrink: 0 }}>📄</div>
                          )}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</div>
                            {!file.isDirectory && (
                              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{formatSize(file.size)}</div>
                            )}
                          </div>
                          {!file.isDirectory && (
                          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDownloadFile(file.name); }}
                              title="Скачать"
                              style={{
                                padding: '6px 8px', borderRadius: 6, border: 'none', background: '#007AFF',
                                color: '#fff', cursor: 'pointer', fontSize: 12,
                              }}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                <polyline points="7 10 12 15 17 10"></polyline>
                                <line x1="12" y1="15" x2="12" y2="3"></line>
                              </svg>
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDeleteFile(file.name); }}
                              title="Удалить"
                              style={{
                                padding: '6px 8px', borderRadius: 6, border: 'none', background: '#dc2626',
                                color: '#fff', cursor: 'pointer', fontSize: 12,
                              }}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6"></polyline>
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                              </svg>
                            </button>
                          </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}{" "}
          </div>{" "}
        </div>
      )}{" "}
      {modalImage && (
        <div
          onClick={() => setModalImage(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.90)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "zoom-out",
            padding: "env(safe-area-inset-top, 0) env(safe-area-inset-right, 0) env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0)",
          }}
        >
          {" "}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setModalImage(null);
            }}
            style={{
              position: "absolute",
              top: "calc(20px + env(safe-area-inset-top, 0))",
              right: "calc(20px + env(safe-area-inset-right, 0))",
              background: "none",
              border: "none",
              color: "#fff",
              fontSize: 28,
              cursor: "pointer",
              zIndex: 1001,
            }}
          >
            ✕
          </button>{" "}
          <img
            src={modalImage}
            alt="Preview"
            style={{
              maxWidth: "90vw",
              maxHeight: "90vh",
              borderRadius: 12,
              boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
            }}
            onClick={(e) => e.stopPropagation()}
          />{" "}
        </div>
      )}{" "}
      {vitrineDesktop && !vitrineMounted && (
        <button
          type="button"
          className="task-vitrine-petal"
          onClick={openVitrinePanel}
          title="Витрина"
          style={{
            right: camPanelOffset > 0 ? camPanelOffset : undefined,
            transition: "right 0.15s ease, padding 0.2s ease, background 0.2s ease",
          }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 9l1.7-5h14.6L21 9" />
            <path d="M3 9v11a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V9" />
            <path d="M3 9h18" />
            <path d="M9 21v-6h6v6" />
          </svg>
          <span className="task-vitrine-petal-label">Витрина</span>
        </button>
      )}{" "}
      {vitrineMounted && (
        <div
          className={"task-vitrine-overlay" + (vitrineOpen ? " open" : "")}
        >
          <div
            className={"task-vitrine-panel" + (vitrineOpen ? " open" : "")}
            style={{
              width: vitrineWidth ?? undefined,
              top: vitrineGeom?.top ?? 180,
              height: vitrineGeom?.height ?? "calc(100vh - 280px)",
              // Панель выезжает от левого края панели камер (там же лепесток);
              // панель камер закрыта — от правого края экрана. Transition right
              // добавлен к transform-переходу класса, иначе inline его затирает
              right: camPanelOffset > 0 ? camPanelOffset : undefined,
              transition: "transform 0.35s cubic-bezier(0.4, 0, 0.2, 1), right 0.15s ease",
            }}
          >
            <div className="task-vitrine-head">
              <span className="task-vitrine-title">Витрина</span>
              <button
                type="button"
                className="task-vitrine-close"
                onClick={closeVitrinePanel}
                title="Закрыть"
              >
                ✕
              </button>
            </div>
            <div className="task-vitrine-body">
              <Vitrine embedded taskContactId={task?.contact?.id || undefined} />
            </div>
          </div>
        </div>
      )}{" "}
      {showReminderModal && (
        <ReminderModal
          taskId={id}
          onClose={() => { setShowReminderModal(false); loadTaskReminders(); }}
        />
      )}{" "}
    </div>
  );
}
