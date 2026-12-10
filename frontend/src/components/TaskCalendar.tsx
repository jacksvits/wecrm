import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Status, Task } from '../types';
import { CalendarMonth, toISODate, MONTH_NAMES } from './calendar/CalendarMonth';
import { DayTimeline, TimelineItem, minToTime } from './calendar/DayTimeline';
import { DayAgenda } from './calendar/DayAgenda';
import { useIsMobile } from '../hooks/useIsMobile';
import { useAuth } from '../hooks/useAuth';
import { getEffectiveTimezone, dateInTz, minutesInTz, timeInTz } from '../lib/formatDate';

/**
 * Календарный вид задач: месяц → клик по дате → временная шкала дня.
 * Задачи размещаются по сроку (dueDate); задачи без времени — строкой «без времени».
 */

const STATUS_COLORS: Record<string, string> = {
  open: '#3b82f6',
  in_progress: '#f59e0b',
  load: '#8b5cf6',
  cancelled: '#9ca3af',
  win: '#16a34a',
};
const ghostBtn: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 10, border: '1px solid var(--border-color)',
  background: 'transparent', color: 'var(--text-primary)', fontSize: 14, cursor: 'pointer',
};

// Срок задачи хранится на сервере в UTC — календарь показывает его в эффективном
// часовом поясе (личный → системный тенанта → Europe/Moscow), helpers из formatDate
const assigneeNames = (t: Task) => (t.assignees || []).map((a: any) => a.user?.name || a.name).filter(Boolean).join(', ');

interface Props {
  onOpenTask: (id: string) => void;
}

