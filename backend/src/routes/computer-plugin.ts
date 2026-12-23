import { Router } from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';

const router = Router();

// Плагин «Учёт компьютеров» (WeAGENT): учёт устройств клиентов через агента
// на Windows. Настройки — одна строка (id=1): только флаг активности.
// Когда плагин включён, в карточке контакта показываются «ID для агента» с
// кнопками установщика, а в карточке контакта и в задаче — вкладка «Устройства».

function requireAdmin(req: AuthRequest, res: any): boolean {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Требуется роль администратора' });
    return false;
  }
  return true;
}

let settingsCache: { at: number; value: any } | null = null;

async function getSettings() {
  const now = Date.now();
  if (settingsCache && now - settingsCache.at < 10_000) return settingsCache.value;
  const value = await prisma.computerPluginSettings.findFirst();
  settingsCache = { at: now, value };
  return value;
}

function invalidateSettings() {
  settingsCache = null;
}

// GET /api/computer-plugin/status — для карточки контакта и задач
router.get('/status', authMiddleware, async (_req, res) => {
  try {
    const s = await getSettings();
    res.json({ isActive: s?.isActive ?? false });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/computer-plugin/settings
router.get('/settings', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!requireAdmin(req, res)) return;
    const s = await getSettings();
    res.json(s || { id: 1, isActive: false, updatedAt: null });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/computer-plugin/settings
router.put('/settings', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!requireAdmin(req, res)) return;
    const { isActive } = req.body || {};
    const s = await prisma.computerPluginSettings.upsert({
      where: { id: 1 },
      update: { isActive: !!isActive },
      create: { id: 1, isActive: !!isActive },
    });
    invalidateSettings();
    res.json(s);
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

export default router;
