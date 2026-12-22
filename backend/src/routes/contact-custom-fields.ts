import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { broadcast, CHANNELS } from '../lib/events.js';

// Дополнительные поля контактов: конструктор (вкладка «Дополнительные поля») + значения в карточке
const router = Router();
router.use(authMiddleware);

const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
};

const FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'checkbox', 'select', 'multiselect', 'url', 'money'] as const;

const fieldSchema = z.object({
  label: z.string().min(1).max(200),
  type: z.enum(FIELD_TYPES),
  options: z.array(z.string()).default([]),
  currency: z.string().max(10).default('₽'),
  required: z.boolean().default(false),
  placeholder: z.string().max(300).default(''),
  contactTypes: z.array(z.string()).default([]),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

// Список полей (для карточек — все авторизованные)
router.get('/', async (_req, res) => {
  const fields = await prisma.contactCustomField.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  res.json(fields.map((f: any) => ({ ...f, options: safeOptions(f.options) })));
});

function safeOptions(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

// Создание поля (админ)
router.post('/', adminOnly, async (req, res) => {
  try {
    const data = fieldSchema.parse(req.body);
    const key = 'f_' + Math.random().toString(36).slice(2, 10);
    const field = await prisma.contactCustomField.create({
      data: { ...data, key, options: JSON.stringify(data.options) },
    });
    broadcast(CHANNELS.DICTIONARIES, { action: 'create', entity: 'contact-custom-field', id: field.id });
    res.json({ ...field, options: data.options });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Обновление поля (админ)
router.patch('/:id', adminOnly, async (req, res) => {
  try {
    const data = fieldSchema.partial().parse(req.body);
    if (data.options) (data as any).options = JSON.stringify(data.options);
    const field = await prisma.contactCustomField.update({ where: { id: req.params.id }, data });
    broadcast(CHANNELS.DICTIONARIES, { action: 'update', entity: 'contact-custom-field', id: field.id });
    res.json({ ...field, options: safeOptions((field as any).options) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Удаление поля вместе со значениями (админ)
router.delete('/:id', adminOnly, async (req, res) => {
  try {
    await prisma.contactCustomValue.deleteMany({ where: { fieldId: req.params.id } });
    await prisma.contactCustomField.delete({ where: { id: req.params.id } });
    broadcast(CHANNELS.DICTIONARIES, { action: 'delete', entity: 'contact-custom-field', id: req.params.id });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Значения полей контакта: map fieldId -> value
router.get('/values', async (req, res) => {
  const contactId = String(req.query.contactId || '');
  if (!contactId) return res.status(400).json({ error: 'Требуется contactId' });
  const values = await prisma.contactCustomValue.findMany({ where: { contactId } });
  res.json(Object.fromEntries(values.map((v: any) => [v.fieldId, v.value])));
});

// Сохранение значений: { contactId, values: { fieldId: value } }
router.put('/values', async (req, res) => {
  try {
    const { contactId, values } = z.object({
      contactId: z.string(),
      values: z.record(z.string(), z.unknown()),
    }).parse(req.body);
    const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { id: true } });
    if (!contact) return res.status(404).json({ error: 'Контакт не найден' });
    const entries = Object.entries(values).filter(([, v]) => v !== undefined && v !== null);
    await prisma.$transaction(
      entries.map(([fieldId, value]) =>
        prisma.contactCustomValue.upsert({
          where: { contactId_fieldId: { contactId, fieldId } },
          create: { contactId, fieldId, value: Array.isArray(value) ? JSON.stringify(value) : String(value as any) },
          update: { value: Array.isArray(value) ? JSON.stringify(value) : String(value as any) },
        })
      )
    );
    res.json({ ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
