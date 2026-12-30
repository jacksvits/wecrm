import express from 'express';
// BigInt (ozonProductId) должен сериализоваться в JSON как строка
(BigInt.prototype as any).toJSON = function () { return this.toString(); };
import cors from 'cors';
import compression from 'compression';
import dotenv from 'dotenv';
import http from 'http';
import { Router } from 'express';
import { subscribeClient, getActiveConnections } from './lib/events.js';
import { authMiddleware } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import taskRoutes from './routes/tasks.js';
import contactRoutes from './routes/contacts.js';
import contactAccessRoutes from './routes/contact-accesses.js';
import agentRoutes from './routes/agent.js';
import clientDeviceRoutes from './routes/client-devices.js';
import downloadRoutes from './routes/downloads.js';
import dealRoutes from './routes/deals.js';
import projectRoutes from './routes/projects.js';
import dashboardRoutes from './routes/dashboard.js';
import userRoutes from './routes/users.js';
import profileRoutes from './routes/profile.js';
import soundSettingsRoutes from './routes/sound-settings.js';
import roleRoutes from './routes/roles.js';
import statusRoutes from './routes/statuses.js';
import emailSettingsRoutes from './routes/email-settings.js';
import emailFilterRoutes from './routes/email-filters.js';
import mailRoutes from './routes/mail.js';
import menuBadgesRoutes from './routes/menu-badges.js';
import commentRoutes from './routes/comments.js';
import pushRoutes from './routes/push.js';
import notificationRoutes from './routes/notifications.js';
import chatRoutes, { supportTokenRouter } from './routes/chat.js';
import fs from 'fs';
import path from 'path';
import platformSupportRoutes, { platformSupportNotifyRouter } from './routes/platform-support.js';
import supportChatRoutes from './routes/support-chat.js';
import uploadRoutes from './routes/uploads.js';
import stickerRoutes from './routes/stickers.js';
import groupInvitePublicRoutes from './routes/chat-invite.js';
import newsRoutes from './routes/news.js';
import telephonyRoutes from './routes/telephony.js';
import vkAuthRoutes from './routes/vk-auth.js';
import referralRoutes from './routes/referral.js';
import vkMarketRoutes from './routes/vk-market.js';
import vkCommunityRoutes from './routes/vk-community.js';
import vkAuthSettingsRoutes from './routes/vk-auth-settings.js';
import vkMarketSettingsRoutes from './routes/vk-market-settings.js';
import avitoSettingsRoutes from './routes/avito-settings.js';
import avitoFeedRoutes from './routes/avito-feed.js';
import avitoMessagesSettingsRoutes from './routes/avito-messages-settings.js';
import dromBazaPluginRouter from './routes/drom-baza-plugin.js';
import yandexMarketSettingsRoutes from './routes/yandex-market-settings.js';
import rssSettingsRoutes from './routes/rss-settings.js';
import yandexMetrikaRoutes from './routes/yandex-metrika.js';
import vkCommunitySettingsRoutes from './routes/vk-community-settings.js';
import maxRoutes from './routes/max.js';
import telegramRoutes from './routes/telegram.js';
import telegramClientRoutes from './routes/telegram-client.js';
import { initTelegramListeners } from './lib/telegram-listener.js';
import vpnRoutes, { syncVpnConfigOnStartup } from './routes/vpn.js';
import yandexRoutes from './routes/yandex.js';
import dgisRoutes from './routes/dgis.js';
import begetRoutes from './routes/beget.js';
import tochkaRoutes from './routes/tochka.js';
import pskovlineRoutes from './routes/pskovline.js';
import cameraRoutes from './routes/camera.js';
import taskFinanceRoutes from './routes/task-finances.js';
import accountingRoutes from './routes/accounting.js';
import contactTypeRoutes from './routes/contact-types.js';
import contactCustomFieldRoutes from './routes/contact-custom-fields.js';
import contactAccessDirectionRoutes from './routes/contact-access-directions.js';
import deviceTypeRoutes from './routes/device-types.js';
import accessDirectionFieldRoutes from './routes/access-direction-fields.js';
import contactDataGroupRoutes from './routes/contact-data-groups.js';
import filesRoutes from './routes/files.js';
import notesRouter from './routes/notes.js';
import productsRoutes from './routes/products.js';
import stockDocsRoutes from './routes/stock-docs.js';
import { labelTemplateRoutes, labelPrintRoutes } from './routes/labels.js';
import favoritesRoutes from './routes/favorites.js';
import promoBlockRoutes from './routes/promo-blocks.js';
import adBlockRoutes from './routes/ad-blocks.js';
import loginSlideRoutes from './routes/login-slides.js';
import reservationsRoutes from './routes/reservations.js';
import salesRoutes from './routes/sales.js';
import numberPrefixesRoutes from './routes/number-prefixes.js';
import subscriptionRoutes from './routes/subscriptions.js';
import portalRoutes from './routes/portal.js';
import reminderRoutes from './routes/reminders.js';
import { setupPushWs } from './routes/push-ws.js';
import { setupCallsWs } from './routes/calls-ws.js';
import callRoutes from './routes/calls.js';
import brandingRoutes from './routes/branding.js';
import integrationsRoutes from './routes/integrations.js';
import begetSettingsRoutes from './routes/beget-settings.js';
import pskovlinePluginRoutes from './routes/pskovline-plugin.js';
import tochkaPluginRoutes from './routes/tochka-plugin.js';
import tochkaAcquiringRoutes from './routes/tochka-acquiring.js';
import onecPluginRoutes from './routes/onec-plugin.js';
import diadocPluginRoutes from './routes/diadoc-plugin.js';
import cdekPluginRoutes from './routes/cdek-plugin.js';
import cdekRoutes from './routes/cdek.js';
import wordpressPluginRoutes from './routes/wordpress-plugin.js';
import wordpressRoutes from './routes/wordpress.js';
import { startWordpressWorker } from './lib/wordpress-worker.js';
import ozonPluginRoutes from './routes/ozon-plugin.js';
import wbPluginRoutes from './routes/wb-plugin.js';
import hikvisionPluginRoutes from './routes/hikvision-plugin.js';
import tapoPluginRouter from './routes/tapo-plugin.js';
import computerPluginRouter from './routes/computer-plugin.js';
import handlerSettingsRoutes from './routes/handler-settings.js';
import seoSettingsRoutes from './routes/seo-settings.js';
import requisitesRoutes from './routes/requisites.js';
import publicSeoRoutes from './routes/public-seo.js';
import pwaRoutes from './routes/pwa.js';
import autoReplySettingsRoutes from './routes/auto-reply-settings.js';
import legalRoutes from './routes/legal.js';
import menuLinksRoutes from './routes/menu-links.js';
import headerMenuLinksRoutes from './routes/header-menu-links.js';
import securityRoutes from './routes/security.js';
import publicFeedbackRoutes from './routes/public-feedback.js';
import publicTaskStatusRoutes from './routes/public-task-status.js';
import discountRoutes from './routes/discounts.js';
import walletRoutes from './routes/wallet.js';
import vitrinePublicRoutes from './routes/vitrine-public.js';
import { startTranscriptionWorker } from './lib/transcribe.js';
import platformRoutes from './routes/platform.js';
import helpRoutes from './routes/help.js';
import scheduleRoutes from './routes/schedule.js';
import tenantSupportRoutes from './routes/tenant-support.js';
import { tenantMiddleware } from './middleware/tenant.js';
import { runTenantLoops } from './lib/tenant-loop.js';
import { apiFloodLimit, getClientIp, rateLimit } from './lib/security.js';
import { rejectBlockedIp } from './lib/ip-access.js';
dotenv.config();

