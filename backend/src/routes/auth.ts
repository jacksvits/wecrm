import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../lib/jwt.js';
import { z } from 'zod';
import { attributeReferral } from '../lib/referral.js';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, AuthRequest } from '../middleware/auth.js';
import { ensureGuestUser, GUEST_EMAIL } from '../lib/guest-demo.js';
import { currentTenant, platformPrisma } from '../lib/tenant.js';
import { recordAuthEvent } from '../lib/auth-events.js';
import { rateLimit } from '../lib/security.js';
import { rejectBlockedIp } from '../lib/ip-access.js';
import { getLinkedContact } from '../lib/contact-link.js';


/**
 * Страницы, разрешённые подписке CRM организации (kind=crm_subscription).
 * Если у tenant'а есть тариф с ограничением страниц — права роли
 * пересекаются со списком подписки. Главная организация не ограничивается.
 */
/** Флаг товара-подписки CRM организации (главная организация - всегда true) */
/** Список разрешённых интеграций подписки (null - без ограничений) */
// Единый in-flight запрос тарифного продукта организации: параллельные хелперы
// одного /api/auth/me читают tenant+product один раз вместо 7 раз, но TTL нет —
// следующий запрос всегда получает свежие данные из БД.
const planInflight = new Map<string, Promise<{ tenantRow: any; product: any }>>();

function getTenantPlanContext(): Promise<{ tenantRow: any; product: any }> {
  const t = currentTenant();
  if (!t || t.isMain) return Promise.resolve({ tenantRow: null, product: null });
  const hit = planInflight.get(t.id);
  if (hit) return hit;
  const promise = (async () => {
    const tenantRow = await (platformPrisma as any).tenant.findUnique({ where: { id: t.id } });
    const product = tenantRow?.planProductId
      ? await (platformPrisma as any).product.findUnique({ where: { id: tenantRow.planProductId } })
      : null;
    return { tenantRow, product };
  })();
  planInflight.set(t.id, promise);
  const done = () => { if (planInflight.get(t.id) === promise) planInflight.delete(t.id); };
  promise.then(done, done);
  return promise;
}

async function getTenantIntegrations(): Promise<string[] | null> {
  try {
    const t = currentTenant();
    if (!t || t.isMain) return null;
    const { product } = await getTenantPlanContext();
    if (!product) return [];
    return Array.isArray(product.crmIntegrations) ? product.crmIntegrations : [];
  } catch { return null; }
}

async function getTenantProductFlag(field: string): Promise<boolean> {
  try {
    const t = currentTenant();
    if (!t || t.isMain) return true;
    const { product } = await getTenantPlanContext();
    if (!product) return false;
    return product[field] === true;
  } catch { return false; }
}
/** Подключение камер разрешено подпиской CRM организации */
async function getTenantCrmCameras(): Promise<boolean> {
  return getTenantProductFlag('crmCameras');
}
async function applyTenantSubscriptionPages(pages: string[]): Promise<string[]> {
  try {
    const t = currentTenant();
    if (!t || t.isMain) return pages;
    const { product } = await getTenantPlanContext();
    if (!product) return pages;
    const subPages = product.crmAllowedPages;

    if (!Array.isArray(subPages) || !subPages.length) return pages;
    // «Документы» — базовая страница с отдельным правом роли, а не платной опцией тарифа.
    // Для остальных страниц пустой список роли означает полный список тарифа,
    // а непустой — пересечение прав роли и тарифа.
    if (!pages.length) return Array.from(new Set([...(subPages as string[]), '/documents']));
    return pages.filter((pg: string) => pg === '/documents' || (subPages as string[]).includes(pg));
  } catch { return pages; }
}
const router = Router();


const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(100),
  name: z.string().min(2),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Username must be alphanumeric with underscores').optional(),
  // Реферальный код (?ref=): бонус 25/25 пригласившему и новому пользователю
  refCode: z.string().min(4).max(16).optional(),
});

const loginSchema = z.object({
  login: z.string().min(1),
  password: z.string(),
});