export function TaskCalendar({ onOpenTask }: Props) {
  const isMobile = useIsMobile();
  const { user } = useAuth();
  // Эффективный часовой пояс: личный из профиля → системный тенанта → Europe/Moscow
  const tz = getEffectiveTimezone(user?.timezone);
  const taskDate = (iso: string) => dateInTz(iso, tz);
  const taskMin = (iso: string) => minutesInTz(iso, tz);
  const today = toISODate(new Date());
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);
  const [mode, setMode] = useState<'month' | 'day' | 'brigades'>('month');
  const [date, setDate] = useState(today);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  // Название и цвет статуса — из настроек (единая стилистика с TaskList/TaskDetail);
  // STATUS_COLORS — только запасной вариант, если список статусов ещё не загрузился
  const statusLabel = (name: string) => statuses.find((s) => s.name === name)?.label || name;
  const statusColor = (name: string) => statuses.find((s) => s.name === name)?.color || STATUS_COLORS[name] || '#3b82f6';
  // «Скрывать выполненные задачи» из профиля: задачи с неактивным статусом не показываем
  // (единая логика для метрик месяца, счётчика дня и списков)
  const taskVisible = (t: Task) =>
    !hideCompletedTasks || statuses.find((s) => s.name === t.status)?.isActive !== false;
  const [hideCompletedTasks, setHideCompletedTasks] = useState(true);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    let from: string;
    let to: string;
    // ±1 день к границам: бэкенд фильтрует по UTC-суткам, итоговый отбор по дате
    // идёт на клиенте в эффективном поясе (taskDate) — краевые задачи не теряются
    if (mode === 'brigades') {
      // Неделя с понедельника, содержащая выбранную дату
      const [y0, m0, d0] = date.split('-').map(Number);
      const dow = (new Date(y0, m0 - 1, d0).getDay() + 6) % 7;
      from = toISODate(new Date(y0, m0 - 1, d0 - dow - 1));
      to = toISODate(new Date(y0, m0 - 1, d0 - dow + 7));
    } else {
      from = toISODate(new Date(year, month - 1, 0));
      to = toISODate(new Date(year, month, 1));
    }
    const params = new URLSearchParams({ dueFrom: from, dueTo: to, includeChildren: 'true', includeNoDue: 'true' });
    api.tasks.list(params.toString())
      .then((list) => setTasks(Array.isArray(list) ? list : []))
      .catch(() => setTasks([]))
      .finally(() => setLoading(false));
  }, [year, month, mode, date]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.statuses.list('task').then(setStatuses).catch(() => setStatuses([])); }, []);
  useEffect(() => { api.profile.get().then((u) => setHideCompletedTasks(u.hideCompletedTasks ?? true)).catch(() => {}); }, []);

  // Задача показывается в день начала срока и в день срока окончания
  const anchorOn = (t: Task, iso: string): string | null => {
    if (t.startDate && taskDate(t.startDate) === iso) return t.startDate;
    if (t.dueDate && taskDate(t.dueDate) === iso) return t.dueDate;
    return null;
  };
  const byDate = (iso: string) => tasks.filter((t) => anchorOn(t, iso) !== null && taskVisible(t));
  // «Без срока»: только задачи вообще без дат (с началом срока задача уже показана в сетке)
  const noDueTasks = tasks.filter((t) => !t.dueDate && !t.startDate && !t.parentId);
  const visibleNoDueTasks = noDueTasks.filter(taskVisible);

  const openDay = (iso: string) => {
    setDate(iso);
    const [y, m] = iso.split('-').map(Number);
    setYear(y); setMonth(m);
    setMode('day');
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear()); setMonth(d.getMonth() + 1);
  };
  const shiftDay = (delta: number) => {
    const [y, m, d] = date.split('-').map(Number);
    openDay(toISODate(new Date(y, m - 1, d + delta)));
  };

  // ---------- месяц ----------
  const renderDay = (iso: string, compact: boolean) => {
    const list = byDate(iso);
    if (list.length === 0) return null;
    // Мобильный вид: цветные точки по статусам (до 3) + счётчик
    if (compact) {
      return (
        <div style={{ display: 'flex', gap: 3, alignItems: 'center', flexWrap: 'wrap' }}>
          {list.slice(0, 3).map((t) => (
            <span key={t.id} style={{ width: 7, height: 7, borderRadius: '50%', background: statusColor(t.status), display: 'inline-block' }} />
          ))}
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>{list.length}</span>
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {list.slice(0, 3).map((t) => (
          <div
            key={t.id}
            style={{
              fontSize: 11, padding: '1px 6px', borderRadius: 6, whiteSpace: 'nowrap',
              overflow: 'hidden', textOverflow: 'ellipsis',
              background: `${statusColor(t.status)}22`,
              borderLeft: `2px solid ${statusColor(t.status)}`,
              color: 'var(--text-primary)',
            }}
          >{t.title}</div>
        ))}
        {list.length > 3 && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>+{list.length - 3} ещё</div>}
      </div>
    );
  };

  // ---------- день ----------
  const dayTasks = byDate(date);
  const timed = dayTasks.filter((t) => { const a = anchorOn(t, date); return a !== null && taskMin(a) !== 0; });
  const untimed = dayTasks.filter((t) => { const a = anchorOn(t, date); return a !== null && taskMin(a) === 0; });

  const items: TimelineItem[] = timed.map((t) => {
    const start = taskMin(anchorOn(t, date)!);
    const assignees = assigneeNames(t);
    return {
      id: t.id, columnId: 'tasks', startMin: start, endMin: start + 30,
      title: t.title,
      subtitle: [statusLabel(t.status), assignees].filter(Boolean).join(' · '),
      color: statusColor(t.status),
      onClick: () => onOpenTask(t.id),
    };
  });

  const noDueBlock = visibleNoDueTasks.length > 0 ? (
    <section style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Не указан срок</div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{visibleNoDueTasks.length}</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
        {visibleNoDueTasks.map((t) => (
          <div
            key={t.id}
            onClick={() => onOpenTask(t.id)}
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderLeft: `3px solid ${statusColor(t.status)}`,
              borderRadius: 12,
              padding: '10px 12px',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>{t.title}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {[statusLabel(t.status), assigneeNames(t)].filter(Boolean).join(' · ')}
            </div>
          </div>
        ))}
      </div>
    </section>
  ) : null;

  const untimedRow = untimed.length > 0 ? (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      <span style={{ fontSize: 12, color: 'var(--text-muted)', alignSelf: 'center' }}>Без времени:</span>
      {untimed.map((t) => (
        <span
          key={t.id} onClick={() => onOpenTask(t.id)}
          style={{
            fontSize: 12, padding: '4px 10px', borderRadius: 8, cursor: 'pointer',
            background: 'var(--bg-card)', border: '1px solid var(--border-color)',
            borderLeft: `3px solid ${statusColor(t.status)}`,
          }}
        >{t.title}</span>
      ))}
    </div>
  ) : undefined;

    // ---------- недельная загрузка по исполнителям («бригады») ----------
  const shiftWeek = (delta: number) => {
    const [y, m, d] = date.split('-').map(Number);
    setDate(toISODate(new Date(y, m - 1, d + 7 * delta)));
  };
  const weekDays = (() => {
    const [y, m, d] = date.split('-').map(Number);
    const dow = (new Date(y, m - 1, d).getDay() + 6) % 7; // неделя с понедельника
    return Array.from({ length: 7 }, (_, i) => toISODate(new Date(y, m - 1, d - dow + i)));
  })();
  const WEEKDAY_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const todayIso = toISODate(new Date());
  const brigades = (() => {
    const map = new Map<string, { id: string; name: string }>();
    tasks.filter(taskVisible).forEach((t) =>
      (t.assignees || []).forEach((a: any) => {
        const id = a.user?.id || a.userId;
        const name = a.user?.name || a.name;
        if (id && name && !map.has(id)) map.set(id, { id, name });
      })
    );
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  })();
  const brigadeTasks = (userId: string, iso: string) =>
    tasks.filter(
      (t) => anchorOn(t, iso) !== null && taskVisible(t) &&
        (t.assignees || []).some((a: any) => (a.user?.id || a.userId) === userId)
    );
  const cellStyle: any = { border: '1px solid var(--border-color)', padding: 6, fontSize: 12, verticalAlign: 'top', textAlign: 'center', color: 'var(--text-secondary)' };

return (
    <div>
      {mode === 'month' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <button style={ghostBtn} onClick={() => shiftMonth(-1)}>‹</button>
            <div style={{ fontSize: 16, fontWeight: 600, minWidth: 140, textAlign: 'center' }}>{MONTH_NAMES[month - 1]} {year}</div>
            <button style={ghostBtn} onClick={() => shiftMonth(1)}>›</button>
            <button style={{ ...ghostBtn, fontSize: 13 }} onClick={() => { const n = new Date(); setYear(n.getFullYear()); setMonth(n.getMonth() + 1); }}>Сегодня</button>
            <button style={{ ...ghostBtn, fontSize: 13 }} onClick={() => setMode('brigades')}>По исполнителям</button>
            {loading && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Загрузка...</span>}
          </div>
          <CalendarMonth year={year} month={month} onDayClick={openDay} compact={isMobile} renderDay={renderDay} />
          {noDueBlock}
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>Нажмите на дату, чтобы открыть временную шкалу дня.</div>
        </div>
      )}
      {mode === 'brigades' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
            <button style={{ ...ghostBtn, fontSize: 13 }} onClick={() => setMode('month')}>← Месяц</button>
            <button style={ghostBtn} onClick={() => shiftWeek(-1)}>‹</button>
            <div style={{ fontSize: 16, fontWeight: 600, minWidth: 200, textAlign: 'center' }}>{fmtDay(weekDays[0])} — {fmtDay(weekDays[6])}</div>
            <button style={ghostBtn} onClick={() => shiftWeek(1)}>›</button>
            <button style={{ ...ghostBtn, fontSize: 13 }} onClick={() => setDate(todayIso)}>Сегодня</button>
            {loading && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Загрузка...</span>}
          </div>
          {brigades.length === 0 ? (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 30, textAlign: 'center', color: 'var(--text-secondary)' }}>
              На эту неделю нет задач с исполнителями.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                <thead>
                  <tr>
                    <th style={{ ...cellStyle, width: 170, textAlign: 'left', color: 'var(--text-secondary)' }}>Исполнитель</th>
                    {weekDays.map((iso) => (
                      <th key={iso} style={{ ...cellStyle, fontWeight: iso === todayIso ? 700 : 500, color: iso === todayIso ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                        {WEEKDAY_SHORT[new Date(iso).getDay()]} {iso.slice(8)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {brigades.map((u) => (
                    <tr key={u.id}>
                      <td style={{ ...cellStyle, textAlign: 'left', fontWeight: 500, color: 'var(--text-primary)' }}>{u.name}</td>
                      {weekDays.map((iso) => (
                        <td key={iso} style={cellStyle}>
                          {brigadeTasks(u.id, iso).map((t) => (
                            <div
                              key={t.id}
                              onClick={() => onOpenTask(t.id)}
                              title={t.title}
                              style={{ fontSize: 11, padding: '2px 6px', marginBottom: 3, borderRadius: 6, cursor: 'pointer', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderLeft: `3px solid ${statusColor(t.status)}`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                            >
                              #{t.ticketNumber} {t.title}
                            </div>
                          ))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {mode === 'day' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
            <button style={ghostBtn} onClick={() => setMode('month')}>← Месяц</button>
            <button style={ghostBtn} onClick={() => shiftDay(-1)}>‹</button>
            <div style={{ fontSize: 16, fontWeight: 600 }}>
              {Number(date.split('-')[2])} {MONTH_NAMES[Number(date.split('-')[1]) - 1].toLowerCase()}
            </div>
            <button style={ghostBtn} onClick={() => shiftDay(1)}>›</button>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>задач: {dayTasks.length}</span>
          </div>
          {dayTasks.length === 0 ? (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 30, textAlign: 'center', color: 'var(--text-secondary)' }}>
              На этот день задач нет.
            </div>
          ) : isMobile ? (
            // Мобильный вид: повестка полноширинными карточками
            <DayAgenda
              sections={[{
                id: 'tasks', title: '', color: '#3b82f6',
                items: timed.map((t) => ({
                  id: t.id, startMin: taskMin(anchorOn(t, date)!),
                  time: `${timeInTz(anchorOn(t, date)!, tz)}–${minToTime(taskMin(anchorOn(t, date)!) + 30)}`,
                  title: t.title,
                  subtitle: [statusLabel(t.status), (t.assignees || []).map((a: any) => a.user?.name || a.name).filter(Boolean).join(', ')].filter(Boolean).join(' · '),
                  color: statusColor(t.status),
                  onClick: () => onOpenTask(t.id),
                })),
              }]}
              untimedRow={untimedRow}
            />
          ) : (
            <DayTimeline
              columns={[{ id: 'tasks', title: 'Задачи', subtitle: fmtDay(date) }]}
              items={items}
              untimedRow={untimedRow}
              startHour={7}
              endHour={22}
            />
          )}
        </div>
      )}
    </div>
  );
}

const fmtDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('ru-RU', { weekday: 'long' });
};
