// ===== Настройки плагина «Авито сообщения» =====
// Активность опроса переписки, исполнитель по умолчанию и СОБСТВЕННЫЕ учётные
// данные приложения Авито (Client ID/Secret + пользовательский токен OAuth) —
// независимо от плагина «Авито» (выгрузка витрины).
import { Router } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';

const router = Router();

// --- OAuth: подключение пользовательского аккаунта Авито ---
// (до authMiddleware: браузер возвращается сюда с code без CRM-токена)
const oauthStates = new Map<string, number>();
const OAUTH_REDIRECT = 'https://stihlpsk.welans.cc/api/avito-messages-settings/oauth/callback';

// GET /api/avito-messages-settings/oauth/start — редирект на страницу входа Авито
router.get('/oauth/start', async (req, res) => {
  try {
    const s = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!s?.clientId) return res.status(400).json({ error: 'Сначала сохраните Client ID' });
    // Фиксированный redirect — должен ТОЧНО совпадать с Redirect URI в настройках приложения (partner.avito.ru)
    const state = crypto.randomBytes(16).toString('hex');
    oauthStates.set(state, Date.now());
    // scope не передаём: Авито выдаст токен с правами приложения (scope с пробелами ломает страницу входа)
    const url = `https://www.avito.ru/oauth?client_id=${encodeURIComponent(s.clientId)}&redirect_uri=${encodeURIComponent(OAUTH_REDIRECT)}&response_type=code&state=${state}`;
    console.log('[avito-messages-oauth] start →', url);
    res.redirect(url);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/avito-messages-settings/oauth/callback — обмен code на пользовательский токен
router.get('/oauth/callback', async (req, res) => {
  try {
    const { code, error } = req.query as any;
    if (error || !code) {
      return res.redirect(`/?avito_msgs_oauth=error&reason=${encodeURIComponent(String(error || 'no_code'))}`);
    }
    const s = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!s) return res.redirect('/?avito_msgs_oauth=error');
    const tokenRes = await fetch('https://api.avito.ru/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(code),
        client_id: s.clientId,
        client_secret: s.clientSecret || '',
        redirect_uri: OAUTH_REDIRECT,
      }),
    });
    const data: any = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !data?.access_token) {
      console.error('[avito-messages-oauth] token exchange failed:', tokenRes.status, JSON.stringify(data).slice(0, 300));
      return res.redirect('/?avito_msgs_oauth=error');
    }
    await prisma.avitoMessagesSettings.update({
      where: { id: s.id },
      data: {
        userAccessToken: data.access_token,
        userRefreshToken: data.refresh_token || null,
        userTokenExpiresAt: new Date(Date.now() + (Number(data.expires_in) || 86400) * 1000),
      },
    });
    console.log('[avito-messages-oauth] user token stored');
    res.redirect('/?avito_msgs_oauth=ok');
  } catch (err: any) {
    console.error('[avito-messages-oauth] callback error:', err.message);
    res.redirect('/?avito_msgs_oauth=error');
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
  isActive: z.boolean().optional(),
  defaultAssigneeId: z.string().max(100).nullable().optional(),
  clientId: z.string().max(200).optional(),
  clientSecret: z.string().max(500).optional(),
});

// GET /api/avito-messages-settings
router.get('/', async (_req, res) => {
  try {
    const settings = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const tasksCount = await prisma.task.count({ where: { avitoChatId: { not: null } } });
    res.json({
      isActive: settings?.isActive ?? false,
      defaultAssigneeId: settings?.defaultAssigneeId || '',
      clientId: settings?.clientId || '',
      hasClientSecret: !!settings?.clientSecret,
      hasUserToken: !!settings?.userAccessToken,
      oauthRedirect: OAUTH_REDIRECT,
      tasksCount,
    });
  } catch (err: any) {
    console.error('[avito-messages-settings] GET error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/avito-messages-settings
router.post('/', adminOnly, async (req, res) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Некорректные данные: ' + parsed.error.issues.map((i: any) => i.message).join(', ') });
    }
    const data: any = {};
    if (parsed.data.isActive !== undefined) data.isActive = parsed.data.isActive;
    if (parsed.data.defaultAssigneeId !== undefined) data.defaultAssigneeId = parsed.data.defaultAssigneeId || null;
    if (parsed.data.clientId !== undefined) data.clientId = parsed.data.clientId;
    if (parsed.data.clientSecret !== undefined && parsed.data.clientSecret) data.clientSecret = parsed.data.clientSecret;
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Нечего сохранять' });
    const existing = await prisma.avitoMessagesSettings.findFirst({ orderBy: { createdAt: 'asc' } });
    const settings = existing
      ? await prisma.avitoMessagesSettings.update({ where: { id: existing.id }, data })
      : await prisma.avitoMessagesSettings.create({ data });
    res.json({ ok: true, isActive: settings.isActive, hasClientSecret: !!settings.clientSecret });
  } catch (err: any) {
    console.error('[avito-messages-settings] POST error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
