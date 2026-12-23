import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { isMainPlatformHost } from "./TenantSwitcher";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { api } from "../api/client";
import { Task, Deal, User, Activity, DashboardStats, EmailFilterLog } from "../types";
import { useAuth } from "../hooks/useAuth";
import { FinanceAnalyticsWidget } from "./accounting/FinanceAnalyticsWidget";
import { FinanceDocumentsWidget } from "./accounting/FinanceDocumentsWidget";
import { FinanceReconciliationWidget } from "./accounting/FinanceReconciliationWidget";
import { AdStatisticsProvider, AdPeriodToolbar, AdSocialWidget, AdExpensesWidget, AdChannelsWidget, AdCacWidget, AdLeadsWidget, AdDomainsWidget, AdConversionsWidget, AdDemographicsWidget, AdGeoWidget, AdDurationWidget, AdDepthWidget, AdBounceWidget, AdAttendanceWidget, AdSourcesDailyWidget, AdPagesWidget, AdTitlesWidget, AdDevicesWidget, AdNewVisitorsWidget, AdLandingPagesWidget, AdNewsViewsWidget } from "./AdStatistics";

const TenantsAdmin = lazy(() => import("./TenantsAdmin").then(m => ({ default: m.TenantsAdmin }))) ;

type WidgetSize = "small" | "medium" | "large";
type WidgetId = string;
type WidgetTab = "Основное" | "Биллинг" | "Бухгалтерия" | "Рекламная статистика" | "Платформа";

interface WidgetDef {
  id: WidgetId;
  size: WidgetSize;
  label: string;
  tab: WidgetTab;
}

const ALL_WIDGETS: WidgetDef[] = [
  // === Вкладка: Основное ===
  { id: "stat-active-tasks", size: "small", label: "Активные задачи", tab: "Основное" },
  { id: "stat-overdue", size: "small", label: "Просрочено", tab: "Основное" },
  { id: "stat-deals-active", size: "small", label: "Сделки в работе", tab: "Бухгалтерия" },
  { id: "stat-deals-sum", size: "small", label: "Сумма сделок", tab: "Бухгалтерия" },
  { id: "stat-users-total", size: "small", label: "Пользователей", tab: "Основное" },
  { id: "stat-users-online", size: "small", label: "Онлайн", tab: "Основное" },
  { id: "widget-online", size: "medium", label: "Онлайн пользователи", tab: "Основное" },
  { id: "widget-overdue", size: "medium", label: "Просроченные задачи", tab: "Основное" },
  { id: "widget-deals", size: "medium", label: "Активные сделки", tab: "Основное" },
  { id: "widget-history", size: "medium", label: "История", tab: "Основное" },
  { id: "widget-push-status", size: "medium", label: "Push-уведомления пользователей", tab: "Основное" },
  { id: "widget-weagent-devices", size: "medium", label: "Устройства WeAgent", tab: "Основное" },
  // === Вкладка: Рекламная статистика ===
  { id: "ad-social", size: "medium", label: "Подписчики и охват", tab: "Рекламная статистика" },
  { id: "ad-expenses", size: "medium", label: "Расходы на рекламу и трафик сайта", tab: "Рекламная статистика" },
  { id: "ad-channels", size: "medium", label: "Каналы: клики", tab: "Рекламная статистика" },
  { id: "ad-cac", size: "small", label: "Стоимость привлечения (CAC)", tab: "Рекламная статистика" },
  { id: "ad-leads", size: "small", label: "Лиды за месяц", tab: "Рекламная статистика" },
  { id: "ad-domains", size: "medium", label: "Посещаемость по доменам", tab: "Рекламная статистика" },
  { id: "ad-conversions", size: "small", label: "Конверсии сайта", tab: "Рекламная статистика" },
  { id: "ad-demographics", size: "medium", label: "Возраст аудитории", tab: "Рекламная статистика" },
  { id: "ad-geo", size: "small", label: "География аудитории", tab: "Рекламная статистика" },
  // Вовлечённость и контент (Яндекс Метрика)
  { id: "ad-duration", size: "small", label: "Время на сайте", tab: "Рекламная статистика" },
  { id: "ad-depth", size: "small", label: "Глубина просмотра", tab: "Рекламная статистика" },
  { id: "ad-bounce", size: "small", label: "Отказы", tab: "Рекламная статистика" },
  { id: "ad-attendance", size: "large", label: "Посещаемость сайта", tab: "Рекламная статистика" },
  { id: "ad-sources-daily", size: "large", label: "Источники трафика: динамика", tab: "Рекламная статистика" },
  { id: "ad-devices", size: "medium", label: "Устройства", tab: "Рекламная статистика" },
  { id: "ad-new-visitors", size: "medium", label: "Новые и вернувшиеся посетители", tab: "Рекламная статистика" },
  { id: "ad-pages", size: "medium", label: "Просмотры URL", tab: "Рекламная статистика" },
  { id: "ad-titles", size: "medium", label: "Заголовки страниц", tab: "Рекламная статистика" },
  { id: "ad-landing-pages", size: "medium", label: "Страницы входа", tab: "Рекламная статистика" },
  { id: "ad-news-views", size: "medium", label: "Просмотры новостей", tab: "Рекламная статистика" },
  { id: "widget-email-filter-log", size: "medium", label: "Журнал срабатываний почты", tab: "Основное" },
  // === Вкладка: Биллинг ===
  { id: "widget-billing-subscriptions", size: "medium", label: "Подписки пользователей", tab: "Биллинг" },
  // === Вкладка: Бухгалтерия ===
  { id: "stat-tochka", size: "small", label: "Точка Банк", tab: "Бухгалтерия" },
  { id: "widget-tochka", size: "medium", label: "Точка Банк детали", tab: "Бухгалтерия" },
  { id: "widget-beget-partner", size: "medium", label: "Бегет-Партнёр", tab: "Бухгалтерия" },
  { id: "widget-beget", size: "medium", label: "Beget детали", tab: "Бухгалтерия" },
  { id: "stat-task-profit", size: "small", label: "Прибыль по задачам", tab: "Бухгалтерия" },
  { id: "widget-task-finances", size: "medium", label: "Помесячный отчёт по задачам", tab: "Бухгалтерия" },
  // === Модуль «Бухгалтерия по почте» ===
  { id: "widget-finance-analytics", size: "large", label: "Аналитика бухгалтерии", tab: "Бухгалтерия" },
  { id: "widget-finance-documents", size: "medium", label: "Финансовые документы", tab: "Бухгалтерия" },
  { id: "widget-finance-reconciliation", size: "medium", label: "Сверка с банком", tab: "Бухгалтерия" },
];

const TABS: WidgetTab[] = ["Основное", "Биллинг", "Бухгалтерия", "Рекламная статистика", "Платформа"];

const DEFAULT_VISIBLE = ALL_WIDGETS.map((w) => w.id);

const STORAGE_ORDER = "director_widgets_order_v2";
const STORAGE_HIDDEN = "director_widgets_hidden_v2";

function loadOrder(): string[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_ORDER);
    if (raw) {
      const saved: string[] = JSON.parse(raw);
      // Добавляем новые виджеты, которых нет в сохранённом порядке
      const allIds = new Set(ALL_WIDGETS.map((w) => w.id));
      const savedIds = new Set(saved);
      const missing = ALL_WIDGETS.filter((w) => !savedIds.has(w.id)).map((w) => w.id);
      // Удаляем виджеты, которых больше нет в ALL_WIDGETS
      const valid = saved.filter((id) => allIds.has(id));
      return [...valid, ...missing];
    }
  } catch {}
  return null;
}

