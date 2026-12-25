import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { api } from "../api/client";
import { useRealtime } from "../hooks/useRealtime";
import { Task, User, Project, Status, Contact } from "../types";
import { userOptionLabel } from "../lib/userOptionLabel";
import { formatDateTime, toDateTimeLocalValue, fromDateTimeLocalValue, nowDateTimeLocalValue } from "../lib/formatDate";
import { TaskCalendar } from "./TaskCalendar";
import { Avatar } from "./Avatar";
import ReactQuill from './LazyQuill' ;
import type { ReactNode } from "react";
// Подписи-заголовки секций и полей в модалке создания/редактирования задачи
const TaskFormSectionTitle = ({ children }: { children: ReactNode }) => (
  <div
    style={{
      fontSize: 12,
      fontWeight: 600,
      color: "var(--text-muted)",
      textTransform: "uppercase",
      letterSpacing: ".04em",
      borderBottom: "1px solid var(--border-color)",
      paddingBottom: 6,
    }}
  >
    {children}
  </div>
);
const TaskFormFieldLabel = ({ children }: { children: ReactNode }) => (
  <div
    style={{
      fontSize: 11,
      color: "var(--text-muted)",
      textTransform: "uppercase",
      letterSpacing: "0.05em",
      marginBottom: 4,
    }}
  >
    {children}
  </div>
);
const priorityLabels: Record<string, string> = {
  low: "Низкий",
  medium: "Средний",
  high: "Высокий",
  urgent: "Срочный",
};
type ViewMode = "grid" | "list" | "kanban" | "calendar";
const assignableUsers = (users: User[]) =>
  users.filter((u) => {
    const r = typeof u.role === "string" ? null : u.role;
    return r?.isAssignable !== false;
  });

// Мгновенный рендер при возврате в «Задачи» из карточки или другого раздела:
// последний снимок списка по точному ключу запроса (ограниченное LRU в памяти).
type TaskListSnapshot = {
  tasks: Task[];
  users: User[];
  projects: Project[];
  statuses: Status[];
  ts: number;
};
const taskListSnapshotCache = new Map<string, TaskListSnapshot>();
const MAX_SNAPSHOTS = 30;

type QueryState = {
  filter: string;
  assigneeFilter: string;
  projectFilter: string;
  contactFilter: string;
  parentFilter: string;
  search: string;
  sortBy: string;
  hideCompleted: boolean;
  favoriteOnly: boolean;
  viewMode: ViewMode;
};

const buildTaskParams = (q: QueryState): URLSearchParams => {
  const params = new URLSearchParams();
  if (q.filter !== "all") params.set("filter", q.filter);
  if (q.assigneeFilter !== "all") params.set("assigneeId", q.assigneeFilter);
  if (q.projectFilter !== "all") params.set("project", q.projectFilter);
  if (q.contactFilter) params.set("contactId", q.contactFilter);
  if (q.parentFilter) params.set("parentId", q.parentFilter);
  if (q.search) params.set("search", q.search);
  if (q.sortBy) params.set("sort", q.sortBy);
  if (q.hideCompleted) params.set("hideCompleted", "true");
  if (q.favoriteOnly) params.set("favorite", "true");
  if (q.viewMode === "kanban") params.set("view", "kanban");
  return params;
};

const snapshotKeyFor = (userId: string | undefined, q: QueryState) =>
  `${window.location.hostname}:${userId || "anon"}:${buildTaskParams(q).toString()}`;

const writeSnapshot = (key: string, data: Omit<TaskListSnapshot, "ts">) => {
  taskListSnapshotCache.delete(key);
  taskListSnapshotCache.set(key, { ...data, ts: Date.now() });
  while (taskListSnapshotCache.size > MAX_SNAPSHOTS) {
    const oldest = taskListSnapshotCache.keys().next().value;
    if (oldest === undefined) break;
    taskListSnapshotCache.delete(oldest);
  }
};

