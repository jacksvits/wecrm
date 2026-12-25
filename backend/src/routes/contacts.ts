import { Router } from 'express';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest, guestCreateGuard } from '../middleware/auth.js';
import { findDuplicateContacts, mergeContacts } from '../lib/contact-dedup.js';

const router = Router();
router.use(authMiddleware);

function normalizePhone(value: string | null | undefined): string {
  if (!value) return '';
  const digits = value.replace(/\D/g, '');
  if (digits.length === 0) return '';
  if (digits.startsWith('8')) return '+7' + digits.slice(1);
  if (digits.startsWith('7')) return '+7' + digits.slice(1);
  return '+7' + digits;
}

const isAdmin = (req: AuthRequest) => req.user?.role === 'admin';
const isManagerOrAdmin = (req: AuthRequest) => req.user?.role === 'admin' || req.user?.role === 'manager';

const createSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional().or(z.literal('')).or(z.literal(null)),
  phone: z.string().optional().or(z.literal(null)),
  emails: z.array(z.string().email()).optional().default([]),
  phones: z.array(z.string()).optional().default([]),
  type: z.string().default('client'),
  kind: z.enum(['contact', 'organization']).default('contact'),
  tags: z.array(z.string()).optional(),
  notes: z.string().optional(),
  inn: z.string().optional().nullable(),
  kpp: z.string().max(20).optional().nullable(),
  ogrn: z.string().optional().nullable(),
  legalAddress: z.string().optional().nullable(),
  account: z.string().max(30).optional().nullable(),
  bik: z.string().max(20).optional().nullable(),
  corrAccount: z.string().max(30).optional().nullable(),
  bankName: z.string().max(300).optional().nullable(),
  position: z.string().optional().or(z.literal(null)),
  birthDate: z.string().optional().or(z.literal('')).or(z.literal(null)),
  address: z.string().optional().or(z.literal('')).or(z.literal(null)),
  telegramUsername: z.string().optional().or(z.literal('')).or(z.literal(null)),
  organizationId: z.string().optional().or(z.literal(null)),
  projectIds: z.array(z.string()).optional().default([]),
});

