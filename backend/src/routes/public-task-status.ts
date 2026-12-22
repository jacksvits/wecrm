// Публичный статус заявки по номеру: для клиентов без входа в CRM.
// Только минимальный безопасный набор полей. Без авторизации.
// Номера заявок последовательные — лёгкий rate-limit по IP против перебора.
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

const router = Router();

// In-memory rate-limit: 30 запросов/мин с одного IP
const hits = new Map<string, number[]>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 10_000) hits.clear(); // защита от раздувания памяти
  return arr.length > 30;
}

// GET /api/public/task-status/:ticketNumber
router.get('/:ticketNumber', async (req, res) => {
  try {
    if (rateLimited(req.ip || '')) {
      return res.status(429).json({ error: 'Слишком много запросов, попробуйте позже' });
    }
    const ticketNumber = parseInt(req.params.ticketNumber, 10);
    if (!Number.isInteger(ticketNumber) || ticketNumber <= 0) {
      return res.status(400).json({ error: 'Некорректный номер заявки' });
    }
    const task = await prisma.task.findFirst({
      where: { ticketNumber },
      select: {
        ticketNumber: true,
        title: true,
        status: true,
        priority: true,
        startDate: true,
        dueDate: true,
        createdAt: true,
        statusChangedAt: true,
      },
    });
    if (!task) return res.status(404).json({ error: 'Заявка не найдена' });
    // Подпись статуса из настроек «Статусы» тенанта — кастомные названия важнее жёсткого словаря фронта
    const [statusRow, statuses] = await Promise.all([
      prisma.status.findFirst({
        where: { entityType: 'task', name: task.status },
        select: { name: true, label: true, color: true, textColor: true },
      }),
      prisma.status.findMany({
        where: { entityType: 'task', isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: { name: true, label: true, color: true, textColor: true },
      }),
    ]);
    res.json({ ...task, statusLabel: statusRow?.label || '', statuses, currentStatus: statusRow });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
