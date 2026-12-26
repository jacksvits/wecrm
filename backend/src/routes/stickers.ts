// Наборы стикеров чата: файлы в /app/uploads/stickers/<packId>/,
// манифест /app/uploads/stickers/manifest.json (без миграции БД).
// Доступ на чтение — любой авторизованный; загрузка/удаление — только админ с десктопной версии.
import { Router } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';

const router = Router();
const STICKERS_DIR = path.join('/app/uploads', 'stickers');
const MANIFEST = path.join(STICKERS_DIR, 'manifest.json');
if (!fs.existsSync(STICKERS_DIR)) fs.mkdirSync(STICKERS_DIR, { recursive: true });

interface StickerItem { id: string; file: string }
interface StickerPack { id: string; title: string; stickers: StickerItem[] }

const readManifest = (): StickerPack[] => {
  try { return JSON.parse(fs.readFileSync(MANIFEST, 'utf-8')); } catch { return []; }
};
const writeManifest = (m: StickerPack[]) => fs.writeFileSync(MANIFEST, JSON.stringify(m));
const pub = (packId: string, file: string) => `/uploads/stickers/${packId}/${file}`;
const safeId = (s: string) => /^[a-zA-Z0-9_-]+$/.test(s);

// packId должен быть одинаковым для всех файлов запроса — кешируем на req
const packIds = new WeakMap<object, string>();
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      if (!packIds.has(req)) packIds.set(req, Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
      const dir = path.join(STICKERS_DIR, packIds.get(req)!);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => cb(null, Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 200 },
});

const isMobileUserAgent = (ua: string) => /Android|iPhone|iPad|iPod|IEMobile|Mobile/i.test(ua);

// Список наборов со ссылками на стикеры
router.get('/', authMiddleware, (_req: AuthRequest, res) => {
  const packs = readManifest().map(p => ({
    ...p,
    stickers: p.stickers.map(s => ({ ...s, path: pub(p.id, s.file) })),
  }));
  res.json(packs);
});

// Загрузка набора: multipart files[] + поле title
router.post('/', authMiddleware, (req: AuthRequest, res) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только для администратора' });
  if (isMobileUserAgent(String(req.headers['user-agent'] || ''))) {
    return res.status(403).json({ error: 'Загрузка стикеров доступна только с десктопной версии' });
  }
  upload.array('files', 200)(req, res, (err: any) => {
    if (err) return res.status(500).json({ error: err.message });
    try {
      const packId = packIds.get(req) || '';
      if (!safeId(packId)) return res.status(500).json({ error: 'Некорректный id набора' });
      const title = String((req as any).body?.title || 'Набор стикеров').slice(0, 80);
      const stickers: StickerItem[] = ((req as any).files || []).map((f: any) => ({ id: f.filename, file: f.filename }));
      if (!stickers.length) {
        fs.rmSync(path.join(STICKERS_DIR, packId), { recursive: true, force: true });
        return res.status(400).json({ error: 'Нет файлов' });
      }
      const manifest = readManifest();
      manifest.push({ id: packId, title, stickers });
      writeManifest(manifest);
      res.json({ id: packId, title, stickers: stickers.map(s => ({ ...s, path: pub(packId, s.file) })) });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });
});

// Удаление набора
router.delete('/:packId', authMiddleware, (req: AuthRequest, res) => {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Только для администратора' });
  if (isMobileUserAgent(String(req.headers['user-agent'] || ''))) {
    return res.status(403).json({ error: 'Удаление стикеров доступно только с десктопной версии' });
  }
  const packId = String(req.params.packId || '');
  if (!safeId(packId)) return res.status(400).json({ error: 'Некорректный id набора' });
  writeManifest(readManifest().filter(p => p.id !== packId));
  fs.rmSync(path.join(STICKERS_DIR, packId), { recursive: true, force: true });
  res.json({ ok: true });
});

export default router;
