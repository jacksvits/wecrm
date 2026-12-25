import { Router } from 'express' ; import { prisma } from '../lib/prisma.js' ;
import { currentTenant, pinTenantContext } from '../lib/tenant.js' ;
import { authMiddleware, AuthRequest } from '../middleware/auth.js' ;
import { withImap } from './mail.js' ;
import { countActiveTasks } from '../lib/active-tasks.js' ;

// Счётчики пунктов меню: «Задачи (N)», «Напоминания (M)», «Почтовый клиент (W)»
const router = Router() ;
router.use(authMiddleware) ;

// In-memory кэш счётчиков (per-user, TTL 60 с) — почта ходит в IMAP, без кэша поллинг меню
// создавал бы постоянное подключение к серверу почты у каждого пользователя
export type MenuBadgesData = { tasks: number; reminders: number; mailUnread: number; chat: number; support: number };
const badgesCache = new Map<string, { data: MenuBadgesData; expiry: number }>() ;
const CACHE_TTL_MS = 60_000 ;
const lastMailUnread = new Map<string, number>() ;
const mailInflight = new Map<string, Promise<any>>() ;
function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms))]) ;
}

// userId глобально уникален, но ключ tenant всё равно обязателен: он исключает
// случайное переиспользование записи при смене контекста в фоновых обработчиках.
export function menuBadgeCacheKey(userId: string): string {
  const t = currentTenant() ;
  return `${t?.isMain ? 'main' : t?.dbName || 'main'}:${userId}` ;
}

// Принудительный сброс кэша счётчиков (read-экшены чата/почты обязаны звать,
// иначе пилюли меню пересчитываются только через TTL 60 с)
export function invalidateMenuBadges(userIds: string[]) {
  for (const id of userIds) badgesCache.delete(menuBadgeCacheKey(id)) ;
}



// Непрочитанные сообщения в чатах пользователя (без обращений в поддержку)
async function countChatUnread(userId: string): Promise<number> {
  const memberships = await prisma.chatMember.findMany({ where: { userId }, select: { chatId: true, lastReadAt: true } });
  const counts = await Promise.all(memberships.map(m =>
    prisma.chatMessage.count({
      where: { chatId: m.chatId, deletedAt: null, authorId: { not: userId }, createdAt: { gt: m.lastReadAt } },
    }),
  ));
  return counts.reduce((a, b) => a + b, 0);
}

