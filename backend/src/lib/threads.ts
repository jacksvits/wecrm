// Ядро плагина «Скачивание из Threads».
// threads.com с сервера недоступен (блок на уровне провайдера) — весь трафик идёт
// через локальный VPN-прокси (sing-box, контейнер vpn, mixed :2080). Паттерн прокси
// взят из telegram-api.ts (TELEGRAM_PROXY_URL), fallback — http://vpn:2080.
//
// Резолв построен на SSR для краулеров: share-ссылка (/share/<code>) с обычным
// браузерным UA отдаёт пустую SPA-оболочку, а с краулер-UA (facebookexternalhit)
// отвечает 302 на пост, а пост — полным SSR-HTML с video_versions/image_versions
// (проверено 2026-12-26 на живом посте). GraphQL-фолбэк (doc_id BarcelonaPostPage
// DownwardQuery = 42055502267381915) сознательно не используем: doc_id живёт
// недолго, SSR-канал стабильнее и проще.
import http from 'http';
import https from 'https';
import tls from 'tls';
import { URL } from 'url';

const PROXY_URL = process.env.THREADS_PROXY_URL || process.env.TELEGRAM_PROXY_URL || 'http://vpn:2080';
// Краулер-UA: с ним Threads отдаёт SSR-страницу поста (иначе — пустой SPA-шелл).
// Набор из трёх UA с ротацией: Threads нестабилен через VPN-выход — иногда отдаёт
// «лайт»-вариант страницы без video_versions; повтор с другим UA помогает (обнаружено 2026-12-26).
const CRAWLER_UAS = [
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Twitterbot/1.0',
];
const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 8 * 1024 * 1024;

export interface ThreadsMedia {
  kind: 'video' | 'image';
  url: string;
  width?: number;
  height?: number;
}

export interface ThreadsResolution {
  postUrl: string;
  title: string;
  media: ThreadsMedia[];
}

// Допустимые хосты медиа (anti-SSRF): CDN Meta + сами домены Threads
const ALLOWED_MEDIA_HOSTS = ['.cdninstagram.com', '.fbcdn.net', '.threads.com', '.threads.net'];

export function isAllowedMediaUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_MEDIA_HOSTS.some((h) => host === h.slice(1) || host.endsWith(h));
  } catch {
    return false;
  }
}

// Нормализация входной ссылки: принимаем threads.com/threads.net, share/post/permalink
export function normalizeThreadsInput(raw: string): string {
  const input = (raw || '').trim();
  if (!/^https?:\/\//i.test(input)) {
    // «как в браузере»: www.threads.com/share/... или threads.com/@u/post/...
    if (/^(www\.)?(threads\.(com|net))\//i.test(input)) return 'https://' + input;
    throw new Error('Вставьте ссылку на пост Threads (https://www.threads.com/...)');
  }
  const u = new URL(input);
  const host = u.hostname.toLowerCase();
  const isThreads = host === 'threads.com' || host === 'threads.net' ||
    host.endsWith('.threads.com') || host.endsWith('.threads.net');
  if (!isThreads) throw new Error('Ссылка должна вести на threads.com или threads.net');
  return u.href;
}

interface ProxyResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

// GET/POST через CONNECT-туннель VPN-прокси (проверенный на проде паттерн)
function proxyRequest(target: string, options: { method?: string; body?: string | null; maxBytes?: number; userAgent?: string } = {}): Promise<ProxyResponse> {
  return new Promise((resolve, reject) => {
    const u = new URL(target);
    const proxy = new URL(PROXY_URL);
    const req = http.request({ host: proxy.hostname, port: Number(proxy.port) || 2080, method: 'CONNECT', path: `${u.host}:443`, headers: { Host: u.host } });
    req.on('connect', (res, socket) => {
      if (res.statusCode !== 200) { socket.destroy(); return reject(new Error(`Proxy CONNECT ${res.statusCode}`)); }
      const sock = tls.connect({ host: u.hostname, socket, servername: u.hostname }, () => {
        const r = https.request({
          hostname: u.hostname,
          path: u.pathname + u.search,
          method: options.method || 'GET',
          createConnection: () => sock,
          headers: {
            'User-Agent': options.userAgent || CRAWLER_UAS[0],
            'Accept': 'text/html,application/xhtml+xml',
            ...(options.body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(options.body) } : {}),
          },
          timeout: 45000,
        }, (res2) => {
          const max = options.maxBytes || MAX_HTML_BYTES;
          const chunks: Buffer[] = [];
          let n = 0;
          res2.on('data', (c) => { n += c.length; if (n < max) chunks.push(c); });
          res2.on('end', () => resolve({ status: res2.statusCode || 0, headers: res2.headers, body: Buffer.concat(chunks).toString('utf8') }));
        });
        r.on('timeout', () => { r.destroy(new Error('Timeout')); });
        r.on('error', reject);
        if (options.body) r.write(options.body);
        r.end();
      });
      sock.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(45000, () => { req.destroy(new Error('Proxy timeout')); });
    req.end();
  });
}

// Извлечение всех блоков "video_versions"/"image_versions" из SSR-HTML (JSON с эскейпами)
function extractVersions(html: string, block: 'video_versions' | 'image_versions'): any[] {
  const out: any[] = [];
  let from = 0;
  const needle = `"${block}":`;
  while (true) {
    const i = html.indexOf(needle, from);
    if (i < 0) break;
    let j = i + needle.length;
    let depth = 0;
    do {
      const ch = html[j];
      if (ch === '[') depth++;
      else if (ch === ']') depth--;
      j++;
    } while (depth > 0 && j < html.length);
    // raw включает крайние скобки [ ] — парсим как есть (без двойного оборачивания)
    const raw = html.slice(i + needle.length, j - 1)
      .replace(/\\\//g, '/').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) out.push(...arr);
    } catch { /* повреждённый блок — пропускаем */ }
    from = j;
  }
  return out;
}

// Загрузка HTML поста с проходом цепочки редиректов (share → пост)
async function fetchPostHtml(inputUrl: string, userAgent: string): Promise<{ html: string; url: string }> {
  let current = normalizeThreadsInput(inputUrl);
  let lastHtml = '';
  let lastUrl = current;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const r = await proxyRequest(current, { userAgent });
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      current = new URL(r.headers.location, current).href;
      lastUrl = current;
      continue;
    }
    if (r.status !== 200) throw new Error(`Threads вернул HTTP ${r.status}`);
    lastHtml = r.body;
    lastUrl = current;
    break;
  }
  if (!lastHtml) throw new Error('Threads не ответил страницей поста');
  return { html: lastHtml, url: lastUrl };
}