router.post('/register', rejectBlockedIp, rateLimit({ prefix: 'register', windowMs: 60 * 60_000, max: 5 }), async (req, res) => {
  try {
    const data = registerSchema.parse(req.body);

    const existingEmail = await prisma.user.findUnique({ where: { email: data.email } });
    if (existingEmail) return res.status(400).json({ error: 'Email already exists' });

    if (data.username) {
      const existingUsername = await prisma.user.findUnique({ where: { username: data.username } });
      if (existingUsername) return res.status(400).json({ error: 'Username already exists' });
    }

    // Роль при самостоятельной регистрации: роль с флагом «Роль по умолчанию» (Настройки → Роли).
    // Если такая роль не задана — прежнее поведение: роль "user" (создаётся при отсутствии).
    let defaultRole = await prisma.role.findFirst({ where: { isDefault: true }, orderBy: { sortOrder: 'asc' } });
    if (!defaultRole) {
      defaultRole = await prisma.role.findUnique({ where: { name: 'user' } });
    }
    if (!defaultRole) {
      defaultRole = await prisma.role.create({
        data: { name: 'user', label: 'Пользователи', color: '#f0f0f0', textColor: '#666', sortOrder: 4 },
      });
    }

    const hash = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: {
        email: data.email,
        username: data.username || null,
        password: hash,
        name: data.name,
        roleId: defaultRole.id,
      },
      include: { role: { select: { name: true, isEmployee: true, allowedPages: true, showFinancesTab: true, stockAccess: true, canChangeTaskStatus: true, allowedTaskStatuses: true, canCreateNews: true, canEditNews: true, canHandleSpam: true, showCalendarMetric: true, canReadContactAccesses: true, canEditContactAccesses: true, canDeleteContactAccesses: true } } },
    });

    const roleName = user.role?.name || 'user';
    const allowedPages = await applyTenantSubscriptionPages(user.role?.allowedPages || []);
    const stockAccess = user.stockAccess || user.role?.stockAccess || false;
    const token = jwt.sign(
      { id: user.id, email: user.email, role: roleName, allowedPages, stockAccess },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    await recordAuthEvent(req, { login: data.email, userId: user.id, authMethod: 'register' });

    // Реферальная атрибуция: ошибка бонуса не должна ломать регистрацию
    if (data.refCode) {
      try { await attributeReferral(user.id, data.refCode); } catch { /* ignore */ }
    }
    res.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        name: user.name,
        phone: user.phone,
        linkedContact: await getLinkedContact(user.id),
        role: roleName,
        isEmployee: (user as any).role?.isEmployee === true || roleName === 'admin',
        roleId: user.roleId,
        allowedPages,
        mobileNav: user.mobileNav || [],
      timezone: user.timezone || 'Europe/Moscow',
      soundEnabled: user.soundEnabled,
      chatEnterSendMobile: user.chatEnterSendMobile ?? false,
      chatEnterSendDesktop: user.chatEnterSendDesktop ?? true,
        stockAccess,
        showCalendarMetric: user.role?.showCalendarMetric ?? true,
        canReadContactAccesses: user.role?.canReadContactAccesses ?? true,
        canEditContactAccesses: user.role?.canEditContactAccesses ?? false,
        canDeleteContactAccesses: user.role?.canDeleteContactAccesses ?? false,
        calendarTimelinePos: user.calendarTimelinePos || 'bottom',
        calendarTimelineSize: user.calendarTimelineSize ?? 420,
        calendarTheme: user.calendarTheme || 'classic',
      },
      token,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/login', rejectBlockedIp, rateLimit({ prefix: 'login-ip-fail', windowMs: 15 * 60_000, max: 30, onlyFailures: true }), rateLimit({ prefix: 'login', windowMs: 15 * 60_000, max: 12, key: (req) => String(req.body?.login || '').toLowerCase().slice(0, 100) }), async (req, res) => {
  try {
    const data = loginSchema.parse(req.body);

    // Try to find by email first, then by username
    let user = await prisma.user.findUnique({
      where: { email: data.login },
      include: { role: { select: { name: true, isEmployee: true, allowedPages: true, showFinancesTab: true, stockAccess: true, canChangeTaskStatus: true, allowedTaskStatuses: true, canCreateNews: true, canEditNews: true, canHandleSpam: true, showCalendarMetric: true, canReadContactAccesses: true, canEditContactAccesses: true, canDeleteContactAccesses: true } } },
    });

    if (!user) {
      user = await prisma.user.findUnique({
        where: { username: data.login },
        include: { role: { select: { name: true, isEmployee: true, allowedPages: true, showFinancesTab: true, stockAccess: true, canChangeTaskStatus: true, allowedTaskStatuses: true, canCreateNews: true, canEditNews: true, canHandleSpam: true, showCalendarMetric: true, canReadContactAccesses: true, canEditContactAccesses: true, canDeleteContactAccesses: true } } },
      });
    }

    if (!user) {
      await recordAuthEvent(req, { login: data.login, authMethod: 'password', success: false });
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(data.password, user.password);
    if (!valid) {
      await recordAuthEvent(req, { login: data.login, userId: user.id, authMethod: 'password', success: false });
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const roleName = user.role?.name || 'user';
    const allowedPages = await applyTenantSubscriptionPages(user.role?.allowedPages || []);
    const stockAccess = user.stockAccess || user.role?.stockAccess || false;
    const token = jwt.sign(
      { id: user.id, email: user.email, role: roleName, allowedPages, stockAccess },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    await recordAuthEvent(req, { login: data.login, userId: user.id, authMethod: 'password' });
    res.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        name: user.name,
        phone: user.phone,
        linkedContact: await getLinkedContact(user.id),
        role: roleName,
        isEmployee: (user as any).role?.isEmployee === true || roleName === 'admin',
        roleId: user.roleId,
        allowedPages,
        mobileNav: user.mobileNav || [],
      timezone: user.timezone || 'Europe/Moscow',
        stockAccess,
        showCalendarMetric: user.role?.showCalendarMetric ?? true,
        canReadContactAccesses: user.role?.canReadContactAccesses ?? true,
        canEditContactAccesses: user.role?.canEditContactAccesses ?? false,
        canDeleteContactAccesses: user.role?.canDeleteContactAccesses ?? false,
        calendarTimelinePos: user.calendarTimelinePos || 'bottom',
        calendarTimelineSize: user.calendarTimelineSize ?? 420,
        calendarTheme: user.calendarTheme || 'classic',
      },
      token,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});


// Гостевой доступ: вход без регистрации с правами обычного пользователя (роль user).
// Демо-данные не создаются — гость работает с реальными данными в рамках своих прав.
// Гостевой вход отключён (пользователь Гость удалён, welans.click -> страница входа)
router.post('/guest', (_req, res) => {
  res.status(410).json({ error: 'Гостевой вход отключён' });
});

router.get('/me', async (req, res) => {
  // приём токена как в authMiddleware: Authorization / X-Auth-Token / ?token=
  const authHeader = req.headers.authorization;
  let token: string | undefined;
  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (typeof req.headers['x-auth-token'] === 'string') {
    token = req.headers['x-auth-token'] as string;
  } else if (typeof req.query.token === 'string') {
    token = req.query.token;
  }
  if (!token) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as any;
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      include: { role: { select: { name: true, isEmployee: true, allowedPages: true, showFinancesTab: true, stockAccess: true, canChangeTaskStatus: true, allowedTaskStatuses: true, canCreateNews: true, canEditNews: true, canHandleSpam: true, showCalendarMetric: true, canAccessSupportChat: true, canAccessTelegramClient: true, canSeeAllSupportTickets: true, canReadContactAccesses: true, canEditContactAccesses: true, canDeleteContactAccesses: true } } },
    });
    if (!user) return res.status(401).json({ error: 'User not found' });

    let impersonatorName: string | null = null;
    if (decoded.imp) {
      const imp = await prisma.user.findUnique({ where: { id: decoded.imp }, select: { name: true } });
      impersonatorName = imp?.name || null;
    }

    const [
      linkedContact, allowedPages, crmCameras, crmBilling, crmAccounting,
      crmVideoNotes, crmCalls, crmIntegrations,
    ] = await Promise.all([
      getLinkedContact(user.id),
      applyTenantSubscriptionPages(user.role?.allowedPages || []),
      getTenantCrmCameras(),
      getTenantProductFlag('crmSubscriptions'),
      getTenantProductFlag('crmAccounting'),
      getTenantProductFlag('crmVideoNotes'),
      getTenantProductFlag('crmCalls'),
      getTenantIntegrations(),
    ]);
    res.json({
      id: user.id,
      email: user.email,
      username: user.username,
      name: user.name,
      role: user.role?.name || 'user',
      isEmployee: user.role?.isEmployee === true || user.role?.name === 'admin',
      roleId: user.roleId,
      avatar: user.avatar,
      emails: user.emails,
      phone: user.phone,
      linkedContact,
      allowedPages,
      crmCameras,
      crmBilling,
      crmAccounting,
      crmVideoNotes,
      crmCalls,
      crmIntegrations,
      hideCompletedTasks: user.hideCompletedTasks,
      mobileNav: user.mobileNav || [],
      timezone: user.timezone || 'Europe/Moscow',
      soundEnabled: user.soundEnabled,
      chatEnterSendMobile: user.chatEnterSendMobile ?? false,
      chatEnterSendDesktop: user.chatEnterSendDesktop ?? true,
      showFinancesTab: user.role?.showFinancesTab ?? false,
      calendarTimelinePos: user.calendarTimelinePos || 'bottom',
      calendarTimelineSize: user.calendarTimelineSize ?? 420,
      calendarTheme: user.calendarTheme || 'classic',
      showCalendarMetric: user.role?.showCalendarMetric ?? true,
      isGuest: user.email === GUEST_EMAIL,
      isExternalGuest: user.email.endsWith('@group-invite.local'),
      stockAccess: user.email === GUEST_EMAIL ? false : (user.stockAccess || user.role?.stockAccess || false),
      canChangeTaskStatus: user.role?.canChangeTaskStatus ?? true,
      allowedTaskStatuses: user.role?.allowedTaskStatuses ?? [],
      canCreateNews: user.email === GUEST_EMAIL ? false : (user.role?.canCreateNews ?? true),
    canHandleSpam: user.role?.canHandleSpam ?? false,
      // Права на вкладку «Доступы» у контактов и организаций
      canReadContactAccesses: user.role?.canReadContactAccesses ?? true,
      canEditContactAccesses: user.email === GUEST_EMAIL ? false : (user.role?.canEditContactAccesses ?? false),
      canDeleteContactAccesses: user.email === GUEST_EMAIL ? false : (user.role?.canDeleteContactAccesses ?? false),
      canAccessSupportChat: user.role?.canAccessSupportChat ?? false,
      canAccessTelegramClient: user.role?.canAccessTelegramClient ?? true,
      canSeeAllSupportTickets: user.role?.canSeeAllSupportTickets ?? false,
      canEditNews: user.email === GUEST_EMAIL ? false : (user.role?.canEditNews ?? true),
      lastActiveAt: user.lastActiveAt,
      impersonatorId: decoded.imp || null,
      impersonatorName,
    });
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
});