const app = express();
app.disable('x-powered-by');
const PORT = process.env.PORT || 4000;

// Базовые security-заголовки для API и отдаваемых файлов.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  next();
});
app.use(compression());
// CORS: основной домен, все поддомены платформы (*.welans.cc) и локальные адреса для разработки
const allowedOrigins = ['https://welans.cc', 'http://localhost:3000', 'http://localhost:5173'];
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // curl/мобильные приложения
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (allowedOrigins.includes(origin) || host === 'welans.cc' || host.endsWith('.welans.cc')) {
        return callback(null, true);
      }
    } catch { /* некорректный Origin — отклоняем */ }
    callback(null, false);
  },
}));
// Мультитенантность: определяем организацию по поддомену (Host) до всех /api-роутов
app.use('/avito-feed', tenantMiddleware);
app.use('/avito-feed', avitoFeedRoutes);
app.use('/api', tenantMiddleware);
app.use('/api', apiFloodLimit());
// Отключить кэширование для всех API-ответов
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// --- Пользователи онлайн (для виджета «Глобус» и счётчиков): скользящее окно 5 минут ---
// Ключ — хост + хэш(IP + User-Agent); координаты — только город (округление ~11 км), IP-геолокация через ipwho.is (без ключа, rate-limit 1 запрос/с)
import crypto from 'crypto';
const ONLINE_WINDOW_MS = 5 * 60 * 1000;
interface Presence { t: number; host: string; ip: string; lat: number | null; lng: number | null }
const onlinePresence = new Map<string, Presence>();
const geoCache = new Map<string, { lat: number; lng: number } | null>();
const geoQueue: string[] = [];
let geoInFlight = false;

