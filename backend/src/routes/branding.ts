import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import { prisma } from '../lib/prisma.js';
import { uploadsRoot, tenantUploadPrefix, pinTenantContext, currentTenant } from '../lib/tenant.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';

const router = Router();

// Директория брендинга текущего tenant'а (с префиксом /t-<slug> для tenant'ов)
const brandingDir = () => {
  const dir = path.join(uploadsRoot(), 'branding');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Допустимы только изображения'));
    }
    cb(null, true);
  },
});

const isAdmin = (req: AuthRequest) => req.user?.role === 'admin';

// Возвращает URL файла брендинга с версией для сброса кэша
function fileUrl(fileName: string, updatedAt: Date): string {
  return `${tenantUploadPrefix() || '/uploads'}/branding/${fileName}?v=${updatedAt.getTime()}`;
}

// GET /api/branding — публичный: текущие иконка и логотип (null — используются дефолтные)
router.get('/', async (_req, res) => {
  try {
    const branding = await prisma.branding.findUnique({ where: { id: 1 } });
    res.json({
      iconUrl: branding?.iconPath ? fileUrl('icon-192x192.png', branding.updatedAt) : null,
      iconUrl512: branding?.iconPath ? fileUrl('icon-512x512.png', branding.updatedAt) : null,
      appleTouchIconUrl: branding?.iconPath ? fileUrl('apple-touch-icon.png', branding.updatedAt) : null,
      logoUrl: branding?.logoPath ? fileUrl('logo.png', branding.updatedAt) : null,
      darkLogoUrl: branding?.darkLogoPath ? fileUrl('logo-dark.png', branding.updatedAt) : null,
      accentColor: branding?.accentColor || null,
      // Тема оформления проекта (null — классическая)
      defaultTheme: branding?.defaultTheme || null,
      // Обложка новостей по умолчанию: кастомная (с версией для сброса кэша) или внешний URL
      newsCoverUrl: branding?.newsCoverPath
        ? (branding.newsCoverPath.startsWith('/uploads/branding/')
            ? fileUrl('news-cover.jpg', branding.updatedAt)
            : branding.newsCoverPath)
        : null,
      // Изображение товара по умолчанию: показывается у товаров без фото (null — пустая подложка)
      productDefaultImageUrl: branding?.productDefaultImagePath
        ? (branding.productDefaultImagePath.startsWith('/uploads/branding/')
            ? fileUrl('product-default-image.png', branding.updatedAt)
            : branding.productDefaultImagePath)
        : null,
      // Стиль карточек товаров на витрине (null — глянец)
      productCardStyle: branding?.productCardStyle || 'gloss',
      timezone: branding?.timezone ?? 'Europe/Moscow', // системный часовой пояс организации (IANA)
      // Заставка при запуске: опция показа и кастомное видео (null — дефолт /splash.mp4)
      splashEnabled: branding?.splashEnabled ?? true,
      splashUrl: branding?.splashPath
        ? (branding.splashPath.startsWith('/uploads/branding/')
            ? fileUrl('splash.mp4', branding.updatedAt)
            : branding.splashPath)
        : null,
      // URL страницы авторизации tenant'а для кнопки «Войти» на публичных страницах
      // сторонних доменов (PublicAuthArea): главная организация — null (фронт ведёт на welans.cc)
      loginUrl: (() => { const t = currentTenant(); return t && !t.isMain ? `https://${t.slug}.welans.cc/` : null; })(),
      updatedAt: branding?.updatedAt || null,
    });
  } catch (err: any) {
    console.error('[branding] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/icon — загрузка иконки приложения (PWA, favicon, уведомления)
router.post('/icon', authMiddleware, upload.single('file'), async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }

    const img = sharp(req.file.buffer);
    const meta = await img.metadata();

    // Исходное изображение — сохраняем квадратной подложкой (для maskable/any)
    const base = sharp(req.file.buffer)
      .resize(512, 512, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } });

    await Promise.all([
      base.clone().resize(192, 192).png().toFile(path.join(brandingDir(), 'icon-192x192.png')),
      base.clone().resize(512, 512).png().toFile(path.join(brandingDir(), 'icon-512x512.png')),
      base.clone().resize(180, 180).png().toFile(path.join(brandingDir(), 'apple-touch-icon.png')),
      sharp(req.file.buffer).png().toFile(path.join(brandingDir(), 'icon.png')),
    ]);

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, iconPath: '/uploads/branding/icon.png', updatedAt: new Date() },
      update: { iconPath: '/uploads/branding/icon.png', updatedAt: new Date() },
    });

    console.log(`[branding] icon updated: ${meta.width}x${meta.height}, ${req.file.size} bytes`);
    res.json({
      iconUrl: fileUrl('icon-192x192.png', branding.updatedAt),
      iconUrl512: fileUrl('icon-512x512.png', branding.updatedAt),
      appleTouchIconUrl: fileUrl('apple-touch-icon.png', branding.updatedAt),
    });
  } catch (err: any) {
    console.error('[branding] icon upload error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/logo — загрузка логотипа компании (авторизация, интерфейс)
router.post('/logo', authMiddleware, upload.single('file'), async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }

    // Логотип ограничиваем по ширине 1024px, формат сохраняем с прозрачностью
    await sharp(req.file.buffer)
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(path.join(brandingDir(), 'logo.png'));

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, logoPath: '/uploads/branding/logo.png', updatedAt: new Date() },
      update: { logoPath: '/uploads/branding/logo.png', updatedAt: new Date() },
    });

    console.log(`[branding] logo updated: ${req.file.size} bytes`);
    res.json({ logoUrl: fileUrl('logo.png', branding.updatedAt) });
  } catch (err: any) {
    console.error('[branding] logo upload error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/dark-logo — загрузка логотипа для тёмной темы
router.post('/dark-logo', authMiddleware, upload.single('file'), async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }

    // Логотип ограничиваем по ширине 1024px, формат сохраняем с прозрачностью
    await sharp(req.file.buffer)
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(path.join(brandingDir(), 'logo-dark.png'));

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, darkLogoPath: '/uploads/branding/logo-dark.png', updatedAt: new Date() },
      update: { darkLogoPath: '/uploads/branding/logo-dark.png', updatedAt: new Date() },
    });

    console.log(`[branding] dark logo updated: ${req.file.size} bytes`);
    res.json({ darkLogoUrl: fileUrl('logo-dark.png', branding.updatedAt) });
  } catch (err: any) {
    console.error('[branding] dark logo upload error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/news-cover — загрузка обложки новостей по умолчанию
router.post('/news-cover', authMiddleware, upload.single('file'), async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }

    await sharp(req.file.buffer)
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toFile(path.join(brandingDir(), 'news-cover.jpg'));

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, newsCoverPath: '/uploads/branding/news-cover.jpg', updatedAt: new Date() },
      update: { newsCoverPath: '/uploads/branding/news-cover.jpg', updatedAt: new Date() },
    });

    console.log(`[branding] news cover updated: ${req.file.size} bytes`);
    res.json({ newsCoverUrl: fileUrl('news-cover.jpg', branding.updatedAt) });
  } catch (err: any) {
    console.error('[branding] news cover upload error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/branding/news-cover — сброс обложки новостей к дефолту (без картинки)
router.delete('/news-cover', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }

    await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, newsCoverPath: null, updatedAt: new Date() },
      update: { newsCoverPath: null, updatedAt: new Date() },
    });

    console.log('[branding] news cover reset');
    res.json({ newsCoverUrl: null });
  } catch (err: any) {
    console.error('[branding] news cover reset error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/product-default-image — изображение товара по умолчанию
// (показывается у товаров без фото в номенклатуре и на витрине)
router.post('/product-default-image', authMiddleware, upload.single('file'), async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }

    // Сохраняем PNG с прозрачностью: картинка может ложиться на подложки разных тем
    await sharp(req.file.buffer)
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toFile(path.join(brandingDir(), 'product-default-image.png'));

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, productDefaultImagePath: '/uploads/branding/product-default-image.png', updatedAt: new Date() },
      update: { productDefaultImagePath: '/uploads/branding/product-default-image.png', updatedAt: new Date() },
    });

    console.log(`[branding] product default image updated: ${req.file.size} bytes`);
    res.json({ productDefaultImageUrl: fileUrl('product-default-image.png', branding.updatedAt) });
  } catch (err: any) {
    console.error('[branding] product default image upload error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/branding/product-default-image — сброс изображения товара по умолчанию
router.delete('/product-default-image', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }

    await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, productDefaultImagePath: null, updatedAt: new Date() },
      update: { productDefaultImagePath: null, updatedAt: new Date() },
    });

    console.log('[branding] product default image reset');
    res.json({ productDefaultImageUrl: null });
  } catch (err: any) {
    console.error('[branding] product default image reset error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Допустимые стили карточек товаров на витрине
const ALLOWED_CARD_STYLES = ['gloss', 'flat', 'neomorph'];

// POST /api/branding/product-card-style — стиль карточек товаров (gloss — глянец по умолчанию)
router.post('/product-card-style', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    const style = req.body?.style ?? null;
    const value = style && ALLOWED_CARD_STYLES.includes(String(style)) ? String(style) : null;

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, productCardStyle: value, updatedAt: new Date() },
      update: { productCardStyle: value, updatedAt: new Date() },
    });

    console.log(`[branding] product card style updated: ${value || 'gloss'}`);
    res.json({ productCardStyle: branding.productCardStyle || 'gloss' });
  } catch (err: any) {
    console.error('[branding] product card style error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/theme — тема оформления проекта (null — классическая)
const ALLOWED_THEMES = ['classic', 'ocean', 'forest', 'violet', 'sunset', 'graphite', 'liquid-glass'];
router.post('/theme', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    const theme = req.body?.theme ?? null;
    const value = theme && ALLOWED_THEMES.includes(String(theme)) ? String(theme) : null;

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, defaultTheme: value, updatedAt: new Date() },
      update: { defaultTheme: value, updatedAt: new Date() },
    });

    console.log(`[branding] theme updated: ${value || 'classic'}`);
    res.json({ defaultTheme: branding.defaultTheme });
  } catch (err: any) {
    console.error('[branding] theme error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/accent-color — кастомный цвет акцента проекта (null — сброс к дефолту)
router.post('/accent-color', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    const color = req.body?.color ?? null;
    if (color !== null && !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(String(color))) {
      return res.status(400).json({ error: 'Цвет должен быть в формате HEX, например #007AFF' });
    }

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, accentColor: color, updatedAt: new Date() },
      update: { accentColor: color, updatedAt: new Date() },
    });

    console.log(`[branding] accent color updated: ${color || 'default'}`);
    res.json({ accentColor: branding.accentColor });
  } catch (err: any) {
    console.error('[branding] accent color error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Загрузка видео-заставки: больше лимит и только видео (отдельный multer-инстанс)
const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('video/')) {
      return cb(new Error('Допустимы только видеофайлы'));
    }
    cb(null, true);
  },
});