const adminOnly = (req: AuthRequest, res: any, next: any) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Требуются права администратора' });
  }
  next();
};

const issueToken = (user: any, imp?: string) => {
  const roleName = user.role?.name || 'user';
  const allowedPages = user.role?.allowedPages || [];
  const token = jwt.sign(
    { id: user.id, email: user.email, role: roleName, allowedPages, ...(imp ? { imp } : {}) },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  return { token, roleName, allowedPages };
};

const publicUser = (user: any, roleName: string, allowedPages: string[]) => {
  // Гостевая сессия: только просмотр — без склада и создания новостей
  const isGuest = user.email === GUEST_EMAIL;
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: roleName,
    isEmployee: user.role?.isEmployee === true || roleName === 'admin',
    roleId: user.roleId,
    avatar: user.avatar,
    allowedPages,
    mobileNav: user.mobileNav ?? [],
    timezone: user.timezone || 'Europe/Moscow',
    isGuest,
    stockAccess: isGuest ? false : (user.stockAccess || user.role?.stockAccess || false),
    calendarTimelinePos: user.calendarTimelinePos || 'bottom',
    calendarTimelineSize: user.calendarTimelineSize ?? 420,
    calendarTheme: user.calendarTheme || 'classic',
    canCreateNews: isGuest ? false : (user.role?.canCreateNews ?? true),
    canEditNews: isGuest ? false : (user.role?.canEditNews ?? true),
    // Права на вкладку «Доступы» у контактов и организаций
    canReadContactAccesses: user.role?.canReadContactAccesses ?? true,
    canEditContactAccesses: isGuest ? false : (user.role?.canEditContactAccesses ?? false),
    canDeleteContactAccesses: isGuest ? false : (user.role?.canDeleteContactAccesses ?? false),
  };
};

