// Авто-синхронизация WordPress: фоновый цикл по всем активным tenant'ам.
// Интервалы НАСТРАИВАЮТСЯ ПОЛЬЗОВАТЕЛЕМ в настройках плагина (orderSyncMinutes /
// productSyncMinutes, 0 — только вручную) и отсчитываются от последнего прогона
// каждого вида синхронизации (вручную или автоматически).
import { listWorkerTenants, withTenant } from './tenant.js';
import { getWpSettings } from './wordpress.js';
import { syncOrdersNow, syncProductsNow } from './wordpress-sync.js';

// Тик планировщика: раз в минуту проверяем, кому пора
const TICK_MS = 60 * 1000;

export function startWordpressWorker(): void {
  let running = false;
  // Защита от наложения долгих прогонов одного tenant'а
  const busy = new Set<string>();
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const tenants = await listWorkerTenants();
      const now = Date.now();
      for (const t of tenants) {
        if (busy.has(t.slug)) continue;
        busy.add(t.slug);
        try {
          await withTenant(t, async () => {
            const s = await getWpSettings();
            if (!s || !s.isActive) return;
            const ordersDue = s.orderSyncMinutes > 0 && (!s.lastOrderSyncAt || now - new Date(s.lastOrderSyncAt).getTime() >= s.orderSyncMinutes * 60000);
            const productsDue = s.productSyncMinutes > 0 && (!s.lastProductSyncAt || now - new Date(s.lastProductSyncAt).getTime() >= s.productSyncMinutes * 60000);
            if (s.importOrders && ordersDue) {
              const r = await syncOrdersNow();
              if (r.stats.imported || r.stats.errors) console.log(`[wordpress-worker] ${t.slug}: заказы`, r.stats);
            }
            if (s.pullProducts && productsDue) {
              const r = await syncProductsNow();
              if (r.stats.created || r.stats.errors) console.log(`[wordpress-worker] ${t.slug}: товары`, r.stats);
            }
          });
        } catch (e: any) {
          console.error(`[wordpress-worker] ${t.slug}:`, e.message);
        } finally {
          busy.delete(t.slug);
        }
      }
    } catch (e: any) {
      console.error('[wordpress-worker] tick:', e.message);
    } finally {
      running = false;
    }
  };
  setInterval(tick, TICK_MS);
  console.log('[wordpress-worker] запущен: тик каждую минуту, интервалы — из настроек плагина (0 = вручную)');
}