// Резолв ссылки → список медиа поста.
// Threads через VPN-выход нестабилен: иногда отдаёт «лайт»-вариант без video_versions.
// Поэтому до 3 попыток с ротацией краулер-UA и паузой — выходим, как только медиа найдены.
export async function resolveThreadsMedia(inputUrl: string): Promise<ThreadsResolution> {
  let lastHtml = '';
  let lastUrl = normalizeThreadsInput(inputUrl);
  let lastError: any = null;

  for (let attempt = 0; attempt < CRAWLER_UAS.length; attempt++) {
    try {
      const r = await fetchPostHtml(inputUrl, CRAWLER_UAS[attempt]);
      lastHtml = r.html;
      lastUrl = r.url;
      const videos = extractVersions(lastHtml, 'video_versions')
        .filter((v) => v && typeof v.url === 'string' && isAllowedMediaUrl(v.url));
      if (videos.length) return buildResolution(lastUrl, lastHtml, videos);
      lastError = new Error('Threads отдал страницу без video_versions (лайт-вариант)');
    } catch (e: any) {
      lastError = e;
    }
    if (attempt < CRAWLER_UAS.length - 1) {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  throw lastError || new Error('Медиа не найдены');
}

function buildResolution(postUrl: string, html: string, rawVideos: any[]): ThreadsResolution {
  const videos = rawVideos
    .map((v) => ({ kind: 'video' as const, url: v.url, width: v.width, height: v.height }));

  const seenImg = new Set<string>();
  const images = extractVersions(html, 'image_versions')
    .filter((v) => v && typeof v.url === 'string' && isAllowedMediaUrl(v.url) && (v.width ?? 0) >= 480)
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
    .filter((v) => {
      // у разных вариантов одной картинки URL отличаются только параметрами — дедуп по базовому пути
      const base = v.url.split('?')[0].replace(/\/[a-z0-9]+\.(jpg|jpeg|png|webp)$/i, '');
      if (seenImg.has(base)) return false;
      seenImg.add(base);
      return true;
    })
    .map((v) => ({ kind: 'image' as const, url: v.url, width: v.width, height: v.height }));

  // og-изображение — если вдруг image_versions пусты
  if (!videos.length && !images.length) {
    const og = html.match(/property="og:image"[^>]*content="([^"]+)"/) || html.match(/content="([^"]+)"[^>]*property="og:image"/);
    if (og && isAllowedMediaUrl(og[1])) images.push({ kind: 'image', url: og[1] });
  }

  if (!videos.length && !images.length) {
    throw new Error('Медиа не найдены: пост недоступен без входа, удалён или ссылка битая');
  }

  const title = (html.match(/<title>([^<]{0,300})/) || [])[1]?.trim() || '';
  return { postUrl, title, media: [...videos, ...images] };
}

// Стриминговое скачивание медиа-файла через прокси (pipe в ответ express)
export function streamThreadsMedia(mediaUrl: string, res: any): Promise<void> {
  return new Promise((resolve, reject) => {
    const u = new URL(mediaUrl);
    const proxy = new URL(PROXY_URL);
    const req = http.request({ host: proxy.hostname, port: Number(proxy.port) || 2080, method: 'CONNECT', path: `${u.host}:443`, headers: { Host: u.host } });
    req.on('connect', (r, socket) => {
      if (r.statusCode !== 200) { socket.destroy(); return reject(new Error(`Proxy CONNECT ${r.statusCode}`)); }
      const sock = tls.connect({ host: u.hostname, socket, servername: u.hostname }, () => {
        const rq = https.request({
          hostname: u.hostname,
          path: u.pathname + u.search,
          method: 'GET',
          createConnection: () => sock,
          headers: { 'User-Agent': CRAWLER_UAS[0], 'Accept': '*/*' },
          timeout: 120000,
        }, (up) => {
          if (up.statusCode !== 200) { up.resume(); return reject(new Error(`CDN вернул HTTP ${up.statusCode}`)); }
          const ctype = up.headers['content-type'] || 'application/octet-stream';
          const ext = ctype.includes('video') ? '.mp4' : ctype.includes('image') ? '.jpg' : '';
          const code = (mediaUrl.match(/\/post\/([A-Za-z0-9_-]+)/) || [])[1] || 'threads';
          res.setHeader('Content-Type', ctype);
          res.setHeader('Content-Disposition', `attachment; filename="threads-${code}${ext}"`);
          if (up.headers['content-length']) res.setHeader('Content-Length', up.headers['content-length']);
          up.pipe(res);
          up.on('end', () => resolve());
          up.on('error', reject);
          res.on('error', reject);
        });
        rq.on('timeout', () => { rq.destroy(new Error('Timeout')); });
        rq.on('error', reject);
        rq.end();
      });
      sock.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(45000, () => { req.destroy(new Error('Proxy timeout')); });
    req.end();
  });
}