// Мультиаккаунтность: администратор быстро переходит под аккаунт другого пользователя
router.post('/impersonate', authMiddleware, adminOnly, rateLimit({ prefix: 'impersonate', windowMs: 60_000, max: 30 }), async (req: AuthRequest, res) => {
  try {
    const { userId } = z.object({ userId: z.string().min(1) }).parse(req.body);
    if (userId === req.user!.id) return res.status(400).json({ error: 'Вы уже в своём аккаунте' });
    const target = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: { select: { name: true, isEmployee: true, allowedPages: true, showFinancesTab: true, stockAccess: true, canChangeTaskStatus: true, allowedTaskStatuses: true, canCreateNews: true, canEditNews: true, canHandleSpam: true, showCalendarMetric: true, canReadContactAccesses: true, canEditContactAccesses: true, canDeleteContactAccesses: true } } },
    });
    if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
    const { token, roleName, allowedPages } = issueToken(target, req.user!.id);
    await prisma.activity.create({
      data: {
        action: 'impersonate',
        entity: 'user',
        entityId: target.id,
        details: `Администратор ${req.user!.name} перешёл под пользователя ${target.name}`,
        userId: req.user!.id,
      },
    });
    await recordAuthEvent(req, { login: target.email, userId: target.id, authMethod: 'impersonate' });
    res.json({ user: publicUser(target, roleName, allowedPages), token });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Мультиаккаунтность: возврат администратора в свой аккаунт
router.post('/stop-impersonation', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const impersonatorId = req.user?.impersonatorId;
    if (!impersonatorId) return res.status(400).json({ error: 'Нет активного переключения аккаунта' });
    const admin = await prisma.user.findUnique({
      where: { id: impersonatorId },
      include: { role: { select: { name: true, isEmployee: true, allowedPages: true, showFinancesTab: true, stockAccess: true, canChangeTaskStatus: true, allowedTaskStatuses: true, canCreateNews: true, canEditNews: true, canHandleSpam: true, showCalendarMetric: true, canReadContactAccesses: true, canEditContactAccesses: true, canDeleteContactAccesses: true } } },
    });
    if (!admin) return res.status(401).json({ error: 'User not found' });
    const { token, roleName, allowedPages } = issueToken(admin);
    await prisma.activity.create({
      data: {
        action: 'impersonate-end',
        entity: 'user',
        entityId: admin.id,
        details: `Администратор ${admin.name} вернулся в свой аккаунт`,
        userId: admin.id,
      },
    });
    await recordAuthEvent(req, { login: admin.email, userId: admin.id, authMethod: 'impersonate-end' });
    res.json({ user: publicUser(admin, roleName, allowedPages), token });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
