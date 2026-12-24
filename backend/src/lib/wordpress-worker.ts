// Авто-синхронизация WordPress: фоновый цикл по всем активным tenant'ам.
// Интервал задаётся WORDPRESS_SYNC_MINUTES (по умолчанию 15 минут).
// Для каждого tenant'а с активным плагином: импорт заказов (если включён)
// и подтягивание товаров/цен/остатков/фото (если включено направление «с сайта»).
import { listWorkerTenants, withTenant } from './tenant.js';
import { getWpSettings } from './wordpress.js';
import { syncOrdersNow, syncProductsNow } from './wordpress-sync.js';

const INTERVAL_MS = Math.max(5, Number(process.env.WORDPRESS_SYNC_MINUTES || 15)) * 60 * 1000;

export function startWordpressWorker(): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const tenants = await listWorkerTenants();
      for (const t of tenants) {
        try {
          await withTenant(t, async () => {
            const s = await getWpSettings();
            if (!s || !s.isActive) return;
            if (s.importOrders) {
              const r = await syncOrdersNow();
              if (r.stats.imported || r.stats.errors) console.log(`[wordpress-worker] ${t.slug}: заказы`, r.stats);
            }
            if (s.pullProducts) {
              const r = await syncProductsNow();
              if (r.stats.created || r.stats.errors) console.log(`[wordpress-worker] ${t.slug}: товары`, r.stats);
            }
          });
        } catch (e: any) {
          console.error(`[wordpress-worker] ${t.slug}:`, e.message);
        }
      }
    } catch (e: any) {
      console.error('[wordpress-worker] tick:', e.message);
    } finally {
      running = false;
    }
  };
  setInterval(tick, INTERVAL_MS);
  console.log(`[wordpress-worker] запущен, интервал ${Math.round(INTERVAL_MS / 60000)} мин`);
}
