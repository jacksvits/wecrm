import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { uploadsRoot, tenantUploadPrefix } from '../lib/tenant.js';

// Проектные звуки уведомлений: один набор на проект. Загружает/меняет админ,
// слышат все пользователи. null = стандартный звук (ICQ / new-task.mp3 / рингтон).
const router = Router();
router.use(authMiddleware);

const SOUND_MIME_EXT: Record<string, string> = { mpeg: 'mp3', mp3: 'mp3', wav: 'wav', ogg: 'ogg', mp4: 'm4a', 'x-m4a': 'm4a' };
const SOUND_MAX_BYTES = 2 * 1024 * 1024;
const KINDS = ['message', 'task', 'call'] as const;
type SoundKind = (typeof KINDS)[number];
const FIELD: Record<SoundKind, string> = { message: 'messageUrl', task: 'taskUrl', call: 'callUrl' };

// Текущие звуки — всем авторизованным (плееру нужны URL)
router.get('/', async (_req, res) => {
  const s = await prisma.soundSettings.findUnique({ where: { id: 1 } });
  res.json({ message: s?.messageUrl || null, task: s?.taskUrl || null, call: s?.callUrl || null });
});

// Загрузка своего звука — только админ проекта
router.post('/', async (req: any, res) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Только администратор может менять звуки проекта' });
  }
  try {
    const { kind, audio } = z.object({ kind: z.enum(KINDS), audio: z.string().min(1) }).parse(req.body);
    const match = audio.match(/^data:audio\/([\w-]+);base64,(.+)$/);
    const ext = match ? SOUND_MIME_EXT[match[1]] : undefined;
    if (!match || !ext) {
      return res.status(400).json({ error: 'Неверный формат аудио. Поддерживаются MP3, WAV, OGG' });
    }
    const buf = Buffer.from(match[2], 'base64');
    if (buf.length === 0) return res.status(400).json({ error: 'Пустой файл' });
    if (buf.length > SOUND_MAX_BYTES) return res.status(400).json({ error: 'Файл слишком большой (максимум 2 МБ)' });
    const soundDir = path.join(uploadsRoot(), 'sounds');
    if (!fs.existsSync(soundDir)) fs.mkdirSync(soundDir, { recursive: true });
    // Убираем старые файлы этого звука с другими расширениями, чтобы не копить сироты
    for (const old of fs.readdirSync(soundDir).filter((f: string) => f.startsWith(`${kind}.`) && f !== `${kind}.${ext}`)) {
      try { fs.unlinkSync(path.join(soundDir, old)); } catch { /* ignore */ }
    }
    fs.writeFileSync(path.join(soundDir, `${kind}.${ext}`), buf);
    const url = `${tenantUploadPrefix() || '/uploads'}/sounds/${kind}.${ext}`;
    await prisma.soundSettings.upsert({
      where: { id: 1 },
      create: { id: 1, [FIELD[kind]]: url },
      update: { [FIELD[kind]]: url },
    });
    res.json({ kind, url });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Сброс к стандартному звуку — только админ проекта
router.delete('/:kind', async (req: any, res) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Только администратор может менять звуки проекта' });
  }
  try {
    const kind = req.params.kind as SoundKind;
    if (!KINDS.includes(kind)) return res.status(400).json({ error: 'Неизвестный тип звука' });
    const soundDir = path.join(uploadsRoot(), 'sounds');
    if (fs.existsSync(soundDir)) {
      for (const f of fs.readdirSync(soundDir).filter((f: string) => f.startsWith(`${kind}.`))) {
        try { fs.unlinkSync(path.join(soundDir, f)); } catch { /* ignore */ }
      }
    }
    await prisma.soundSettings.upsert({
      where: { id: 1 },
      create: { id: 1, [FIELD[kind]]: null },
      update: { [FIELD[kind]]: null },
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
