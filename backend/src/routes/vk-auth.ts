import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../lib/jwt.js';
import { verifyInviteCode } from '../lib/group-invite.js';
import { prisma } from '../lib/prisma.js';
import { currentTenant, platformPrisma, withTenant, pinTenantContext, type TenantInfo } from '../lib/tenant.js';
import fs from 'fs';
import path from 'path';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { uploadsRoot, tenantUploadPrefix } from '../lib/tenant.js';
import { recordAuthEvent } from '../lib/auth-events.js';
import { rateLimit } from '../lib/security.js';
import { rejectBlockedIp } from '../lib/ip-access.js';

// ===== Плагин «ВК авторизация»: вход пользователей в CRM через VK ID =====
// Публичные эндпоинты остаются на прежних путях /api/vk/* —
// redirect URI задан в настройках приложения VK ID и не должен меняться.
const router = Router();



/** Настройки плагина: из БД, с фолбэком на переменные окружения (как раньше) */
async function getAuthConfig() {
  const s = await prisma.vkAuthSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  return {
    appId: String(s?.appId || process.env.VK_CLIENT_ID || ''),
    clientSecret: s?.clientSecret || process.env.VK_CLIENT_SECRET || '',
    redirectUri: s?.redirectUri || process.env.VK_REDIRECT_URI || 'https://welans.cc/api/vk/callback',
    isActive: s ? s.isActive : false,
  };
}

// Серверный PKCE: verifier и итог callback хранятся в PostgreSQL (общая БД платформы),
// а не только в памяти/JSON-файле одного процесса. Это исключает потерю state при
// переключении blue-green, рестарте бэкенда или попадании callback на другой контейнер.
interface VkIdSession {
  verifier: string;
  returnHost?: string;
  inviteCode?: string;
  appId?: string;
  redirectUri?: string;
  tenant?: TenantInfo;
}
interface VkCallbackOutcome { redirect: string; token?: string; user?: unknown; bonusAmount?: number }

// Срок хранения записи state — 24 часа. Мы НЕ приравниваем его к сроку жизни кода VK:
// VK выдаёт code с expires_in=600 с момента ВЫДАЧИ кода (пользователь мог вернуться
// из фоновой вкладки VK позже старта state), и срок кода при обмене проверяет сам VK.
const VK_ID_SESSION_TTL = 24 * 60 * 60 * 1000;
const VK_RESULT_TTL = 10 * 60 * 1000;

const pendingVkCallbacks = new Map<string, Promise<VkCallbackOutcome>>();