// POST /api/branding/splash — загрузка своего видео заставки (по умолчанию — /splash.mp4)
router.post('/timezone', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) return res.status(403).json({ error: 'Только администратор может менять системный часовой пояс' });
    const { timezone } = req.body || {};
    if (typeof timezone !== 'string' || timezone.length < 1 || timezone.length > 64
        || !/^[A-Za-z0-9_+\/-]+$/.test(timezone)) {
      return res.status(400).json({ error: 'Некорректный часовой пояс (формат IANA, напр. Europe/Moscow)' });
    }
    await prisma.branding.upsert({
      where: { id: 1 },
      update: { timezone },
      create: { id: 1, timezone },
    });
    res.json({ ok: true, timezone });
  } catch (e: any) {
    console.error('Branding timezone error:', e);
    res.status(500).json({ error: 'Ошибка сохранения часового пояса' });
  }
});

router.post('/splash', authMiddleware, videoUpload.single('file'), async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }

    await fs.promises.writeFile(path.join(brandingDir(), 'splash.mp4'), req.file.buffer);

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, splashPath: '/uploads/branding/splash.mp4', updatedAt: new Date() },
      update: { splashPath: '/uploads/branding/splash.mp4', updatedAt: new Date() },
    });

    console.log(`[branding] splash video updated: ${req.file.size} bytes`);
    res.json({ splashUrl: fileUrl('splash.mp4', branding.updatedAt) });
  } catch (err: any) {
    console.error('[branding] splash upload error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/branding/splash/enabled — вкл/выкл показа заставки при запуске
router.post('/splash/enabled', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }
    const enabled = !!req.body?.enabled;

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, splashEnabled: enabled, updatedAt: new Date() },
      update: { splashEnabled: enabled, updatedAt: new Date() },
    });

    console.log(`[branding] splash enabled: ${enabled}`);
    res.json({ splashEnabled: branding.splashEnabled });
  } catch (err: any) {
    console.error('[branding] splash enabled error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/branding/splash — сброс заставки к видео по умолчанию (/splash.mp4)
router.delete('/splash', authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!isAdmin(req)) {
      return res.status(403).json({ error: 'Только администратор' });
    }

    await fs.promises.rm(path.join(brandingDir(), 'splash.mp4'), { force: true });

    const branding = await prisma.branding.upsert({
      where: { id: 1 },
      create: { id: 1, splashPath: null, updatedAt: new Date() },
      update: { splashPath: null, updatedAt: new Date() },
    });

    console.log('[branding] splash reset to default');
    res.json({ splashUrl: null, updatedAt: branding.updatedAt });
  } catch (err: any) {
    console.error('[branding] splash reset error:', err.message);
    res.status(500).json({ error: err.message });
  }
});


// Явно «прикалываем» контекст tenant'а (по Host) ко всем обработчикам роутера —
// защита от молчаливой потери AsyncLocalStorage-контекста при загрузке файлов
// (инцидент 27.10.2026: брендинг tenant'а записывался в главную организацию).
pinTenantContext(router);
export default router;