function presenceKey(req: express.Request): string {
  const ip = ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const ua = (req.headers['user-agent'] as string) || '';
  return crypto.createHash('md5').update(ip + '|' + ua).digest('hex').slice(0, 16);
}
function clientIp(req: express.Request): string {
  return ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim() || req.socket.remoteAddress || '';
}
function isPrivateIp(ip: string): boolean {
  return /^(10\.|192\.168\.|127\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|::1|localhost|fc|fd|fe80)/i.test(ip);
}
async function geoWorker() {
  if (geoInFlight) return;
  const ip = geoQueue.shift();
  if (!ip) return;
  geoInFlight = true;
  try {
    const r = await fetch(`https://ipwho.is/${ip}?fields=success,latitude,longitude`);
    const d: any = await r.json();
    if (d && d.success && typeof d.latitude === 'number' && typeof d.longitude === 'number') {
      geoCache.set(ip, { lat: Math.round(d.latitude * 10) / 10, lng: Math.round(d.longitude * 10) / 10 });
    } else {
      geoCache.set(ip, null);
    }
  } catch { geoCache.set(ip, null); }
  geoInFlight = false;
}
setInterval(geoWorker, 1100).unref();

app.use('/api', (req, _res, next) => {
  if (req.method === 'GET') {
    const host = (req.headers.host as string) || 'unknown';
    const ip = clientIp(req);
    const key = presenceKey(req);
    const prev = onlinePresence.get(key);
    onlinePresence.set(key, { t: Date.now(), host, ip, lat: prev?.lat ?? null, lng: prev?.lng ?? null });
    if (!geoCache.has(ip) && !geoQueue.includes(ip) && !isPrivateIp(ip)) geoQueue.push(ip);
  }
  next();
});
setInterval(() => {
  const cutoff = Date.now() - ONLINE_WINDOW_MS;
  for (const [k, v] of onlinePresence) if (v.t < cutoff) onlinePresence.delete(k);
}, 60 * 1000).unref();