router.get('/', async (req, res) => {
  try {
    const { type, search, kind, page, limit, tag, includeHidden, onlyHidden, taskFilter } = req.query;
    const where: any = {};
    if (type) where.type = type;
    if (taskFilter === 'with') where.tasks = { some: {} };
    else if (taskFilter === 'without') where.tasks = { none: {} };
    if (kind) where.kind = kind;
    if (tag) where.tags = { has: tag as string };

    // Фильтрация по видимости типов (спам, рассылка, чёрный список):
    // - по умолчанию скрытые типы исключаются;
    // - includeHidden=1 — все записи, включая скрытые;
    // - onlyHidden=1 — только записи скрытых типов.
    const showHidden = includeHidden === '1' || includeHidden === 'true';
    const hiddenOnly = onlyHidden === '1' || onlyHidden === 'true';
    if (hiddenOnly || !showHidden) {
      const hiddenTypes = await prisma.contactType.findMany({
        where: { isVisible: false },
        select: { name: true },
      });
      const hiddenNames = hiddenTypes.map(t => t.name);
      if (hiddenOnly) {
        where.type = { in: hiddenNames };
      } else if (hiddenNames.length > 0) {
        where.NOT = { type: { in: hiddenNames } };
      }
    }

    if (search) {
      where.OR = [
        { name: { contains: search as string, mode: 'insensitive' } },
        { email: { contains: search as string, mode: 'insensitive' } },
        { phone: { contains: search as string, mode: 'insensitive' } },
        { inn: { contains: search as string, mode: 'insensitive' } },
      ];
    }
    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(limit as string) || 50));
    const skip = (pageNum - 1) * pageSize;
    const usePagination = !!(page || limit);
    const [contacts, totalCount] = await Promise.all([
      prisma.contact.findMany({
        where,
        skip: usePagination ? skip : undefined,
        take: usePagination ? pageSize : undefined,
        include: {
          _count: { select: { deals: true, tasks: true, employees: true } },
          organization: { select: { id: true, name: true } },
          projects: { include: { project: { select: { id: true, name: true, status: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.contact.count({ where }),
    ]);
    if (page || limit) {
      res.json({ contacts, totalCount, page: pageNum, pageSize });
    } else {
      res.json(contacts);
    }
  } catch (err: any) {
    console.error('[Contacts GET] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Поиск контактов по списку email-адресов (привязка полей «От»/«Кому» писем к контактам CRM).
// Возвращает карту: email (в нижнем регистре) → { id, name } первого совпавшего контакта.
// Подтверждение реквизитов организации (снимает пометку «есть обновления»)
router.post('/:id/confirm-requisites', async (req, res) => {
  try {
    const contact = await prisma.contact.update({
      where: { id: String(req.params.id) },
      data: { requisitesStatus: 'actual' },
    });
    res.json({ id: contact.id, requisitesStatus: contact.requisitesStatus });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/by-emails', async (req, res) => {
  try {
    const raw = Array.isArray(req.body?.emails) ? req.body.emails : [];
    const emails: string[] = Array.from(new Set<string>(
      raw.map((e: unknown) => String(e).trim().toLowerCase()).filter((e: string) => e.includes('@'))
    )).slice(0, 100);
    if (emails.length === 0) return res.json({});
    // Точное совпадение по основному email (регистронезависимо) или по массиву доп. emails
    const contacts = await prisma.contact.findMany({
      where: {
        OR: [
          { email: { in: emails, mode: 'insensitive' } },
          { emails: { hasSome: emails } },
        ],
      },
      select: { id: true, name: true, email: true, emails: true },
      take: 200,
    });
    const map: Record<string, { id: string; name: string }> = {};
    for (const contact of contacts) {
      const allEmails = [contact.email, ...contact.emails]
        .filter((e): e is string => !!e)
        .map(e => e.toLowerCase());
      for (const email of emails) {
        if (!map[email] && allEmails.includes(email)) {
          map[email] = { id: contact.id, name: contact.name };
        }
      }
    }
    res.json(map);
  } catch (err: any) {
    console.error('[Contacts by-emails] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Пакетные показатели контактов для списка (одним запросом на страницу): баллы кошелька и сумма доходов задач
router.post('/stats-batch', async (req: AuthRequest, res) => {
  try {
    const ids: string[] = Array.isArray(req.body?.ids) ? Array.from(new Set(req.body.ids.filter((x: any) => typeof x === 'string'))).slice(0, 1000) as string[] : [];
    if (!ids.length) { res.json({}); return; }
    const canSeeIncome = req.user?.role === 'admin' || (req.user as any)?.showFinancesTab === true;
    const [wallets, incomeTx] = await Promise.all([
      prisma.contactWallet.findMany({ where: { contactId: { in: ids } }, select: { contactId: true, balance: true } }),
      canSeeIncome
        ? prisma.taskTransaction.findMany({
            where: { type: 'income', task: { contactId: { in: ids } } },
            select: { amount: true, task: { select: { contactId: true } } },
          })
        : Promise.resolve([] as any[]),
    ]);
    const out: Record<string, { points: number; income: number | null }> = {};
    for (const id of ids) out[id] = { points: 0, income: canSeeIncome ? 0 : null };
    for (const w of wallets) if (out[w.contactId]) out[w.contactId].points = w.balance;
    for (const t of incomeTx as any[]) {
      const cid = t.task?.contactId;
      if (cid && out[cid] && out[cid].income !== null) out[cid].income = (out[cid].income || 0) + (t.amount || 0);
    }
    for (const k of Object.keys(out)) {
      out[k].points = Math.round(out[k].points * 100) / 100;
      if (out[k].income !== null) out[k].income = Math.round((out[k].income || 0) * 100) / 100;
    }
    res.json(out);
  } catch (err: any) {
    console.error('[Contacts stats-batch] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const contact = await prisma.contact.findUnique({
      where: { id: req.params.id },
      include: {
        _count: { select: { deals: true, tasks: true, calls: true, employees: true, accesses: true, devices: true } },
        deals: { orderBy: { createdAt: 'desc' } },
        tasks: { orderBy: { createdAt: 'desc' } },
        employees: { orderBy: { name: 'asc' } },
        organization: { select: { id: true, name: true, inn: true, phone: true } },
        projects: { include: { project: { select: { id: true, name: true, status: true } } } },
      },
    });
    if (!contact) {
      return res.status(404).json({ error: 'Контакт не найден' });
    }
    // Счётчик устройств: для организации — включая устройства сотрудников
    let devicesTotal = contact._count.devices;
    if (contact.kind === 'organization') {
      const employees = await prisma.contact.findMany({
        where: { organizationId: contact.id },
        select: { id: true },
      });
      devicesTotal = await prisma.clientDevice.count({
        where: { contactId: { in: [contact.id, ...employees.map((e) => e.id)] } },
      });
    }
    res.json({ ...contact, devicesTotal });
  } catch (err: any) {
    console.error('[Contacts GET by ID] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/', guestCreateGuard, async (req, res) => {
  try {
    const data = createSchema.parse(req.body);
    const { organizationId, projectIds, ...restData } = data;
    const payload: any = {
      ...restData,
      email: data.emails[0] || data.email || null,
      phone: normalizePhone(data.phones[0] || data.phone || ''),
      phones: data.phones.map(p => normalizePhone(p)).filter(Boolean),
    };
    // Use relation connect instead of scalar organizationId to avoid Prisma runtime issues
    if (organizationId && organizationId !== '') {
      payload.organization = { connect: { id: organizationId } };
    }
    if (data.kind === 'organization') {
      payload.position = null;
      payload.birthDate = null;
      payload.address = null;
      payload.telegramUsername = null;
    } else {
      payload.inn = null;
      payload.kpp = null;
      payload.ogrn = null;
      payload.legalAddress = null;
      payload.account = null;
      payload.bik = null;
      payload.corrAccount = null;
      payload.bankName = null;
    }
    if (payload.birthDate === '' || payload.birthDate === undefined) {
      payload.birthDate = null;
    } else if (typeof payload.birthDate === 'string') {
      const parsedBirthDate = new Date(payload.birthDate);
      payload.birthDate = isNaN(parsedBirthDate.getTime()) ? null : parsedBirthDate.toISOString();
    }
    if (payload.address === '' || payload.address === undefined) {
      payload.address = null;
    }
    if (payload.telegramUsername === '' || payload.telegramUsername === undefined) {
      payload.telegramUsername = null;
    } else if (typeof payload.telegramUsername === 'string') {
      payload.telegramUsername = payload.telegramUsername.replace(/^@/, '').trim() || null;
    }
    const contact = await prisma.contact.create({
      data: {
        ...payload,
        projects: projectIds?.length ? {
          create: projectIds.map(pid => ({ project: { connect: { id: pid } } })),
        } : undefined,
      },
      include: {
        projects: { include: { project: { select: { id: true, name: true, status: true } } } },
      },
    });
    res.status(201).json(contact);
  } catch (err: any) {
    console.error('[Contacts POST] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

// Проверка дубликатов перед ручным созданием контакта (по имени, телефону или email)
const duplicateCheckSchema = z.object({
  name: z.string().optional().or(z.literal('')),
  email: z.string().optional().or(z.literal('')).or(z.literal(null)),
  phone: z.string().optional().or(z.literal(null)),
  emails: z.array(z.string()).optional().default([]),
  phones: z.array(z.string()).optional().default([]),
});

router.post('/check-duplicates', async (req, res) => {
  try {
    const data = duplicateCheckSchema.parse(req.body);
    const duplicates = await findDuplicateContacts({
      name: data.name || undefined,
      email: data.email || undefined,
      phone: data.phone || undefined,
      emails: data.emails,
      phones: data.phones,
    });
    const counts = duplicates.length > 0
      ? await prisma.contact.findMany({
          where: { id: { in: duplicates.map((d: any) => d.id) } },
          select: { id: true, _count: { select: { deals: true, tasks: true } } },
        })
      : [];
    const countMap = new Map(counts.map((c: any) => [c.id, c._count]));
    res.json({
      duplicates: duplicates.map((c: any) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone,
        kind: c.kind,
        tasks: countMap.get(c.id)?.tasks ?? 0,
        deals: countMap.get(c.id)?.deals ?? 0,
      })),
    });
  } catch (err: any) {
    console.error('[Contacts CheckDuplicates] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

// Дополнение существующего контакта данными из формы создания (выбор «Объединить» при дубликате)
router.post('/merge-new', guestCreateGuard, async (req: AuthRequest, res) => {
  try {
    if (!isManagerOrAdmin(req)) {
      return res.status(403).json({ error: 'Недостаточно прав для объединения контактов' });
    }
    const { targetId, data } = z.object({
      targetId: z.string().min(1),
      data: createSchema,
    }).parse(req.body);

    const target = await prisma.contact.findUnique({ where: { id: targetId } });
    if (!target) return res.status(404).json({ error: 'Контакт не найден' });

    const { organizationId, projectIds, ...restData } = data;
    const extraData: any = {
      ...restData,
      email: data.emails[0] || data.email || null,
      phone: normalizePhone(data.phones[0] || data.phone || ''),
      phones: data.phones.map(p => normalizePhone(p)).filter(Boolean),
      emails: data.emails,
    };
    if (data.kind === 'organization') {
      extraData.position = null;
    } else {
      extraData.inn = null;
      extraData.kpp = null;
      extraData.ogrn = null;
      extraData.legalAddress = null;
      extraData.account = null;
      extraData.bik = null;
      extraData.corrAccount = null;
      extraData.bankName = null;
    }
    if (organizationId && organizationId !== '') {
      extraData.organizationId = organizationId;
    }

    await mergeContacts(targetId, [], extraData);

    if (projectIds?.length) {
      await prisma.contactProject.createMany({
        data: projectIds.map(pid => ({ contactId: targetId, projectId: pid })),
        skipDuplicates: true,
      });
    }
    if (organizationId && organizationId !== '') {
      await prisma.contact.update({ where: { id: targetId }, data: { organization: { connect: { id: organizationId } } } });
    }

    await prisma.activity.create({
      data: {
        action: 'merged',
        entity: 'contact',
        entityId: targetId,
        userId: req.user!.id,
        details: `В контакт «${target.name}» добавлены данные из формы создания (найден дубликат)`,
      },
    });

    const contact = await prisma.contact.findUnique({
      where: { id: targetId },
      include: {
        _count: { select: { deals: true, tasks: true, employees: true } },
        organization: { select: { id: true, name: true } },
        projects: { include: { project: { select: { id: true, name: true, status: true } } } },
      },
    });
    res.json(contact);
  } catch (err: any) {
    console.error('[Contacts MergeNew] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

router.patch('/:id', async (req: AuthRequest, res) => {
  try {
    if (!isManagerOrAdmin(req)) {
      return res.status(403).json({ error: 'Недостаточно прав для редактирования контактов' });
    }
    const data = req.body;
    if (data.emails || data.email !== undefined) {
      data.email = data.emails?.[0] || data.email || null;
    }
    if (data.phones || data.phone !== undefined) {
      data.phone = normalizePhone(data.phones?.[0] || data.phone || '');
      data.phones = (data.phones || []).map((p: string) => normalizePhone(p)).filter(Boolean);
    }
    const { projectIds, organizationId, ...restData } = data;
    const updateData: any = { ...restData };

    // Fix: use relation connect/disconnect instead of scalar organizationId
    if (organizationId === '' || organizationId === undefined) {
      updateData.organization = { disconnect: true };
    } else if (organizationId) {
      updateData.organization = { connect: { id: organizationId } };
    }

    if (data.kind === 'organization') {
      updateData.position = null;
      updateData.birthDate = null;
      updateData.address = null;
      updateData.telegramUsername = null;
    } else if (data.kind === 'contact') {
      updateData.inn = null;
      updateData.kpp = null;
      updateData.ogrn = null;
      updateData.legalAddress = null;
      updateData.account = null;
      updateData.bik = null;
      updateData.corrAccount = null;
      updateData.bankName = null;
    }
    if (updateData.birthDate === '') {
      updateData.birthDate = null;
    } else if (typeof updateData.birthDate === 'string') {
      const parsedBirthDate = new Date(updateData.birthDate);
      updateData.birthDate = isNaN(parsedBirthDate.getTime()) ? null : parsedBirthDate.toISOString();
    }
    if (updateData.address === '') {
      updateData.address = null;
    }
    if (updateData.telegramUsername === '') {
      updateData.telegramUsername = null;
    } else if (typeof updateData.telegramUsername === 'string') {
      updateData.telegramUsername = updateData.telegramUsername.replace(/^@/, '').trim() || null;
    }

    if (projectIds !== undefined) {
      await prisma.contactProject.deleteMany({ where: { contactId: req.params.id } });
      if (projectIds.length > 0) {
        await prisma.contactProject.createMany({
          data: projectIds.map((pid: string) => ({ contactId: req.params.id, projectId: pid })),
          skipDuplicates: true,
        });
      }
    }

    const contact = await prisma.contact.update({
      where: { id: req.params.id },
      data: updateData,
      include: {
        projects: { include: { project: { select: { id: true, name: true, status: true } } } },
      },
    });
    res.json(contact);
  } catch (err: any) {
    console.error('[Contacts PATCH] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Недостаточно прав для удаления контактов' });
    }
    await prisma.contact.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[Contacts DELETE] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

router.post('/merge', async (req: AuthRequest, res) => {
  try {
    const { targetId, sourceIds } = z.object({
      targetId: z.string().min(1),
      sourceIds: z.array(z.string().min(1)).min(1),
    }).parse(req.body);

    const target = await prisma.contact.findUnique({
      where: { id: targetId },
      include: { _count: { select: { deals: true, tasks: true, calls: true } } },
    });
    if (!target) return res.status(404).json({ error: 'Целевой контакт не найден' });

    const sources = await prisma.contact.findMany({
      where: { id: { in: sourceIds } },
      include: { _count: { select: { deals: true, tasks: true, calls: true } } },
    });
    if (sources.length !== sourceIds.length) {
      return res.status(404).json({ error: 'Некоторые исходные контакты не найдены' });
    }

    const merged = await mergeContacts(targetId, sourceIds);

    const allPhones = merged.phones;
    const allEmails = merged.emails;

    await prisma.activity.create({
      data: {
        action: 'merged',
        entity: 'contact',
        entityId: targetId,
        userId: req.user!.id,
        details: `Объединены контакты: ${sources.map(s => s.name).join(', ')} в ${target.name}`,
      },
    });

    res.json({ success: true, targetId, mergedContacts: sources.length, phones: allPhones, emails: allEmails });
  } catch (err: any) {
    console.error('[Contacts Merge] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

// Массовая смена типа карточек (контакт <-> организация) для выбранных карточек
router.post('/bulk-kind', async (req: AuthRequest, res) => {
  try {
    if (!isManagerOrAdmin(req)) {
      return res.status(403).json({ error: 'Недостаточно прав для редактирования контактов' });
    }
    const { ids, kind } = z.object({
      ids: z.array(z.string().min(1)).min(1),
      kind: z.enum(['contact', 'organization']),
    }).parse(req.body);

    // Логика смены типа зеркалит PATCH /:id: у организации очищаем контактные
    // поля, у контакта — организационные. Организация не может принадлежать
    // организации, поэтому при переводе в организацию отвязываем от родителя.
    const data = kind === 'organization'
      ? { kind, position: null, organizationId: null }
      : { kind, inn: null, kpp: null, ogrn: null, legalAddress: null, account: null, bik: null, corrAccount: null, bankName: null };

    // Меняем тип только у карточек с противоположным типом — так updated
    // отражает реальное число изменённых записей
    const result = await prisma.contact.updateMany({
      where: { id: { in: ids }, kind: kind === 'organization' ? 'contact' : 'organization' },
      data,
    });

    await prisma.activity.create({
      data: {
        action: 'updated',
        entity: 'contact',
        entityId: ids[0],
        userId: req.user!.id,
        details: `Массовая смена типа на «${kind === 'organization' ? 'Организация' : 'Контакт'}» для ${result.count} карточек`,
      },
    });

    res.json({ success: true, updated: result.count });
  } catch (err: any) {
    console.error('[Contacts BulkKind] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

router.post('/import', guestCreateGuard, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Недостаточно прав' });
    const { format, data } = z.object({ format: z.enum(['vcf', 'csv', 'xlsx']), data: z.string().min(1) }).parse(req.body);

    const contacts: Array<{
      name: string; phones: string[]; emails: string[]; notes?: string; kind?: string;
      inn?: string; ogrn?: string; legalAddress?: string; position?: string; organizationId?: string;
    }> = [];

    if (format === 'vcf') {
      const cards = data.split(/BEGIN:VCARD/i).slice(1);
      for (const card of cards) {
        const lines = card.split(/\r?\n/);
        let name = '', phones: string[] = [], emails: string[] = [], notes = '';
        for (const line of lines) {
          const upper = line.toUpperCase();
          if (upper.startsWith('FN:')) name = line.substring(3).trim();
          else if (upper.startsWith('N:') && !name) {
            const parts = line.substring(2).split(';');
            name = [parts[1], parts[0]].filter(Boolean).join(' ').trim();
          } else if (upper.includes('TEL')) phones.push(normalizePhone(line.split(':').slice(1).join(':').trim()));
          else if (upper.includes('EMAIL')) emails.push(line.split(':').slice(1).join(':').trim());
          else if (upper.startsWith('NOTE:')) notes = line.substring(5).trim();
        }
        if (name) contacts.push({ name, phones, emails, notes, kind: 'contact' });
      }
    } else if (format === 'csv') {
      const lines = data.split(/\r?\n/).filter(l => l.trim());
      if (lines.length < 2) return res.status(400).json({ error: 'CSV пуст' });
      const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
      const nameIdx = headers.findIndex(h => h.toLowerCase().includes('name') && !h.toLowerCase().includes('family') && !h.toLowerCase().includes('given'));
      const givenNameIdx = headers.findIndex(h => h.toLowerCase().includes('given name'));
      const familyNameIdx = headers.findIndex(h => h.toLowerCase().includes('family name'));
      const phoneIdx = headers.findIndex(h => h.toLowerCase().includes('phone'));
      const emailIdx = headers.findIndex(h => h.toLowerCase().includes('e-mail') || h.toLowerCase().includes('email'));
      const orgIdx = headers.findIndex(h => h.toLowerCase().includes('organization'));
      const notesIdx = headers.findIndex(h => h.toLowerCase().includes('notes'));
      const kindIdx = headers.findIndex(h => h.toLowerCase().includes('kind') || h.toLowerCase().includes('вид') || h.toLowerCase().includes('тип контакта'));

      for (let i = 1; i < lines.length; i++) {
        const values = parseCSVLine(lines[i]);
        let name = '';
        if (nameIdx >= 0 && values[nameIdx]) name = values[nameIdx];
        else if (givenNameIdx >= 0 || familyNameIdx >= 0) {
          name = [values[givenNameIdx] || '', values[familyNameIdx] || ''].filter(Boolean).join(' ');
        }
        const phones: string[] = [];
        if (phoneIdx >= 0 && values[phoneIdx]) phones.push(...values[phoneIdx].split(':::').filter(Boolean));
        for (let j = 0; j < headers.length; j++) {
          if (headers[j].toLowerCase().includes('phone') && j !== phoneIdx && values[j]) phones.push(...values[j].split(':::').filter(Boolean));
        }
        const emails: string[] = [];
        if (emailIdx >= 0 && values[emailIdx]) emails.push(...values[emailIdx].split(':::').filter(Boolean));
        for (let j = 0; j < headers.length; j++) {
          if ((headers[j].toLowerCase().includes('e-mail') || headers[j].toLowerCase().includes('email')) && j !== emailIdx && values[j]) {
            emails.push(...values[j].split(':::').filter(Boolean));
          }
        }
        const notes = notesIdx >= 0 ? values[notesIdx] || '' : '';
        const kind = kindIdx >= 0 && values[kindIdx]?.toLowerCase() === 'organization' ? 'organization' : 'contact';
        if (name) contacts.push({ name, phones: [...new Set(phones)], emails: [...new Set(emails)], notes, kind });
      }
    } else if (format === 'xlsx') {
      const buffer = Buffer.from(data, 'base64');
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, defval: '' }) as string[][];
      if (rows.length < 2) return res.status(400).json({ error: 'Excel пуст' });
      const headers = rows[0].map(h => String(h).trim().toLowerCase());
      const nameIdx = headers.findIndex(h => h.includes('имя') || h.includes('name') || h.includes('фио'));
      const phoneIdx = headers.findIndex(h => h.includes('телефон') || h.includes('phone') || h.includes('тел'));
      const emailIdx = headers.findIndex(h => h.includes('email') || h.includes('почта') || h.includes('e-mail'));
      const notesIdx = headers.findIndex(h => h.includes('примечание') || h.includes('notes') || h.includes('комментарий'));
      const kindIdx = headers.findIndex(h => h.includes('вид') || h.includes('kind') || h.includes('тип контакта'));
      const innIdx = headers.findIndex(h => h.includes('инн') || h.includes('inn'));
      const ogrnIdx = headers.findIndex(h => h.includes('огрн') || h.includes('ogrn'));

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const name = nameIdx >= 0 ? String(row[nameIdx] || '').trim() : '';
        if (!name) continue;
        const phones: string[] = phoneIdx >= 0 && row[phoneIdx] ? String(row[phoneIdx]).split(/[,;\/]/).map(p => p.trim()).filter(Boolean) : [];
        const emails: string[] = emailIdx >= 0 && row[emailIdx] ? String(row[emailIdx]).split(/[,;\/]/).map(e => e.trim()).filter(Boolean) : [];
        const notes = notesIdx >= 0 ? String(row[notesIdx] || '').trim() : '';
        const kind = kindIdx >= 0 && String(row[kindIdx] || '').toLowerCase().includes('орг') ? 'organization' : 'contact';
        const inn = innIdx >= 0 ? String(row[innIdx] || '').trim() : undefined;
        const ogrn = ogrnIdx >= 0 ? String(row[ogrnIdx] || '').trim() : undefined;
        contacts.push({ name, phones: [...new Set(phones)], emails: [...new Set(emails)], notes, kind, inn, ogrn });
      }
    }

    const created = [];
    for (const c of contacts) {
      const payload: any = {
        name: c.name,
        phones: c.phones,
        emails: c.emails,
        phone: c.phones[0] || null,
        email: c.emails[0] || null,
        notes: c.notes || null,
        type: 'client',
        kind: c.kind || 'contact',
        tags: [],
      };
      if (c.kind === 'organization') {
        payload.inn = c.inn || null;
        payload.ogrn = c.ogrn || null;
      }
      const contact = await prisma.contact.create({ data: payload });
      created.push(contact);
    }

    if (created.length > 0) {
      await prisma.activity.create({
        data: {
          action: 'imported',
          entity: 'contact',
          entityId: created[0].id,
          userId: req.user!.id,
          details: `Импортировано ${created.length} контактов из ${format.toUpperCase()}`,
        },
      });
    }
    res.json({ success: true, imported: created.length, contacts: created });
  } catch (err: any) {
    console.error('[Contacts Import] Error:', err.message);
    res.status(400).json({ error: err.message });
  }
});

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else { inQuotes = !inQuotes; }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else { current += char; }
  }
  result.push(current.trim());
  return result.map(v => v.replace(/^"|"$/g, ''));
}

export default router;
