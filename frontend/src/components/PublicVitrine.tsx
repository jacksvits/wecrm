import { useEffect, useState } from 'react';
import { Vitrine } from './Vitrine';
import { useBrandLogo } from '../lib/branding';
import { CookieConsent } from './CookieConsent';
import { usePageSeo } from '../lib/usePageTitle';
import PublicAuthArea from './PublicAuthArea';
import PublicNavMenu from './PublicNavMenu';
import { PublicCartButton } from './PublicCartButton';

// Публичная страница витрины (каталог) — доступна без авторизации.
// Открывается по адресу /vitrine, в т.ч. по ссылке «Каталог» с лендинга /welans/.
export default function PublicVitrine() {
  usePageSeo({
    title: 'WeLANS - Магазин',
    description: 'Магазин WeLANS — каталог товаров: описания, цены и наличие.',
    canonical: `${window.location.origin}/shop`,
  });
  const [q, setQ] = useState('');
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const h = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);
  const brandLogo = useBrandLogo(false);
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: 'var(--bg-color, #f5f5f7)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 16px', borderBottom: '1px solid var(--border-color, #e0e0e0)', background: 'var(--bg-secondary, #fff)' }}>
        <a href={window.location.origin} style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }} aria-label="WeLANS — на главную">
          <img src={brandLogo} alt="WeCRM" style={{ height: 34, maxWidth: 140, objectFit: 'contain' }} />
        </a>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Поиск по каталогу…"
          style={{ flex: 1, minWidth: 0, padding: '10px 14px', borderRadius: 12, border: '1px solid var(--border-color, #e0e0e0)', fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
        />
        <PublicNavMenu />
        <PublicCartButton />
        <PublicAuthArea mobile={isMobile} avatarModal={isMobile} />
      </div>
      <Vitrine search={q} />
      <CookieConsent />
    </div>
  );
}