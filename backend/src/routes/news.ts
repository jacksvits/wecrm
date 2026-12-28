import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware, optionalAuthMiddleware, AuthRequest } from '../middleware/auth.js';
import { broadcast, CHANNELS } from '../lib/events.js';
import { notificationEmitter } from '../lib/notifications.js';
import { publishNewsToVk } from '../lib/vk-wall.js';
import { htmlToText } from '../lib/html-to-text.js';
import fs from 'fs';
import path from 'path';
import { uploadsRoot, tenantUploadPrefix, platformPrisma, currentTenant } from '../lib/tenant.js';

const router = Router();

/**
 * Новости платформы (главного tenant'а) из категории "WeLANS CRM" — показываются
 * в дашбордах остальных организаций (слайдер и промо-блоки), но не на странице
 * новостей tenant'а. На самой платформе (isMain) ничего не подмешиваем.
 */
let platformCategoryId: string | null | undefined;
async function getPlatformCategoryId(): Promise<string | null> {
  if (platformCategoryId !== undefined) return platformCategoryId;
  try {
    const cat = await (platformPrisma as any).newsCategory.findFirst({
      where: { OR: [{ name: 'WeLANS CRM' }, { slug: 'welans-crm' }] },
      select: { id: true },
    });
    platformCategoryId = cat?.id ?? null;
  } catch (err: any) {
    console.error('[news:platform-category]', err);
    platformCategoryId = null;
  }
  return platformCategoryId ?? null;
}

/**
 * Дефолтная обложка новостей платформы (настройка брендинга главного аккаунта).
 * Платформенные новости без своей обложки показываются на tenant'ах с этим фоном —
 * абсолютный URL, т.к. файла нет в uploads tenant'а.
 */
let platformDefaultCover: string | null | undefined;
async function getPlatformDefaultCover(): Promise<string | null> {
  if (platformDefaultCover !== undefined) return platformDefaultCover ?? null;
  try {
    const branding = await (platformPrisma as any).branding.findUnique({ where: { id: 1 } });
    const p: string | null = branding?.newsCoverPath ?? null;
    platformDefaultCover = p
      ? (p.startsWith('/uploads/branding/')
          ? `https://welans.cc${p}?v=${new Date(branding.updatedAt).getTime()}`
          : p)
      : null;
  } catch (err: any) {
    console.error('[news:platform-cover]', err);
    platformDefaultCover = null;
  }
  return platformDefaultCover ?? null;
}

async function platformNewsForDashboard(where: any, take: number, withCounts: boolean) {
  const tenant = currentTenant();
  if (!tenant || tenant.isMain) return [] as any[];
  try {
    const categoryId = await getPlatformCategoryId();
    if (!categoryId) return [];
    const news = await (platformPrisma as any).news.findMany({
      where: { ...where, isPublished: true, categoryId },
      include: {
        author: { select: { id: true, name: true, avatar: true } },
        category: true,
        tags: true,
      },
      orderBy: { publishedAt: 'desc' },
      take,
    });
    // Без своей обложки — с фоном по умолчанию главного аккаунта
    if (news.length > 0) {
      const defaultCover = await getPlatformDefaultCover();
      if (defaultCover) {
        for (const n of news) {
          if (!n.coverImage) n.coverImage = defaultCover;
        }
      }
    }
    if (!withCounts || news.length === 0) return news;
    const ids = news.map((n: any) => n.id);
    const [reactionCounts, commentCounts] = await Promise.all([
      (platformPrisma as any).newsReaction.groupBy({
        by: ['newsId', 'type'],
        where: { newsId: { in: ids } },
        _count: { _all: true },
      }),
      (platformPrisma as any).newsComment.groupBy({
        by: ['newsId'],
        where: { newsId: { in: ids } },
        _count: { _all: true },
      }),
    ]);
    return news.map((n: any) => ({
      ...n,
      likes: reactionCounts
        .filter((c: any) => c.newsId === n.id && c.type === 'like')
        .reduce((s: number, c: any) => s + c._count._all, 0),
      dislikes: reactionCounts
        .filter((c: any) => c.newsId === n.id && c.type === 'dislike')
        .reduce((s: number, c: any) => s + c._count._all, 0),
      commentsCount: commentCounts.find((c: any) => c.newsId === n.id)?._count._all || 0,
    }));
  } catch (err: any) {
    console.error('[news:platform]', err);
    return [];
  }
}

/**
 * Новости платформы может редактировать только главный администратор платформы:
 * для tenant'а любая новость, которая есть только в платформенной БД, — read-only.
 * Возвращает false и отвечает 403, если редактирование запрещено.
 */
async function forbidPlatformNewsEdit(id: string, res: any): Promise<boolean> {
  const tenant = currentTenant();
  if (!tenant || tenant.isMain) return true;
  const local = await prisma.news.findUnique({ where: { id }, select: { id: true } });
  if (local) return true;
  const platformNews = await (platformPrisma as any).news.findUnique({ where: { id }, select: { id: true } });
  if (platformNews) {
    res.status(403).json({ error: 'Новости платформы может редактировать только главный администратор' });
    return false;
  }
  return true; // нет ни там, ни там — дальше обработчик ответит 404
}

