import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';

const router = Router();
router.use(authMiddleware);

// Права на вкладку «Доступы» задаются в настройках роли (флаги Role.can*ContactAccesses)
const canReadAccesses = (req: AuthRequest) => req.user?.role === 'admin' || req.user?.canReadContactAccesses !== false;
const canEditAccesses = (req: AuthRequest) => req.user?.role === 'admin' || req.user?.canEditContactAccesses === true;
const canDeleteAccesses = (req: AuthRequest) => req.user?.role === 'admin' || req.user?.canDeleteContactAccesses === true;

// Направления доступа (выпадающий список на фронте)
// Легаси-направления (использовались до справочника) — фолбэк, если таблица направлений пуста
const LEGACY_DIRECTIONS = ['videoregistrator', 'cloud', 'remote', 'site_admin', 'server', 'account', 'router'];

// Проверка направления по справочнику contact_access_directions.
// Принимаем ключ, если он есть в справочнике (любого статуса) или в легаси-списке:
// так существующие записи доступов не «отваливаются» при редактировании.
async function isValidDirection(direction: string): Promise<boolean> {
  try {
    const found = await prisma.contactAccessDirection.findUnique({ where: { key: direction } });
    if (found) return true;
  } catch {
    // таблицы может не быть на старых окружениях — фолбэк на легаси
  }
  return (LEGACY_DIRECTIONS as string[]).includes(direction);
}

// Ключи, значения которых хранятся в выделенных колонках contact_accesses.
// Остальные ключи сохраняются в extra (JSON). Так старые данные (67 записей)
// остаются на месте, а кастомные поля направлений не требуют миграции.
const LEGACY_FIELD_KEYS = ['description', 'comment', 'url', 'login', 'password'] as const;

type LegacyKey = (typeof LEGACY_FIELD_KEYS)[number];

function splitValues(values: Record<string, unknown> | undefined): {
  legacy: Partial<Record<LegacyKey, string | null>>;
  extraPatch: Record<string, unknown>;
} {
  const legacy: Partial<Record<LegacyKey, string | null>> = {};
  const extraPatch: Record<string, unknown> = {};
  if (!values) return { legacy, extraPatch };
  for (const [k, v] of Object.entries(values)) {
    if ((LEGACY_FIELD_KEYS as readonly string[]).includes(k)) {
      if (v === null || v === undefined) legacy[k as LegacyKey] = null;
      else if (typeof v === 'boolean') legacy[k as LegacyKey] = v ? 'true' : '';
      else if (Array.isArray(v)) legacy[k as LegacyKey] = JSON.stringify(v);
      else legacy[k as LegacyKey] = String(v);
    } else if (v === null || v === undefined) {
      extraPatch[k] = null; // null = удалить ключ из extra
    } else if (typeof v === 'boolean') {
      extraPatch[k] = v;
    } else if (Array.isArray(v)) {
      extraPatch[k] = v;
    } else {
      extraPatch[k] = String(v);
    }
  }
  return { legacy, extraPatch };
}

function applyExtra(existingExtra: string | undefined, patch: Record<string, unknown>): string | undefined {
  if (Object.keys(patch).length === 0) return undefined;
  let obj: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(existingExtra || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
  } catch {
    // повреждённый JSON перезаписываем
  }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete obj[k];
    else obj[k] = v;
  }
  return JSON.stringify(obj);
}

const accessSchema = z.object({
  contactId: z.string().min(1),
  direction: z.string().min(1).max(100),
  values: z.record(z.string(), z.unknown()).optional(),
  description: z.string().optional().or(z.literal('')).or(z.literal(null)),
  comment: z.string().optional().or(z.literal('')).or(z.literal(null)),
  url: z.string().optional().or(z.literal('')).or(z.literal(null)),
  login: z.string().optional().or(z.literal('')).or(z.literal(null)),
  password: z.string().optional().or(z.literal('')).or(z.literal(null)),
});

const updateSchema = accessSchema.omit({ contactId: true }).partial().extend({
  description: z.string().optional().or(z.literal('')).or(z.literal(null)),
  comment: z.string().optional().or(z.literal('')).or(z.literal(null)),
  url: z.string().optional().or(z.literal('')).or(z.literal(null)),
  login: z.string().optional().or(z.literal('')).or(z.literal(null)),
  password: z.string().optional().or(z.literal('')).or(z.literal(null)),
});

