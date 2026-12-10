import { prisma } from './prisma.js';

// Единый подсчёт «активных задач» для дашборда и счётчиков меню (menu-badges).
// Активная задача = статус есть в справочнике «Статусы» (entityType='task') с isActive=true.
// Задачи со статусом, которого нет в справочнике (устаревшие/переименованные статусы),
// НЕ считаются активными — раньше фронтенд считал их активными, из-за чего
// виджеты дашборда (23) расходились со счётчиком меню (13).
// opts.assigneeId — считать только задачи, назначенные этому пользователю (виджет «Мои задачи»).
export async function countActiveTasks(userId: string, role: string, opts?: { assigneeId?: string }): Promise<number> {
  const isAdmin = ['admin', 'developer'].includes(role || '');
  const activeStatuses = await prisma.status.findMany({ where: { entityType: 'task', isActive: true }, select: { name: true } });
  if (!activeStatuses.length) return 0;
  const where: any = { status: { in: activeStatuses.map(s => s.name) } };
  if (opts?.assigneeId) {
    where.assignees = { some: { userId: opts.assigneeId } };
  } else if (!isAdmin) {
    // Область видимости задач — как в списке задач (routes/tasks.ts)
    where.OR = [
      { creatorId: userId },
      { assignees: { some: { userId } } },
      { curators: { some: { userId } } },
      { project: { users: { some: { userId } } } },
      { contact: { userId } },
    ];
  }
  return prisma.task.count({ where });
}
