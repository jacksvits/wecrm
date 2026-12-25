// === Брендинг: кастомные иконка приложения и логотип из системных настроек ===
import { useEffect, useState } from 'react';

export interface Branding {
  iconUrl: string | null;
  iconUrl512: string | null;
  appleTouchIconUrl: string | null;
  logoUrl: string | null;
  darkLogoUrl: string | null;
  accentColor: string | null;
  defaultTheme: string | null;
  newsCoverUrl: string | null;
  // Изображение товара по умолчанию: показывается у товаров без фото (null — пустая подложка)
  productDefaultImageUrl: string | null;
  // Стиль карточек товаров на витрине: gloss | flat | neomorph
  productCardStyle: string | null;
  updatedAt: string | null;
}

let current: Branding = {
  iconUrl: null,
  iconUrl512: null,
  appleTouchIconUrl: null,
  logoUrl: null,
  darkLogoUrl: null,
  accentColor: null,
  defaultTheme: null,
  newsCoverUrl: null,
  productDefaultImageUrl: null,
  productCardStyle: null,
  updatedAt: null,
};

export function getBranding(): Branding {
  return current;
}

// Дефолтные логотипы проекта (тёмная/светлая тема)
function defaultLogo(isDark: boolean): string {
  return isDark ? '/logo.png' : '/logo-light.png';
}

function applyIconLinks() {
  if (!current.iconUrl) return;
  // Favicon
  const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (favicon) {
    favicon.type = 'image/png';
    favicon.href = current.iconUrl;
  }
  // Apple touch icon
  const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (apple && current.appleTouchIconUrl) {
    apple.href = current.appleTouchIconUrl;
  }
  // PWA-manifest больше не переопределяем на клиенте: /manifest.json отдаёт
  // backend с данными текущего tenant'а (имя из SEO-настроек, иконки брендинга).
  // Раньше здесь создавался Blob-manifest с захардкоженным «WeCRM», который
  // перекрывал серверный и ломал персонализацию на Android.
}

let brandingJsonPromise: Promise<any> | null = null;
let brandingJsonAt = 0;

/** Единый запрос /api/branding на сессию (TTL 60 с) — раньше страница запрашивала его 3 раза. */
export function fetchBrandingData(force = false): Promise<any> {
  const now = Date.now();
  if (!force && brandingJsonPromise && now - brandingJsonAt < 60_000) return brandingJsonPromise;
  const w = window as any;
  if (!force && !brandingJsonPromise && w.__wecrmBrandingPromise) {
    const shared = w.__wecrmBrandingPromise as Promise<any>;
    brandingJsonPromise = shared;
    brandingJsonAt = now;
    return shared;
  }
  brandingJsonAt = now;
  const p: Promise<any> = fetch('/api/branding')
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null);
  brandingJsonPromise = p;
  w.__wecrmBrandingPromise = p;
  p.then(v => { if (v === null && brandingJsonAt === now) brandingJsonAt = 0; });
  return p;
}

export async function loadBranding(): Promise<Branding> {
  try {
    const data = await fetchBrandingData();
    if (data) {
      current = data;
      applyIconLinks();
      // Применяем кастомный цвет акцента к CSS-переменной (null — вернуть дефолт из index.css)
      if (current.accentColor) {
        document.documentElement.style.setProperty('--custom-accent', current.accentColor);
      } else {
        document.documentElement.style.removeProperty('--custom-accent');
      }
      // Применяем тему оформления: data-palette на <html> каскадирует на весь layout
      if (current.defaultTheme && current.defaultTheme !== 'classic') {
        document.documentElement.dataset.palette = current.defaultTheme;
      } else {
        delete document.documentElement.dataset.palette;
      }
      window.dispatchEvent(new CustomEvent('brandingchange'));
    }
  } catch {
    // Остаются дефолтные значения
  }
  return current;
}

// Логотип из настроек: в тёмной теме — darkLogoUrl, в светлой — logoUrl;
// если логотип текущей темы не задан — используется основной логотип
function pickLogo(isDark: boolean): string {
  const custom = isDark ? current.darkLogoUrl : current.logoUrl;
  return custom || current.logoUrl || defaultLogo(isDark);
}

// Хук: текущий логотип с реакцией на смену темы и на обновление брендинга
export function useBrandLogo(isDark: boolean): string {
  const [logo, setLogo] = useState<string>(pickLogo(isDark));
  useEffect(() => {
    setLogo(pickLogo(isDark));
    const handler = () => setLogo(pickLogo(isDark));
    window.addEventListener('brandingchange', handler);
    return () => window.removeEventListener('brandingchange', handler);
  }, [isDark]);
  return logo;
}

// Хук: текущая иконка приложения (логотип уведомлений, кнопка push)
export function useBrandIcon(): string {
  const [icon, setIcon] = useState<string>(current.iconUrl || '/icon-192x192.png');
  useEffect(() => {
    const handler = () => setIcon(current.iconUrl || '/icon-192x192.png');
    window.addEventListener('brandingchange', handler);
    return () => window.removeEventListener('brandingchange', handler);
  }, []);
  return icon;
}

// Хук: обложка новостей по умолчанию (null — у новости без своей картинки нет обложки)
export function useBrandNewsCover(): string | null {
  const [cover, setCover] = useState<string | null>(current.newsCoverUrl);
  useEffect(() => {
    const handler = () => setCover(current.newsCoverUrl);
    window.addEventListener('brandingchange', handler);
    return () => window.removeEventListener('brandingchange', handler);
  }, []);
  return cover;
}

// Хук: изображение товара по умолчанию (null — у товара без фото пустая подложка)
export function useBrandProductDefaultImage(): string | null {
  const [img, setImg] = useState<string | null>(current.productDefaultImageUrl);
  useEffect(() => {
    const handler = () => setImg(current.productDefaultImageUrl);
    window.addEventListener('brandingchange', handler);
    return () => window.removeEventListener('brandingchange', handler);
  }, []);
  return img;
}

// Хук: стиль карточек товаров на витрине ('gloss' — по умолчанию)
export function useBrandProductCardStyle(): string {
  const [style, setStyle] = useState<string>(current.productCardStyle || 'gloss');
  useEffect(() => {
    const handler = () => setStyle(current.productCardStyle || 'gloss');
    window.addEventListener('brandingchange', handler);
    return () => window.removeEventListener('brandingchange', handler);
  }, []);
  return style;
}
