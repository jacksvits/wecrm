import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authMiddleware, AuthRequest } from "../middleware/auth.js";
import { broadcast, CHANNELS } from "../lib/events.js";
const router = Router();
router.use(authMiddleware);
const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ error: "Требуются права администратора" });
  }
  next();
};
const createSchema = z.object({
  name: z.string().min(1),
  label: z.string().min(1),
  color: z.string().default("#f0f0f0"),
  textColor: z.string().default("#666"),
  sortOrder: z.number().default(0),
  allowedPages: z.array(z.string()).default([]),
  isAssignable: z.boolean().default(true),
  canAccessChat: z.boolean().default(true),
  canAccessTelegramClient: z.boolean().default(true),
  canAccessSupportChat: z.boolean().default(false),
  canSeeAllSupportTickets: z.boolean().default(false),
  showFinancesTab: z.boolean().default(false),
  stockAccess: z.boolean().default(true),
  canChangeTaskStatus: z.boolean().default(true),
  allowedTaskStatuses: z.array(z.string()).default([]),
  notifyOnNewTask: z.boolean().default(true),
  notifyOnNewDeal: z.boolean().default(false),
  notifyOnNewComment: z.boolean().default(false),
  notifyOnNewChat: z.boolean().default(false),
  notifyOnNewCall: z.boolean().default(false),
  notifyOnNewNews: z.boolean().default(false),
  canCreateNews: z.boolean().default(true),
  canEditNews: z.boolean().default(true),
  canHandleSpam: z.boolean().default(false),
  canAccessProjects: z.boolean().default(false),
  showCalendarMetric: z.boolean().default(true),
  isSystemHandler: z.boolean().default(false),
  isEmployee: z.boolean().default(false),
  isDefault: z.boolean().default(false),
  canReadContactAccesses: z.boolean().default(true),
  canEditContactAccesses: z.boolean().default(false),
  canDeleteContactAccesses: z.boolean().default(false),
});
const updateSchema = z.object({
  name: z.string().min(1).optional(),
  label: z.string().min(1).optional(),
  color: z.string().optional(),
  textColor: z.string().optional(),
  sortOrder: z.number().optional(),
  allowedPages: z.array(z.string()).optional(),
  isAssignable: z.boolean().optional(),
  canAccessChat: z.boolean().optional(),
  canAccessTelegramClient: z.boolean().optional(),
  canAccessSupportChat: z.boolean().optional(),
  canSeeAllSupportTickets: z.boolean().optional(),
  showFinancesTab: z.boolean().optional(),
  stockAccess: z.boolean().optional(),
  canChangeTaskStatus: z.boolean().optional(),
  allowedTaskStatuses: z.array(z.string()).optional(),
  notifyOnNewTask: z.boolean().optional(),
  notifyOnNewDeal: z.boolean().optional(),
  notifyOnNewComment: z.boolean().optional(),
  notifyOnNewChat: z.boolean().optional(),
  notifyOnNewCall: z.boolean().optional(),
  notifyOnNewNews: z.boolean().optional(),
  canCreateNews: z.boolean().optional(),
  canEditNews: z.boolean().optional(),
  canHandleSpam: z.boolean().optional(),
  canAccessProjects: z.boolean().optional(),
  showCalendarMetric: z.boolean().optional(),
  isSystemHandler: z.boolean().optional(),
  isEmployee: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  canReadContactAccesses: z.boolean().optional(),
  canEditContactAccesses: z.boolean().optional(),
  canDeleteContactAccesses: z.boolean().optional(),
});
router.get("/", async (req, res) => {
  const roles = await prisma.role.findMany({ orderBy: { sortOrder: "asc" } });
  res.json(roles);
});
router.post("/", adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = createSchema.parse(req.body);
    const existing = await prisma.role.findUnique({ where: { name: data.name } });
    if (existing) return res.status(400).json({ error: "Роль с таким именем уже существует" });
    const role = await prisma.role.create({ data });
    // «Роль по умолчанию» только одна: снимаем флаг с остальных ролей
    if (data.isDefault) {
      await prisma.role.updateMany({
        where: { isDefault: true, id: { not: role.id } },
        data: { isDefault: false },
      });
    }
    res.status(201).json(role);
    broadcast(CHANNELS.ROLES, { action: "create", entity: "role", id: role.id });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});
router.patch("/:id", adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = updateSchema.parse(req.body);
    const role = await prisma.role.update({ where: { id: req.params.id }, data });
    // «Роль по умолчанию» только одна: снимаем флаг с остальных ролей
    if (data.isDefault === true) {
      await prisma.role.updateMany({
        where: { isDefault: true, id: { not: req.params.id } },
        data: { isDefault: false },
      });
    }
    if (data.allowedPages !== undefined) {
      await prisma.user.updateMany({
        where: { roleId: req.params.id },
        data: { allowedPages: data.allowedPages },
      });
    }
    res.json(role);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});
router.delete("/:id", adminOnly, async (req: AuthRequest, res) => {
  try {
    const count = await prisma.user.count({ where: { roleId: req.params.id } });
    if (count > 0) {
      return res
        .status(400)
        .json({ error: `Нельзя удалить роль: назначена ${count} пользователям` });
    }
    await prisma.role.delete({ where: { id: req.params.id } });
    broadcast(CHANNELS.ROLES, { action: "delete", entity: "role", id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});
export default router;