let vkStoreReady: Promise<void> | null = null;
function ensureVkStore(): Promise<void> {
  if (!vkStoreReady) {
    vkStoreReady = platformPrisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS vk_id_oauth_sessions (
        state TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        expires_at BIGINT NOT NULL,
        result JSONB,
        result_expires_at BIGINT NOT NULL DEFAULT 0
      )
    `).then(() => undefined).catch((e) => { vkStoreReady = null; throw e; });
  }
  return vkStoreReady;
}

let lastVkStoreCleanup = 0;
function cleanupVkStore() {
  const now = Date.now();
  if (now - lastVkStoreCleanup < 10 * 60 * 1000) return;
  lastVkStoreCleanup = now;
  platformPrisma.$executeRawUnsafe(`DELETE FROM vk_id_oauth_sessions WHERE expires_at < $1::bigint`, String(now)).catch(() => {});
}

async function saveVkSession(state: string, data: VkIdSession) {
  await ensureVkStore();
  await platformPrisma.$executeRawUnsafe(
    `INSERT INTO vk_id_oauth_sessions (state, data, expires_at) VALUES ($1, $2::jsonb, $3::bigint)
     ON CONFLICT (state) DO UPDATE SET data = EXCLUDED.data, expires_at = EXCLUDED.expires_at`,
    state, JSON.stringify(data), String(Date.now() + VK_ID_SESSION_TTL),
  );
}

async function getVkSession(state: string): Promise<VkIdSession | null> {
  await ensureVkStore();
  const rows: any[] = await platformPrisma.$queryRawUnsafe(
    `SELECT data FROM vk_id_oauth_sessions WHERE state = $1`, state,
  );
  const d = rows?.[0]?.data;
  return d && typeof d === 'object' && d.verifier ? d as VkIdSession : null;
}

async function saveVkResult(state: string, outcome: VkCallbackOutcome, returnHost = '') {
  await ensureVkStore();
  const resultExpires = Date.now() + VK_RESULT_TTL;
  const payload = { ...outcome, returnHost };
  await platformPrisma.$executeRawUnsafe(
    `UPDATE vk_id_oauth_sessions SET result = $2::jsonb, result_expires_at = $3::bigint, expires_at = $3::bigint WHERE state = $1`,
    state, JSON.stringify(payload), String(resultExpires),
  );
}

async function getVkResult(state: string): Promise<{ outcome: VkCallbackOutcome; returnHost: string; expires: number } | null> {
  await ensureVkStore();
  const rows: any[] = await platformPrisma.$queryRawUnsafe(
    `SELECT result, result_expires_at FROM vk_id_oauth_sessions WHERE state = $1`, state,
  );
  const row = rows?.[0];
  if (!row || !row.result) return null;
  const r = row.result as any;
  return { outcome: r as VkCallbackOutcome, returnHost: typeof r.returnHost === 'string' ? r.returnHost : '', expires: Number(row.result_expires_at) };
}

/**
 * fetch с ретраями для вызовов id.vk.ru: кратковременные сетевые сбои
 * (ECONNREFUSED при перезапуске сетевых сервисов сервера) не должны срывать вход.
 * 3 попытки, задержка 800/1600 мс, таймаут каждой — 20 с.
 */
async function vkFetchWithRetry(url: string, init: RequestInit, attempt = 0): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (attempt < 2) {
      const delay = 800 * (attempt + 1);
      console.warn(`[VK ID Auth] fetch failed (попытка ${attempt + 1}/3):`, err?.cause?.code || err?.name || err?.message, `— повтор через ${delay} мс`);
      await new Promise((r) => setTimeout(r, delay));
      return vkFetchWithRetry(url, init, attempt + 1);
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

// Дедупликация callback: параллельные дубли внутри процесса ждут общий промис,
// дубли между процессами/после рестарта получают сохранённый в PostgreSQL итог.

router.get('/config', async (_req, res) => {
  const cfg = await getAuthConfig();
  if (!cfg.appId) {
    return res.status(500).json({ error: 'VK ID not configured' });
  }
  res.json({ appId: parseInt(cfg.appId, 10), redirectUri: cfg.redirectUri, active: cfg.isActive });
});

async function downloadVkAvatar(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    const declaredSize = Number(res.headers.get('content-length') || 0);
    if (!res.ok || declaredSize > 5 * 1024 * 1024 || !(res.headers.get('content-type') || '').startsWith('image/')) {
      console.error('[VK Avatar Download] HTTP', res.status, url);
      return null;
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > 5 * 1024 * 1024) return null;
    const rawExt = path.extname(new URL(url).pathname).toLowerCase();
    const ext = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(rawExt) ? rawExt : '.jpg';
    const filename = `${randomUUID()}${ext}`;
    const avatarsDir = path.join(uploadsRoot(), 'avatars', 'users');
    fs.mkdirSync(avatarsDir, { recursive: true });
    const filepath = path.join(avatarsDir, filename);
    fs.writeFileSync(filepath, Buffer.from(buffer));
    console.log('[VK Avatar Download] saved to', filepath);
    return `${tenantUploadPrefix() || '/uploads'}/avatars/users/${filename}`;
  } catch (err) {
    console.error('[VK Avatar Download] Error:', err);
    return null;
  }
}

// Размер приветственного бонуса за ПЕРВЫЙ вход через VK (только для вновь созданного пользователя).
export const VK_SIGNUP_BONUS_AMOUNT = 100;
const VK_SIGNUP_BONUS_COMMENT = 'Бонус за первый вход через VK';

// Начисляет 100 баллов на кошелёк баллов (contact_wallets + wallet_transactions reason='bonus').
// Строго идемпотентно: транзакционный advisory-lock по userId и проверка уже созданной операции
// защищают от двойного начисления при параллельных запросах. Контакт кошелька привязывается к userId.
export async function grantNewVkUserBonus(userId: string): Promise<number> {
  if (!userId) return 0;
  return prisma.$transaction(async (tx: any) => {
    await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text', userId);

    let contact = await tx.contact.findFirst({ where: { userId } });
    if (!contact) {
      const u = await tx.user.findUnique({ where: { id: userId } });
      if (!u) return 0;
      contact = await tx.contact.create({
        data: {
          name: u.name || u.email || 'Пользователь',
          email: u.email || null,
          emails: u.email ? [u.email] : [],
          userId: u.id,
        } as any,
      });
    }
    // Повторная проверка по уже найденному контакту внутри той же транзакции
    const alreadyForContact = await tx.walletTransaction.findFirst({
      where: { contactId: contact.id, reason: 'bonus', comment: VK_SIGNUP_BONUS_COMMENT },
      select: { id: true },
    });
    if (alreadyForContact) return 0;

    await tx.contactWallet.upsert({
      where: { contactId: contact.id },
      create: { contactId: contact.id, balance: VK_SIGNUP_BONUS_AMOUNT },
      update: { balance: { increment: VK_SIGNUP_BONUS_AMOUNT } },
    });
    await tx.walletTransaction.create({
      data: { contactId: contact.id, amount: VK_SIGNUP_BONUS_AMOUNT, reason: 'bonus', comment: VK_SIGNUP_BONUS_COMMENT },
    });
    return VK_SIGNUP_BONUS_AMOUNT;
  }, { timeout: 15000 });
}

/**
 * Обмен кода VK ID на access token + поиск/создание пользователя CRM.
 * Общая логика для POST /id-auth (legacy, verifier с клиента) и GET /callback
 * (серверный PKCE, verifier из vkIdSessions).
 */
async function completeVkIdAuth(code: string, deviceId: string, state: string, codeVerifier: string, savedCfg?: { appId?: string; redirectUri?: string }) {
  const liveCfg = await getAuthConfig();
  // redirect_uri при обмене кода обязан совпадать с тем, что был в authorize-запросе.
  const cfg = savedCfg ? { ...liveCfg, appId: savedCfg.appId || liveCfg.appId, redirectUri: savedCfg.redirectUri || liveCfg.redirectUri } : liveCfg;
  if (!cfg.isActive) return { ok: false as const, errorKey: 'disabled' as const, message: 'Вход через VK ID отключён администратором' };
  const tokenRes = await vkFetchWithRetry('https://id.vk.ru/oauth2/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: cfg.appId,
      device_id: deviceId,
      state,
      redirect_uri: cfg.redirectUri,
      code_verifier: codeVerifier,
    }),
  });
  const tokenData: any = await tokenRes.json();
  if (tokenData.error) {
    console.error('[VK ID Auth] Token exchange error:', tokenData);
    return { ok: false as const, errorKey: 'server_error' as const, message: `VK ID error: ${tokenData.error_description || tokenData.error}` };
  }

  const { access_token, user_id, email } = tokenData;
  if (!access_token || !user_id) {
    return { ok: false as const, errorKey: 'no_token' as const, message: 'Failed to obtain access token from VK ID' };
  }

  const userRes = await vkFetchWithRetry('https://id.vk.ru/oauth2/user_info', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Bearer ${access_token}`,
    },
    body: new URLSearchParams({ client_id: cfg.appId }),
  });
  const userData: any = await userRes.json();
  // Не пишем персональные данные VK в серверный журнал.

  if (userData.error) {
    console.error('[VK ID Auth] User info error:', userData);
    return { ok: false as const, errorKey: 'user_info_error' as const, message: `VK ID user info error: ${userData.error_description || userData.error}` };
  }

  const vkUser = userData.user;
  if (!vkUser) {
    return { ok: false as const, errorKey: 'user_info_error' as const, message: 'VK ID user not found' };
  }

  const vkEmail = email || `${user_id}@vk.ru`;
  const vkName = `${vkUser.first_name || ''} ${vkUser.last_name || ''}`.trim() || 'VK User';
  const vkAvatarUrl = vkUser.avatar || null;

  console.log('[VK ID Auth] vkAvatarUrl from VK:', vkAvatarUrl);

  // Download avatar to local server so it works reliably
  let localAvatarPath: string | null = null;
  if (vkAvatarUrl) {
    localAvatarPath = await downloadVkAvatar(vkAvatarUrl);
    console.log('[VK ID Auth] localAvatarPath:', localAvatarPath);
  }

  let user = await prisma.user.findFirst({ where: { email: vkEmail }, include: { role: { select: { name: true } } } });

  const isNewUser = !user;
  if (!user) {
    const bcryptMod = await import('bcryptjs');
    const bcryptLib = (bcryptMod as any).default || bcryptMod;
    const randomPassword = await bcryptLib.hash(
      Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
      10
    );
    // Роль по умолчанию (флаг «Роль по умолчанию» в настройках ролей), если задана
    const defaultRole = await prisma.role.findFirst({ where: { isDefault: true }, orderBy: { sortOrder: 'asc' } });
    user = await prisma.user.create({
      data: {
        email: vkEmail,
        password: randomPassword,
        name: vkName,
        avatar: localAvatarPath,
        roleId: defaultRole?.id || null,
      },
      include: { role: { select: { name: true } } },
    });
  } else if ((!user.avatar || user.avatar.startsWith('http')) && localAvatarPath) {
    // Update avatar if missing or still using external URL
    user = await prisma.user.update({
      where: { id: user.id },
      data: { avatar: localAvatarPath },
      include: { role: { select: { name: true } } },
    });
  }

  const roleName = user.role?.name || 'user';
  const token = jwt.sign(
    { id: user.id, email: user.email, role: roleName },
    JWT_SECRET,
    { expiresIn: '7d' }
  );

  // Бонус 100 баллов — только новому аккаунту, который создал этот самый первый вход через VK.
  // Ошибка начисления бонуса не должна ломать сам вход пользователя.
  let bonusAmount = 0;
  if (isNewUser) {
    try {
      bonusAmount = await grantNewVkUserBonus(user.id);
    } catch (e: any) {
      console.error('[vk-bonus] grant error:', e?.message || e);
    }
  }

  return {
    ok: true as const,
    token,
    bonusAmount,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: roleName,
      roleId: user.roleId,
      avatar: user.avatar,
    },
  };
}