function saveOrder(order: string[]) {
  try { localStorage.setItem(STORAGE_ORDER, JSON.stringify(order)); } catch {}
}

function loadHidden(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_HIDDEN);
    if (raw) return new Set(JSON.parse(raw));
  } catch {}
  return new Set();
}

function saveHidden(hidden: Set<string>) {
  try { localStorage.setItem(STORAGE_HIDDEN, JSON.stringify([...hidden])); } catch {}
}

function span(size: WidgetSize): number {
  return size === "small" ? 1 : size === "medium" ? 2 : 4;
}

function commandSpan(widget: WidgetDef): number {
  if (["ad-depth", "ad-bounce", "ad-duration"].includes(widget.id)) return 4;
  if (widget.id === "ad-domains") return 7;
  if (widget.id === "ad-sources-daily") return 5;
  return widget.size === "small" ? 3 : widget.size === "medium" ? 6 : 12;
}

// Детали push-подписки для аккордеона виджета «Push-уведомления пользователей»
interface PushSubscriptionDetail {
  id: string;
  endpoint: string;
  userAgent: string | null;
  createdAt: string;
}

interface PushUserDetail {
  id: string;
  name: string;
  pushEnabled: boolean;
  subscriptions: PushSubscriptionDetail[];
}

// «Chrome 120 · Android (моб.)» из User-Agent подписки
function formatPushUserAgent(ua: string | null): string {
  if (!ua) return 'Устройство не определено';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /YaBrowser\//.test(ua) ? 'Яндекс Браузер'
    : /OPR\//.test(ua) ? 'Opera'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari'
    : 'Браузер';
  const os = /Windows/.test(ua) ? 'Windows'
    : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : '';
  const mobile = /Mobile/.test(ua) ? ' (моб.)' : '';
  return `${browser} · ${os}${mobile}`.replace(/ · $/, ' ');
}

// Только хост push-endpoint — весь URL показывать не нужно
function pushEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint.slice(0, 48);
  }
}

function commandMinHeight(widget: WidgetDef): number {
  if (["ad-depth", "ad-bounce", "ad-duration"].includes(widget.id)) return 285;
  if (widget.id === "ad-domains" || widget.id === "ad-sources-daily") return 540;
  return widget.size === "small" ? 285 : widget.size === "medium" ? 390 : 430;
}

function SortableWidget({
  widget,
  onHide,
  children,
}: {
  widget: WidgetDef;
  onHide: (id: string) => void;
  children: React.ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: widget.id });

  const isCommand = widget.tab === "Рекламная статистика";
  const dndStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      className={isCommand ? `ad-command-widget ad-span-${commandSpan(widget)}` : undefined}
      style={{
        padding: isCommand ? undefined : 20,
        borderRadius: isCommand ? undefined : 16,
        background: isCommand ? undefined : "var(--bg-card)",
        border: isCommand ? undefined : "1px solid var(--border-color)",
        boxShadow: isCommand ? undefined : "var(--shadow)",
        cursor: "grab",
        position: "relative",
        gridColumn: isCommand ? undefined : `span ${span(widget.size)}`,
        // minWidth: 0 — иначе min-content длинных строк (например, в «Истории»)
        // раздувает 1fr-колонку и виджеты в одной строке становятся разной ширины
        minWidth: 0,
        minHeight: isCommand ? commandMinHeight(widget) : widget.size === "small" ? 100 : widget.size === "medium" ? 220 : 280,
        ...dndStyle,
      }}
      onMouseEnter={(e) => {
        if (!isCommand) {
          e.currentTarget.style.transform = "translateY(-2px)";
          e.currentTarget.style.boxShadow = "0 8px 24px rgba(0,0,0,0.12)";
        }
      }}
      onMouseLeave={(e) => {
        if (!isCommand) {
          e.currentTarget.style.transform = "none";
          e.currentTarget.style.boxShadow = "var(--shadow)";
        }
      }}
    >
      {/* Drag handle */}
      <div
        {...attributes}
        {...listeners}
        style={{
          position: "absolute",
          top: isCommand ? 0 : 8,
          right: isCommand ? 42 : 28,
          width: isCommand ? 44 : 16,
          height: isCommand ? 44 : 16,
          display: isCommand ? "flex" : undefined,
          alignItems: isCommand ? "center" : undefined,
          justifyContent: isCommand ? "center" : undefined,
          opacity: isCommand ? 0.5 : 0.25,
          cursor: "grab",
        }}
        title="Перетащите"
      >
        <svg viewBox="0 0 16 16" fill="currentColor" style={{ color: "var(--text-muted)", width: isCommand ? 16 : undefined, height: isCommand ? 16 : undefined }}>
          <circle cx="4" cy="4" r="1.5" /><circle cx="8" cy="4" r="1.5" /><circle cx="12" cy="4" r="1.5" />
          <circle cx="4" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="12" cy="8" r="1.5" />
          <circle cx="4" cy="12" r="1.5" /><circle cx="8" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" />
        </svg>
      </div>
      {/* Hide button */}
      <button
        onClick={(e) => { e.stopPropagation(); onHide(widget.id); }}
        style={{
          position: "absolute",
          top: isCommand ? 0 : 6,
          right: isCommand ? 0 : 6,
          width: isCommand ? 44 : 20,
          height: isCommand ? 44 : 20,
          borderRadius: "50%",
          border: "none",
          background: "transparent",
          color: "var(--text-muted)",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 16,
          lineHeight: 1,
          padding: 0,
          opacity: 0.4,
          transition: "opacity 0.15s, background 0.15s",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = "1";
          e.currentTarget.style.background = "var(--bg-hover)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = "0.4";
          e.currentTarget.style.background = "transparent";
        }}
        title="Скрыть метрику"
      >
        ×
      </button>
      {children}
    </div>
  );
}

function msUntilNextDailyRefresh(hour: number, minute = 0): number {
  const now = new Date();
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next.getTime() - now.getTime();
}