router.get('/:id/cover-page', async (req, res) => {
  try {
    const news = await prisma.news.findUnique({ where: { id: req.params.id } });
    if (!news || !news.isPublished || !news.coverImage) {
      return res.status(404).send('Not found');
    }
    const cover = 'https://welans.cc/api/news/' + news.id + '/cover-image';
    const summary = htmlToText(news.summary).slice(0, 200);
    const isPublic = (news.externalId != null || news.id.startsWith('rss_')) && news.slug;
    const target = isPublic
      ? `https://welans.ru/${news.slug}/`
      : 'https://welans.cc/news/' + news.id;
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    res.send(`<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>${esc(news.title)}</title>
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(news.title)}">
<meta property="og:description" content="${esc(summary)}">
<meta property="og:image" content="${esc(cover)}">
<meta http-equiv="refresh" content="0; url=${target}">
</head>
<body>Перенаправление… <a href="${target}">${esc(news.title)}</a></body>
</html>`);
  } catch (err) {
    console.error('[news:cover-page]', err);
    res.status(500).send('Error');
  }
});

// Публичная отдача обложки новости (og:image для превью ВК/мессенджеров):
// self-hosted прокси — иначе краулер тянет внешние картинки (3dnews и т.п.),
// что часто ломается (хотлинк-защита, robots, размеры)
router.get('/:id/cover-image', async (req, res) => {
  try {
    const news = await prisma.news.findUnique({ where: { id: req.params.id } });
    if (!news || !news.isPublished || !news.coverImage) {
      return res.status(404).end();
    }
    let buf: Buffer;
    let type = 'image/jpeg';
    if (/^https?:\/\//i.test(news.coverImage)) {
      const r = await fetch(news.coverImage, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) return res.status(502).end();
      buf = Buffer.from(await r.arrayBuffer());
      type = (r.headers.get('content-type') || '').split(';')[0] || type;
      if (!type.startsWith('image/')) type = 'image/jpeg';
    } else {
      const tenantPfx = tenantUploadPrefix();
      const local = tenantPfx && news.coverImage.startsWith(tenantPfx)
        ? path.join(uploadsRoot(), news.coverImage.slice(tenantPfx.length).replace(/^\/+/, ''))
        : '/app' + news.coverImage;
      if (!fs.existsSync(local)) return res.status(404).end();
      buf = fs.readFileSync(local);
    }
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (err) {
    console.error('[news:cover-image]', err);
    res.status(500).end();
  }
});

router.get('/public/:slug', async (req, res) => {
  try {
    const findBySlugOrId = (s: string) =>
      prisma.news.findFirst({
      where: {
        AND: [
          // адрес /<slug>/ или старый /<id>/ (rss_72) — оба продолжают работать
          { OR: [{ slug: s }, { id: s }] },
          { isPublished: true },
          // источник: импортированные из WP (externalId) + новости RSS-плагина (rss_<id>);
          // нативные новости категории «WeLANS CRM» публикуются без externalId — пропускаем по категории
          {
            OR: [
              { externalId: { not: null } },
              { id: { startsWith: 'rss_' } },
              { category: { slug: 'welans-crm-1796938500187' } },
            ],
          },
          // публичные категории: «Коротко о свежем» и «WeLANS CRM» (новости платформы)
          { category: { slug: { in: ['korotko-o-svezhem', 'welans-crm-1796938500187'] } } },
        ],
      },
      select: {
        id: true,
        title: true,
        slug: true,
        summary: true,
        content: true,
        coverImage: true,
        sourceUrl: true,
        publishedAt: true,
        createdAt: true,
        views: true,
        author: { select: { name: true } },
        category: { select: { id: true, name: true, slug: true, color: true } },
      },
    });
    let news = await findBySlugOrId(req.params.slug);
    // Толерантность к двойному кодированию: если slug пришёл вида %D0%B8… (остался encoded),
    // декодируем ещё раз — иначе кириллические slug из старых сборок фронтенда давали 404
    if (!news && req.params.slug.includes('%')) {
      try {
        news = await findBySlugOrId(decodeURIComponent(req.params.slug));
      } catch {
        /* не UTF-последовательность — оставляем 404 */
      }
    }
    if (!news) return res.status(404).json({ error: 'Новость не найдена' });

    // Просмотр учитывается, как на странице новости в CRM
    await prisma.news.update({
      where: { id: news.id },
      data: { views: { increment: 1 } },
    });
    // журнал просмотров — источник статистики «Сегодня / 7 дней / Месяц» для виджета директора
    prisma.newsView.create({ data: { newsId: news.id } }).catch(() => {});

    const reactionCounts = await prisma.newsReaction.groupBy({
      by: ['type'],
      where: { newsId: news.id },
      _count: { _all: true },
    });
    res.json({
      ...news,
      views: (news.views ?? 0) + 1,
      likes: reactionCounts.find((c) => c.type === 'like')?._count._all || 0,
      dislikes: reactionCounts.find((c) => c.type === 'dislike')?._count._all || 0,
    });
  } catch (err: any) {
    console.error('[news:public]', err);
    res.status(500).json({ error: 'Не удалось загрузить новость' });
  }
});

// GET /api/news/public/post/:idOrSlug — публичная детальная новость для витрины тенанта:
// любая опубликованная новость по id или slug, без авторизации.
// Отдельный путь от GET /public/:slug — тот обслуживает WP/RSS-ленту welans.ru.
router.get('/public/post/:idOrSlug', async (req, res) => {
  try {
    const news = await prisma.news.findFirst({
      where: {
        OR: [{ slug: req.params.idOrSlug }, { id: req.params.idOrSlug }],
        isPublished: true,
      },
      include: {
        author: { select: { name: true } },
        category: { select: { id: true, name: true, slug: true, color: true } },
      },
    });
    if (!news) return res.status(404).json({ error: 'Новость не найдена' });
    // Просмотр учитывается, как на странице новости в CRM
    await prisma.news.update({ where: { id: news.id }, data: { views: { increment: 1 } } }).catch(() => {});
    // журнал просмотров — источник статистики «Сегодня / 7 дней / Месяц» для виджета директора
    prisma.newsView.create({ data: { newsId: news.id } }).catch(() => {});
    res.json(news);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.use(optionalAuthMiddleware);

// Публичная страница новостей: чтение доступно гостям, изменения — только авторизованным
const requireUser = (req: AuthRequest, res: any, next: any) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }
  next();
};

/**
 * GET /api/news
 * Получить список новостей с пагинацией, фильтрацией и поиском
 * Query params: q, category, subcategory, tag, label, page, limit
 */
router.get('/', async (req, res) => {
  try {
    const {
      q,
      category,
      categorySlug,
      subcategory,
      tag,
      label,
      platform,
      page = '1',
      limit = '12'
    } = req.query;

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const take = parseInt(limit as string);

    // Базовый where для опубликованных новостей
    const where: any = { isPublished: true };

    // Поиск по названию, описанию, контенту, меткам, тегам
    if (q) {
      const searchTerm = q as string;
      where.OR = [
        { title: { contains: searchTerm, mode: 'insensitive' } },
        { summary: { contains: searchTerm, mode: 'insensitive' } },
        { content: { contains: searchTerm, mode: 'insensitive' } },
        { labels: { hasSome: [searchTerm] } },
      ];
    }

    if (category) where.categoryId = category as string;
    // Фильтр по slug категории (SEO-страницы /news/category/<slug>):
    // напрямую из query — страница не зависит от предварительной загрузки списка категорий,
    // при ошибке / несуществующем slug показываем пустоту, а не все новости подряд
    if (categorySlug && !category) {
      const cat = await prisma.newsCategory.findUnique({
        where: { slug: categorySlug as string },
        select: { id: true },
      });
      if (!cat) return res.json({ news: [], total: 0, page: 1, pages: 0 });
      where.categoryId = cat.id;
    }
    if (subcategory) where.subcategoryId = subcategory as string;
    if (tag) where.tags = { some: { id: tag as string } };
    if (label) where.labels = { has: label as string };

    const [news, total] = await Promise.all([
      prisma.news.findMany({
        where,
        include: {
          author: { select: { id: true, name: true, avatar: true } },
          category: true,
          subcategory: true,
          tags: true,
        },
        orderBy: { publishedAt: 'desc' },
        skip,
        take,
      }),
      prisma.news.count({ where }),
    ]);

    // Счётчики лайков/дизлайков и комментариев для карточек списка
    const newsIds = news.map((n) => n.id);
    const [reactionCounts, commentCounts] = await Promise.all([
      prisma.newsReaction.groupBy({
        by: ['newsId', 'type'],
        where: { newsId: { in: newsIds } },
        _count: { _all: true },
      }),
      prisma.newsComment.groupBy({
        by: ['newsId'],
        where: { newsId: { in: newsIds } },
        _count: { _all: true },
      }),
    ]);

    const newsWithCounts = news.map((n) => ({
      ...n,
      likes: reactionCounts
        .filter((c) => c.newsId === n.id && c.type === 'like')
        .reduce((s, c) => s + c._count._all, 0),
      dislikes: reactionCounts
        .filter((c) => c.newsId === n.id && c.type === 'dislike')
        .reduce((s, c) => s + c._count._all, 0),
      commentsCount: commentCounts.find((c) => c.newsId === n.id)?._count._all || 0,
    }));

    // Дашборд tenant'а (?platform=1): подмешиваем новости платформы из категории
    // "WeLANS CRM" — только виджеты дашборда передают этот параметр, страница
    // новостей tenant'а их не показывает
    let mergedNews: any[] = newsWithCounts;
    let totalWithPlatform = total;
    if (platform === '1' && !q && !category && !subcategory && !tag && !label) {
      const platformNews = await platformNewsForDashboard({}, take * 2, true);
      const localIds = new Set(newsWithCounts.map((n: any) => n.id));
      const fresh = platformNews.filter((n: any) => !localIds.has(n.id));
      // Платформенные новости — первыми: сентябрьские WeLANS CRM не должны
      // тонуть под свежей лентой tenant'а
      mergedNews = [...fresh, ...newsWithCounts].slice(0, take);
      totalWithPlatform = total + fresh.length;
    }

    res.json({
      news: mergedNews,
      total: totalWithPlatform,
      pages: Math.ceil(totalWithPlatform / take),
      page: parseInt(page as string),
    });
  } catch (err: any) {
    console.error('[news:list]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/news/drafts
 * Получить черновики текущего пользователя
 */
router.get('/drafts', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    const news = await prisma.news.findMany({
      where: { authorId: user.id, isPublished: false },
      include: {
        author: { select: { id: true, name: true } },
        category: true,
        subcategory: true,
        tags: true,
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json(news);
  } catch (err: any) {
    console.error('[news:drafts]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/news/pinned
 * Закреплённые на главной опубликованные новости (слайдер дашборда)
 */
router.get('/pinned', async (_req, res) => {
  try {
    const news = await prisma.news.findMany({
      where: { isPublished: true, pinnedToHome: true },
      include: {
        author: { select: { id: true, name: true, avatar: true } },
        category: true,
        tags: true,
      },
      orderBy: { publishedAt: 'desc' },
      take: 50,
    });
    // Дашборд tenant'а: показываем и закреплённые новости платформы
    const platformPinned = await platformNewsForDashboard({ pinnedToHome: true }, 50, false);
    const localIds = new Set(news.map((n: any) => n.id));
    res.json([...news, ...platformPinned.filter((n: any) => !localIds.has(n.id))]);
  } catch (err: any) {
    console.error('[news:pinned]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/news/views/top?period=today|7d|month
 * Топ новостей по просмотрам за период — виджет «Просмотры новостей» на вкладке
 * «Рекламная статистика» (страница директора). Источник — журнал news_views.
 */
router.get('/views/top', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user.role !== 'admin') return res.status(403).json({ error: 'Нет прав' });
    const period = String(req.query.period || '7d');
    const date1 = String(req.query.date1 || '');
    const date2 = String(req.query.date2 || '');
    const from = new Date();
    let to: Date | undefined;
    if (date1 || date2) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date1) || !/^\d{4}-\d{2}-\d{2}$/.test(date2)) {
        return res.status(400).json({ error: 'Некорректный диапазон дат' });
      }
      if (date1 > date2) return res.status(400).json({ error: 'Начало периода позже его окончания' });
      const parsedFrom = new Date(`${date1}T00:00:00.000Z`);
      const parsedTo = new Date(`${date2}T00:00:00.000Z`);
      if (Number.isNaN(parsedFrom.getTime()) || Number.isNaN(parsedTo.getTime()) || parsedFrom.toISOString().slice(0, 10) !== date1 || parsedTo.toISOString().slice(0, 10) !== date2) {
        return res.status(400).json({ error: 'Некорректный диапазон дат' });
      }
      from.setTime(parsedFrom.getTime());
      to = new Date(`${date2}T00:00:00.000Z`);
      to.setUTCDate(to.getUTCDate() + 1);
      if (from >= to) return res.status(400).json({ error: 'Некорректный диапазон дат' });
    } else if (period === 'today') from.setHours(0, 0, 0, 0);
    else if (period === 'month') from.setMonth(from.getMonth() - 1);
    else from.setDate(from.getDate() - 7);
    const createdAt: { gte: Date; lt?: Date } = { gte: from };
    if (to) createdAt.lt = to;
    const grouped = await prisma.newsView.groupBy({
      by: ['newsId'],
      where: { createdAt },
      _count: { _all: true },
      orderBy: { _count: { newsId: 'desc' } },
      take: 50,
    });
    if (!grouped.length) return res.json([]);
    const newsList = await prisma.news.findMany({
      where: { id: { in: grouped.map((g) => g.newsId) } },
      select: { id: true, title: true, slug: true, views: true, publishedAt: true },
    });
    const byId = new Map(newsList.map((n) => [n.id, n]));
    res.json(
      grouped
        .filter((g) => byId.has(g.newsId))
        .map((g) => ({
          id: g.newsId,
          title: byId.get(g.newsId)!.title,
          slug: byId.get(g.newsId)!.slug,
          views: g._count._all,
          totalViews: byId.get(g.newsId)!.views,
        }))
    );
  } catch (err: any) {
    console.error('[news:views-top]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/news/rss.xml
 * RSS 2.0-лента публичных новостей (https://welans.ru/rss.xml) — для RSS-ридеров
 * и агрегаторов; тот же набор новостей, что на публичной странице /news
 */
function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

router.get('/rss.xml', async (_req, res) => {
  try {
    const news = await prisma.news.findMany({
      where: {
        isPublished: true,
        category: { slug: { in: ['korotko-o-svezhem', 'welans-crm-1796938500187'] } },
      },
      select: {
        title: true,
        slug: true,
        summary: true,
        content: true,
        coverImage: true,
        publishedAt: true,
        author: { select: { name: true } },
      },
      orderBy: { publishedAt: 'desc' },
      take: 50,
    });

    const items = news
      .map((n) => {
        const link = `https://welans.ru/news/${n.slug}`;
        const description = escapeXml((n.summary || htmlToText(n.content)).slice(0, 500));
        const enclosure = n.coverImage
          ? `    <enclosure url="${escapeXml(n.coverImage)}" type="image/jpeg"/>\n`
          : '';
        return `  <item>\n    <title>${escapeXml(n.title)}</title>\n    <link>${link}</link>\n    <guid>${link}</guid>\n    <pubDate>${new Date(n.publishedAt).toUTCString()}</pubDate>\n    <author>${escapeXml(n.author?.name ?? 'WeLANS')}</author>\n    <description>${description}</description>\n${enclosure}  </item>`;
      })
      .join('\n');

    const lastBuildDate = news[0]
      ? new Date(news[0].publishedAt).toUTCString()
      : new Date().toUTCString();
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n<channel>\n  <title>WeLANS — Новости</title>\n  <link>https://welans.ru/news</link>\n  <description>Новости IT и обновления WeLANS CRM</description>\n  <language>ru</language>\n  <lastBuildDate>${lastBuildDate}</lastBuildDate>\n${items}\n</channel>\n</rss>`;

    res.set('Content-Type', 'application/rss+xml; charset=utf-8');
    res.send(xml);
  } catch (err: any) {
    console.error('[news:rss]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * GET /api/news/:id
 * Получить новость по ID
 */
router.get('/:id', async (req, res) => {
  try {
    // Историю изменений видят только те, кто может редактировать новости
    const user = (req as any).user;
    const canSeeHistory = !!user && (user.role === 'admin' || user.canEditNews !== false);
    const include: any = {
        author: { select: { id: true, name: true, avatar: true } },
        category: true,
        subcategory: true,
        tags: true,
        ...(canSeeHistory ? {
          history: {
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: {
              id: true,
              title: true,
              summary: true,
              content: true,
              labels: true,
              categoryId: true,
              subcategoryId: true,
              tagIds: true,
              coverImage: true,
              isPublished: true,
              pinnedToHome: true,
              editorName: true,
              createdAt: true,
            },
          },
        } : {}),
    };

    // Новость не найдена в БД tenant'а — пробуем платформенную БД (новости платформы
    // видны админам всех tenant'ов). Все последующие операции идут в newsDb.
    let news: any = await prisma.news.findUnique({
      where: { id: req.params.id },
      include,
    });
    let newsDb: any = prisma;
    const tenant = currentTenant();
    if (!news && tenant && !tenant.isMain) {
      news = await (platformPrisma as any).news.findUnique({
        where: { id: req.params.id },
        include,
      });
      if (news) newsDb = platformPrisma;
    }

    if (!news) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    // Гостю (публичная страница /news) недоступны неопубликованные новости
    if (!user && !news.isPublished) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    // Увеличиваем счётчик просмотров
    await newsDb.news.update({
      where: { id: req.params.id },
      data: { views: { increment: 1 } },
    });
    // журнал просмотров — источник статистики «Сегодня / 7 дней / Месяц» для виджета директора
    newsDb.newsView.create({ data: { newsId: news.id } }).catch(() => {});

    // Статистика реакций и реакция текущего пользователя
    const [reactionCounts, myReaction] = await Promise.all([
      newsDb.newsReaction.groupBy({
        by: ['type'],
        where: { newsId: req.params.id },
        _count: { _all: true },
      }),
      newsDb.newsReaction.findUnique({
        where: { newsId_userId: { newsId: req.params.id, userId: user?.id ?? '' } },
        select: { type: true },
      }),
    ]);

    res.json({
      ...news,
      likes: reactionCounts.find((c: any) => c.type === 'like')?._count._all || 0,
      dislikes: reactionCounts.find((c: any) => c.type === 'dislike')?._count._all || 0,
      myReaction: myReaction?.type || null,
    });
  } catch (err: any) {
    console.error('[news:get]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/news
 * Создать новую новость
 */
router.post('/', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user.role !== 'admin' && user.canCreateNews === false) {
      return res.status(403).json({ error: 'У вашей роли нет права создавать новости' });
    }
    const {
      title,
      slug,
      summary,
      content,
      coverImage,
      categoryId,
      subcategoryId,
      tagIds,
      labels,
      isPublished,
      pinnedToHome,
      publishedAt,
    } = req.body;

    if (!title?.trim()) {
      return res.status(400).json({ error: 'Заголовок обязателен' });
    }

    const generatedSlug = slug?.trim() || title.toLowerCase()
      .replace(/[^a-z0-9\u0400-\u04ff]+/g, '-')
      .replace(/^-|-$/g, '') + '-' + Date.now();

    const news = await prisma.news.create({
      data: {
        title: title.trim(),
        slug: generatedSlug,
        summary: summary?.trim() || null,
        content: content?.trim() || '',
        coverImage: coverImage?.trim() || null,
        isPublished: !!isPublished,
        pinnedToHome: !!pinnedToHome,
        publishedAt: isPublished
        ? (publishedAt !== undefined && !isNaN(new Date(publishedAt).getTime())
            ? new Date(publishedAt)
            : new Date())
        : null,
        authorId: user.id,
        categoryId: categoryId || null,
        subcategoryId: subcategoryId || null,
        labels: labels || [],
        tags: tagIds?.length ? { connect: tagIds.map((id: string) => ({ id })) } : undefined,
      },
      include: {
        author: { select: { id: true, name: true, avatar: true } },
        category: true,
        subcategory: true,
        tags: true,
      },
    });

    // Записываем начальную версию в историю
    await prisma.newsHistory.create({
      data: {
        newsId: news.id,
        title: news.title,
        summary: news.summary,
        content: news.content,
        labels: news.labels,
        categoryId: news.categoryId,
        subcategoryId: news.subcategoryId,
        tagIds: tagIds || [],
        coverImage: news.coverImage,
        isPublished: news.isPublished,
        pinnedToHome: news.pinnedToHome,
        editorId: user.id,
        editorName: user.name || user.email,
      },
    });

    res.status(201).json(news);
  } catch (err: any) {
    console.error('[news:create]', err);
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Новость с таким slug уже существует' });
    }
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/news/:id
 * Обновить новость + записать в историю
 */
router.patch('/:id', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user.role !== 'admin' && user.canEditNews === false) {
      return res.status(403).json({ error: 'У вашей роли нет права редактировать новости' });
    }

    // Новости платформы может редактировать только главный администратор платформы
    if (!(await forbidPlatformNewsEdit(req.params.id, res))) return;
    const {
      title,
      slug,
      summary,
      content,
      coverImage,
      categoryId,
      subcategoryId,
      tagIds,
      labels,
      isPublished,
      pinnedToHome,
      publishedAt,
    } = req.body;

    const existing = await prisma.news.findUnique({
      where: { id: req.params.id },
      include: { tags: true },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    // Проверка прав: автор или админ
    if (existing.authorId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'Нет прав на редактирование' });
    }

    const data: any = {};
    if (title !== undefined) data.title = title.trim();
    if (slug !== undefined) data.slug = slug.trim();
    if (summary !== undefined) data.summary = summary?.trim() || null;
    if (content !== undefined) data.content = content.trim();
    if (coverImage !== undefined) data.coverImage = coverImage?.trim() || null;
    if (categoryId !== undefined) data.categoryId = categoryId || null;
    if (subcategoryId !== undefined) data.subcategoryId = subcategoryId || null;
    if (labels !== undefined) data.labels = labels;
    if (isPublished !== undefined) {
      data.isPublished = !!isPublished;
      data.publishedAt = isPublished ? new Date() : null;
    }
    // Явная дата публикации из редактора: без неё каждое сохранение
    // опубликованной новости сбрасывало publishedAt на «сейчас»
    if (publishedAt !== undefined) {
      const d = new Date(publishedAt);
      if (!isNaN(d.getTime())) data.publishedAt = d;
    }
    if (pinnedToHome !== undefined) data.pinnedToHome = !!pinnedToHome;
    if (tagIds !== undefined) {
      data.tags = {
        set: tagIds.map((id: string) => ({ id })),
      };
    }

    const news = await prisma.news.update({
      where: { id: req.params.id },
      data,
      include: {
        author: { select: { id: true, name: true, avatar: true } },
        category: true,
        subcategory: true,
        tags: true,
      },
    });

    // Записываем изменение в историю
    await prisma.newsHistory.create({
      data: {
        newsId: news.id,
        title: news.title,
        summary: news.summary,
        content: news.content,
        labels: news.labels,
        categoryId: news.categoryId,
        subcategoryId: news.subcategoryId,
        tagIds: news.tags.map((t: any) => t.id),
        coverImage: news.coverImage,
        isPublished: news.isPublished,
        pinnedToHome: news.pinnedToHome,
        editorId: user.id,
        editorName: user.name || user.email,
      },
    });

    res.json(news);
  } catch (err: any) {
    console.error('[news:update]', err);
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Новость с таким slug уже существует' });
    }
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/news/:id
 * Удалить новость
 */
router.delete('/:id', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user.role !== 'admin' && user.canEditNews === false) {
      return res.status(403).json({ error: 'У вашей роли нет права редактировать новости' });
    }

    // Новости платформы может редактировать только главный администратор платформы
    if (!(await forbidPlatformNewsEdit(req.params.id, res))) return;
    const existing = await prisma.news.findUnique({
      where: { id: req.params.id },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    if (existing.authorId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'Нет прав на удаление' });
    }

    await prisma.news.delete({ where: { id: req.params.id } });
    broadcast(CHANNELS.NEWS, { action: 'delete', entity: 'news', id: req.params.id });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[news:delete]', err);
    res.status(500).json({ error: err.message });
  }
});

// ========== КАТЕГОРИИ ==========

/**
 * GET /api/news/categories/list
 * Получить все категории с подкатегориями
 */
/**
 * POST /api/news/:id/publish-to-vk
 * Опубликовать новость постом на стене группы ВК (плагин «ВК сообщество»)
 */
router.post('/:id/publish-to-vk', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user.role !== 'admin' && user.canEditNews === false) {
      return res.status(403).json({ error: 'У вашей роли нет права редактировать новости' });
    }

    // Новости платформы может редактировать только главный администратор платформы
    if (!(await forbidPlatformNewsEdit(req.params.id, res))) return;
    const existing = await prisma.news.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }
    // Публиковать может автор или админ (как редактирование)
    if (existing.authorId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'Нет прав на редактирование' });
    }
    const result = await publishNewsToVk(existing.id);
    res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[news:publish-to-vk]', err);
    // Сохраняем ошибку на новости для отображения в редакторе
    try {
      await prisma.news.update({
        where: { id: req.params.id },
        data: { vkPublishError: (err.message || 'Ошибка публикации').slice(0, 500) },
      });
    } catch {}
    res.status(502).json({ error: err.message || 'Не удалось опубликовать в ВК' });
  }
});

router.get('/categories/list', async (_req, res) => {
  try {
    const categories = await prisma.newsCategory.findMany({
      include: { subcategories: { orderBy: { name: 'asc' } } },
      orderBy: { sortOrder: 'asc' },
    });
    res.json(categories);
  } catch (err: any) {
    console.error('[news:categories]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/news/categories
 * Создать категорию
 */
router.post('/categories', requireUser, async (req, res) => {
  try {
    const { name, slug, color, sortOrder } = req.body;
    if (!name?.trim() || !slug?.trim()) {
      return res.status(400).json({ error: 'Название и slug обязательны' });
    }
    const category = await prisma.newsCategory.create({
      data: {
        name: name.trim(),
        slug: slug.trim(),
        color: color || '#007AFF',
        sortOrder: sortOrder || 0,
      },
    });
    res.status(201).json(category);
  } catch (err: any) {
    console.error('[news:createCategory]', err);
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Категория с таким slug уже существует' });
    }
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/news/categories/:id
 * Обновить категорию
 */
router.patch('/categories/:id', requireUser, async (req, res) => {
  try {
    const { name, slug, color, sortOrder } = req.body;
    const category = await prisma.newsCategory.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(slug !== undefined && { slug: slug.trim() }),
        ...(color !== undefined && { color }),
        ...(sortOrder !== undefined && { sortOrder }),
      },
    });
    res.json(category);
  } catch (err: any) {
    console.error('[news:updateCategory]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/news/categories/:id
 * Удалить категорию
 */
router.delete('/categories/:id', requireUser, async (req, res) => {
  try {
    await prisma.newsCategory.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[news:deleteCategory]', err);
    res.status(500).json({ error: err.message });
  }
});

// ========== ПОДКАТЕГОРИИ ==========

/**
 * POST /api/news/subcategories
 * Создать подкатегорию
 */
router.post('/subcategories', requireUser, async (req, res) => {
  try {
    const { name, slug, categoryId } = req.body;
    if (!name?.trim() || !slug?.trim() || !categoryId) {
      return res.status(400).json({ error: 'Название, slug и категория обязательны' });
    }
    const subcategory = await prisma.newsSubcategory.create({
      data: {
        name: name.trim(),
        slug: slug.trim(),
        categoryId,
      },
    });
    res.status(201).json(subcategory);
  } catch (err: any) {
    console.error('[news:createSubcategory]', err);
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Подкатегория с таким slug уже существует в этой категории' });
    }
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/news/subcategories/:id
 * Обновить подкатегорию
 */
router.patch('/subcategories/:id', requireUser, async (req, res) => {
  try {
    const { name, slug, categoryId } = req.body;
    const subcategory = await prisma.newsSubcategory.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(slug !== undefined && { slug: slug.trim() }),
        ...(categoryId !== undefined && { categoryId }),
      },
    });
    res.json(subcategory);
  } catch (err: any) {
    console.error('[news:updateSubcategory]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/news/subcategories/:id
 * Удалить подкатегорию
 */
router.delete('/subcategories/:id', requireUser, async (req, res) => {
  try {
    await prisma.newsSubcategory.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[news:deleteSubcategory]', err);
    res.status(500).json({ error: err.message });
  }
});

// ========== ТЕГИ ==========

/**
 * GET /api/news/tags/list
 * Получить все теги
 */
router.get('/tags/list', async (_req, res) => {
  try {
    const tags = await prisma.newsTag.findMany({
      orderBy: { name: 'asc' },
    });
    res.json(tags);
  } catch (err: any) {
    console.error('[news:tags]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/news/tags
 * Создать тег
 */
router.post('/tags', requireUser, async (req, res) => {
  try {
    const { name, slug, color } = req.body;
    if (!name?.trim() || !slug?.trim()) {
      return res.status(400).json({ error: 'Название и slug обязательны' });
    }
    const tag = await prisma.newsTag.create({
      data: {
        name: name.trim(),
        slug: slug.trim(),
        color: color || '#10b981',
      },
    });
    res.status(201).json(tag);
  } catch (err: any) {
    console.error('[news:createTag]', err);
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'Тег с таким названием или slug уже существует' });
    }
    res.status(500).json({ error: err.message });
  }
});

/**
 * PATCH /api/news/tags/:id
 * Обновить тег
 */
router.patch('/tags/:id', requireUser, async (req, res) => {
  try {
    const { name, slug, color } = req.body;
    const tag = await prisma.newsTag.update({
      where: { id: req.params.id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(slug !== undefined && { slug: slug.trim() }),
        ...(color !== undefined && { color }),
      },
    });
    res.json(tag);
  } catch (err: any) {
    console.error('[news:updateTag]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/news/tags/:id
 * Удалить тег
 */
router.delete('/tags/:id', requireUser, async (req, res) => {
  try {
    await prisma.newsTag.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[news:deleteTag]', err);
    res.status(500).json({ error: err.message });
  }
});

// ========== ИСТОРИЯ ==========

/**
 * GET /api/news/:id/history
 * Получить историю изменений новости
 */
router.get('/:id/history', requireUser, async (req, res) => {
  try {
    const history = await prisma.newsHistory.findMany({
      where: { newsId: req.params.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json(history);
  } catch (err: any) {
    console.error('[news:history]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/news/:id/history/:historyId/restore
 * Восстановить версию из истории
 */
router.post('/:id/history/:historyId/restore', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    if (user.role !== 'admin' && user.canEditNews === false) {
      return res.status(403).json({ error: 'У вашей роли нет права редактировать новости' });
    }

    // Новости платформы может редактировать только главный администратор платформы
    if (!(await forbidPlatformNewsEdit(req.params.id, res))) return;
    const historyEntry = await prisma.newsHistory.findUnique({
      where: { id: req.params.historyId },
    });

    if (!historyEntry || historyEntry.newsId !== req.params.id) {
      return res.status(404).json({ error: 'Версия не найдена' });
    }

    const existing = await prisma.news.findUnique({
      where: { id: req.params.id },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    if (existing.authorId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'Нет прав на восстановление' });
    }

    // Восстанавливаем данные из истории
    const news = await prisma.news.update({
      where: { id: req.params.id },
      data: {
        title: historyEntry.title,
        summary: historyEntry.summary,
        content: historyEntry.content,
        labels: historyEntry.labels,
        categoryId: historyEntry.categoryId,
        subcategoryId: historyEntry.subcategoryId,
        coverImage: historyEntry.coverImage,
        isPublished: historyEntry.isPublished,
        pinnedToHome: historyEntry.pinnedToHome,
        tags: {
          set: historyEntry.tagIds.map((id: string) => ({ id })),
        },
      },
      include: {
        author: { select: { id: true, name: true, avatar: true } },
        category: true,
        subcategory: true,
        tags: true,
      },
    });

    // Записываем факт восстановления в историю
    await prisma.newsHistory.create({
      data: {
        newsId: news.id,
        title: news.title,
        summary: news.summary,
        content: news.content,
        labels: news.labels,
        categoryId: news.categoryId,
        subcategoryId: news.subcategoryId,
        tagIds: historyEntry.tagIds,
        coverImage: news.coverImage,
        isPublished: news.isPublished,
        pinnedToHome: news.pinnedToHome,
        editorId: user.id,
        editorName: user.name || user.email,
      },
    });

    res.json(news);
  } catch (err: any) {
    console.error('[news:restore]', err);
    res.status(500).json({ error: err.message });
  }
});

// ========== РЕАКЦИИ (ЛАЙКИ/ДИЗЛАЙКИ) ==========

/**
 * POST /api/news/:id/reaction
 * Поставить/сменить/убрать реакцию на новость
 * Body: { type: 'like' | 'dislike' | null }
 */
router.post('/:id/reaction', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    const { type } = req.body;

    if (type !== undefined && type !== null && type !== 'like' && type !== 'dislike') {
      return res.status(400).json({ error: 'Некорректный тип реакции' });
    }

    const news = await prisma.news.findUnique({ where: { id: req.params.id } });
    if (!news) {
      // Новость платформы, открытая с tenant'а: FK userId не пройдёт в платформенной БД
      const tenant = currentTenant();
      if (tenant && !tenant.isMain) {
        const platformNews = await (platformPrisma as any).news.findUnique({
          where: { id: req.params.id },
          select: { id: true },
        });
        if (platformNews) {
          return res.status(403).json({ error: 'Реакции к новостям платформы доступны на welans.cc' });
        }
      }
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    if (type) {
      await prisma.newsReaction.upsert({
        where: { newsId_userId: { newsId: req.params.id, userId: user?.id ?? '' } },
        create: { newsId: req.params.id, userId: user.id, type },
        update: { type },
      });
    } else {
      await prisma.newsReaction.deleteMany({
        where: { newsId: req.params.id, userId: user.id },
      });
    }

    const counts = await prisma.newsReaction.groupBy({
      by: ['type'],
      where: { newsId: req.params.id },
      _count: { _all: true },
    });

    const result = {
      likes: counts.find((c) => c.type === 'like')?._count._all || 0,
      dislikes: counts.find((c) => c.type === 'dislike')?._count._all || 0,
      myReaction: type || null,
    };

    broadcast(CHANNELS.NEWS, { action: 'reaction', entity: 'news', id: req.params.id, ...result });
    res.json(result);
  } catch (err: any) {
    console.error('[news:reaction]', err);
    res.status(500).json({ error: err.message });
  }
});

// ========== КОММЕНТАРИИ ==========

/**
 * GET /api/news/:id/comments
 * Список комментариев к новости
 */
router.get('/:id/comments', async (req, res) => {
  try {
    // Комментарии платформенной новости читаем из платформенной БД
    // (пользователи tenant'ов пишут туда через POST /:id/comments)
    let commentsDb: any = prisma;
    const tenant0 = currentTenant();
    if (tenant0 && !tenant0.isMain) {
      const local = await prisma.news.findUnique({ where: { id: req.params.id }, select: { id: true } });
      if (!local) {
        const platformNews = await (platformPrisma as any).news.findUnique({ where: { id: req.params.id }, select: { id: true } });
        if (platformNews) commentsDb = platformPrisma;
      }
    }
    const comments = await commentsDb.newsComment.findMany({
      where: { newsId: req.params.id },
      include: {
        author: { select: { id: true, name: true, avatar: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json(comments);
  } catch (err: any) {
    console.error('[news:comments]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/news/:id/comments
 * Добавить комментарий к новости
 */
router.post('/:id/comments', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    const { content } = req.body;

    if (!content?.trim() || !content.replace(/<[^>]*>/g, '').trim()) {
      return res.status(400).json({ error: 'Комментарий не может быть пустым' });
    }
    if (content.length > 5000) {
      return res.status(400).json({ error: 'Комментарий слишком длинный' });
    }

    let news: any = await prisma.news.findUnique({ where: { id: req.params.id } });
    if (!news) {
      // Новость платформы, открытая с tenant'а: все авторизованные пользователи
      // могут комментировать. Пользователь tenant'а отсутствует в платформенной БД,
      // поэтому автор фиксируется строкой authorName.
      const tenant = currentTenant();
      if (tenant && !tenant.isMain) {
        const platformNews = await (platformPrisma as any).news.findUnique({
          where: { id: req.params.id },
          select: { id: true, authorId: true, title: true },
        });
        if (platformNews) {
          const comment = await (platformPrisma as any).newsComment.create({
            data: {
              newsId: req.params.id,
              authorName: user.name || user.email || 'Пользователь',
              content: content.trim(),
            },
          });
          // Уведомляем автора новости платформы (кроме самого комментатора)
          if (platformNews.authorId !== user.id) {
            try {
              const notif = await (platformPrisma as any).notification.create({
                data: {
                  userId: platformNews.authorId,
                  type: 'comment',
                  title: 'Новый комментарий',
                  body: `${user.name || 'Пользователь'} прокомментировал новость "${platformNews.title}"`,
                  entityType: 'news',
                  entityId: platformNews.id,
                },
              });
              notificationEmitter.emit('notification', { userId: platformNews.authorId, notification: notif });
            } catch (e) {
              console.error('Failed to create notification:', e);
            }
          }
          return res.status(201).json(comment);
        }
      }
      return res.status(404).json({ error: 'Новость не найдена' });
    }

    const comment = await prisma.newsComment.create({
      data: {
        newsId: req.params.id,
        authorId: user.id,
        content: content.trim(),
      },
      include: {
        author: { select: { id: true, name: true, avatar: true } },
      },
    });

    // Уведомляем автора новости (кроме самого комментатора)
    if (news.authorId !== user.id) {
      try {
        const notif = await prisma.notification.create({
          data: {
            userId: news.authorId,
            type: 'comment',
            title: 'Новый комментарий',
            body: `${user.name || 'Пользователь'} прокомментировал новость "${news.title}"`,
            entityType: 'news',
            entityId: news.id,
          },
        });
        // Доставка в /api/notifications/stream (как в createNotification)
        notificationEmitter.emit('notification', { userId: news.authorId, notification: notif });
      } catch (e) {
        console.error('Failed to create notification:', e);
      }
    }

    broadcast(CHANNELS.NEWS, { action: 'new_comment', entity: 'news', id: req.params.id, comment });
    res.status(201).json(comment);
  } catch (err: any) {
    console.error('[news:addComment]', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * DELETE /api/news/:id/comments/:commentId
 * Удалить комментарий (автор или админ)
 */
router.delete('/:id/comments/:commentId', requireUser, async (req, res) => {
  try {
    const user = (req as any).user;
    const comment = await prisma.newsComment.findUnique({
      where: { id: req.params.commentId },
    });

    if (!comment || comment.newsId !== req.params.id) {
      return res.status(404).json({ error: 'Комментарий не найден' });
    }

    if (comment.authorId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ error: 'Нет прав на удаление' });
    }

    await prisma.newsComment.delete({ where: { id: comment.id } });
    broadcast(CHANNELS.NEWS, { action: 'delete_comment', entity: 'news', id: req.params.id, commentId: comment.id });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[news:deleteComment]', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
