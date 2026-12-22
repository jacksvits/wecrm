import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { broadcast, CHANNELS } from '../lib/events.js';

const router = Router();
router.use(authMiddleware);

const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Требуются права администратора' });
  next();
};

const FIELD_TYPES = ['text', 'textarea', 'richtext', 'number', 'date', 'checkbox', 'select', 'multiselect', 'url', 'money', 'password'] as const;

const fieldSchema = z.object({
  directionId: z.string().min(1),
  key: z.string().min(1).max(100).regex(/^[a-z0-9_]+$/, 'Ключ: латиница, цифры и подчёркивания'),
  label: z.string().min(1).max(200),
  type: z.enum(FIELD_TYPES),
  options: z.array(z.string()).default([]),
  required: z.boolean().default(false),
  placeholder: z.string().max(300).default(''),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

// GET /api/access-direction-fields?directionId=... — поля направления(й) (все авторизованные)
router.get('/', async (req: AuthRequest, res) => {
  try {
    const { directionId } = req.query;
    const fields = await prisma.accessDirectionField.findMany({
      where: directionId && typeof directionId === 'string' ? { directionId } : undefined,
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
    res.json(fields.map((f: any) => ({ ...f, options: safeOptions(f.options) })));
  } catch (err: any) {
    console.error('[AccessDirectionFields GET] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

function safeOptions(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

// POST — создать поле направления
router.post('/', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = fieldSchema.parse(req.body);
    const direction = await prisma.contactAccessDirection.findUnique({ where: { id: data.directionId } });
    if (!direction) return res.status(404).json({ error: 'Направление не найдено' });
    const exists = await prisma.accessDirectionField.findUnique({
      where: { directionId_key: { directionId: data.directionId, key: data.key } },
    });
    if (exists) return res.status(400).json({ error: 'Поле с таким ключом уже есть у этого направления' });
    const field = await prisma.accessDirectionField.create({
      data: { ...data, options: JSON.stringify(data.options) },
    });
    broadcast(CHANNELS.DICTIONARIES, { action: 'create', entity: 'access-direction-field', id: field.id });
    res.status(201).json({ ...field, options: safeOptions(field.options) });
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[AccessDirectionFields POST] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /:id — обновить поле
router.patch('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const data = fieldSchema.omit({ directionId: true, key: true }).partial().parse(req.body);
    const existing = await prisma.accessDirectionField.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Поле не найдено' });
    const field = await prisma.accessDirectionField.update({
      where: { id: req.params.id },
      data: { ...data, ...(data.options !== undefined ? { options: JSON.stringify(data.options) } : {}) },
    });
    broadcast(CHANNELS.DICTIONARIES, { action: 'update', entity: 'access-direction-field', id: field.id });
    res.json({ ...field, options: safeOptions(field.options) });
  } catch (err: any) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0]?.message || 'Некорректные данные' });
    console.error('[AccessDirectionFields PATCH] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /:id — удалить поле (значения в записях доступов не трогаем:
// легаси-ключи лежат в колонках contact_accesses, кастомные — в extra JSON)
router.delete('/:id', adminOnly, async (req: AuthRequest, res) => {
  try {
    const existing = await prisma.accessDirectionField.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Поле не найдено' });
    await prisma.accessDirectionField.delete({ where: { id: req.params.id } });
    broadcast(CHANNELS.DICTIONARIES, { action: 'delete', entity: 'access-direction-field', id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[AccessDirectionFields DELETE] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