/**
 * GET /api/vk/login-url
 * Старт серверного VK ID OAuth: возвращает URL для редиректа на id.vk.ru.
 * code_verifier хранится на сервере (привязан к state), на устройство не передаётся.
 */
router.get('/login-url', rejectBlockedIp, rateLimit({ prefix: 'vk-login-url', windowMs: 15 * 60_000, max: 30 }), async (req, res) => {
  try {
    const cfg = await getAuthConfig();
    if (!cfg.isActive) return res.status(403).json({ error: 'Вход через VK ID отключён' });
    if (!cfg.appId) {
      return res.status(400).json({ error: 'VK ID not configured' });
    }
    // Хост, с которого начат вход: после callback вернём пользователя на него,
    // а не на главный домен (redirect_uri фиксирован в настройках VK ID). Иначе
    // токен попадал в localStorage welans.cc, тенантский поддомен оставался
    // без сессии и вход «зацикливался» на странице логина тенанта.
    // Валидация строгая — только welans.cc и его поддомены, против open-redirect.
    let returnHost = '';
    const rawHost = typeof req.query.host === 'string' ? req.query.host : '';
    if (rawHost) {
      try {
        const u = new URL(rawHost);
        // Разрешены welans.cc/поддомены и точный текущий хост запроса (кастомный домен тенанта) — против open redirect
        if (u.protocol === 'https:' && (u.hostname === 'welans.cc' || u.hostname.endsWith('.welans.cc') || u.hostname === req.hostname)) {
          returnHost = u.origin;
        }
      } catch { /* некорректный URL — вход без возврата на хост */ }
    }
    // Фолбэк: если клиент не передал host (или он не прошёл проверку), возвращаем
    // на хост самого запроса login-url — иначе callback уводил на чужой домен.
    if (!returnHost) {
      const reqHost = String(req.hostname || '').toLowerCase();
      if (reqHost && !/^\d+\.\d+\.\d+\.\d+$/.test(reqHost) && reqHost !== 'localhost') {
        returnHost = `https://${reqHost}`;
      }
    }
    // Приглашение в групповой чат: после OAuth вернём посетителя на /join/<invite>, а не на главную CRM
    let inviteCode = '';
    const rawInvite = typeof req.query.invite === 'string' ? req.query.invite.trim() : '';
    if (rawInvite) {
      const invChatId = verifyInviteCode(rawInvite);
      if (!invChatId) return res.status(400).json({ error: 'Некорректная ссылка приглашения' });
      const invChat = await prisma.chat.findUnique({ where: { id: invChatId }, select: { type: true } });
      if (!invChat || invChat.type !== 'group') return res.status(400).json({ error: 'Приглашение в групповой чат не найдено' });
      inviteCode = rawInvite;
    }
    const state = randomUUID();
    const deviceId = randomUUID();
    const verifier = randomBytes(32).toString('base64url');
    const t = currentTenant();
    await saveVkSession(state, {
      verifier,
      ...(returnHost ? { returnHost } : {}),
      ...(inviteCode ? { inviteCode } : {}),
      appId: cfg.appId,
      redirectUri: cfg.redirectUri,
      ...(t ? { tenant: t } : {}),
    });
    cleanupVkStore();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const params = new URLSearchParams({
      client_id: cfg.appId,
      redirect_uri: cfg.redirectUri,
      response_type: 'code',
      state,
      device_id: deviceId,
      scope: 'email',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      // принудительно показываем форму согласия: без неё VK ID в цикле редиректит
      // уже авторизованного пользователя при повторном запросе (страница бесконечно
      // обновляется) — тот же фикс, что и в market-auth
      prompt: 'consent',
    });
    res.json({ url: `https://id.vk.ru/authorize?${params.toString()}` });
  } catch (err: any) {
    console.error('[VK Login URL Error]', err);
    res.status(500).json({ error: err.message || 'Failed to build VK auth URL' });
  }
});