// Публичный счётчик онлайн-пользователей (посетители и пользователи всех сайтов) + точки для глобуса
app.get('/api/online-users', (_req, res) => {
  const cutoff = Date.now() - ONLINE_WINDOW_MS;
  const perHost: Record<string, number> = {};
  const points: { lat: number; lng: number }[] = [];
  for (const [, v] of onlinePresence) {
    if (v.t < cutoff) continue;
    perHost[v.host] = (perHost[v.host] || 0) + 1;
    const geo = geoCache.get(v.ip);
    if (geo) { v.lat = geo.lat; v.lng = geo.lng; }
    if (v.lat != null && v.lng != null) points.push({ lat: v.lat, lng: v.lng });
  }
  res.json({ total: Object.values(perHost).reduce((a: number, b: number) => a + b, 0), perHost, points, windowSec: ONLINE_WINDOW_MS / 1000 });
});
app.use('/api/tochka-acquiring/webhook', express.text({ type: () => true, limit: '64kb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use('/api', rejectBlockedIp);
// Приём клиентских JS-ошибок (ErrorBoundary / сбой ленивых чанков) в серверный журнал
app.post('/api/client-error', rateLimit({ prefix: 'client-error', windowMs: 60_000, max: 20 }), (req, res) => {
  const message = String(req.body?.message || '').slice(0, 500);
  const stack = String(req.body?.stack || '').slice(0, 3000);
  const extra = String(req.body?.extra || '').slice(0, 2000);
  const url = String(req.body?.url || '').slice(0, 500);
  const userAgent = String(req.body?.userAgent || req.headers['user-agent'] || '').slice(0, 300);
  console.error('[client-error]', JSON.stringify({ ip: getClientIp(req), url, message, stack, extra, userAgent }));
  res.status(204).end();
});
// NFS смонтирован целиком: каталог backup содержит SQL-дампы и не должен
// попадать в публичную статическую раздачу ни под каким URL.
const denyPrivateStorage = (req: express.Request, res: express.Response, next: express.NextFunction) => {
  let pathname = req.path;
  try { pathname = decodeURIComponent(pathname); } catch { return res.status(400).end(); }
  if (/(^|\/)backup(?:\/|$)/i.test(pathname)) return res.status(404).end();
  next();
};
app.use('/uploads', denyPrivateStorage, express.static('/app/uploads'));
app.use('/uploads/avatars', denyPrivateStorage, express.static('/app/uploads/avatars'));
app.use('/tenants', denyPrivateStorage, express.static('/app/tenants'));

app.get('/api/events', authMiddleware, (req, res) => {
  const user = (req as any).user;
  const channelsParam = req.query.channels as string | undefined;
  const channels = channelsParam ? channelsParam.split(',') : ['*'];
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  // Отключаем сжатие для SSE-стрима, иначе middleware compression буферизует
  // весь поток и события не доходят до клиента до разрыва соединения
  res.setHeader('Content-Encoding', 'identity');
  res.flushHeaders();
  const sendEvent = (payload: Record<string, any>) => {
    res.write('data: ' + JSON.stringify(payload) + '\n\n');
    // Принудительный сброс буфера compression после каждой записи
    (res as any).flush?.();
  };
  sendEvent({ type: 'connected', userId: user?.id, channels, timestamp: new Date().toISOString() });
  const clientId = subscribeClient(res, channels, user?.id || 'anonymous');
  const pingInterval = setInterval(() => {
    try { res.write(':ping\n\n'); (res as any).flush?.(); } catch { clearInterval(pingInterval); }
  }, 30000);
  req.on('close', () => { clearInterval(pingInterval); });
});

app.use('/api/platform', platformRoutes);
app.use('/api/help', helpRoutes);
app.use('/api/schedule', scheduleRoutes);
app.use('/api/tenant-support', tenantSupportRoutes);
app.use('/api/public/chat-invite', groupInvitePublicRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/contact-types', contactTypeRoutes);
app.use('/api/contact-custom-fields', contactCustomFieldRoutes);
app.use('/api/contact-access-directions', contactAccessDirectionRoutes);
app.use('/api/device-types', deviceTypeRoutes);
app.use('/api/access-direction-fields', accessDirectionFieldRoutes);
app.use('/api/contact-data-groups', contactDataGroupRoutes);
// Бухгалтерия по почте: документы, правила, сверка с банком
app.use('/api/accounting', accountingRoutes);
app.use('/api/tasks', taskFinanceRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/contacts', contactRoutes);
// Windows-агент «Устройства клиентов»: отчёты без user-auth (по contactKey+deviceKey+token)
app.use('/api/agent', agentRoutes);
app.use('/api/client-devices', clientDeviceRoutes);
app.use('/api/downloads', downloadRoutes);
app.use('/api/contact-accesses', contactAccessRoutes);
app.use('/api/deals', dealRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/users', userRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/referral', referralRoutes);
app.use('/api/sound-settings', soundSettingsRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/statuses', statusRoutes);
app.use('/api/email-settings', emailSettingsRoutes);
app.use('/api/email-filters', emailFilterRoutes);
app.use('/api/mail', mailRoutes);
app.use('/api/menu-badges', menuBadgesRoutes);
app.use('/api/tasks', commentRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/notifications', notificationRoutes);
// Служебный доступ платформы к чату поддержки (общий токен, без сессии) — раньше сессионного роутера
app.use('/api/chat', supportTokenRouter);
app.use('/api/chat', chatRoutes);
// Публичные иконки тенантов (ПЕРЕД notify-роутером: его router.use с
// проверкой общего токена отвечал 401 на всём префиксе /api/platform-support,
// а браузерный <img> не может отправить ни сессию, ни токен)
app.get('/api/tenant-icon/:slug.png', (req, res) => {
  const slug = String(req.params.slug || '').replace(/\.png$/i, '').replace(/[^a-z0-9-]/gi, '');
  const file = path.join('/app/tenants', slug, 'branding', 'icon-192x192.png');
  if (!slug || !fs.existsSync(file)) { res.status(404).end(); return; }
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(file).pipe(res);
});
// Уведомления tenant'ов о новых обращениях (общий токен, без сессии)
app.use('/api/platform-support', platformSupportNotifyRouter);
// Админка платформы: прокси в чаты поддержки организаций
app.use('/api/platform-support', platformSupportRoutes);
app.use('/api/support-chat', supportChatRoutes);
app.use('/api/uploads', uploadRoutes);
app.use('/api/stickers', stickerRoutes);
app.use('/api/news', newsRoutes);
app.use('/api/telephony', telephonyRoutes);
// Плагины ВК: публичные пути /api/vk/* прежние (заданы в настройках приложений VK),
// настройки — отдельные роуты для каждого плагина
app.use('/api/vk', vkAuthRoutes);
app.use('/api/vk', vkMarketRoutes);
app.use('/api/vk', vkCommunityRoutes);
app.use('/api/vk-auth-settings', vkAuthSettingsRoutes);
app.use('/api/vk-market-settings', vkMarketSettingsRoutes);
app.use('/api/avito-settings', avitoSettingsRoutes);
app.use('/api/avito-messages-settings', avitoMessagesSettingsRoutes);
app.use('/api/drom-baza-plugin', dromBazaPluginRouter);
app.use('/api/yandex-market-settings', yandexMarketSettingsRoutes);
app.use('/api/rss-settings', rssSettingsRoutes);
app.use('/api/yandex-metrika', yandexMetrikaRoutes);
app.use('/api/vk-community-settings', vkCommunitySettingsRoutes);
app.use('/api/max', maxRoutes);
app.use('/api/telegram', telegramRoutes);
app.use('/api/telegram-client', telegramClientRoutes);
app.use('/api/vpn', vpnRoutes);
// Если плагин «Прокси через VPN» активен — синхронизируем конфиг sing-box
syncVpnConfigOnStartup();
// Входящие сообщения Telegram забираем опросом (webhook недоступен для DC Telegram)
// Поллер запускается per-tenant внутри tenant-циклов (см. lib/tenant-loop.ts)
app.use('/api/beget', begetRoutes);
app.use('/api/tochka', tochkaRoutes);
app.use('/api/pskovline', pskovlineRoutes);
app.use('/api/cdek-plugin', cdekPluginRoutes);
app.use('/api/cdek', cdekRoutes);
app.use('/api/wordpress-plugin', wordpressPluginRoutes);
app.use('/api/wordpress', wordpressRoutes);
app.use('/api/camera', cameraRoutes);
app.use('/api/files', filesRoutes);
app.use('/api/notes', notesRouter);
app.use('/api/products', productsRoutes);
app.use('/api/stock-docs', stockDocsRoutes);
app.use('/api/label-templates', labelTemplateRoutes);
app.use('/api/labels', labelPrintRoutes);
app.use('/api/favorites', favoritesRoutes);
app.use('/api/promo-blocks', promoBlockRoutes);
app.use('/api/ad-blocks', adBlockRoutes);
app.use('/api/login-slides', loginSlideRoutes);
app.use('/api/reservations', reservationsRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/number-prefixes', numberPrefixesRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/portal', portalRoutes);
app.use('/api/reminders', reminderRoutes);
app.use('/api/branding', brandingRoutes);
app.use('/api/integrations', integrationsRoutes);
app.use('/api/beget-settings', begetSettingsRoutes);
app.use('/api/pskovline-plugin', pskovlinePluginRoutes);
app.use('/api/tochka-plugin', tochkaPluginRoutes);
app.use('/api/tochka-acquiring', tochkaAcquiringRoutes);
app.use('/api/onec-plugin', onecPluginRoutes);
app.use('/api/diadoc-plugin', diadocPluginRoutes);
app.use('/api/ozon-plugin', ozonPluginRoutes);
app.use('/api/wb-plugin', wbPluginRoutes);
app.use('/api/hikvision-plugin', hikvisionPluginRoutes);
app.use('/api/tapo-plugin', tapoPluginRouter);
app.use('/api/computer-plugin', computerPluginRouter);
app.use('/api/handler-settings', handlerSettingsRoutes);
app.use('/api/requisites', requisitesRoutes);
app.use('/api/seo-settings', seoSettingsRoutes);
app.use('/api/seo', publicSeoRoutes);
// PWA с данными tenant'а: index.html (мета-теги iOS «Добавить на экран Домой»)
// и manifest.json. Пути корневые — tenantMiddleware применяем точечно.
app.use(['/pwa-index', '/manifest.json'], tenantMiddleware);
app.use(pwaRoutes);
app.use('/api/auto-reply-settings', autoReplySettingsRoutes);
app.use('/api/legal', legalRoutes);
app.use('/api/menu-links', menuLinksRoutes);
app.use('/api/header-menu-links', headerMenuLinksRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/public/feedback', publicFeedbackRoutes);
app.use('/api/public/task-status', publicTaskStatusRoutes);
app.use('/api/discounts', discountRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/vitrine-promo', vitrinePublicRoutes); // Публичная форма лендинга: заявка с сайта -> новая задача
app.use('/api/yandex', yandexRoutes);
app.use('/api/dgis', dgisRoutes);
app.use('/api/calls', callRoutes);

app.get('/api/health', (_req, res) => res.json({ status: 'ok', connections: getActiveConnections(), time: new Date().toISOString() }));

// Один HTTP-сервер на приложение: поверх него работают WebSocket-каналы
// /api/push/ws (нативный Android-клиент) и /api/calls/ws (сигнальник WebRTC)
setTimeout(() => { void initTelegramListeners(); }, 15000);
const server = http.createServer(app);
setupPushWs(server);
setupCallsWs(server);

// Фоновые циклы платформы: Telegram-поллер и планировщик напоминаний
// работают отдельно для главной организации и каждого активного tenant'а.
// В режиме standby (blue-green деплой, STANDBY_MODE=1) циклы не запускаются:
// standby-реплика обслуживает только healthcheck и не дублирует поллеры
// и синхронизации активной пары (иначе дубли писем и гонки за offset).
if (process.env.STANDBY_MODE === '1') {
  console.log('[Standby] STANDBY_MODE=1 — фоновые циклы (Telegram-поллер, напоминания, tenant-синхронизации) не запускаются');
} else {
  runTenantLoops();
  // Авто-синхронизация WordPress (WooCommerce): заказы и товары по расписанию
  startWordpressWorker();
}

startTranscriptionWorker();
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Uploads route mounted at /api/uploads`);
  console.log(`Camera proxy mounted at /api/camera/stream`);
  console.log(`Calls WS mounted at /api/calls/ws`);
});