// Обращения в поддержку без ответа (для ролей «Все запросы тех. поддержки»)
async function countSupportAppeals(userId: string, canSeeAllSupportTickets?: boolean): Promise<number> {
  if (!canSeeAllSupportTickets) return 0;
  const supportUser = await prisma.user.findUnique({ where: { email: 'support@platform.welans.local' } });
  const threads = await prisma.chat.findMany({ where: { type: 'support' }, select: { id: true } });
  const counts = await Promise.all(threads.map(async t => {
    const lastSupportReply = await prisma.chatMessage.findFirst({
      where: { chatId: t.id, authorId: supportUser?.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return prisma.chatMessage.count({
      where: {
        chatId: t.id,
        deletedAt: null,
        authorId: { not: supportUser?.id || '' },
        ...(lastSupportReply ? { createdAt: { gt: lastSupportReply.createdAt } } : {}),
      },
    });
  }));
  return counts.reduce((a, b) => a + b, 0);
}

// Активные напоминания: не завершённые, свои или расшаренные текущему пользователю
async function countActiveReminders(req: AuthRequest): Promise<number> {
  const userId = req.user!.id ;
  return prisma.reminder.count({ where: { completedAt: null, OR: [{ userId }, { sharedWith: { some: { userId } } }] } }) ;
}

// Непрочитанные письма со всех ящиков пользователя, кроме «Спам» и «Корзина» (по specialUse IMAP,
// с запасным распознаванием по имени папки для серверов без SPECIAL-USE)
const SKIP_SPECIAL = new Set(['\\Junk', '\\Trash']) ;
const SKIP_NAME_RE = /^(спам|junk|spam|корзина|trash|удал[её]нные?|deleted)$/i ;
function isSkippedFolder(node: any): boolean {
  if (node.specialUse && SKIP_SPECIAL.has(node.specialUse)) return true ;
  if (!node.specialUse && node.name && SKIP_NAME_RE.test(String(node.name).trim())) return true ;
  return false ;
}
async function countMailUnread(userId: string): Promise<number> {
  const accounts = await prisma.mailAccount.findMany({ where: { userId }, select: { id: true } }) ;
  if (!accounts.length) return 0 ;
  let total = 0 ;
  for (const acc of accounts) {
    try {
      const account = await prisma.mailAccount.findUnique({ where: { id: acc.id } }) ;
      if (!account) continue ;
      total += await withImap(account as any, async client => {
        const listed = await client.listTree() ;
        let unseen = 0 ;
        const walk = async (node: any): Promise<void> => {
          if (isSkippedFolder(node)) return ; // спам/корзина и их подпапки не считаем
          try {
            const s = await client.status(node.path, { unseen: true }) ;
            unseen += s.unseen ?? 0 ;
          } catch {
            // отдельные недоступные папки (ACL) не ломают общий счётчик
          }
          for (const sub of node.folders || []) await walk(sub) ;
        } ;
        for (const node of (listed as any)?.folders || []) await walk(node) ;
        return unseen ;
      }) ;
    } catch {
      // недоступный ящик (сеть/пароль) не должен ронять весь эндпоинт — считаем его за 0
    }
  }
  return total ;
}

router.get('/', async (req: AuthRequest, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store') ;
    const cacheKey = menuBadgeCacheKey(req.user!.id) ;
    const cached = badgesCache.get(cacheKey) ;
    const cachedFresh = cached && cached.expiry > Date.now() ? cached : null ;
    const forceRefresh = req.query.refresh === '1' ;
    const refreshMail = req.query.mail === '1' ;
    if (cachedFresh && !forceRefresh) return res.json(cachedFresh.data) ;
    const mainAdmin = currentTenant()?.isMain === true && req.user!.role === 'admin' ;
    const [tasks, reminders, chat, support, supportNotifications] = await Promise.all([
      countActiveTasks(req.user!.id, req.user!.role),
      countActiveReminders(req),
      countChatUnread(req.user!.id),
      // На платформе непрочитанность персональна: у каждого админа свой inbox.
      // Старый подсчёт «после последнего ответа» не уменьшался после прочтения.
      mainAdmin ? Promise.resolve(0) : countSupportAppeals(req.user!.id, req.user?.canSeeAllSupportTickets === true),
      prisma.notification.count({
        where: {
          userId: req.user!.id,
          readAt: null,
          OR: [{ url: '/support' }, { entityType: 'support_chat' }],
        },
      }),
    ]) ;
    // SSE чатов/задач не должен дёргать все IMAP-ящики. Свежий mailUnread
    // сохраняем; событие IMAP IDLE передаёт mail=1 и пересчитывает его сразу.
    // IMAP никогда не должен блокировать ответ бейджей меню при обычной загрузке
    // страницы или событии чата/задач. Принудительный пересчёт (mail=1 от IMAP IDLE)
    // идёт с разумным таймаутом, обычный запрос использует последнее значение и
    // обновляет его в фоне.
    const mailCacheKey = cacheKey + ':mail' ;
    let mailUnread = lastMailUnread.get(mailCacheKey) ?? 0 ;
    if (refreshMail) {
      mailUnread = await withTimeout(countMailUnread(req.user!.id), 6000, mailUnread) ;
      lastMailUnread.set(mailCacheKey, mailUnread) ;
    } else if (!mailInflight.has(mailCacheKey)) {
      const bg = countMailUnread(req.user!.id)
        .then(v => { lastMailUnread.set(mailCacheKey, v) ; })
        .catch(() => {})
        .finally(() => { mailInflight.delete(mailCacheKey) ; }) ;
      mailInflight.set(mailCacheKey, bg) ;
    }
    const data: MenuBadgesData = { tasks, reminders, mailUnread, chat, support: support + supportNotifications } ;
    badgesCache.set(cacheKey, { data, expiry: Date.now() + CACHE_TTL_MS }) ;
    res.json(data) ;
  } catch (err: any) {
    console.error('[menu-badges]', err) ;
    res.status(500).json({ error: err.message }) ;
  }
}) ;

pinTenantContext(router) ;
export default router ;