export function Director() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [pushStatusUsers, setPushStatusUsers] = useState<any[]>([]);
  // Устройства клиентов, подключённые через WeAgent (виджет директора)
  const [weagentDevices, setWeagentDevices] = useState<any[]>([]);
  // Виджет WeAgent показывается только при активном плагине «Учёт компьютеров»
  const [computerPluginActive, setComputerPluginActive] = useState(false);
  const [billingSubs, setBillingSubs] = useState<any[]>([]);
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [editSubForm, setEditSubForm] = useState<{ price: string; period: string; status: string; comment: string }>({ price: '', period: 'month', status: 'new', comment: '' });
  const [emailFilterLogs, setEmailFilterLogs] = useState<EmailFilterLog[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<User[]>([]);
  const [overdueTasks, setOverdueTasks] = useState<Task[]>([]);
  const [activeDeals, setActiveDeals] = useState<Deal[]>([]);
  const [begetAccount, setBegetAccount] = useState<any>(null);
  const [begetPlugin, setBegetPlugin] = useState<any>(null);
  const [begetDomains, setBegetDomains] = useState<any[]>([]);
  const [tochkaConnected, setTochkaConnected] = useState(false);
  const [tochkaAccounts, setTochkaAccounts] = useState<any>(null);
  // Переименование счетов Точки прямо в виджете
  const [pskovlinePlugin, setPskovlinePlugin] = useState<any>(null);
  const [pskovlineAccountsData, setPskovlineAccountsData] = useState<any[]>([]);
  const [taskFinanceStats, setTaskFinanceStats] = useState<any>(null);
  // Детализация месяца в виджете «Помесячный отчёт по задачам»
  const [expandedTaskMonth, setExpandedTaskMonth] = useState<string | null>(null);
  const [monthTaskDetails, setMonthTaskDetails] = useState<Record<string, any[]>>({});
  const [monthTasksLoading, setMonthTasksLoading] = useState<string | null>(null);
  // Детализация push-подписки по клику в виджете «Push-уведомления пользователей»
  const [expandedPushUser, setExpandedPushUser] = useState<string | null>(null);
  const [pushUserDetails, setPushUserDetails] = useState<Record<string, PushUserDetail | null>>({});
  const [pushDetailLoading, setPushDetailLoading] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchParams] = useSearchParams();
  const isMainHost = isMainPlatformHost();
  const [activeTab, setActiveTab] = useState<WidgetTab>(() => {
    const t = searchParams.get("tab");
    const available = (TABS as string[]).filter(t2 => t2 !== "Платформа" || isMainHost);
    return available.includes(t || "") ? (t as WidgetTab) : "Основное";
  });
  useEffect(() => { const u3 = user as any; if (activeTab === 'Биллинг' && u3?.crmBilling === false) setActiveTab('Основное'); if (activeTab === 'Бухгалтерия' && u3?.crmAccounting === false) setActiveTab('Основное'); }, [activeTab, user]); const dealsAllowed = (() => { const ap = (user as any)?.allowedPages ; return !ap || ap.length === 0 || ap.includes('/deals') })();
  const [showWidgetSettings, setShowWidgetSettings] = useState(false);

  const savedOrder = loadOrder();
  const initialOrder = savedOrder || ALL_WIDGETS.map((w) => w.id);
  const [widgetOrder, setWidgetOrder] = useState<string[]>(initialOrder);
  const [hidden, setHidden] = useState<Set<string>>(loadHidden);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const loadPskovlineData = async () => {
    try {
      const data = await fetch("/api/pskovline").then(r => r.ok ? r.json() : null);
      setPskovlineAccountsData(data?.accounts || []);
    } catch { setPskovlineAccountsData([]); }
    try {
      api.pskovlinePlugin.get().then(setPskovlinePlugin).catch(() => {});
    } catch {}
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(() => {
      api.users.online().then(setOnlineUsers).catch(() => {});
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  // Статус плагина «Учёт компьютеров» (гейт виджета WeAgent)
  useEffect(() => {
    fetch("/api/computer-plugin/status", { headers: { ...(localStorage.getItem("token") ? { "X-Auth-Token": localStorage.getItem("token")! } : {}) } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) setComputerPluginActive(d.isActive === true) })
      .catch(() => {});
  }, []);

  // Виджет «Устройства WeAgent»: фоновое обновление списка устройств
  useEffect(() => {
    const interval = setInterval(() => {
      api.get("/api/client-devices").then((d: any) => setWeagentDevices(Array.isArray(d) ? d : [])).catch(() => {});
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  // Автоматическое обновление данных Псковлайн после ежедневного парсера в 10:00
  useEffect(() => {
    let dailyTimeout: number | undefined;
    let dailyInterval: number | undefined;

    dailyTimeout = window.setTimeout(() => {
      loadPskovlineData();
      dailyInterval = window.setInterval(loadPskovlineData, 24 * 60 * 60 * 1000);
    }, msUntilNextDailyRefresh(10, 5));

    return () => {
      if (dailyTimeout !== undefined) window.clearTimeout(dailyTimeout);
      if (dailyInterval !== undefined) window.clearInterval(dailyInterval);
    };
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [s, a, t, d, psu, cd] = await Promise.all([
        api.dashboard.stats(),
        api.dashboard.activities(),
        api.tasks.list("status=open&status=in_progress&sort=dueDate:asc"),
        api.deals.list("stage=lead&stage=negotiation&stage=proposal"),
        api.get("/api/users/push-status").catch(() => null),
        api.get("/api/client-devices").catch(() => null),
      ]);
      setStats(s);
      setActivities(a.slice(0, 10));
      setOnlineUsers((s.onlineUsersList || []) as any);
      setOverdueTasks(
        t.filter((task: Task) => task.dueDate && new Date(task.dueDate) < new Date()).slice(0, 5)
      );
      setActiveDeals(d.slice(0, 5));
      setPushStatusUsers(psu || []);
      setWeagentDevices(Array.isArray(cd) ? cd : []);
      api.get("/api/subscriptions/billing").then((b: any) => setBillingSubs(Array.isArray(b) ? b : [])).catch(() => {});
      api.emailFilters.logs().then((l) => setEmailFilterLogs(l || [])).catch(() => {});
      api.beget.account().then(setBegetAccount).catch(() => {});
      api.begetSettings.get().then(setBegetPlugin).catch(() => {});
      api.beget.domains().then(setBegetDomains).catch(() => {});
      api.tochka.status().then((s: any) => {
        setTochkaConnected(s?.connected || false);
        if (s?.connected) {
          api.tochka.accounts().then(setTochkaAccounts).catch(() => {});
        }
      }).catch(() => {});
      loadPskovlineData();
      const token = localStorage.getItem('token');
      fetch("/api/dashboard/task-finances", { headers: token ? { 'X-Auth-Token': token as string } : {} })
        .then(r => r.ok ? r.json() : null)
        .then(setTaskFinanceStats)
        .catch(() => {});
    } catch {}
    setLoading(false);
  };

  // Раскрытие месяца: подгрузка задач, из которых собрана статистика месяца
  const toggleTaskMonth = async (key: string) => {
    if (expandedTaskMonth === key) {
      setExpandedTaskMonth(null);
      return;
    }
    setExpandedTaskMonth(key);
    if (monthTaskDetails[key]) return;
    setMonthTasksLoading(key);
    try {
      const token = localStorage.getItem('token');
      const r = await fetch(`/api/dashboard/task-finances/month-tasks?month=${encodeURIComponent(key)}`, {
        headers: token ? { 'X-Auth-Token': token as string } : {},
      });
      const data = r.ok ? await r.json() : null;
      setMonthTaskDetails((prev) => ({ ...prev, [key]: data?.tasks || [] }));
    } catch {}
    setMonthTasksLoading(null);
  };

  // Раскрытие пользователя: подгрузка деталей push-подписки (статус и устройства)
  const togglePushUser = async (userId: string) => {
    if (expandedPushUser === userId) {
      setExpandedPushUser(null);
      return;
    }
    setExpandedPushUser(userId);
    if (userId in pushUserDetails) return;
    setPushDetailLoading(userId);
    try {
      const token = localStorage.getItem('token');
      const r = await fetch(`/api/users/push-status/${userId}`, {
        headers: token ? { 'X-Auth-Token': token as string } : {},
      });
      const data = r.ok ? await r.json() : null;
      setPushUserDetails((prev) => ({ ...prev, [userId]: data }));
    } catch {
      setPushUserDetails((prev) => ({ ...prev, [userId]: null }));
    }
    setPushDetailLoading(null);
  };

  const handleDragStart = (event: any) => setActiveId(event.active.id);
  const handleDragEnd = (event: any) => {
    const { active, over } = event;
    setActiveId(null);
    if (over && active.id !== over.id) {
      setWidgetOrder((items) => {
        const oldIndex = items.indexOf(active.id);
        const newIndex = items.indexOf(over.id);
        const newOrder = arrayMove(items, oldIndex, newIndex);
        saveOrder(newOrder);
        return newOrder;
      });
    }
  };

  const handleHide = (id: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      next.add(id);
      saveHidden(next);
      return next;
    });
  };

  const handleShow = (id: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      next.delete(id);
      saveHidden(next);
      return next;
    });
  };

  const handleShowAll = () => {
    setHidden(new Set());
    saveHidden(new Set());
  };

  // Виджеты Псковлайн: по одному на каждый аккаунт плагина (вкладка «Бухгалтерия»)
  const pskovlineActive = pskovlinePlugin?.isActive === true;
  const pskovlineWidgets: WidgetDef[] = pskovlineActive && (pskovlinePlugin?.accounts?.length || 0) > 0
    ? pskovlinePlugin.accounts.map((a: any, i: number) => ({
        id: `stat-pskovline-${i}`,
        size: "small",
        label: a.label || `Псковлайн ${i + 1}`,
        tab: "Бухгалтерия",
      }))
    : [];
  const ALL_WIDGETS_EFF: WidgetDef[] = [...ALL_WIDGETS, ...pskovlineWidgets];

  const tabWidgets = ALL_WIDGETS_EFF.filter((w) => w.tab === activeTab);

  // Виджеты Beget зависят от плагина: неактивен плагин — нет виджетов;
  // «Бегет-Партнёр» дополнительно требует галочку «Партнёр»
  const begetActive = begetPlugin?.isActive === true;
  const begetPartner = begetPlugin?.isPartner === true;
  const widgetAllowed = (w: WidgetDef) => {
    if (w.id === "widget-weagent-devices") return computerPluginActive;
    if (w.id === "widget-beget") return begetActive;
    if (w.id === "widget-beget-partner") return begetActive && begetPartner;
    if (w.id === "stat-tochka" || w.id === "widget-tochka") return tochkaConnected === true;
    if (w.id.startsWith("stat-pskovline")) {
      const idx = Number(w.id.replace("stat-pskovline-", "")) || 0;
      return pskovlineActive && idx < (pskovlinePlugin?.accounts?.length || 0);
    }
    return true;
  };

  const visibleWidgets = [
    ...widgetOrder
      .map((id) => ALL_WIDGETS_EFF.find((w) => w.id === id))
      .filter((w): w is WidgetDef => !!w && !hidden.has(w.id) && w.tab === activeTab && widgetAllowed(w)),
    // Виджеты, которых нет в сохранённом порядке (например, новые виджеты плагинов)
    ...ALL_WIDGETS_EFF.filter(
      (w) => !widgetOrder.includes(w.id) && !hidden.has(w.id) && w.tab === activeTab && widgetAllowed(w)
    ),
  ];

  const hiddenWidgets = ALL_WIDGETS_EFF.filter((w) => hidden.has(w.id) && w.tab === activeTab && widgetAllowed(w));

  const renderWidgetContent = (widget: WidgetDef) => {
    // Виджеты Псковлайн: по индексу из id, данные — из массива аккаунтов
    if (widget.id.startsWith("stat-pskovline")) {
      const idx = Number(widget.id.replace("stat-pskovline-", "")) || 0;
      const data = pskovlineAccountsData[idx];
      const label = pskovlinePlugin?.accounts?.[idx]?.label || `Псковлайн ${idx + 1}`;
      return (
        <>
          <div style={{ fontSize: 28, fontWeight: 700, color: idx % 2 === 0 ? "#10b981" : "#2563eb", marginBottom: 4 }}>
            {data?.balance !== null && data?.balance !== undefined ? `${Number(data.balance).toFixed(2)} ₽` : "—"}
          </div>
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>{label}</div>
          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, opacity: 0.7 }}>{data?.period || "—"}</div>
        </>
      );
    }

    switch (widget.id) {
      case "stat-active-tasks":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#007AFF", marginBottom: 4 }}>{stats?.metrics?.activeTasks || 0}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Активные задачи</div>
          </>
        );
      case "stat-overdue":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#dc2626", marginBottom: 4 }}>{stats?.metrics?.overdueTasks || 0}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Просрочено</div>
          </>
        );
      case "stat-deals-active":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#f59e0b", marginBottom: 4 }}>{(stats?.dealsByStage?.lead || 0) + (stats?.dealsByStage?.negotiation || 0) + (stats?.dealsByStage?.proposal || 0)}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Сделки в работе</div>
          </>
        );
      case "stat-deals-sum":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#10b981", marginBottom: 4 }}>{(stats?.metrics?.totalDealValue || 0).toLocaleString("ru")} ₽</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Сумма сделок</div>
          </>
        );
      case "stat-users-total":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#6b7280", marginBottom: 4 }}>{stats?.metrics?.users || 0}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Пользователей</div>
          </>
        );
      case "stat-users-online":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#10b981", marginBottom: 4 }}>{stats?.metrics?.onlineUsers || 0}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Онлайн</div>
          </>
        );
      case "ad-social":
        return <AdSocialWidget />;
      case "ad-expenses":
        return <AdExpensesWidget />;
      case "ad-channels":
        return <AdChannelsWidget />;
      case "ad-cac":
        return <AdCacWidget />;
      case "ad-leads":
        return <AdLeadsWidget />;
      case "ad-domains":
        return <AdDomainsWidget />;
      case "ad-conversions":
        return <AdConversionsWidget />;
      case "ad-demographics":
        return <AdDemographicsWidget />;
      case "ad-geo":
        return <AdGeoWidget />;
      case "ad-duration":
        return <AdDurationWidget />;
      case "ad-depth":
        return <AdDepthWidget />;
      case "ad-bounce":
        return <AdBounceWidget />;
      case "ad-attendance":
        return <AdAttendanceWidget />;
      case "ad-sources-daily":
        return <AdSourcesDailyWidget />;
      case "ad-devices":
        return <AdDevicesWidget />;
      case "ad-new-visitors":
        return <AdNewVisitorsWidget />;
      case "ad-pages":
        return <AdPagesWidget />;
      case "ad-titles":
        return <AdTitlesWidget />;
      case "ad-landing-pages":
        return <AdLandingPagesWidget />;
      case "ad-news-views":
        return <AdNewsViewsWidget />;
      case "stat-beget":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#2563eb", marginBottom: 4 }}>{begetAccount?.user_domains || begetDomains.length}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Beget — {begetAccount?.login || "—"}</div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, opacity: 0.7 }}>{begetAccount?.plan_name || ""} · {begetAccount?.user_balance || 0} ₽</div>
          </>
        );
      case "stat-tochka":
        return tochkaConnected ? (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#e11d48", marginBottom: 4 }}>
              {(tochkaAccounts?.totalBalance || 0).toLocaleString("ru")} ₽
            </div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Точка Банк</div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, opacity: 0.7 }}>
              {tochkaAccounts?.accounts?.length || 0} счетов
            </div>
          </>
        ) : (
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Точка Банк не подключена</div>
        );
      case "widget-online":
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Онлайн ({onlineUsers.length})</div>
            {onlineUsers.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Никого нет онлайн</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {onlineUsers.map((u) => (
                  <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10, background: "var(--bg-input)" }}>
                    <div style={{ width: 32, height: 32, borderRadius: "50%", background: u.avatar ? "transparent" : "var(--bg-hover)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600, color: "var(--text-secondary)", overflow: "hidden" }}>
                      {u.avatar ? <img src={u.avatar} alt={u.name} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }} /> : u.name.charAt(0).toUpperCase()}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>{u.name}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{u.lastActiveAt ? new Date(u.lastActiveAt).toLocaleTimeString("ru") : ""}</div>
                    </div>
                    <div style={{ width: 8, height: 8, borderRadius: "50%", background: "#10b981" }} />
                  </div>
                ))}
              </div>
            )}
          </>
        );
      case "widget-overdue":
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Просроченные задачи</div>
            {overdueTasks.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет просроченных задач</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {overdueTasks.map((task) => (
                  <div key={task.id} onClick={() => navigate(`/tasks/${task.id}`)} style={{ padding: "10px 12px", borderRadius: 10, background: "var(--bg-input)", cursor: "pointer" }}>
                    <div style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{task.title}</div>
                    <div style={{ fontSize: 11, color: "#dc2626", marginTop: 2 }}>Срок: {task.dueDate ? new Date(task.dueDate).toLocaleDateString("ru") : "не указан"}</div>
                  </div>
                ))}
              </div>
            )}
          </>
        );
      case "widget-deals": if (!dealsAllowed) return null;
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Активные сделки</div>
            {activeDeals.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет активных сделок</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {activeDeals.map((deal) => (
                  <div key={deal.id} onClick={() => navigate(`/deals`)} style={{ padding: "10px 12px", borderRadius: 10, background: "var(--bg-input)", cursor: "pointer" }}>
                    <div style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{deal.title}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{(deal.value || 0).toLocaleString("ru")} ₽ · {deal.stage}</div>
                  </div>
                ))}
              </div>
            )}
          </>
        );
      case "widget-history":
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>История</div>
            {/* maxHeight + scroll — как у «Журнала срабатываний фильтров почты», чтобы высота совпадала */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflow: "auto" }}>
              {activities.map((a) => (
                <div key={a.id} style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: "1px solid #f0f0f0" }}>
                  <div style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--bg-hover)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 500, color: "var(--text-secondary)", flexShrink: 0 }}>
                    {a.user?.name?.charAt(0) || "?"}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.4 }}>
                      <strong style={{ color: "var(--text-primary)", fontWeight: 500 }}>{a.user?.name}</strong>{" "}
                      {a.action === "created" ? "создал" : a.action === "updated" ? "обновил" : "прокомментировал"}{" "}
                      {a.entity}{" "}
                      {a.entityName ? (
                        <button onClick={() => navigate(`/${a.entity === "comment" ? "tasks" : a.entity + "s"}/${a.entityId}`)} style={{ background: "none", border: "none", padding: 0, color: "#007AFF", fontWeight: 600, fontSize: 12, cursor: "pointer" }}>«{a.entityName}»</button>
                      ) : (
                        <span style={{ color: "var(--text-muted)", fontSize: 12 }}>«{a.entityId.slice(0, 8)}...»</span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{new Date(a.createdAt).toLocaleString("ru")}</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        );
      case "widget-weagent-devices": {
        const sortedDevices = [...weagentDevices].sort((a, b) => Number(b.isOnline) - Number(a.isOnline));
        const onlineCount = weagentDevices.filter((d) => d.isOnline).length;
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>
              Устройства WeAgent ({weagentDevices.length}){weagentDevices.length > 0 && (
                <span style={{ fontSize: 12, fontWeight: 400, color: "var(--text-muted)", marginLeft: 8 }}>{onlineCount} онлайн</span>
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflow: "auto" }}>
              {sortedDevices.length === 0 ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет подключённых устройств</div>
              ) : (
                sortedDevices.map((d) => (
                  <div
                    key={d.id}
                    style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10, background: "var(--bg-input)" }}
                  >
                    <div
                      onClick={() => d.contact?.id && navigate(`/contacts/${d.contact.id}`)}
                      title={d.contact?.id ? "Открыть контакт владельца" : undefined}
                      style={{ width: 32, height: 32, borderRadius: "50%", background: d.contact?.avatarUrl ? "transparent" : "var(--bg-hover)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 600, color: "var(--text-muted)", overflow: "hidden", cursor: d.contact?.id ? "pointer" : "default", flexShrink: 0 }}
                    >
                      {d.contact?.avatarUrl
                        ? <img src={d.contact.avatarUrl} alt={d.contact?.name || ""} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }} />
                        : d.contact?.name
                          ? d.contact.name.charAt(0).toUpperCase()
                          : <i className="fa-solid fa-desktop" />}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        onClick={() => d.contact?.id && navigate(`/contacts/${d.contact.id}?tab=devices&device=${d.id}`)}
                        title={d.contact?.id ? "Полная информация об устройстве" : undefined}
                        style={{ fontSize: 13, fontWeight: 500, cursor: d.contact?.id ? "pointer" : "default", color: d.contact?.id ? "#1565c0" : undefined }}
                      >{d.hostname}</div>
                      <div style={{ fontSize: 11, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {[d.contact?.name, d.username, d.osCaption].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                      <div style={{ width: 8, height: 8, borderRadius: "50%", background: d.isOnline ? "#10b981" : "#ef4444" }} />
                      <span style={{ fontSize: 12, color: d.isOnline ? "#10b981" : "#ef4444" }}>
                        {d.isOnline ? "Вкл" : "Выкл"}
                      </span>
                      {!d.isOnline && d.lastSeenAt && (
                        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {new Date(d.lastSeenAt).toLocaleString("ru-RU")}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        );
      }
      case "widget-push-status":
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Push-уведомления ({pushStatusUsers.length})</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflow: "auto" }}>
              {pushStatusUsers.length === 0 ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет данных</div>
              ) : (
                pushStatusUsers.map((u) => {
                  const pushOpen = expandedPushUser === u.id;
                  const pushDetail = pushUserDetails[u.id];
                  return (
                    <div key={u.id}>
                      <div
                        onClick={() => togglePushUser(u.id)}
                        title="Подробнее о статусе и устройствах"
                        style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10, background: "var(--bg-input)", cursor: "pointer" }}
                      >
                        <div style={{ width: 32, height: 32, borderRadius: "50%", background: u.avatar ? "transparent" : "var(--bg-hover)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600, overflow: "hidden" }}>
                          {u.avatar ? <img src={u.avatar} alt={u.name} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover" }} /> : u.name?.charAt(0).toUpperCase()}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 500 }}>{u.name}</div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{u.role?.label || u.role?.name}</div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <div style={{ width: 8, height: 8, borderRadius: "50%", background: u.hasSubscription ? "#10b981" : "#ef4444" }} />
                          <span style={{ fontSize: 12, color: u.hasSubscription ? "#10b981" : "#ef4444" }}>
                            {u.hasSubscription ? "Вкл" : "Выкл"}
                          </span>
                          {u.subscriptionCount > 1 && (
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>({u.subscriptionCount})</span>
                          )}
                          <i className="fa-solid fa-chevron-down" style={{ fontSize: 10, color: "var(--text-muted)", transform: pushOpen ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
                        </div>
                      </div>
                      {pushOpen && (
                        <div style={{ margin: "4px 0 4px 16px", padding: "6px 10px", borderLeft: "2px solid var(--border-color)", fontSize: 11, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
                          {pushDetailLoading === u.id ? (
                            <span>Загрузка…</span>
                          ) : !pushDetail ? (
                            <span>Не удалось загрузить данные</span>
                          ) : (
                            <>
                              <div>
                                Уведомления: {pushDetail.pushEnabled
                                  ? <b style={{ color: "#10b981" }}>включены</b>
                                  : <span>выключены</span>}
                              </div>
                              {pushDetail.subscriptions.length === 0 ? (
                                <div>Устройства: подписок нет</div>
                              ) : (
                                pushDetail.subscriptions.map((s, i) => (
                                  <div key={s.id} style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                                    <span style={{ color: "var(--text-primary)" }}>{i + 1}. {formatPushUserAgent(s.userAgent)}</span>
                                    <span>{pushEndpointHost(s.endpoint)} · подписка от {new Date(s.createdAt).toLocaleDateString("ru-RU")}</span>
                                  </div>
                                ))
                              )}
                              {pushDetail.subscriptions.length > 0 && !pushDetail.pushEnabled && (
                                <div>Подписки есть, но уведомления отключены в профиле</div>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        );
      case "widget-email-filter-log":
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Журнал срабатываний фильтров почты</div>
            {emailFilterLogs.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Срабатываний фильтров нет</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflow: "auto" }}>
                {emailFilterLogs.slice(0, 20).map((l) => (
                  <div key={l.id} style={{ padding: "8px 12px", borderRadius: 10, background: "var(--bg-input)" }}>
                    <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.4 }}>
                      <strong style={{ color: "var(--text-primary)", fontWeight: 500 }}>{l.filter?.name || "фильтр удалён"}</strong>
                      {" — "}{l.action === "ignore" ? "письмо проигнорировано" : "создана задача"}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      от {l.emailFrom || "?"} · «{l.subject || "без темы"}»
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2, opacity: 0.7 }}>
                      {new Date(l.createdAt).toLocaleString("ru-RU")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        );
      case "widget-beget":
        return begetAccount ? (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Beget — {begetAccount?.login || "—"}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Тариф</div><div style={{ fontSize: 14, fontWeight: 500 }}>{begetAccount.plan_name || "—"}</div></div>
              <div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Баланс</div><div style={{ fontSize: 14, fontWeight: 500 }}>{begetAccount.user_balance || 0} ₽</div></div>
              <div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Дней до блокировки</div><div style={{ fontSize: 14, fontWeight: 500, color: (begetAccount.user_days_to_block || 0) < 7 ? "#dc2626" : "inherit" }}>{begetAccount.user_days_to_block || 0}</div></div>
              <div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Диск</div><div style={{ fontSize: 14, fontWeight: 500 }}>{Math.round((begetAccount.user_quota || 0) / 1024)} / {Math.round((begetAccount.plan_quota || 0) / 1024)} МБ</div></div>
              <div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Сайтов</div><div style={{ fontSize: 14, fontWeight: 500 }}>{begetAccount.user_sites || 0} / {begetAccount.plan_site || 0}</div></div>
              <div><div style={{ fontSize: 11, color: "var(--text-muted)" }}>Сервер</div><div style={{ fontSize: 14, fontWeight: 500 }}>{begetAccount.server_name || "—"}</div></div>
            </div>
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border-color)", fontSize: 13, color: "var(--text-muted)" }}>Доменов: {begetAccount?.user_domains || begetDomains.length}</div>
          </>
        ) : (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Загрузка данных Beget...</div>
        );
      case "widget-beget-partner":
        return begetAccount ? (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Бегет-Партнёр</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Баланс</div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{(begetAccount.partner_balance || 0).toLocaleString("ru")} ₽</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Активные рефералы</div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{begetAccount.active_referrals || 0}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Последняя транзакция</div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{begetAccount.last_transaction || "—"}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Сумма транзакции</div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{(begetAccount.last_transaction_amount || 0).toLocaleString("ru")} ₽</div>
              </div>
            </div>
          </>
        ) : (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Загрузка данных Бегет-Партнёр...</div>
        );
      case "widget-tochka":
        return tochkaConnected ? (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Точка Банк</div>
            {tochkaAccounts?.accounts?.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {tochkaAccounts.accounts.map((acc: any, idx: number) => (
                  <div key={acc.id} style={{ padding: "10px 12px", borderRadius: 10, background: "var(--bg-input)" }}>
                    <div style={{ fontSize: 13, fontWeight: 500, display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{acc.name}</span>
                          {acc.short ? <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>····{acc.short}</span> : null}
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                      {(acc.balance || 0).toLocaleString("ru")} {acc.currency}
                    </div>
                  </div>
                ))}
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--border-color)", fontSize: 13, fontWeight: 500, color: "#e11d48" }}>
                  Итого: {(tochkaAccounts.totalBalance || 0).toLocaleString("ru")} ₽
                </div>
              </div>
            ) : (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет счетов</div>
            )}
          </>
        ) : (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Точка Банк</div>
            <div style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 12 }}>Банк не подключен</div>
            <button
              onClick={async () => {
                try {
                  const token = localStorage.getItem('token');
                  const res = await fetch('/api/tochka/auth-url', {
                    headers: token ? { 'X-Auth-Token': token as string } : {}
                  });
                  const data = await res.json();
                  if (data.authUrl) window.open(data.authUrl, '_blank');
                } catch {}
              }}
              style={{
                padding: "8px 16px", borderRadius: 10, border: "none",
                background: "#e11d48", color: "#fff", fontSize: 13, cursor: "pointer", fontWeight: 500,
              }}
            >
              Подключить Точку Банк
            </button>
          </>
        );


      case "stat-task-profit":
        return (
          <>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#10b981", marginBottom: 4 }}>
              {(taskFinanceStats?.totalProfit || 0).toLocaleString("ru")} ₽
            </div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Прибыль по задачам</div>
          </>
        );
      case "widget-task-finances":
        return (
          <>
            <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>Помесячный отчёт по задачам</div>
            {!taskFinanceStats || taskFinanceStats.monthly?.length === 0 ? (
              <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Нет данных</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {taskFinanceStats.monthly.map((m: any) => {
                  const monthKey = m.key ?? m.month;
                  const isOpen = expandedTaskMonth === monthKey;
                  return (
                    <div key={monthKey} style={{ borderRadius: 10, background: "var(--bg-input)", overflow: "hidden" }}>
                      <div
                        onClick={() => toggleTaskMonth(monthKey)}
                        style={{ display: "grid", gridTemplateColumns: "auto 1fr auto auto auto auto", gap: 12, padding: "10px 12px", alignItems: "center", cursor: "pointer" }}
                        title="Показать задачи месяца"
                      >
                        <span style={{ fontSize: 11, color: "var(--text-muted)", width: 12 }}>{isOpen ? "▾" : "▸"}</span>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{m.month}</div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Бюджет: {(m.budget || 0).toLocaleString("ru")} ₽</div>
                        <div style={{ fontSize: 12, color: "#166534" }}>Доходы: {(m.income || 0).toLocaleString("ru")} ₽</div>
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Расходы: {(m.expense || 0).toLocaleString("ru")} ₽</div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: (m.profit || 0) >= 0 ? "#10b981" : "#dc2626" }}>Прибыль: {(m.profit || 0).toLocaleString("ru")} ₽</div>
                      </div>
                      {isOpen && (
                        <div style={{ borderTop: "1px solid var(--border-color)", padding: "6px 12px 10px", display: "flex", flexDirection: "column", gap: 4 }}>
                          {monthTasksLoading === monthKey ? (
                            <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "6px 0" }}>Загрузка...</div>
                          ) : (monthTaskDetails[monthKey] || []).length === 0 ? (
                            <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "6px 0" }}>Нет задач</div>
                          ) : (
                            monthTaskDetails[monthKey].map((task: any) => (
                              <div
                                key={task.id}
                                onClick={() => navigate(`/tasks/${task.id}`)}
                                style={{ display: "grid", gridTemplateColumns: "1fr auto auto auto auto", gap: 12, padding: "7px 10px", borderRadius: 8, alignItems: "center", cursor: "pointer", background: "var(--bg-card)" }}
                                title="Открыть задачу"
                              >
                                <div style={{ fontSize: 12, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {task.title}
                                  {task.assignees?.length ? <span style={{ color: "var(--text-muted)" }}> · {task.assignees.join(", ")}</span> : null}
                                  <span style={{ color: "var(--text-muted)", fontSize: 11 }}> · {new Date(task.createdAt).toLocaleDateString("ru")}</span>
                                </div>
                                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{(task.budget || 0).toLocaleString("ru")} ₽</div>
                                <div style={{ fontSize: 12, color: "#166534" }}>{(task.income || 0).toLocaleString("ru")} ₽</div>
                                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{(task.expense || 0).toLocaleString("ru")} ₽</div>
                                <div style={{ fontSize: 12, fontWeight: 600, color: (task.profit || 0) >= 0 ? "#10b981" : "#dc2626" }}>{(task.profit || 0).toLocaleString("ru")} ₽</div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--border-color)", display: "grid", gridTemplateColumns: "auto 1fr auto auto auto auto", gap: 12, fontWeight: 600, fontSize: 13 }}>
                  <div style={{ width: 12 }} />
                  <div>Итого</div>
                  <div style={{ color: "var(--text-muted)" }}>{(taskFinanceStats?.totalBudget || 0).toLocaleString("ru")} ₽</div>
                  <div style={{ color: "#166534" }}>{(taskFinanceStats?.totalIncome || 0).toLocaleString("ru")} ₽</div>
                  <div style={{ color: "var(--text-muted)" }}>{(taskFinanceStats?.totalExpense || 0).toLocaleString("ru")} ₽</div>
                  <div style={{ color: (taskFinanceStats?.totalProfit || 0) >= 0 ? "#10b981" : "#dc2626" }}>{(taskFinanceStats?.totalProfit || 0).toLocaleString("ru")} ₽</div>
                </div>
              </div>
            )}
          </>
        );
      case "widget-finance-analytics":
        return <FinanceAnalyticsWidget />;
      case "widget-finance-documents":
        return <FinanceDocumentsWidget />;
      case "widget-finance-reconciliation":
        return <FinanceReconciliationWidget />;
      case "widget-billing-subscriptions": {
        const total = billingSubs.length;
        const activeCount = billingSubs.filter((s: any) => s.status === "active").length;
        const inactiveCount = total - activeCount;
        const SUBST: Record<string, { label: string; color: string; bg: string }> = {
          active: { label: "Активная", color: "#166534", bg: "#dcfce7" },
          expired: { label: "Закончилась", color: "#92400e", bg: "#fef3c7" },
          cancelled: { label: "Отменена", color: "#991b1b", bg: "#fee2e2" },
        };
        const PERIOD_LBL: Record<string, string> = { month: "мес.", quarter: "квартал", year: "год" };
        const setSubStatus = (id: string, status: string) => {
          api.subscriptions.update(id, { status }).then(() => {
            api.get("/api/subscriptions/billing").then((b: any) => setBillingSubs(Array.isArray(b) ? b : [])).catch(() => {});
          }).catch(() => {});
        };
        const startEditSub = (s: any) => {
          setEditingSubId(s.id);
          setEditSubForm({ price: String(s.price ?? ''), period: s.period || 'month', status: s.status || 'active', comment: s.comment || '' });
        };
        const saveEditSub = (id: string) => {
          api.subscriptions.update(id, { price: Number(editSubForm.price), period: editSubForm.period, status: editSubForm.status, comment: editSubForm.comment }).then(() => {
            setEditingSubId(null);
            api.get("/api/subscriptions/billing").then((b: any) => setBillingSubs(Array.isArray(b) ? b : [])).catch(() => {});
          }).catch(() => {});
        };
        return (
          <div style={{ padding: 10, height: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 8, background: "var(--bg-hover, #f0f0f0)", color: "var(--text-secondary)" }}>Всего: {total}</span>
              <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 8, background: "#dcfce7", color: "#166534", fontWeight: 600 }}>Активные: {activeCount}</span>
              <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 8, background: "#fee2e2", color: "#991b1b" }}>Неактивные: {inactiveCount}</span>
            </div>
            <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
              {total === 0 && <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Нет подписок</span>}
              {billingSubs.map((s: any) => {
                const st = SUBST[s.status] || { label: s.status, color: "var(--text-secondary)", bg: "var(--bg-hover, #f0f0f0)" };
                const isEditing = editingSubId === s.id;
                return (
                  <div key={s.id} style={{ display: "flex", flexDirection: "column", gap: 6, padding: "4px 6px", borderRadius: 6, background: "var(--bg-hover, #f7f7f7)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <span style={{ fontWeight: 600, color: "var(--text-primary)", maxWidth: 110, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.user?.name}>{s.user?.name || "—"}</span>
                    <span style={{ flex: 1, color: "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.product?.name}>{s.product?.name || "Услуга"}</span>
                    {s.status === "active" && s.activeUntil && (
                      <span style={{ fontSize: 11, color: "#166534", whiteSpace: "nowrap" }}>до {new Date(s.activeUntil).toLocaleDateString("ru-RU")}</span>
                    )}
                    <span style={{ fontSize: 11, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{Number(s.price || 0).toLocaleString("ru-RU")} ₽/{PERIOD_LBL[s.period] || s.period}</span>
                    <span style={{ padding: "1px 8px", borderRadius: 8, fontSize: 11, fontWeight: 600, background: st.bg, color: st.color, whiteSpace: "nowrap" }}>{st.label}</span>
                    {s.status !== "active" && s.status !== "cancelled" && (
                      <button onClick={() => setSubStatus(s.id, "active")} style={{ padding: "1px 8px", borderRadius: 8, border: "none", background: "#16a34a", color: "#fff", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap" }}>Активировать</button>
                    )}
                    {s.status === "active" && (
                      <button onClick={() => setSubStatus(s.id, "cancelled")} style={{ padding: "1px 8px", borderRadius: 8, border: "none", background: "#d97706", color: "#fff", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap" }}>Отменить</button>
                    )}
                    <button onClick={() => startEditSub(s)} style={{ padding: "1px 8px", borderRadius: 8, border: "1px solid var(--border-color, #ddd)", background: "transparent", color: "var(--text-secondary)", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap" }}>Изменить</button>
                  </div>
                  {isEditing && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", padding: "6px 4px", borderTop: "1px solid var(--border-color, #e5e5e5)" }}>
                      <label style={{ fontSize: 11, color: "var(--text-muted)" }}>Цена</label>
                      <input type="number" min="0" step="0.01" value={editSubForm.price} onChange={(e) => setEditSubForm({ ...editSubForm, price: e.target.value })} style={{ width: 90, padding: "3px 6px", borderRadius: 6, border: "1px solid var(--border-color, #ddd)", fontSize: 12, background: "var(--bg-input, #fff)", color: "var(--text-primary)" }} />
                      <label style={{ fontSize: 11, color: "var(--text-muted)" }}>Период</label>
                      <select value={editSubForm.period} onChange={(e) => setEditSubForm({ ...editSubForm, period: e.target.value })} style={{ padding: "3px 6px", borderRadius: 6, border: "1px solid var(--border-color, #ddd)", fontSize: 12, background: "var(--bg-input, #fff)", color: "var(--text-primary)" }}>
                        <option value="month">Месяц</option>
                        <option value="quarter">Квартал</option>
                        <option value="year">Год</option>
                      </select>
                      <label style={{ fontSize: 11, color: "var(--text-muted)" }}>Статус</label>
                      <select value={editSubForm.status} onChange={(e) => setEditSubForm({ ...editSubForm, status: e.target.value })} style={{ padding: "3px 6px", borderRadius: 6, border: "1px solid var(--border-color, #ddd)", fontSize: 12, background: "var(--bg-input, #fff)", color: "var(--text-primary)" }}>
                        <option value="active">Активная</option>
                        <option value="expired">Закончилась</option>
                        <option value="cancelled">Отменена</option>
                      </select>
                      <input placeholder="Комментарий" value={editSubForm.comment} onChange={(e) => setEditSubForm({ ...editSubForm, comment: e.target.value })} style={{ flex: 1, minWidth: 120, padding: "3px 6px", borderRadius: 6, border: "1px solid var(--border-color, #ddd)", fontSize: 12, background: "var(--bg-input, #fff)", color: "var(--text-primary)" }} />
                      <button onClick={() => saveEditSub(s.id)} style={{ padding: "3px 10px", borderRadius: 6, border: "none", background: "#0077ff", color: "#fff", fontSize: 11, cursor: "pointer" }}>Сохранить</button>
                      <button onClick={() => setEditingSubId(null)} style={{ padding: "3px 10px", borderRadius: 6, border: "1px solid var(--border-color, #ddd)", background: "transparent", color: "var(--text-secondary)", fontSize: 11, cursor: "pointer" }}>Отмена</button>
                    </div>
                  )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }
      default:
        return null;
    }
  };

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Загрузка...</div>;

  const activeWidget = activeId ? ALL_WIDGETS.find((w) => w.id === activeId) : null;

  const isCommandPage = activeTab === "Рекламная статистика";

  return (
    <AdStatisticsProvider enabled={isCommandPage}>
    <div className={isCommandPage ? "director-command-page" : undefined}>
      <div className={isCommandPage ? "ad-page-header" : undefined} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <h2 className={isCommandPage ? "ad-page-title" : undefined} style={{ margin: 0, fontSize: isCommandPage ? undefined : 18 }}>Директор</h2>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div className={isCommandPage ? "ad-command-tabs" : undefined} style={{ display: "flex", gap: 4, background: "var(--bg-input)", borderRadius: 10, padding: 4 }}>
            {((u2 => { let list = TABS.filter(t2 => t2 !== 'Платформа' || isMainHost); if (u2?.crmBilling === false) list = list.filter(t2 => t2 !== 'Биллинг'); if (u2?.crmAccounting === false) list = list.filter(t2 => t2 !== 'Бухгалтерия'); return list; })(user)).map((tab) => (
              <button
                key={tab}
                className={isCommandPage ? "ad-command-tab" : undefined}
                onClick={() => setActiveTab(tab)}
                style={{
                  padding: "6px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: activeTab === tab ? "var(--bg-card)" : "transparent",
                  color: activeTab === tab ? "var(--text-primary)" : "var(--text-muted)",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: "pointer",
                  boxShadow: activeTab === tab ? "var(--shadow)" : "none",
                  transition: "all 0.15s",
                }}
              >
                {tab}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowWidgetSettings((visible) => !visible)}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: "1px solid var(--border-color)",
              background: "var(--bg-input)",
              color: "var(--text-muted)",
              fontSize: 13,
              cursor: "pointer",
              transition: "all 0.15s",
            }}
            title="Настройки виджетов"
            className={isCommandPage ? "ad-settings-button" : undefined}
          >
            {isCommandPage ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08A1.7 1.7 0 0 0 9 19.37a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.63 15a1.7 1.7 0 0 0-1.55-1.03H3v-4h.08A1.7 1.7 0 0 0 4.63 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.63a1.7 1.7 0 0 0 1-1.55V3h4v.08A1.7 1.7 0 0 0 15 4.63a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.37 9a1.7 1.7 0 0 0 1.55 1.03H21v4h-.08A1.7 1.7 0 0 0 19.4 15Z" />
              </svg>
            ) : "⚙️"}
          </button>
        </div>
      </div>

      {isCommandPage && <AdPeriodToolbar />}

      {activeTab === "Платформа" ? (
        <Suspense fallback={<div style={{ padding: 24, color: "var(--text-muted)" }}>Загрузка платформы…</div>}>
          <TenantsAdmin />
        </Suspense>
      ) : !showWidgetSettings ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={visibleWidgets.map((w) => w.id)} strategy={rectSortingStrategy}>
            <div
              className={isCommandPage ? "ad-command-grid" : undefined}
              style={{
                display: "grid",
                gridTemplateColumns: isCommandPage ? undefined : "repeat(4, 1fr)",
                gap: isCommandPage ? undefined : 12,
                marginBottom: 24,
              }}
            >
              {visibleWidgets.map((widget) => (
                <SortableWidget key={widget.id} widget={widget} onHide={handleHide}>
                  {renderWidgetContent(widget)}
                </SortableWidget>
              ))}
            </div>
          </SortableContext>
          <DragOverlay>
            {activeWidget ? (
              <div
                className={activeWidget.tab === "Рекламная статистика" ? `ad-command-widget ad-span-${commandSpan(activeWidget)}` : undefined}
                style={{
                  padding: activeWidget.tab === "Рекламная статистика" ? undefined : 20,
                  borderRadius: activeWidget.tab === "Рекламная статистика" ? undefined : 16,
                  background: activeWidget.tab === "Рекламная статистика" ? undefined : "var(--bg-card)",
                  border: activeWidget.tab === "Рекламная статистика" ? "1px solid #6e5ac7" : "2px solid #007AFF",
                  boxShadow: "0 12px 32px rgba(0,0,0,0.2)",
                  cursor: "grabbing",
                  opacity: 0.95,
                  gridColumn: activeWidget.tab === "Рекламная статистика" ? undefined : `span ${span(activeWidget.size)}`,
                  minHeight: activeWidget.tab === "Рекламная статистика" ? commandMinHeight(activeWidget) : activeWidget.size === "small" ? 100 : activeWidget.size === "medium" ? 220 : 280,
                }}
              >
                {renderWidgetContent(activeWidget)}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : showWidgetSettings ? (
        <div
          style={{
            padding: 24,
            borderRadius: 16,
            background: "var(--bg-card)",
            border: "1px solid var(--border-color)",
            boxShadow: "var(--shadow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Видимость метрик — {activeTab}</h3>
            {hiddenWidgets.length > 0 && (
              <button
                onClick={handleShowAll}
                style={{
                  padding: "6px 14px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-input)",
                  color: "var(--text-primary)",
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                Показать все
              </button>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 10 }}>
            {tabWidgets.map((widget) => {
              const isVisible = !hidden.has(widget.id);
              return (
                <label
                  key={widget.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 14px",
                    borderRadius: 10,
                    background: isVisible ? "var(--bg-input)" : "transparent",
                    border: "1px solid var(--border-color)",
                    cursor: "pointer",
                    opacity: isVisible ? 1 : 0.6,
                    transition: "opacity 0.15s",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isVisible}
                    onChange={() => isVisible ? handleHide(widget.id) : handleShow(widget.id)}
                    style={{ width: 18, height: 18, cursor: "pointer", accentColor: "#007AFF" }}
                  />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{widget.label}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      {widget.size === "small" ? "Маленькая" : widget.size === "medium" ? "Средняя" : "Большая"}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          {hiddenWidgets.length > 0 && (
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--border-color)" }}>
              <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 10 }}>
                Скрытые метрики ({hiddenWidgets.length}):
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {hiddenWidgets.map((w) => (
                  <button
                    key={w.id}
                    onClick={() => handleShow(w.id)}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 6,
                      border: "1px solid var(--border-color)",
                      background: "var(--bg-hover)",
                      color: "var(--text-primary)",
                      fontSize: 12,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    {w.label}
                    <span style={{ color: "#10b981", fontWeight: 700 }}>+</span>
                  </button>
                ))}
              </div>
            </div>
          )}


        </div>
      ) : null}

      
    </div>
    </AdStatisticsProvider>
  );
}