/**
 * POST /api/vk/id-auth
 * Legacy-вариант: обмен кода на токен с code_verifier с клиента.
 * Новый клиент ходит через GET /login-url → GET /callback.
 */
router.post('/id-auth', rejectBlockedIp, rateLimit({ prefix: 'vk-id-auth', windowMs: 15 * 60_000, max: 30 }), async (req, res) => {
  try {
    const { code, device_id, state, code_verifier } = req.body;
    if (!code || !device_id || !state || !code_verifier) {
      return res.status(400).json({ error: 'Missing code, device_id, state or code_verifier' });
    }

    const result = await completeVkIdAuth(code, device_id, state, code_verifier);
    if (!result.ok) {
      return res.status(400).json({ error: result.message });
    }
    await recordAuthEvent(req, { login: result.user.email, userId: result.user.id, authMethod: 'vk-id' });
    res.json({ token: result.token, user: result.user, bonusAmount: result.bonusAmount || 0 });
  } catch (err: any) {
    console.error('[VK ID Auth Error]', err);
    const isTimeout = err.name === 'AbortError' || err.name === 'ConnectTimeoutError' ||
                      err.message?.includes('timeout') || err.message?.includes('ETIMEDOUT') ||
                      err.cause?.name === 'ConnectTimeoutError' || err.cause?.code === 'ETIMEDOUT';
    if (isTimeout) {
      return res.status(503).json({ error: 'VK ID сервер временно недоступен. Попробуйте ещё раз.' });
    }
    res.status(500).json({ error: err.message || 'VK ID auth failed' });
  }
});

