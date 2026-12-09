// ===== Настройки плагина «Авито» =====
// Публичный XML-фид для Автозагрузки: /api/avito-settings/feed/{feedToken} — БЕЗ авторизации
// (его забирает сервер Авито). Все остальные роуты — авторизация + adminOnly.
import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import {
  syncProductsToAvito,
  syncPricesToAvito,
  syncPricesFromAvito,
  importAvitoItems,
} from '../lib/avito.js';

const router = Router();

// --- OAuth: подключение пользовательского аккаунта Авито ---
// (до authMiddleware: браузер возвращается сюда с code без CRM-токена)
const oauthStates = new Map<string, number>();

// GET /api/avito-settings/oauth/start — редирект на страницу входа Авито
router.get('/oauth/start', async (req, res) => {
  try {
    const s = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!s?.clientId) return res.status(400).json({ error: 'Сначала сохраните Client ID' });
    // Фиксированный redirect — должен ТОЧНО совпадать с Redirect URI в настройках приложения (partner.avito.ru)
    const redirect = 'https://stihlpsk.welans.cc/api/avito-settings/oauth/callback';
    const state = crypto.randomBytes(16).toString('hex');
    oauthStates.set(state, Date.now());
    // scope не передаём: Авито выдаст токен с правами приложения (scope с пробелами ломает страницу входа)
    const url = `https://www.avito.ru/oauth?client_id=${encodeURIComponent(s.clientId)}&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&state=${state}`;
    console.log('[avito-oauth] start →', url);
    res.redirect(url);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/avito-settings/oauth/callback — обмен code на пользовательский токен
router.get('/oauth/callback', async (req, res) => {
  try {
    const { code, error, state } = req.query as any;
    if (error || !code) {
      return res.redirect(`/?avito_oauth=error&reason=${encodeURIComponent(String(error || 'no_code'))}`);
    }
    const redirect = 'https://stihlpsk.welans.cc/api/avito-settings/oauth/callback';
    // «Авито сообщения» переиспользуют этот callback (в кабинете Авито нельзя добавить второй Redirect URL):
    // start-роут мессенджера помечает state префиксом amsg_ — токен пишем в настройки мессенджера
    if (String(state || '').startsWith('amsg_')) {
      const msg = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
      if (!msg?.clientId || !msg?.clientSecret) {
        return res.redirect('/?avito_msgs_oauth=error&reason=no_keys');
      }
      const msgTokenRes = await fetch('https://api.avito.ru/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: String(code),
          client_id: msg.clientId,
          client_secret: msg.clientSecret,
          redirect_uri: redirect,
        }),
      });
      const msgData: any = await msgTokenRes.json().catch(() => null);
      if (!msgTokenRes.ok || !msgData?.access_token) {
        console.error('[avito-msgs-oauth] token exchange failed:', msgTokenRes.status, JSON.stringify(msgData).slice(0, 300));
        return res.redirect('/?avito_msgs_oauth=error');
      }
      await prisma.avitoMessagesSettings.update({
        where: { id: msg.id },
        data: {
          userAccessToken: msgData.access_token,
          userRefreshToken: msgData.refresh_token || null,
          userTokenExpiresAt: new Date(Date.now() + (Number(msgData.expires_in) || 86400) * 1000),
        },
      });
      console.log('[avito-msgs-oauth] user token stored (shared callback)');
      return res.redirect('/?avito_msgs_oauth=ok');
    }
    const s = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!s) return res.redirect('/?avito_oauth=error');
    const tokenRes = await fetch('https://api.avito.ru/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(code),
        client_id: s.clientId,
        client_secret: s.clientSecret,
        redirect_uri: redirect,
      }),
    });
    const data: any = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !data?.access_token) {
      console.error('[avito-oauth] token exchange failed:', tokenRes.status, JSON.stringify(data).slice(0, 300));
      return res.redirect('/?avito_oauth=error');
    }
    await prisma.avitoSettings.update({
      where: { id: s.id },
      data: {
        userAccessToken: data.access_token,
        userRefreshToken: data.refresh_token || null,
        userTokenExpiresAt: new Date(Date.now() + (Number(data.expires_in) || 86400) * 1000),
      },
    });
    console.log('[avito-oauth] user token stored');
    res.redirect('/?avito_oauth=ok');
  } catch (err: any) {
    console.error('[avito-oauth] callback error:', err.message);
    res.redirect('/?avito_oauth=error');
  }
});

router.use(authMiddleware);
const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
};

const settingsSchema = z.object({
  clientId: z.string().max(200).optional(),
  clientSecret: z.string().max(500).optional(),
  isActive: z.boolean().optional(),
  autoSync: z.boolean().optional(),
  productsMode: z.enum(['to_avito', 'from_avito']).optional(),
  pricesMode: z.enum(['to_avito', 'from_avito']).optional(),
  stocksMode: z.enum(['to_avito']).optional(),
  productsIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  pricesIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  stocksIntervalMinutes: z.number().int().min(5).max(1440).optional(),
  feedCategory: z.string().max(200).optional(),
  feedCity: z.string().max(200).optional(),
  feedGoodsType: z.string().max(200).optional(),
});