const TASK_REALTIME_CHANNELS = ["tasks", "comments"];
export function TaskList() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  // Внешний клиент с привязанным контактом видит все задачи контакта (включая завершённые);
  // для сотрудников и админов действует их настройка профиля «Скрывать выполненные задачи»
  const isStaff = (user as any)?.role === 'admin'
    || (user as any)?.isEmployee === true
    || (typeof (user as any)?.role === 'object' && (user as any)?.role?.isEmployee === true);
  const hasContactLink = !!(user as any)?.linkedContact && !isStaff;
  // Гостевой доступ: создание задач недоступно
  const isGuest = (user as any)?.isGuest === true;
  const canEditTask = (task: Task) => isAdmin || task.creatorId === user?.id || (task.curators || []).some(c => c.id === user?.id);
  const [searchParams] = useSearchParams();
  const initialFilter = searchParams.get("filter") || "all";
  const initialAssigneeFilter = searchParams.get("assigneeId") || "all";
  const initialFavoriteOnly = searchParams.get("favorite") === "true";
  const initialHideCompleted = searchParams.get("hideCompleted") !== null
    ? searchParams.get("hideCompleted") === "true"
    : hasContactLink
      ? false
      : (user?.hideCompletedTasks ?? true);
  const initialViewMode: ViewMode = (() => {
    const saved = localStorage.getItem("taskViewMode") as ViewMode;
    if (window.innerWidth <= 768 && saved !== "calendar") return "kanban";
    return ["grid", "list", "kanban", "calendar"].includes(saved) ? saved : "grid";
  })();
  const initialQuery: QueryState = {
    filter: initialFilter,
    assigneeFilter: initialAssigneeFilter,
    projectFilter: "all",
    contactFilter: searchParams.get("contactId") || "",
    parentFilter: searchParams.get("parentId") || "",
    search: "",
    sortBy: "createdAt",
    hideCompleted: initialHideCompleted,
    favoriteOnly: initialFavoriteOnly,
    viewMode: initialViewMode,
  };
  const initialSnapshot = taskListSnapshotCache.get(snapshotKeyFor(user?.id, initialQuery));
  const [tasks, setTasks] = useState<Task[]>(() => initialSnapshot?.tasks ?? []);
  const [users, setUsers] = useState<User[]>(() => initialSnapshot?.users ?? []);
  const [projects, setProjects] = useState<Project[]>(() => initialSnapshot?.projects ?? []);
  const [statuses, setStatuses] = useState<Status[]>(() => initialSnapshot?.statuses ?? []);
  // Права роли на смену статуса: опция "Разрешить смену статуса у задач" + список доступных статусов
  const canChangeTaskStatus = isAdmin || (user as any)?.canChangeTaskStatus !== false;
  const canHandleSpam = isAdmin || (user as any)?.canHandleSpam === true;
  const allowedTaskStatusNames: string[] = (user as any)?.allowedTaskStatuses || [];
  const visibleStatuses = statuses.filter(
    (s) => allowedTaskStatusNames.length === 0 || allowedTaskStatusNames.includes(s.name)
  );
  const [hideCompleted, setHideCompleted] = useState(initialHideCompleted);
  // Фильтр «Избранное» (приходит из дашборда: /tasks?favorite=true)
  const [favoriteOnly, setFavoriteOnly] = useState(initialFavoriteOnly);
  const [filter, setFilter] = useState(initialFilter);
  const [assigneeFilter, setAssigneeFilter] = useState<string>(initialAssigneeFilter);
  const [projectFilter, setProjectFilter] = useState<string>("all");
  // Режим просмотра подзадач: /tasks?parentId=<id>
  const parentFilter = searchParams.get("parentId");
  const [parentTask, setParentTask] = useState<Task | null>(null);
  const [contactFilter, setContactFilter] = useState<string>(() => {
    const fromUrl = searchParams.get("contactId");
    return fromUrl || "";
  });
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [preselectedParentId, setPreselectedParentId] = useState<string | null>(
    null,
  );
  const [expandedTasks, setExpandedTasks] = useState<Set<string>>(new Set());
  // Свернутые группы проектов на канбан-доске: ключ "<статус>|<проект>"
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("kanbanCollapsedGroups") || "{}");
    } catch {
      return {};
    }
  });
  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem("kanbanCollapsedGroups", JSON.stringify(next));
      return next;
    });
  };
  // Свернутые колонки статусов на канбан-доске (десктоп): ключ — имя статуса.
  // Сворачивание — клик по количеству в заголовке, разворачивание — клик по пилюле
  const [collapsedStatuses, setCollapsedStatuses] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("kanbanCollapsedStatuses") || "{}");
    } catch {
      return {};
    }
  });
  const toggleStatus = (name: string) => {
    setCollapsedStatuses((prev) => {
      const next = { ...prev, [name]: !prev[name] };
      localStorage.setItem("kanbanCollapsedStatuses", JSON.stringify(next));
      return next;
    });
  };
  // Mobile kanban states
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768);
  const [mobileColumnIndex, setMobileColumnIndex] = useState(0);
  const defaultStatus = (statuses.find((s) => s.isDefault)?.name ||
    statuses[0]?.name ||
    "open") as string;
  const [form, setForm] = useState({
    title: "",
    description: "",
    status: defaultStatus,
    priority: "medium",
    dueDate: "",
    startDate: "",
    assigneeIds: [] as string[],
    curatorIds: [] as string[],
    projectId: "",
    parentId: "",
    contactId: "",
  });
  const [contactText, setContactText] = useState("");
  // Поле «Поиск контакта» — как в новой сделке: локальный список + выпадающий выбор
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [showContactDropdown, setShowContactDropdown] = useState(false);
  const contactDropdownRef = useRef<HTMLDivElement>(null);

  // Список контактов нужен только в модалке создания/редактирования — раньше грузился
  // целиком при каждом открытии страницы задач даже без открытия модалки (~750 КБ).
  const contactsLoadedRef = useRef(false);
  const ensureContactsLoaded = useCallback(() => {
    if (contactsLoadedRef.current) return;
    contactsLoadedRef.current = true;
    api.contacts.list().then(setContacts).catch(() => {
      contactsLoadedRef.current = false;
    });
  }, []);

  // Закрывать выпадающий список контактов при клике вне него
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (contactDropdownRef.current && !contactDropdownRef.current.contains(event.target as Node)) {
        setShowContactDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredContacts = contacts.filter((c) => {
    if (!contactText.trim()) return true;
    const q = contactText.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      (c.email || "").toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q) ||
      (c.emails || []).some((e: string) => e.toLowerCase().includes(q)) ||
      (c.phones || []).some((p: string) => p.toLowerCase().includes(q))
    );
  });
  // Debounce поиска: не шлём запрос на каждый введённый символ
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const queryState: QueryState = useMemo(() => ({
    filter, assigneeFilter, projectFilter, contactFilter,
    parentFilter: parentFilter || "", search: debouncedSearch, sortBy,
    hideCompleted, favoriteOnly, viewMode,
  }), [filter, assigneeFilter, projectFilter, contactFilter, parentFilter, debouncedSearch, sortBy, hideCompleted, favoriteOnly, viewMode]);
  const queryKey = useMemo(() => snapshotKeyFor(user?.id, queryState), [user?.id, queryState]);

  // Справочники грузим один раз при входе в раздел, а не на каждую смену фильтра
  useEffect(() => {
    let alive = true;
    api.users.list().then((u) => { if (alive) setUsers(u); }).catch(() => {});
    api.projects.list("flat=true").then((p) => { if (alive) setProjects(p); }).catch(() => {});
    api.statuses.list("task").then((st) => { if (alive) setStatuses(st); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Сохраняем актуальный снимок для мгновенного следующего открытия страницы
  const latestDataRef = useRef({ tasks, users, projects, statuses });
  latestDataRef.current = { tasks, users, projects, statuses };
  useEffect(() => {
    writeSnapshot(queryKey, latestDataRef.current);
  }, [queryKey, tasks, users, projects, statuses]);

  const loadSeqRef = useRef(0);
  const loadTasks = useCallback(() => {
    const params = buildTaskParams(queryState);
    const seq = ++loadSeqRef.current;
    return api.tasks.list(params.toString())
      .then((list) => {
        if (seq !== loadSeqRef.current) return; // отбрасываем ответ устаревшего запроса
        setTasks(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
  }, [queryState]);
  const loadTasksRef = useRef(loadTasks);
  loadTasksRef.current = loadTasks;

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  // Загрузка родительской задачи для режима подзадач (?parentId=)
  useEffect(() => {
    if (!parentFilter) { setParentTask(null); return; }
    api.tasks.get(parentFilter).then(setParentTask).catch(() => setParentTask(null));
  }, [parentFilter]);

  // Real-time обновления без перезагрузки всей доски:
  // комментарий меняет только счётчик/время на конкретной карточке, а изменения задач
  // собираются в одну фоновую сверку с задержкой 350 мс (debounce против всплесков SSE).
  const rtRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRealtimeRefresh = useCallback(() => {
    if (rtRefreshTimerRef.current) clearTimeout(rtRefreshTimerRef.current);
    rtRefreshTimerRef.current = setTimeout(() => {
      rtRefreshTimerRef.current = null;
      loadTasksRef.current();
    }, 350);
  }, []);
  useEffect(() => () => {
    if (rtRefreshTimerRef.current) clearTimeout(rtRefreshTimerRef.current);
  }, []);

  useRealtime(TASK_REALTIME_CHANNELS, (data) => {
    // Бэкенд шлёт action='new_comment', entity='task' (раньше проверяли data.type и
    // уходили в общий loadTasks на КАЖДЫЙ комментарий у каждого открытого клиента).
    if (data.action === "new_comment" && data.comment) {
      const cid = data.comment.taskId;
      const isForeign = data.comment.authorId !== user?.id;
      const commentAt = data.comment.createdAt || new Date().toISOString();
      setTasks((prev) => {
        let found = false;
        const next = prev.map((t) => {
          if (t.id !== cid) return t;
          found = true;
          return {
            ...t,
            unreadCommentsCount: isForeign ? (t.unreadCommentsCount || 0) + 1 : (t.unreadCommentsCount || 0),
            lastCommentAt: commentAt,
          };
        });
        // Комментарий к задаче вне текущего фильтра — список не трогаем
        return found ? next : prev;
      });
      return;
    }
    if (data.entity === "task") scheduleRealtimeRefresh();
  });

  // Detect mobile viewport
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Полная перезагрузка по фокусу окна убрана: список уже мгновенно восстанавливается
  // из снапшота и поддерживается вживую через SSE — без скачивания задач при каждом переключении вкладки.

  // Force kanban view on mobile
  useEffect(() => {
    if (isMobile && viewMode !== "kanban" && viewMode !== "calendar") {
      setViewMode("kanban");
    }
  }, [isMobile]);

  const [statusMenuFor, setStatusMenuFor] = useState<string | null>(null);
  useEffect(() => {
    if (!statusMenuFor) return;
    const close = () => setStatusMenuFor(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [statusMenuFor]);

  const statusByName = useMemo(() => new Map(statuses.map((s) => [s.name, s])), [statuses]);
  const getStatusLabel = (name: string) =>
    statusByName.get(name)?.label || name;
  const getStatusStyle = (name: string) => {
    const s = statusByName.get(name);
    return s
      ? { bg: s.color, text: s.textColor }
      : { bg: "#f0f0f0", text: "#666" };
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
  // Переключение отметки «Избранное» на карточке задачи
  const handleToggleFavorite = (task: Task) => {
    const nextFav = !task.isFavorite;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, isFavorite: nextFav } : t)));
    api.tasks
      .update(task.id, { isFavorite: nextFav })
      .then(() => { if (favoriteOnly && !nextFav) loadTasksRef.current(); })
      .catch(() => {
        setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, isFavorite: !nextFav } : t)));
      });
  };

  const changeView = (mode: ViewMode) => {
    setViewMode(mode);
    localStorage.setItem("taskViewMode", mode);
  };
  // Автоподстановка отмеченных пользователей при создании новой задачи
  const defaultAssigneeIds = () =>
    users.filter((u) => u.defaultTaskAssignee).map((u) => u.id);
  const defaultCuratorIds = () =>
    users
      .filter((u) => u.defaultTaskCurator && u.canBeCurator)
      .map((u) => u.id);


  const openCreate = (parentId?: string) => {
    ensureContactsLoaded();
    setEditingId(null);
    setPreselectedParentId(parentId || null);
    setForm({
      title: "",
      description: "",
      status: defaultStatus,
      priority: "medium",
      dueDate: "",
      startDate: nowDateTimeLocalValue(),
      assigneeIds: defaultAssigneeIds(),
      curatorIds: defaultCuratorIds(),
      projectId: "",
      parentId: parentId || "",
      contactId: "",
    });
    setContactText("");
    setShowModal(true);
  };
  const openEdit = async (task: Task) => {
    ensureContactsLoaded();
    // В лёгком режиме канбана в карточке нет полного HTML description — подгружаем
    // свежую полную задачу до открытия формы, чтобы правка не затёрла описание.
    let src = task;
    try {
      const full = await api.tasks.get(task.id);
      if (full && full.id) src = full;
    } catch { /* если запрос упал — редактируем то, что уже есть в карточке */ }
    setEditingId(src.id);
    setPreselectedParentId(null);
    setForm({
      title: src.title,
      description: src.description || "",
      status: src.status,
      priority: src.priority,
      dueDate: toDateTimeLocalValue(src.dueDate, user?.timezone),
      startDate: toDateTimeLocalValue(src.startDate, user?.timezone),
      assigneeIds: src.assignees?.map((a) => a.user.id) || [],
      curatorIds: src.curators?.map((c) => c.id) || [],
      projectId: src.projectId || "",
      parentId: src.parentId || "",
      contactId: src.contact?.id || "",
    });
    setContactText(src.contact?.name || "");
    setShowModal(true);
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = {
      ...form,
      dueDate: form.dueDate ? fromDateTimeLocalValue(form.dueDate, user?.timezone) : form.dueDate,
      startDate: form.startDate ? fromDateTimeLocalValue(form.startDate, user?.timezone) : form.startDate,
      assigneeIds: form.assigneeIds.length ? form.assigneeIds : undefined,
      curatorIds: form.curatorIds.length ? form.curatorIds : undefined,
      contactId: form.contactId || undefined,
    };
    if (editingId) {
      await api.tasks.update(editingId, data);
    } else {
      await api.tasks.create(data);
    }
    setShowModal(false);
    loadTasks();
  };
  const handleMarkSpam = async (task: Task) => {
    if (!window.confirm(`Отметить как СПАМ?\nАдрес ${task.sourceEmail} попадёт в спам-фильтры, письма будут уходить в Junk без создания задач.`)) return;
    try {
      const res = await api.tasks.markSpam(task.id);
      if (res.message) window.alert(res.message);
    } catch (e: any) {
      window.alert(e.message || 'Ошибка обработки СПАМА');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Удалить задачу?")) return;
    await api.tasks.delete(id);
    loadTasks();
  };
  const toggleExpand = (id: string) => {
    setExpandedTasks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const filteredTasks = useMemo(() => tasks.filter((t) => {
    if (hideCompleted && statuses.length > 0) {
      const taskStatus = statusByName.get(t.status);
      if (!taskStatus || taskStatus.isActive === false) return false;
    }
    if (contactFilter && t.contactId !== contactFilter) return false;
    return true;
  }), [tasks, hideCompleted, statuses.length, statusByName, contactFilter]);
  const sortedTasks = useMemo(() => [...filteredTasks].sort((a, b) => {
    switch (sortBy) {
      case "dueDate":
        return (
          (a.dueDate ? new Date(a.dueDate).getTime() : Infinity) -
          (b.dueDate ? new Date(b.dueDate).getTime() : Infinity)
        );
      case "priority":
        const p = { urgent: 4, high: 3, medium: 2, low: 1 };
        return (p[b.priority] || 0) - (p[a.priority] || 0);
      case "lastMessage":
        // По дате последнего комментария; у задач без сообщений — по дате создания
        return (
          new Date(b.lastCommentAt || b.createdAt).getTime() -
          new Date(a.lastCommentAt || a.createdAt).getTime()
        );
      case "createdAt":
      default:
        return (
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
    }
  }), [filteredTasks, sortBy]);
  const getSubtasks = (parentId: string) =>
    sortedTasks.filter((t) => t.parentId === parentId);
  const rootTasks = useMemo(() => sortedTasks.filter((t) => !t.parentId), [sortedTasks]);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  // Group root tasks by project
  const groupByProject = (tasks: Task[]) => {
    const groups = new Map<string, { name: string; tasks: Task[] }>();
    const noProjectKey = "__no_project__";
    groups.set(noProjectKey, { name: "Без проекта", tasks: [] });
    for (const t of tasks) {
      if (t.projectId) {
        const p = projectById.get(t.projectId);
        const key = t.projectId;
        if (!groups.has(key)) {
          groups.set(key, { name: p?.name || "Проект", tasks: [] });
        }
        groups.get(key)!.tasks.push(t);
      } else {
        groups.get(noProjectKey)!.tasks.push(t);
      }
    }
    // Remove empty "no project" group
    if (groups.get(noProjectKey)?.tasks.length === 0) {
      groups.delete(noProjectKey);
    }
    return Array.from(groups.entries()).map(([id, g]) => ({ id, ...g }));
  };

  const taskGroups = groupByProject(parentFilter ? sortedTasks : rootTasks);
  const viewBtn = (mode: ViewMode, label: string, icon: string) => (
    <button
      key={mode}
      onClick={() => changeView(mode)}
      title={label}
      style={{
        padding: "6px 12px",
        borderRadius: 8,
        border: "none",
        background: viewMode === mode ? "#1a1a1a" : "transparent",
        color: viewMode === mode ? "#fff" : "#666",
        fontSize: 13,
        fontWeight: 500,
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 4,
      }}
    >
      {icon} {label}
    </button>
  );
  const renderGrid = () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {taskGroups.map((group) => (
        <div key={group.id}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: "var(--text-secondary)",
              marginBottom: 10,
              padding: "6px 12px",
              background: "var(--bg-input)",
              borderRadius: 10,
              display: "inline-block",
            }}
          >
            {group.name} ({group.tasks.length})
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
              gap: 12,
            }}
          >
            {group.tasks.map((task) => {
        const subtasks = getSubtasks(task.id);
        const isExpanded = expandedTasks.has(task.id);
        const st = getStatusStyle(task.status);
        const taskBg = getTaskBackground(st.bg);
        const taskBorder = getTaskBorderLeft(st.bg);
        return (
          <div
            key={task.id}
            style={{
              padding: 16,
              borderRadius: 16,
              border: "1px solid var(--border-color)",
              background: taskBg,
              borderLeft: taskBorder,
              boxShadow: "var(--shadow)",
            }}
          >
            {" "}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: 8,
                gap: 8,
              }}
            >
              {" "}
              <div
                onClick={() => navigate(`/tasks/${task.id}`)}
                style={{ flex: 1, cursor: "pointer", minWidth: 0 }}
              >
                {" "}
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 500,
                    marginBottom: 4,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  #{task.ticketNumber} {task.title}
                </div>{" "}
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-muted)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {task.description?.slice(0, 60) || "—"}
                </div>{" "}
              </div>{" "}
              <div style={{ display: "flex", gap: 4, flexShrink: 0, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                {" "}
                <span
                  onClick={(e) => { e.stopPropagation(); setStatusMenuFor(statusMenuFor === task.id ? null : task.id); }}
                  title="Сменить статус"
                  style={{
                    padding: "2px 8px",
                    borderRadius: 10,
                    fontSize: 11,
                    background: st.bg,
                    color: st.text,
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    position: "relative",
                  }}
                >
                  {getStatusLabel(task.status)}
                  {statusMenuFor === task.id && (
                    <span
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        position: "absolute",
                        top: "110%",
                        right: 0,
                        zIndex: 60,
                        background: "var(--bg-card)",
                        border: "1px solid var(--border-color)",
                        borderRadius: 10,
                        padding: "4px 0",
                        minWidth: 160,
                        boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
                        display: "flex",
                        flexDirection: "column",
                      }}
                    >
                      {(statuses as any[]).filter((x) => x.isActive !== false).map((x) => (
                        <span
                          key={x.name}
                          onClick={async (e) => {
                            e.stopPropagation();
                            setStatusMenuFor(null);
                            const prevStatus = task.status;
                            setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: x.name } : t)));
                            try {
                              await api.tasks.update(task.id, { status: x.name });
                              loadTasksRef.current();
                            } catch {
                              setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: prevStatus } : t)));
                            }
                          }}
                          style={{
                            padding: "7px 12px",
                            fontSize: 12,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                            background: x.name === task.status ? "var(--bg-hover)" : "transparent",
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-hover)")}
                          onMouseLeave={(e) => (e.currentTarget.style.background = x.name === task.status ? "var(--bg-hover)" : "transparent")}
                        >
                          {x.label}
                        </span>
                      ))}
                    </span>
                  )}
                </span>{" "}
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: 10,
                    fontSize: 11,
                    background:
                      task.priority === "urgent"
                        ? "#fee2e2"
                        : task.priority === "high"
                          ? "#fef3c7"
                          : "#f0f0f0",
                    color:
                      task.priority === "urgent"
                        ? "#dc2626"
                        : task.priority === "high"
                          ? "#92400e"
                          : "#666",
                    whiteSpace: "nowrap",
                  }}
                >
                  {priorityLabels[task.priority]}
                </span>{" "}
                {canEditTask(task) && (
                  <button
                    onClick={() => openEdit(task)}
                    title="Изменить"
                    style={{
                      width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
                      borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
                      color: "var(--text-color)", cursor: "pointer",
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                    </svg>
                  </button>
                )}{" "}
                {isAdmin && (
                  <button
                    onClick={() => handleDelete(task.id)}
                    title="Удалить"
                    style={{
                      width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
                      borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
                      color: "#dc2626", cursor: "pointer",
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18" />
                      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                      <line x1="10" y1="11" x2="10" y2="17" />
                      <line x1="14" y1="11" x2="14" y2="17" />
                    </svg>
                  </button>
                )}{" "}
              </div>{" "}
            </div>{" "}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 12,
                color: "var(--text-muted)",
                marginBottom: 8,
                flexWrap: "wrap",
                gap: 4,
              }}
            >
              {" "}
              <span>
                {task.startDate ? `Начало: ${formatDateTime(task.startDate, user?.timezone)} · ` : ""}
                {task.dueDate ? (
                  <b
                    style={{
                      color:
                        new Date(task.dueDate).getTime() < Date.now()
                          ? "#dc2626"
                          : "var(--text-color)",
                    }}
                  >
                    {formatDateTime(task.dueDate, user?.timezone)}
                  </b>
                ) : (
                  "Без срока"
                )}
              </span>{" "}
            </div>{" "}
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
              Исполнители:{" "}
              {task.assignees?.map((a) => a.user.name).join(", ") ||
                "Не назначено"}
            </div>{" "}
            {task.curators && task.curators.length > 0 && (
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                Кураторы: {task.curators.map((c) => c.name).join(", ")}
              </div>
            )}{" "}
            {task.contact && (
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
                Контакт:{" "}
                <span
                  style={{ color: "#1565c0", cursor: "pointer" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/contacts/${task.contact!.id}`);
                  }}
                >
                  {task.contact.name}
                </span>
              </div>
            )}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              {" "}
              <div style={{ display: "flex", gap: 8 }}>
                {" "}
                <button
                  onClick={() => openCreate(task.id)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  ➕ Подзадача
                </button>{" "}
              </div>{" "}
              {subtasks.length > 0 && (
                <button
                  onClick={() => toggleExpand(task.id)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--text-secondary)",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  {" "}
                  {isExpanded ? "▲" : "▼"} {subtasks.length} подзадач{" "}
                </button>
              )}{" "}
            </div>{" "}
            {isExpanded && subtasks.length > 0 && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 12,
                  borderTop: "1px solid #f0f0f0",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                {" "}
                {subtasks.map((sub) => {
                  const sst = getStatusStyle(sub.status);
                  const subBg = getTaskBackground(sst.bg);
                  const subBorder = getTaskBorderLeft(sst.bg);
                  return (
                    <div
                      key={sub.id}
                      onClick={() => navigate(`/tasks/${sub.id}`)}
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        background: subBg,
                        borderLeft: subBorder,
                        cursor: "pointer",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      {" "}
                      <span style={{ fontSize: 13 }}>{sub.title}</span>{" "}
                      <span
                        style={{
                          padding: "2px 6px",
                          borderRadius: 8,
                          fontSize: 10,
                          background: sst.bg,
                          color: sst.text,
                        }}
                      >
                        {getStatusLabel(sub.status)}
                      </span>{" "}
                    </div>
                  );
                })}{" "}
              </div>
            )}{" "}
          </div>
        );
      })}{" "}
          </div>
        </div>
      ))}{" "}
      {rootTasks.length === 0 && (
        <div
          style={{
            textAlign: "center",
            padding: 40,
            color: "var(--text-muted)",
            fontSize: 14,
          }}
        >
          {!isAdmin && projects.length === 0 && !hasContactLink ? "Вы не привязаны ни к одному проекту. Обратитесь к своему менеджеру" : "Задачи не найдены"}
        </div>
      )}{" "}
    </div>
  );
  const renderList = () => (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {taskGroups.map((group) => (
        <div
          key={group.id}
          style={{
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "10px 16px",
              background: "var(--bg-input)",
              fontSize: 13,
              fontWeight: 600,
              color: "var(--text-secondary)",
              borderBottom: "1px solid var(--border-color)",
            }}
          >
            {group.name} ({group.tasks.length})
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "2fr 100px 90px 110px 120px 1fr 100px",
              gap: 8,
              padding: "10px 16px",
              background: "var(--bg-input)",
              fontSize: 12,
              fontWeight: 600,
              color: "var(--text-secondary)",
              borderBottom: "1px solid var(--border-color)",
            }}
          >
            {" "}
            <span>Название</span> <span>Статус</span> <span>Приоритет</span>{" "}
            <span>Срок</span> <span>Контакт</span> <span>Исполнители</span>{" "}
            <span style={{ textAlign: "center" }}>Действия</span>{" "}
          </div>{" "}
          {group.tasks.map((task) => {
        const st = getStatusStyle(task.status);
        const taskBg = getTaskBackground(st.bg);
        const taskBorder = getTaskBorderLeft(st.bg);
        return (
          <div
            key={task.id}
            style={{
              display: "grid",
              gridTemplateColumns: "2fr 100px 90px 110px 120px 1fr 100px",
              gap: 8,
              padding: "10px 16px",
              alignItems: "center",
              borderBottom: "1px solid #f5f5f5",
              fontSize: 13,
              cursor: "pointer",
              transition: "background 0.15s",
              background: taskBg,
              borderLeft: taskBorder,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "#fafafa")}
            onMouseLeave={(e) =>
              (e.currentTarget.style.background = taskBg)
            }
            onClick={() => navigate(`/tasks/${task.id}`)}
          >
            {" "}
            <div
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                fontWeight: 500,
              }}
            >
              #{task.ticketNumber} {task.title}
            </div>{" "}
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 10,
                fontSize: 11,
                background: st.bg,
                color: st.text,
                whiteSpace: "nowrap",
                justifySelf: "start",
              }}
            >
              {getStatusLabel(task.status)}
            </span>{" "}
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 10,
                fontSize: 11,
                background:
                  task.priority === "urgent"
                    ? "#fee2e2"
                    : task.priority === "high"
                      ? "#fef3c7"
                      : "#f0f0f0",
                color:
                  task.priority === "urgent"
                    ? "#dc2626"
                    : task.priority === "high"
                      ? "#92400e"
                      : "#666",
                whiteSpace: "nowrap",
                justifySelf: "start",
              }}
            >
              {priorityLabels[task.priority]}
            </span>{" "}
            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
              {task.startDate ? `${formatDateTime(task.startDate, user?.timezone)} → ` : ""}
              {task.dueDate ? (
                <b
                  style={{
                    color:
                      new Date(task.dueDate).getTime() < Date.now()
                        ? "#dc2626"
                        : "var(--text-color)",
                  }}
                >
                  {formatDateTime(task.dueDate, user?.timezone)}
                </b>
              ) : (
                "—"
              )}
            </span>{" "}
            <span style={{ color: "var(--text-secondary)", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {task.contact?.name || "—"}
            </span>{" "}
            <span
              style={{
                color: "var(--text-secondary)",
                fontSize: 12,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {task.assignees?.map((a) => a.user.name).join(", ") ||
                "Не назначено"}
            </span>{" "}
            {task.curators && task.curators.length > 0 && (
              <span style={{ color: "var(--text-muted)", fontSize: 11 }}>
                Кураторы: {task.curators.map((c) => c.name).join(", ")}
              </span>
            )}{" "}

            <div
              style={{ display: "flex", gap: 6, justifyContent: "center" }}
              onClick={(e) => e.stopPropagation()}
            >
              {" "}
              {canEditTask(task) && (
                <button
                  onClick={() => openEdit(task)}
                  title="Изменить"
                  style={{
                    width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
                    borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
                    color: "var(--text-color)", cursor: "pointer",
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                  </svg>
                </button>
              )}{" "}
              {isAdmin && (
                <button
                  onClick={() => handleDelete(task.id)}
                  title="Удалить"
                  style={{
                    width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
                    borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
                    color: "#dc2626", cursor: "pointer",
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18" />
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    <line x1="10" y1="11" x2="10" y2="17" />
                    <line x1="14" y1="11" x2="14" y2="17" />
                  </svg>
                </button>
              )}{" "}
            </div>{" "}
          </div>
        );
      })}{" "}
        </div>
      ))}{" "}
      {rootTasks.length === 0 && (
        <div
          style={{
            textAlign: "center",
            padding: 40,
            color: "var(--text-muted)",
            fontSize: 14,
          }}
        >
          {!isAdmin && projects.length === 0 && !hasContactLink ? "Вы не привязаны ни к одному проекту. Обратитесь к своему менеджеру" : "Задачи не найдены"}
        </div>
      )}{" "}
    </div>
  );
  const renderKanban = () => {
    // Пользователь без привязанных проектов не видит задачи ни в одном режиме
    // Карточка канбана — переиспользуется в колонках статусов и в колонке «Избранные»
    const renderKanbanCard = (task: Task) => (
    <div
      key={task.id}
      style={{
        padding: 14,
        borderRadius: 14,
        border: "1px solid var(--border-color)",
        background: getTaskBackground(getStatusStyle(task.status).bg),
        borderLeft: getTaskBorderLeft(getStatusStyle(task.status).bg),
        cursor: "pointer",
        boxShadow: "0 4px 16px rgba(0,0,0,0.06)",
        position: "relative",
      }}
      onClick={() => navigate(`/tasks/${task.id}`)}
    >
      {" "}
      <div
        style={{
          position: "absolute",
          top: 8,
          right: 8,
          display: "flex",
          gap: 4,
        }}
      >
        {" "}
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleToggleFavorite(task);
          }}
          title={task.isFavorite ? "Убрать из избранного" : "В избранное"}
          style={{
            width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
            borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
            color: task.isFavorite ? "#f59e0b" : "var(--text-muted)", cursor: "pointer",
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill={task.isFavorite ? "#f59e0b" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        </button>
        {" "}
        {canHandleSpam && task.sourceEmail && task.status !== "spam" && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleMarkSpam(task);
            }}
            title="СПАМ: добавить адрес в спам-фильтры (Junk), задача → «Спам»"
            style={{
              width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
              borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
              fontSize: 15, cursor: "pointer", lineHeight: 1,
            }}
          >
            ☠️
          </button>
        )}
        {" "}
        {canEditTask(task) && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openEdit(task);
            }}
            title="Изменить"
            style={{
              width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
              borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
              color: "var(--text-color)", cursor: "pointer",
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            </svg>
          </button>
        )}{" "}
        {isAdmin && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleDelete(task.id);
            }}
            title="Удалить"
            style={{
              width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center",
              borderRadius: 8, border: "1px solid var(--border-color)", background: "var(--bg-card)",
              color: "#dc2626", cursor: "pointer",
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 6h18" />
              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          </button>
        )}{" "}
      </div>{" "}
      <div
        style={{
          display: "flex",
          gap: 6,
          alignItems: "baseline",
          marginBottom: 6,
          paddingRight: 132,
        }}
      >
        {task.ticketNumber != null && (
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: "var(--text-muted)",
              flexShrink: 0,
            }}
          >
            #{task.ticketNumber}
          </span>
        )}
        <span
          style={{
            fontSize: 13,
            fontWeight: 500,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: isMobile ? "normal" : "nowrap",
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: isMobile ? 2 : 1,
          }}
        >
          {task.title}
        </span>
      </div>{" "}
      <div
        style={{
          display: "flex",
          gap: 6,
          flexWrap: "wrap",
          marginBottom: 6,
        }}
      >
        {" "}
        <span
          style={{
            padding: "2px 6px",
            borderRadius: 8,
            fontSize: 10,
            background:
              task.priority === "urgent"
                ? "#fee2e2"
                : task.priority === "high"
                  ? "#fef3c7"
                  : "#f0f0f0",
            color:
              task.priority === "urgent"
                ? "#dc2626"
                : task.priority === "high"
                  ? "#92400e"
                  : "#666",
          }}
        >
          {priorityLabels[task.priority]}
        </span>{" "}
        {(task.unreadCommentsCount || 0) > 0 && (
          <span
            title="Непрочитанные сообщения в обсуждении"
            style={{
              padding: "2px 6px",
              borderRadius: 8,
              fontSize: 10,
              fontWeight: 600,
              background: "#dbeafe",
              color: "#1d4ed8",
            }}
          >
            💬 {task.unreadCommentsCount}
          </span>
        )}
      </div>{" "}
      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
        {task.startDate ? `Начало: ${formatDateTime(task.startDate, user?.timezone)} · ` : ""}
        {task.dueDate ? (
          <b
            style={{
              color:
                new Date(task.dueDate).getTime() < Date.now()
                  ? "#dc2626"
                  : "var(--text-color)",
            }}
          >
            {formatDateTime(task.dueDate, user?.timezone)}
          </b>
        ) : (
          "Без срока"
        )}
      </div>{" "}
      <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
        Исполнители:{" "}
        {task.assignees?.map((a) => a.user.name).join(", ") ||
          "Не назначено"}
      </div>{" "}
      {task.curators && task.curators.length > 0 && (
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
          Кураторы: {task.curators.map((c) => c.name).join(", ")}
        </div>
      )}{" "}
      {task.contact && (
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, paddingRight: 32 }}>
          Контакт:{" "}
          <span
            style={{ color: "#1565c0", cursor: "pointer" }}
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/contacts/${task.contact!.id}`);
            }}
          >
            {task.contact.name}
          </span>
        </div>
      )}
      {(task._count?.children ?? 0) > 0 && (
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, paddingRight: 32 }}>
          Подзадачи:{" "}
          <span
            title="Перейти к списку подзадач"
            style={{ color: "#1565c0", cursor: "pointer", fontWeight: 600 }}
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/tasks?parentId=${task.id}`);
            }}
          >
            {task._count!.children}
          </span>
        </div>
      )}
      {/* Аватарка создателя задачи — правый нижний угол карточки */}
      {task.creator && (
        <div
          title={`Создал: ${task.creator.name}`}
          style={{ position: "absolute", bottom: 10, right: 12 }}
          onClick={(e) => e.stopPropagation()}
        >
          <Avatar name={task.creator.name} avatar={task.creator.avatar} size={24} />
        </div>
      )}
    </div>
    );

    if (!isAdmin && projects.length === 0 && !hasContactLink) {
      return (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)", fontSize: 14 }}>
          Вы не привязаны ни к одному проекту. Обратитесь к своему менеджеру
        </div>
      );
    }
    const taskStatuses = statuses
      .filter((s) => s.entityType === "task")
      .sort((a, b) => a.sortOrder - b.sortOrder);

    // Mobile: all statuses as compact tabs in one row (no swipe, no dots).
    // Если в профиле включено «Скрывать выполненные задачи» — не показываем
    // вкладки неактивных (завершённых) статусов, как и сами задачи.
    const visibleTaskStatuses = hideCompleted
      ? taskStatuses.filter((s) => s.isActive !== false)
      : taskStatuses;
    const clampedMobileIndex = Math.min(mobileColumnIndex, visibleTaskStatuses.length - 1);
    const currentMobileStatus = visibleTaskStatuses[clampedMobileIndex];

    // Mobile status tabs — все статусы в одну строку
    const renderMobileTabs = () => (
      <div
        style={{
          display: "flex",
          gap: 4,
          width: "100%",
          marginBottom: 12,
          flexWrap: "nowrap",
        }}
      >
        {visibleTaskStatuses.map((status, idx) => {
          const count = rootTasks.filter((t) => t.status === status.name).length;
          const active = idx === clampedMobileIndex;
          return (
            <button
              key={status.name}
              onClick={() => setMobileColumnIndex(idx)}
              title={status.label}
              style={{
                flex: "1 1 0",
                minWidth: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 3,
                padding: "7px 2px",
                borderRadius: 10,
                border: active ? "none" : "1px solid var(--border-color)",
                background: active ? status.color : "var(--bg-card)",
                color: active ? status.textColor : "var(--text-secondary)",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: active ? 600 : 500,
                overflow: "hidden",
                whiteSpace: "nowrap",
                transition: "all 0.15s ease",
              }}
            >
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {status.label}
              </span>
              <span
                style={{
                  flexShrink: 0,
                  fontSize: 10,
                  fontWeight: 600,
                  padding: "1px 5px",
                  borderRadius: 8,
                  background: active
                    ? "rgba(255,255,255,0.25)"
                    : status.color,
                  color: active ? status.textColor : status.textColor,
                }}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
    );

    return (
      <div
        style={{
          display: "flex",
          gap: 12,
          overflowX: isMobile ? "hidden" : "auto",
          paddingBottom: 8,
          WebkitOverflowScrolling: "touch",
          minHeight: 400,
          alignItems: "flex-start",
          flexDirection: isMobile ? "column" : "row",
        }}
      >
        {isMobile && renderMobileTabs()}
        {/* Колонка «Избранные» — карточки задач, отмеченных текущим пользователем (десктоп, только при выключенном фильтре «Избранное») */}
        {!isMobile &&
          !favoriteOnly &&
          (() => {
            const favTasks = rootTasks.filter((t) => t.isFavorite);
            const favEmpty = favTasks.length === 0;
            return (
              <div
                style={{
                  minWidth: favEmpty ? 48 : 280,
                  flex: favEmpty ? "0 0 auto" : 1,
                  flexShrink: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  transition: "all 0.2s ease",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: favEmpty ? "center" : "space-between",
                    alignItems: "center",
                    padding: favEmpty ? "12px 4px" : "8px 0",
                    background: favEmpty ? "#fef3c7" : "transparent",
                    borderRadius: favEmpty ? 12 : 0,
                    writingMode: favEmpty ? "vertical-rl" : "horizontal-tb",
                    textOrientation: favEmpty ? "mixed" : "initial",
                    minHeight: favEmpty ? 120 : "auto",
                  }}
                >
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 500,
                      color: favEmpty ? "#92400e" : "inherit",
                      letterSpacing: favEmpty ? "0.05em" : "normal",
                    }}
                  >
                    ⭐ Избранные
                  </span>
                  {!favEmpty && (
                    <span
                      style={{
                        fontSize: 12,
                        padding: "2px 8px",
                        borderRadius: 10,
                        background: "#f59e0b",
                        color: "#fff",
                      }}
                    >
                      {favTasks.length}
                    </span>
                  )}
                </div>
                {!favEmpty && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {favTasks.map((task) => renderKanbanCard(task))}
                  </div>
                )}
              </div>
            );
          })()}
        {taskStatuses.map((status) => {
          const statusTasks = rootTasks.filter((t) => t.status === status.name);
          const projectGroups = groupByProject(statusTasks);
          const isEmpty = statusTasks.length === 0;
          const collapsed = !!collapsedStatuses[status.name];
          const pill = isEmpty || collapsed;

          // On mobile: show only selected column
          if (isMobile && status.name !== currentMobileStatus?.name)
            return null;

          return (
            <div
              key={status.name}
              style={{
                minWidth: isMobile ? "100%" : pill ? 48 : 280,
                flex: isMobile ? "none" : pill ? "0 0 auto" : 1,
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
                gap: 8,
                transition: "all 0.2s ease",
              }}
            >
              {" "}
              {!isMobile && (
                <div
                  onClick={collapsed && !isEmpty ? () => toggleStatus(status.name) : undefined}
                  title={collapsed && !isEmpty ? `Развернуть колонку «${status.label}»` : undefined}
                  style={{
                    display: "flex",
                    justifyContent: pill ? "center" : "space-between",
                    alignItems: "center",
                    padding: pill ? "12px 4px" : "8px 0",
                    background: pill ? status.color : "transparent",
                    borderRadius: pill ? 12 : 0,
                    writingMode: pill ? "vertical-rl" : "horizontal-tb",
                    textOrientation: pill ? "mixed" : "initial",
                    minHeight: pill ? 120 : "auto",
                    cursor: collapsed && !isEmpty ? "pointer" : "default",
                  }}
                >
                  {" "}
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 500,
                      color: pill ? status.textColor : "inherit",
                      letterSpacing: pill ? "0.05em" : "normal",
                    }}
                  >
                    {status.label}
                    {pill && statusTasks.length > 0 ? ` (${statusTasks.length})` : ""}
                  </span>{" "}
                  {!pill && (
                    <span
                      onClick={() => toggleStatus(status.name)}
                      title={`Свернуть колонку «${status.label}»`}
                      style={{
                        fontSize: 12,
                        padding: "2px 8px",
                        borderRadius: 10,
                        background: status.color,
                        color: status.textColor,
                        cursor: "pointer",
                        userSelect: "none",
                      }}
                    >
                      {statusTasks.length}
                    </span>
                  )}{" "}
                </div>
              )}
              {isMobile && isEmpty && (
                <div
                  style={{
                    padding: "32px 16px",
                    borderRadius: 14,
                    border: "1px dashed var(--border-color)",
                    color: "var(--text-muted)",
                    fontSize: 13,
                    textAlign: "center",
                  }}
                >
                  Задач со статусом «{status.label}» нет
                </div>
              )}
              {!(isMobile ? isEmpty : pill) && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {projectGroups.map((group) => {
                    const gKey = status.name + "|" + group.id;
                    const collapsed = !!collapsedGroups[gKey];
                    return (
                    <div key={group.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div
                        onClick={() => toggleGroup(gKey)}
                        style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)", padding: "4px 8px", background: "var(--bg-input)", borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", userSelect: "none" }}
                      >
                        <span>{group.name} ({group.tasks.length})</span>
                        <span style={{ fontSize: 11, color: "var(--text-muted)", width: 12 }}>{collapsed ? "▸" : "▾"}</span>
                      </div>
                      {!collapsed && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {group.tasks.map((task) => renderKanbanCard(task))}
                      </div>
                      )}
                    </div>
                    );
                  })}
                  {projectGroups.length === 0 && (
                    <div style={{ textAlign: "center", padding: 20, color: "var(--text-muted)", fontSize: 12 }}>
                      Нет задач
                    </div>
                  )}
                </div>
              )}{" "}
            </div>
          );
        })}{" "}
      </div>
    );
  };
  const au = assignableUsers(users);

  return (
    <div>
      {" "}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        {" "}
        <h2 style={{ margin: 0, fontSize: 18 }}>Задачи</h2>{" "}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>
          {" "}
          {/* Переключатель вида: на телефоне — мобильно-адаптированные «Канбан» и «Календарь», на десктопе — все четыре */}
          <div
            style={{
              display: "flex",
              gap: 2,
              background: "var(--bg-hover)",
              padding: 4,
              borderRadius: 10,
            }}
          >
            {" "}
            {!isMobile && viewBtn("grid", "Блоки", "▦")} {!isMobile && viewBtn("list", "Список", "☰")}{" "}
            {viewBtn("kanban", "Канбан", "▦")}{" "}
            {viewBtn("calendar", "Календарь", "📅")}{" "}
          </div>{" "}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            title="Сортировка задач"
            style={{
              padding: "6px 12px",
              borderRadius: 12,
              border: "1px solid var(--border-color)",
              background: "var(--bg-hover)",
              color: "var(--text-primary)",
              fontSize: 14,
              flex: isMobile ? "1 1 150px" : undefined,
              minWidth: isMobile ? 0 : undefined,
              maxWidth: "100%",
            }}
          >
            <option value="createdAt">По дате создания</option>
            <option value="lastMessage">По последнему сообщению</option>
            <option value="dueDate">По сроку</option>
            <option value="priority">По приоритету</option>
          </select>{" "}
          {!isGuest && (
            <button
              className="btn-action"
              onClick={() => openCreate(parentFilter || undefined)}
              title={parentFilter ? "Создать подзадачу" : "Создать задачу"}
            >
              +
            </button>
          )}{" "}
        </div>{" "}
      </div>{" "}
      <div
        style={{
          display: "none",
          gap: 8,
          alignItems: "center",
          flexWrap: "wrap",
          marginBottom: 16,
        }}
      >
        {" "}
        <input
          placeholder="Поиск..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{
            padding: "6px 12px",
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            fontSize: 14,
            flex: 1,
            minWidth: 120,
            maxWidth: 200,
          }}
        />{" "}
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{
            padding: "6px 12px",
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            fontSize: 14,
          }}
        >
          {" "}
          <option value="all">Все</option>
          <option value="my">Мои</option>
          <option value="overdue">Просроченные</option>
          <option value="no_assignee">Без исполнителя</option>{" "}
        </select>{" "}
        <select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          style={{
            padding: "6px 12px",
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            fontSize: 14,
          }}
        >
          {" "}
          <option value="all">Все исполнители</option>{" "}
          {au.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}{" "}
        </select>{" "}
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          style={{
            padding: "6px 12px",
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            fontSize: 14,
          }}
        >
          {" "}
          <option value="all">Все проекты</option>{" "}
          {projects.filter((p) => p.isLocked !== true).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}{" "}
        </select>{" "}
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          style={{
            padding: "6px 12px",
            borderRadius: 12,
            border: "1px solid var(--border-color)",
            fontSize: 14,
          }}
        >
          {" "}
          <option value="createdAt">По дате создания</option>
          <option value="lastMessage">По последнему сообщению</option>
          <option value="dueDate">По сроку</option>
          <option value="priority">По приоритету</option>{" "}
        </select>{" "}
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
            color: "var(--text-secondary)",
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          {" "}
          <input
            type="checkbox"
            checked={hideCompleted}
            onChange={(e) => setHideCompleted(e.target.checked)}
            style={{ width: 16, height: 16 }}
          />{" "}
          Только активные{" "}
        </label>{" "}
      </div>{" "}
      {parentFilter && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginBottom: 12,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            onClick={() => navigate("/tasks")}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: "1px solid var(--border-color)",
              background: "var(--bg-card)",
              color: "var(--text-secondary)",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            ← Назад к задачам
          </button>
          <span style={{ fontSize: 14, fontWeight: 600 }}>
            Подзадачи{parentTask ? `: ${parentTask.title}` : ""} ({sortedTasks.length})
          </span>
        </div>
      )}
      {!parentFilter && viewMode === "grid" && renderGrid()}{" "}
      {(parentFilter || viewMode === "list") && renderList()}{" "}
      {!parentFilter && viewMode === "kanban" && renderKanban()}{" "}
      {!parentFilter && viewMode === "calendar" && <TaskCalendar onOpenTask={(id) => navigate(`/tasks/${id}`)} />}{" "}
      {showModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.4)",
            zIndex: 200,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          {" "}
          <form
            onSubmit={handleSubmit}
            style={{
              background: "var(--bg-card)",
              borderRadius: 16,
              padding: 24,
              width: "100%",
              maxWidth: 480,
              maxHeight: "90vh",
              overflow: "auto",
            }}
          >
            {" "}
            <h3 style={{ margin: "0 0 16px" }}>
              {editingId ? "Редактировать задачу" : "Новая задача"}
            </h3>{" "}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <TaskFormSectionTitle>Основное</TaskFormSectionTitle>
                <div>
                <TaskFormFieldLabel>Название задачи</TaskFormFieldLabel>
                <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                }}
              />{" "}
              </div>
                            <div>
                <TaskFormFieldLabel>Описание</TaskFormFieldLabel>
                <ReactQuill
                theme="snow"
                value={form.description}
                onChange={(value) => setForm({ ...form, description: value })}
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
                formats={["header", "bold", "italic", "underline", "strike", "list", "bullet", "color", "background", "link"]}
              />{" "}
              </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <TaskFormSectionTitle>Параметры</TaskFormSectionTitle>
                <div>
                <TaskFormFieldLabel>Статус задачи</TaskFormFieldLabel>
                <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                }}
              >
                {" "}
                {visibleStatuses.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.label}
                  </option>
                ))}{" "}
              </select>{" "}
              </div>
                            <div>
                <TaskFormFieldLabel>Приоритет</TaskFormFieldLabel>
                <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                }}
              >
                {" "}
                <option value="low">Низкий</option>
                <option value="medium">Средний</option>
                <option value="high">Высокий</option>
                <option value="urgent">Срочный</option>{" "}
              </select>{" "}
              </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <TaskFormSectionTitle>Сроки</TaskFormSectionTitle>
                <div>
                <TaskFormFieldLabel>Дата начала</TaskFormFieldLabel>
                <input
                type="datetime-local"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                }}
              />{" "}
              </div>
                            <div>
                <TaskFormFieldLabel>Дата завершения</TaskFormFieldLabel>
                <input
                type="datetime-local"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                }}
              />{" "}
              </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <TaskFormSectionTitle>Связи и участники</TaskFormSectionTitle>
                <div>
                <TaskFormFieldLabel>Проект</TaskFormFieldLabel>
                <select
                value={form.projectId}
                onChange={(e) =>
                  setForm({ ...form, projectId: e.target.value })
                }
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                }}
              >
                {" "}
                <option value="">— Проект —</option>{" "}
                {projects.filter((p) => p.isLocked !== true).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}{" "}
              </select>{" "}
              </div>
                            <div>
                <TaskFormFieldLabel>Контакт</TaskFormFieldLabel>
                {/* Поле поиска контакта с выпадающим списком — как в новой сделке */}
              <div ref={contactDropdownRef} style={{ position: "relative" }}>
                <input
                  placeholder="Поиск контакта..."
                  value={contactText}
                  onChange={(e) => {
                    setContactText(e.target.value);
                    setShowContactDropdown(true);
                    if (!e.target.value) setForm({ ...form, contactId: "" });
                  }}
                  onFocus={() => setShowContactDropdown(true)}
                  style={{
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "1px solid var(--border-color)",
                    width: "100%",
                    boxSizing: "border-box",
                  }}
                />
                {form.contactId && (
                  <div style={{ marginTop: 4, fontSize: 12, color: "var(--text-muted)" }}>
                    Выбрано: {contacts.find((c) => c.id === form.contactId)?.name || "—"}
                  </div>
                )}
                {showContactDropdown && (
                  <div
                    style={{
                      position: "absolute",
                      top: "calc(100% + 4px)",
                      left: 0,
                      right: 0,
                      background: "var(--bg-card)",
                      border: "1px solid var(--border-color)",
                      borderRadius: 12,
                      maxHeight: 200,
                      overflow: "auto",
                      zIndex: 300,
                      boxShadow: "0 4px 20px rgba(0,0,0,0.1)",
                    }}
                  >
                    {filteredContacts.length === 0 ? (
                      <div style={{ padding: 10, fontSize: 13, color: "var(--text-muted)" }}>
                        Ничего не найдено
                      </div>
                    ) : (
                      filteredContacts.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => {
                            setForm({ ...form, contactId: c.id });
                            setContactText(c.name);
                            setShowContactDropdown(false);
                          }}
                          style={{
                            padding: "8px 10px",
                            cursor: "pointer",
                            fontSize: 13,
                            borderBottom: "1px solid var(--border-color)",
                            background: form.contactId === c.id ? "rgba(0,0,0,0.05)" : undefined,
                          }}
                        >
                          <div style={{ fontWeight: 500 }}>{c.name}</div>
                          {(c.phone || c.email) && (
                            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                              {[c.phone, c.email].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>{" "}
              </div>
                            <div>
                <TaskFormFieldLabel>Ответственные</TaskFormFieldLabel>
                <select
                multiple
                value={form.assigneeIds}
                onChange={(e) => {
                  const opts = Array.from(e.target.selectedOptions).map(
                    (o) => o.value,
                  );
                  setForm({ ...form, assigneeIds: opts });
                }}
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                  minHeight: 80,
                }}
              >
                {" "}
                {au.map((u) => (
                  <option key={u.id} value={u.id}>
                    {userOptionLabel(u)}
                  </option>
                ))}{" "}
              </select>{" "}
              </div>
                            <div>
                <TaskFormFieldLabel>Наблюдатели</TaskFormFieldLabel>
                <select
                multiple
                value={form.curatorIds}
                onChange={(e) =>
                  setForm({ ...form, curatorIds: Array.from(e.target.selectedOptions).map((o) => o.value) })
                }
                style={{
                  padding: "8px 12px",
                  borderRadius: 8,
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
              </select>{" "}
              </div>
                            {preselectedParentId && (
                <input type="hidden" value={preselectedParentId} />
              )}{" "}
              </div>
              </div>{" "}
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 20,
              }}
            >
              {" "}
              <button
                type="button"
                onClick={() => setShowModal(false)}
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  cursor: "pointer",
                }}
              >
                Отмена
              </button>{" "}
              <button
                type="submit"
                style={{
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: "#1a1a1a",
                  color: "#fff",
                  cursor: "pointer",
                }}
              >
                {editingId ? "Сохранить" : "Создать"}
              </button>{" "}
            </div>{" "}
          </form>{" "}
        </div>
      )}{" "}
    </div>
  );
}