router.get('/callback', rejectBlockedIp, rateLimit({ prefix: 'vk-callback', windowMs: 15 * 60_000, max: 60 }), async (req: Request, res: Response) => {
  try {
    const { code, device_id, state, error, error_description } = req.query as Record<string, string | undefined>;
    const stateKey = typeof state === 'string' ? state : '';

    // Поздний/повторный дубль callback: переиспользуем сохранённый в БД итог.
    if (stateKey) {
      const cached = await getVkResult(stateKey).catch(() => null);
      if (cached) {
        if (cached.expires > Date.now() && cached.outcome.redirect) {
          return res.redirect(cached.outcome.redirect);
        }
        return res.redirect(`${cached.returnHost || ''}/?vk_error=invalid_state`);
      }
    }

    if (error) {
      console.warn('[VK Callback] VK ID error:', error, error_description || '');
      return res.redirect(`/?vk_error=${error === 'access_denied' ? 'access_denied' : 'server_error'}`);
    }
    if (!code || !device_id || !stateKey) {
      console.error('[VK Callback] Missing params:', req.query);
      return res.redirect('/?vk_error=missing_params');
    }

    const pending = pendingVkCallbacks.get(stateKey);
    if (pending) {
      try { return res.redirect((await pending).redirect); }
      catch { return res.redirect('/?vk_error=server_error'); }
    }

    const session = await getVkSession(stateKey);
    if (!session) {
      console.error('[VK Callback] Unknown state:', stateKey);
      return res.redirect('/?vk_error=invalid_state');
    }

    const origin = session.returnHost || '';
    const invTarget = session.inviteCode ? `${origin}/join/${session.inviteCode}` : null;
    const errorTarget = (errKey: string) => invTarget ? `${invTarget}?vk_error=${errKey}` : `${origin}/?vk_error=${errKey}`;
    const tInfo: TenantInfo = session.tenant || {
      id: 'main', slug: 'main', name: 'WeCRM',
      dbName: (process.env.DATABASE_URL || '').match(/^[a-z]+:\/\/[^/]+\/([^/?]+)/)?.[1] || 'wecrm',
      status: 'active', isMain: true,
    };

    const execPromise = (async (): Promise<VkCallbackOutcome> => {
      // Поиск/создание пользователя, аватар и бонус — строго в БД того тенанта,
      // где начали вход, независимо от Host callback-запроса.
      const result = await withTenant(tInfo, () =>
        completeVkIdAuth(code as string, device_id as string, stateKey, session.verifier, { appId: session.appId, redirectUri: session.redirectUri })
      );
      if (!result.ok) {
        // Ошибку (например, кратковременный сетевой таймаут VK) НЕ кэшируем — повторный
        // запрос того же callback пока жив code сможет успешно повторить обмен.
        return { redirect: errorTarget(result.errorKey) };
      }
      await withTenant(tInfo, () => recordAuthEvent(req, { login: result.user.email, userId: result.user.id, authMethod: 'vk-id' })).catch(() => {});
      const bonusQ = result.bonusAmount > 0 ? `&vk_bonus=${result.bonusAmount}` : '';
      const targetWithQ = invTarget ? `${invTarget}?vk_state=${stateKey}${bonusQ}` : `${origin}/?vk_state=${stateKey}${bonusQ}`;
      const redirect = `${targetWithQ}#vk_token=${result.token}`;
      const outcome: VkCallbackOutcome = { redirect, token: result.token, user: result.user, bonusAmount: result.bonusAmount };
      // Сохраняем итог ДО ответа браузеру — /exchange читает его из PostgreSQL.
      await saveVkResult(stateKey, outcome, origin).catch((e) => console.error('[VK Callback] save result error:', e?.message || e));
      return outcome;
    })();

    pendingVkCallbacks.set(stateKey, execPromise);
    try {
      return res.redirect((await execPromise).redirect);
    } finally {
      pendingVkCallbacks.delete(stateKey);
    }
  } catch (err: any) {
    console.error('[VK Callback Error]', err);
    res.redirect('/?vk_error=server_error');
  }
});