// GET /api/contact-accesses?contactId=... — список доступов контакта
router.get('/', async (req, res) => {
  try {
    if (!canReadAccesses(req)) {
      return res.status(403).json({ error: 'Нет прав на просмотр доступов' });
    }
    const { contactId } = req.query;
    if (!contactId || typeof contactId !== 'string') {
      return res.status(400).json({ error: 'contactId обязателен' });
    }
    const accesses = await prisma.contactAccess.findMany({
      where: { contactId },
      orderBy: { createdAt: 'desc' },
    });
    res.json(accesses);
  } catch (err: any) {
    console.error('[ContactAccesses GET] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/contact-accesses — создать доступ
router.post('/', async (req: AuthRequest, res) => {
  try {
    if (!canEditAccesses(req)) {
      return res.status(403).json({ error: 'Нет прав на создание' });
    }
    const data = accessSchema.parse(req.body);
    const contact = await prisma.contact.findUnique({ where: { id: data.contactId }, select: { id: true } });
    if (!contact) {
      return res.status(404).json({ error: 'Контакт не найден' });
    }
    if (!(await isValidDirection(data.direction))) {
      return res.status(400).json({ error: 'Неизвестное направление доступа' });
    }
    const { legacy, extraPatch } = splitValues(data.values);
    const extra = applyExtra('{}', extraPatch);
    const access = await prisma.contactAccess.create({
      data: {
        contactId: data.contactId,
        direction: data.direction,
        description: legacy.description ?? (data.description || null),
        comment: legacy.comment ?? (data.comment || null),
        url: legacy.url ?? (data.url || null),
        login: legacy.login ?? (data.login || null),
        password: legacy.password ?? (data.password || null),
        ...(extra !== undefined ? { extra } : {}),
      },
    });
    res.status(201).json(access);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    }
    console.error('[ContactAccesses POST] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/contact-accesses/:id — обновить доступ
router.patch('/:id', async (req: AuthRequest, res) => {
  try {
    if (!canEditAccesses(req)) {
      return res.status(403).json({ error: 'Нет прав на редактирование' });
    }
    const data = updateSchema.parse(req.body);
    const existing = await prisma.contactAccess.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Доступ не найден' });
    }
    if (data.direction !== undefined && !(await isValidDirection(data.direction))) {
      return res.status(400).json({ error: 'Неизвестное направление доступа' });
    }
    const { legacy, extraPatch } = splitValues(data.values);
    const extra = applyExtra(existing.extra, extraPatch);
    const access = await prisma.contactAccess.update({
      where: { id: req.params.id },
      data: {
        ...(data.direction !== undefined ? { direction: data.direction } : {}),
        ...(legacy.description !== undefined ? { description: legacy.description } : {}),
        ...(legacy.comment !== undefined ? { comment: legacy.comment } : {}),
        ...(legacy.url !== undefined ? { url: legacy.url } : {}),
        ...(legacy.login !== undefined ? { login: legacy.login } : {}),
        ...(legacy.password !== undefined ? { password: legacy.password } : {}),
        description: data.description !== undefined && legacy.description === undefined ? data.description || null : undefined,
        comment: data.comment !== undefined && legacy.comment === undefined ? data.comment || null : undefined,
        url: data.url !== undefined && legacy.url === undefined ? data.url || null : undefined,
        login: data.login !== undefined && legacy.login === undefined ? data.login || null : undefined,
        password: data.password !== undefined && legacy.password === undefined ? data.password || null : undefined,
        ...(extra !== undefined ? { extra } : {}),
      },
    });
    res.json(access);
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    }
    console.error('[ContactAccesses PATCH] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/contact-accesses/:id — удалить доступ
router.delete('/:id', async (req: AuthRequest, res) => {
  try {
    if (!canDeleteAccesses(req)) {
      return res.status(403).json({ error: 'Нет прав на удаление' });
    }
    const existing = await prisma.contactAccess.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Доступ не найден' });
    }
    await prisma.contactAccess.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[ContactAccesses DELETE] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