// GET /api/avito-settings — текущие настройки (без секрета: только флаг его наличия)
router.get('/', async (req, res) => {
  try {
    const settings = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    let account: any = null;
    try {
      const acc = await (await import('../lib/avito.js')).getAvitoAccountInfo();
      account = acc;
    } catch { account = null; }
    const [flagged, synced] = await Promise.all([
      prisma.product.count({ where: { syncToAvito: true } }),
      prisma.product.count({ where: { avitoItemId: { not: null } } }),
    ]);
    const proto = 'https'; // за reverse proxy (haproxy/nginx) — Авито требует https для фида
    const host = (req as any).get?.('host') || 'welans.cc';
    res.json({
      hasClientSecret: !!settings?.clientSecret,
      clientId: settings?.clientId || '',
      isActive: settings?.isActive ?? false,
      autoSync: settings?.autoSync ?? true,
      productsMode: settings?.productsMode || 'to_avito',
      pricesMode: settings?.pricesMode || 'to_avito',
      stocksMode: settings?.stocksMode || 'to_avito',
      feedCategory: settings?.feedCategory || '',
      feedCity: settings?.feedCity || '',
      feedGoodsType: settings?.feedGoodsType || '',
      productsIntervalMinutes: settings?.productsIntervalMinutes || 60,
      pricesIntervalMinutes: settings?.pricesIntervalMinutes || 60,
      stocksIntervalMinutes: settings?.stocksIntervalMinutes || 60,
      lastSyncAt: settings?.lastSyncAt,
      lastSyncResult: settings?.lastSyncResult ? (() => { try { return JSON.parse(settings.lastSyncResult!); } catch { return settings.lastSyncResult; } })() : null,
      productsFlagged: flagged,
      productsSynced: synced,
      feedUrl: settings?.feedToken ? `${proto}://${host}/avito-feed/${settings.feedToken}` : '',
      hasUserToken: !!settings?.userAccessToken,
      oauthRedirect: 'https://stihlpsk.welans.cc/api/avito-settings/oauth/callback',
      account,
    });
  } catch (err: any) {
    console.error('[avito-settings] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings — сохранение настроек (только админ)
router.post('/', adminOnly, async (req, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Некорректные данные: ' + parsed.error.issues.map((i: any) => i.message).join(', ') });
    }
    const data: any = {};
    if (parsed.data.clientId !== undefined) data.clientId = parsed.data.clientId;
    if (parsed.data.clientSecret !== undefined && parsed.data.clientSecret) data.clientSecret = parsed.data.clientSecret;
    if (parsed.data.isActive !== undefined) data.isActive = parsed.data.isActive;
    if (parsed.data.autoSync !== undefined) data.autoSync = parsed.data.autoSync;
    if (parsed.data.productsMode !== undefined) data.productsMode = parsed.data.productsMode;
    if (parsed.data.pricesMode !== undefined) data.pricesMode = parsed.data.pricesMode;
    if (parsed.data.stocksMode !== undefined) data.stocksMode = parsed.data.stocksMode;
    if (parsed.data.productsIntervalMinutes !== undefined) data.productsIntervalMinutes = parsed.data.productsIntervalMinutes;
    if (parsed.data.pricesIntervalMinutes !== undefined) data.pricesIntervalMinutes = parsed.data.pricesIntervalMinutes;
    if (parsed.data.stocksIntervalMinutes !== undefined) data.stocksIntervalMinutes = parsed.data.stocksIntervalMinutes;
    if (parsed.data.feedCategory !== undefined) data.feedCategory = parsed.data.feedCategory || null;
    if (parsed.data.feedCity !== undefined) data.feedCity = parsed.data.feedCity || null;
    if (parsed.data.feedGoodsType !== undefined) data.feedGoodsType = parsed.data.feedGoodsType || null;
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Нечего сохранять' });
    let settings = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    settings = settings
      ? await prisma.avitoSettings.update({ where: { id: settings.id }, data })
      : await prisma.avitoSettings.create({ data });
    // токен фида генерируем при первом сохранении
    if (!settings.feedToken) {
      settings = await prisma.avitoSettings.update({
        where: { id: settings.id },
        data: { feedToken: crypto.randomBytes(24).toString('hex') },
      });
    }
    res.json({ ok: true, hasClientSecret: !!settings.clientSecret });
  } catch (err: any) {
    console.error('[avito-settings] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings/import — импорт всех объявлений из Авито (только админ)
router.post('/import', adminOnly, async (req, res) => {
  try {
    const result = await importAvitoItems();
    res.json(result);
  } catch (err: any) {
    console.error('[avito-settings] import error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings/export — обновить фид + цены привязанных объявлений (только админ)
router.post('/export', adminOnly, async (req, res) => {
  try {
    const result = await syncProductsToAvito();
    res.json(result);
  } catch (err: any) {
    console.error('[avito-settings] export error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-settings/sync/prices — синхронизация цен (только админ)
router.post('/sync/prices', adminOnly, async (req, res) => {
  try {
    const settings = await prisma.avitoSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const result = settings?.pricesMode === 'from_avito'
      ? await syncPricesFromAvito()
      : await syncPricesToAvito();
    res.json(result);
  } catch (err: any) {
    console.error('[avito-settings] prices sync error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/avito-settings/autoload-report — отчёт последней Автозагрузки (только админ)
router.get('/autoload-report', adminOnly, async (req, res) => {
  try {
    const report = await (await import('../lib/avito.js')).fetchAutoloadReport();
    res.json(report);
  } catch (err: any) {
    console.error('[avito-settings] autoload-report error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