/**
 * POST /api/vk/exchange
 * Обмен state (из ?vk_state= после callback) на JWT. Результат хранится в
 * PostgreSQL 10 минут и доступен любому backend-контейнеру (blue/green, рестарт).
 */
router.post('/exchange', rejectBlockedIp, rateLimit({ prefix: 'vk-exchange', windowMs: 15 * 60_000, max: 30 }), async (req: Request, res: Response) => {
  const state = typeof req.body?.state === 'string' ? req.body.state : '';
  if (!state) return res.status(400).json({ error: 'Missing state' });
  try {
    const found = await getVkResult(state);
    if (!found || found.expires < Date.now() || !found.outcome.token) {
      return res.status(410).json({ error: 'Сессия входа устарела. Попробуйте ещё раз.' });
    }
    res.json({ token: found.outcome.token, user: found.outcome.user, bonusAmount: found.outcome.bonusAmount || 0 });
  } catch (e: any) {
    console.error('[VK Exchange Error]', e?.message || e);
    res.status(503).json({ error: 'Временная ошибка сервера. Попробуйте ещё раз.' });
  }
});

router.get('/status', async (_req, res) => {
  const cfg = await getAuthConfig();
  res.json({
    configured: !!(cfg.appId && cfg.clientSecret),
    clientId: cfg.appId ? `${cfg.appId.slice(0, 4)}...` : null,
  });
});

pinTenantContext(router);

export default router;
