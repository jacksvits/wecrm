import { Router } from 'express';
import { z } from 'zod';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { createReadStream } from 'fs';
import { mkdtemp, open, rm, stat } from 'fs/promises';
import { promisify } from 'util';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';

/**
 * Устройства клиентов (Windows-агент) — чтение/редактирование/удаление
 * из интерфейса CRM. Создание записей — только через /api/agent/*.
 */
const router = Router();
router.use(authMiddleware);

const isAdmin = (req: AuthRequest) => req.user?.role === 'admin';
const isManagerOrAdmin = (req: AuthRequest) => req.user?.role === 'admin' || req.user?.role === 'manager';

const ONLINE_THRESHOLD_MS = 5 * 60 * 1000;

function withOnline(d: any) {
  return { ...d, isOnline: d.lastSeenAt && (Date.now() - new Date(d.lastSeenAt).getTime()) < ONLINE_THRESHOLD_MS };
}

router.get('/', async (req: AuthRequest, res) => {
  try {
    const contactId = req.query.contactId as string | undefined;
    // Без contactId — сводный список всех устройств для виджета директора (только manager/admin)
    if (!contactId) {
      if (!isManagerOrAdmin(req)) return res.status(403).json({ error: 'Недостаточно прав' });
      const devices = await (prisma as any).clientDevice.findMany({
        orderBy: { lastSeenAt: 'desc' },
        include: { contact: { select: { id: true, name: true, avatarUrl: true } } },
      });
      return res.json(devices.map(withOnline));
    }

    // Для организации показываем устройства всех её сотрудников
    const contact = await (prisma as any).contact.findUnique({
      where: { id: contactId },
      select: { id: true, kind: true },
    });
    let contactIds = [contactId];
    if (contact?.kind === 'organization') {
      const employees = await (prisma as any).contact.findMany({
        where: { organizationId: contactId },
        select: { id: true },
      });
      contactIds = contactIds.concat(employees.map((e: any) => e.id));
    }

    const devices = await (prisma as any).clientDevice.findMany({
      where: { contactId: { in: contactIds } },
      orderBy: { hostname: 'asc' },
      include: { contact: { select: { id: true, name: true, avatarUrl: true } } },
    });
    res.json(devices.map(withOnline));
  } catch (e: any) {
    console.error('[client-devices] list error:', e.message);
    res.status(500).json({ error: 'Ошибка загрузки устройств' });
  }
});

const updateSchema = z.object({
  comment: z.string().max(20000).optional(),
});


const execFileAsync = promisify(execFile);
const CONTACT_KEY_RE = /^\d{3}-\d{3}-\d{3}$/;

async function hasMzHeader(filename: string): Promise<boolean> {
  const handle = await open(filename, 'r');
  try {
    const header = Buffer.alloc(2);
    const { bytesRead } = await handle.read(header, 0, 2, 0);
    return bytesRead === 2 && header[0] === 0x4d && header[1] === 0x5a;
  } finally {
    await handle.close();
  }
}

function requestServerUrl(req: AuthRequest): string {
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const value = `${proto}://${req.get('host') || ''}`;
  // Host и схема попадают только в аргумент execFile, а не в исходник NSIS.
  // Разрешаем обычный HTTPS/HTTP-origin без пути, query, credentials и пробелов.
  if (!/^https?:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?$/.test(value)) {
    throw new Error('Некорректный адрес сервера WeCRM');
  }
  const parsed = new URL(value);
  const port = parsed.port ? Number(parsed.port) : (parsed.protocol === 'https:' ? 443 : 80);
  if (port < 1 || port > 65535) throw new Error('Некорректный порт сервера WeCRM');
  return parsed.origin;
}

// Самодостаточный EXE с уже встроенным PyInstaller-агентом. Без contactId
// формируется универсальный установщик с пустым обязательным полем ID.
router.get('/installer', async (req: AuthRequest, res) => {
  let tempDir = '';
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  };

  try {
    // Разрешено всем авторизованным пользователям CRM.
    const contactId = typeof req.query.contactId === 'string' ? req.query.contactId : '';
    let key = '';
    if (contactId) {
      const contact = await (prisma as any).contact.findUnique({
        where: { id: contactId },
        select: { id: true, clientKey: true },
      });
      if (!contact || !contact.clientKey) {
        return res.status(404).json({ error: 'У контакта нет ID для агента' });
      }
      key = String(contact.clientKey);
      if (!CONTACT_KEY_RE.test(key)) {
        return res.status(409).json({ error: 'ID контакта для агента имеет неверный формат' });
      }
    }

    const serverUrl = requestServerUrl(req);
    const agentDir = path.join(process.cwd(), 'agent-windows');
    const agentExe = path.join(agentDir, 'dist', 'WeAGENT.exe');
    const installerScript = path.join(agentDir, 'installer.nsi');
    try {
      if (!(await hasMzHeader(agentExe))) throw new Error('not PE');
    } catch {
      return res.status(503).json({ error: 'Автономный WeAGENT.exe ещё не размещён на сервере. Запустите сборку Windows-агента.' });
    }

    tempDir = await mkdtemp(path.join(os.tmpdir(), 'weagent-'));
    const filename = key ? `WeAGENT-${key}-Setup.exe` : 'WeAGENT-Setup.exe';
    const output = path.join(tempDir, filename);
    await execFileAsync('makensis', [
      '-V2',
      `-DDEFAULT_SERVER=${serverUrl}`,
      `-DDEFAULT_CONTACT=${key}`,
      `-DAGENT_EXE=${agentExe}`,
      `-DOUTPUT_INSTALLER=${output}`,
      installerScript,
    ], { timeout: 120000, maxBuffer: 1024 * 1024, windowsHide: true });

    if (!(await hasMzHeader(output))) {
      throw new Error('NSIS вернул файл без PE-заголовка');
    }
    const { size } = await stat(output);

    res.status(200);
    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader('Content-Length', String(size));
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.once('finish', cleanup);
    res.once('close', cleanup);
    const stream = createReadStream(output);
    stream.on('error', (e) => {
      console.error('[client-devices] installer stream error:', e.message);
      if (!res.headersSent) res.status(500).json({ error: 'Ошибка чтения EXE-установщика' });
      else if (!res.writableEnded) res.end();
    });
    stream.pipe(res);
  } catch (e: any) {
    console.error('[client-devices] installer error:', e.message);
    await cleanup();
    if (!res.headersSent) res.status(500).json({ error: 'Ошибка формирования EXE-установщика' });
    else res.end();
  }
});

router.patch('/:id', async (req: AuthRequest, res) => {
  try {
    if (!isManagerOrAdmin(req)) return res.status(403).json({ error: 'Недостаточно прав' });
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Некорректные данные' });
    const device = await (prisma as any).clientDevice.update({
      where: { id: req.params.id },
      data: parsed.data,
    });
    res.json(withOnline(device));
  } catch (e: any) {
    console.error('[client-devices] update error:', e.message);
    res.status(500).json({ error: 'Ошибка обновления устройства' });
  }
});

router.delete('/:id', async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Недостаточно прав' });
    await (prisma as any).clientDevice.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (e: any) {
    console.error('[client-devices] delete error:', e.message);
    res.status(500).json({ error: 'Ошибка удаления устройства' });
  }
});

export default router;
