import dotenv from 'dotenv';
dotenv.config();
// BigInt (vkUserId, ozonProductId) сериализуется в JSON как строка
(BigInt.prototype as any).toJSON = function () { return this.toString(); };

import { EmailWorker } from './email-worker/index.js';
import { AccountingWorker } from './accounting-worker/index.js';
import { VkCommunityWorker } from './vk-community/index.js';
import { prisma } from './lib/prisma.js';
import { runOneCSync } from './lib/onec-sync.js';
import { syncProductsToOzon, syncPricesToOzon, syncPricesFromOzon, syncStocksToOzon, syncStocksFromOzon, importOzonProducts, syncOzonOrderStocks } from './lib/ozon.js';
import { importMarketItems, syncProductsToVk, syncPricesToVk, syncPricesFromVk, syncStocksToVk } from './lib/vk-market.js';
import { syncProductsToAvito, syncPricesToAvito, syncPricesFromAvito, importAvitoItems } from './lib/avito.js';
import { pollAvitoMessages } from './lib/avito-messenger.js';
import { syncPricesToYm, syncPricesFromYm, syncStocksToYm, pollYandexMarketOrders } from './lib/yandex-market.js';
import { syncProductsToWb, syncPricesToWb, syncPricesFromWb, syncStocksToWb, syncStocksFromWb, importWbProducts } from './lib/wb.js';
import { listWorkerTenants, withTenant, TenantInfo } from './lib/tenant.js';
import { runStatusAutoChange } from './lib/status-auto-change.js';
import { syncRssFeeds, isRssSyncRunning } from './lib/rss-sync.js';
import { syncGoogleNews, isGoogleNewsSyncRunning } from './lib/google-news-sync.js';

/**
 * Entry-point для worker-контейнера (мультитенантный).
 *
 * Запускается как отдельный процесс (не HTTP-сервер).
 * Интеграции (IMAP email, бухгалтерия, VK Long Poll, 1С, OZON) работают
 * отдельно для главной организации и каждого активного tenant'а:
 * раз в 30 секунд список организаций сверяется с набором запущенных
 * воркеров — лишние останавливаются, новые стартуют. Каждый воркер
 * запускается в контексте своего tenant'а (AsyncLocalStorage), поэтому
 * глобальный `prisma` обращается к БД нужной организации.
 */

type TimerBag = { emails?: EmailWorker[]; emailSig?: string; accounting?: AccountingWorker; vk?: VkCommunityWorker; rssTimer?: NodeJS.Timeout; googleNewsTimer?: NodeJS.Timeout; onecTimer?: NodeJS.Timeout; onecSig?: string; ozonProductsTimer?: NodeJS.Timeout; ozonPricesTimer?: NodeJS.Timeout; ozonStocksTimer?: NodeJS.Timeout; ozonOrdersTimer?: NodeJS.Timeout; ozonSig?: string; ozonOrdersSig?: string; vkProductsTimer?: NodeJS.Timeout; vkPricesTimer?: NodeJS.Timeout; vkStocksTimer?: NodeJS.Timeout; vkSig?: string; wbProductsTimer?: NodeJS.Timeout; wbPricesTimer?: NodeJS.Timeout; wbStocksTimer?: NodeJS.Timeout; wbSig?: string; avitoProductsTimer?: NodeJS.Timeout; avitoPricesTimer?: NodeJS.Timeout; avitoStocksTimer?: NodeJS.Timeout; avitoChatsTimer?: NodeJS.Timeout; avitoSig?: string; ymPricesTimer?: NodeJS.Timeout; ymStocksTimer?: NodeJS.Timeout; ymOrdersTimer?: NodeJS.Timeout; ymSig?: string; statusAutoTimer?: NodeJS.Timeout };

/** Интервал проверки «Авто смены» статусов */
const STATUS_AUTO_CHANGE_MS = 60_000;

const instances = new Map<string, TimerBag>();
const SYNC_MS = 30_000;

function tenantKey(t: TenantInfo): string {
  return t.isMain ? 'main' : t.slug;
}

function stopBag(key: string, bag: TimerBag) {
  for (const w of bag.emails || []) { try { w.stop(); } catch { /* ignore */ } }
  try { bag.accounting?.stop(); } catch { /* ignore */ }
  try { bag.vk?.stop(); } catch { /* ignore */ }
  if (bag.rssTimer) clearInterval(bag.rssTimer);
  if (bag.googleNewsTimer) clearInterval(bag.googleNewsTimer);
  if (bag.onecTimer) clearInterval(bag.onecTimer);
  if (bag.ozonProductsTimer) clearInterval(bag.ozonProductsTimer);
  if (bag.ozonPricesTimer) clearInterval(bag.ozonPricesTimer);
  if (bag.ozonStocksTimer) clearInterval(bag.ozonStocksTimer);
  if (bag.ozonOrdersTimer) clearInterval(bag.ozonOrdersTimer);
  if (bag.vkProductsTimer) clearInterval(bag.vkProductsTimer);
  if (bag.vkPricesTimer) clearInterval(bag.vkPricesTimer);
  if (bag.vkStocksTimer) clearInterval(bag.vkStocksTimer);
  if (bag.wbProductsTimer) clearInterval(bag.wbProductsTimer);
  if (bag.wbPricesTimer) clearInterval(bag.wbPricesTimer);
  if (bag.wbStocksTimer) clearInterval(bag.wbStocksTimer);
  if (bag.avitoProductsTimer) clearInterval(bag.avitoProductsTimer);
  if (bag.avitoPricesTimer) clearInterval(bag.avitoPricesTimer);
  if (bag.avitoStocksTimer) clearInterval(bag.avitoStocksTimer);
  if (bag.avitoChatsTimer) clearInterval(bag.avitoChatsTimer);
  if (bag.ymPricesTimer) clearInterval(bag.ymPricesTimer);
  if (bag.ymStocksTimer) clearInterval(bag.ymStocksTimer);
  if (bag.ymOrdersTimer) clearInterval(bag.ymOrdersTimer);
  if (bag.statusAutoTimer) clearInterval(bag.statusAutoTimer);
  instances.delete(key);
  console.log(`[Worker] Воркеры остановлены для tenant ${key}`);
}

/** Поднимает/гасит воркеры интеграций для одного tenant'а по его настройкам */
async function syncTenant(t: TenantInfo): Promise<void> {
  const key = tenantKey(t);
  let bag = instances.get(key);
  if (!bag) { bag = {}; instances.set(key, bag); }

  // --- «Авто смена» статусов (раз в минуту, независимо от «тяжёлых» интеграций ниже) ---
  if (!bag.statusAutoTimer) {
    const runStatusAutoChangeJob = async () => {
      try {
        await runStatusAutoChange();
      } catch (e: any) {
        console.error(`[Worker] Status auto-change error (${key}):`, e.message);
      }
    };
    await runStatusAutoChangeJob();
    bag.statusAutoTimer = setInterval(() => { withTenant(t, runStatusAutoChangeJob).catch((e: any) => console.error(`[Worker] Status auto-change error (${key}):`, e.message)); }, STATUS_AUTO_CHANGE_MS);
    console.log(`[Worker] Status auto-change scheduled (${key})`);
  }

  // --- Email Workers: только основной ящик из плагина «Почта» (email_settings) ---
  // Ящики из mail_accounts (почтовый клиент) намеренно НЕ обрабатываются:
  // автозадачи должны создаваться только с ящика интеграции «Почта».
  const emailSettings = await prisma.emailSettings.findFirst();
  const mailboxMap = new Map<string, { imapHost: string; imapPort: number; imapUser: string; imapPass: string; secure: boolean }>();
  if (emailSettings && emailSettings.isActive) {
    mailboxMap.set(emailSettings.imapUser, {
      imapHost: emailSettings.imapHost,
      imapPort: emailSettings.imapPort,
      imapUser: emailSettings.imapUser,
      imapPass: emailSettings.imapPass,
      secure: emailSettings.secure,
    });
  }
  const emailSig = [...mailboxMap.keys()].sort().join('|');
  if (bag.emailSig !== emailSig) {
    for (const w of bag.emails || []) { try { w.stop(); } catch { /* уже остановлен */ } }
    bag.emails = [];
    for (const box of mailboxMap.values()) {
      const worker = new EmailWorker({
        imapHost: box.imapHost,
        imapPort: box.imapPort,
        imapUser: box.imapUser,
        imapPass: box.imapPass,
        // Интервал валидируем: 0/отсутствие значения привело бы к busy-loop в setInterval
        checkIntervalMs: Math.max(10_000, emailSettings?.checkIntervalMs || 60_000),
        processedFolder: emailSettings?.processedFolder || undefined,
        defaultCreatorId: emailSettings?.defaultCreatorId || undefined,
        secure: box.secure,
        rejectUnauthorized: emailSettings?.rejectUnauthorized,
        requireTLS: emailSettings?.requireTLS,
        markAsRead: emailSettings?.markAsRead,
      });
      await worker.start();
      bag.emails!.push(worker);
    }
    bag.emailSig = emailSig;
    console.log(`[Worker] Email workers started: ${[...mailboxMap.keys()].join(', ')} (${key})`);
  }

  // --- Accounting Worker (ящик бухгалтерии) ---
  const accountingSettings = await prisma.accountingEmailSettings.findFirst();
  if (accountingSettings && accountingSettings.isActive) {
    if (!bag.accounting) {
      bag.accounting = new AccountingWorker({
        imapHost: accountingSettings.imapHost,
        imapPort: accountingSettings.imapPort,
        imapUser: accountingSettings.imapUser,
        imapPass: accountingSettings.imapPass,
        // Интервал валидируем: 0/отсутствие значения привело бы к busy-loop в setInterval
        checkIntervalMs: Math.max(10_000, accountingSettings.checkIntervalMs || 60_000),
        processedFolder: accountingSettings.processedFolder || undefined,
        secure: accountingSettings.secure,
        rejectUnauthorized: accountingSettings.rejectUnauthorized,
        requireTLS: accountingSettings.requireTLS,
      });
      await bag.accounting.start();
      console.log(`[Worker] Accounting worker started (${key})`);
    }
  } else if (bag.accounting) {
    bag.accounting.stop();
    bag.accounting = undefined;
  }

  // --- VK Community Worker ---
  const vkSettings = await prisma.vkCommunitySettings.findFirst();
  if (vkSettings && vkSettings.isActive) {
    if (!bag.vk) {
      bag.vk = new VkCommunityWorker();
      // Не блокируем syncTenant: start() → loop() — бесконечный Long Poll,
      // при await секции 1С/OZON/VK Market/WB ниже никогда не выполнялись бы
      bag.vk.start().catch((e: any) => console.error(`[Worker] VK Community worker error (${key}):`, e.message));
      console.log(`[Worker] VK Community worker started (${key})`);
    }
  } else if (bag.vk) {
    bag.vk.stop();
    bag.vk = undefined;
  }

  // --- 1С УТ 8.3 sync ---
  const onecSettings = await prisma.oneCPluginSettings.findFirst();
  // Сигнатура настроек: смена интервала пересоздаёт таймер (иначе замыкание висит на старом значении)
  const onecSig = onecSettings?.isActive && onecSettings.serviceUrl ? `1c|${Math.max(5, onecSettings.syncIntervalMinutes)}` : '';
  if (onecSig) {
    if (bag.onecSig !== onecSig) {
      if (bag.onecTimer) clearInterval(bag.onecTimer);
      const runOneCSyncJob = async () => {
        try {
          await runOneCSync();
          console.log(`[Worker] 1C sync done (${key})`);
        } catch (e: any) {
          console.error(`[Worker] 1C sync error (${key}):`, e.message);
        }
      };
      await runOneCSyncJob();
      bag.onecTimer = setInterval(runOneCSyncJob, Math.max(5, onecSettings!.syncIntervalMinutes) * 60 * 1000);
      bag.onecSig = onecSig;
      console.log(`[Worker] 1C sync scheduled (${key})`);
    }
  } else if (bag.onecTimer) {
    clearInterval(bag.onecTimer);
    bag.onecTimer = undefined;
    bag.onecSig = '';
  }

  // --- OZON Seller sync: три независимые задачи (товары, цены, остатки) по своим расписаниям ---
  // Каждая задача работает в направлении из настроек режима («В Озон» / «С Озона»).
  // Авто-синхронизация запускается только при включённой опции «Авто синхронизация»;
  // ручная синхронизация из настроек плагина доступна независимо от неё
  const ozonSettings = await prisma.ozonSellerSettings.findFirst();
  // Сигнатура настроек: смена режима («В Озон»/«С Озона») или интервала пересоздаёт таймеры —
  // иначе замыкания висят на старых настройках и синхронизация идёт в прежнем направлении
  const ozonSig = ozonSettings?.isActive && ozonSettings.autoSync
    ? `ozon|${ozonSettings.productsMode}|${ozonSettings.pricesMode}|${ozonSettings.stocksMode}|${ozonSettings.productsIntervalMinutes}|${ozonSettings.pricesIntervalMinutes}|${ozonSettings.stocksIntervalMinutes}`
    : '';
  if (ozonSig) {
    const runOzonJob = (kind: 'products' | 'prices' | 'stocks', job: () => Promise<unknown>) => async () => {
      try {
        const summary = await job();
        console.log(`[Worker] OZON ${kind} sync done (${key}):`, JSON.stringify(summary).slice(0, 250));
      } catch (e: any) {
        console.error(`[Worker] OZON ${kind} sync error (${key}):`, e.message);
      }
    };
    const ozonJobFor = (kind: 'products' | 'prices' | 'stocks') =>
      kind === 'products'
        ? (ozonSettings!.productsMode === 'from_ozon' ? () => importOzonProducts() : () => syncProductsToOzon())
        : kind === 'prices'
          ? (ozonSettings!.pricesMode === 'from_ozon' ? () => syncPricesFromOzon() : () => syncPricesToOzon())
          : (ozonSettings!.stocksMode === 'from_ozon' ? () => syncStocksFromOzon() : () => syncStocksToOzon());
    const ozonIntervalFor = (kind: 'products' | 'prices' | 'stocks') =>
      Math.max(5, (kind === 'products' ? ozonSettings!.productsIntervalMinutes : kind === 'prices' ? ozonSettings!.pricesIntervalMinutes : ozonSettings!.stocksIntervalMinutes) || 60) * 60 * 1000;

    if (bag.ozonSig !== ozonSig) {
      if (bag.ozonProductsTimer) { clearInterval(bag.ozonProductsTimer); bag.ozonProductsTimer = undefined; }
      if (bag.ozonPricesTimer) { clearInterval(bag.ozonPricesTimer); bag.ozonPricesTimer = undefined; }
      if (bag.ozonStocksTimer) { clearInterval(bag.ozonStocksTimer); bag.ozonStocksTimer = undefined; }
      bag.ozonProductsTimer = setInterval(runOzonJob('products', ozonJobFor('products')), ozonIntervalFor('products'));
      console.log(`[Worker] OZON products sync scheduled every ${ozonIntervalFor('products') / 60000} min, mode=${ozonSettings!.productsMode} (${key})`);
      bag.ozonPricesTimer = setInterval(runOzonJob('prices', ozonJobFor('prices')), ozonIntervalFor('prices'));
      console.log(`[Worker] OZON prices sync scheduled every ${ozonIntervalFor('prices') / 60000} min, mode=${ozonSettings!.pricesMode} (${key})`);
      bag.ozonStocksTimer = setInterval(runOzonJob('stocks', ozonJobFor('stocks')), ozonIntervalFor('stocks'));
      console.log(`[Worker] OZON stocks sync scheduled every ${ozonIntervalFor('stocks') / 60000} min, mode=${ozonSettings!.stocksMode} (${key})`);
      bag.ozonSig = ozonSig;
    }
  } else {
    if (bag.ozonProductsTimer) { clearInterval(bag.ozonProductsTimer); bag.ozonProductsTimer = undefined; }
    if (bag.ozonPricesTimer) { clearInterval(bag.ozonPricesTimer); bag.ozonPricesTimer = undefined; }
    if (bag.ozonStocksTimer) { clearInterval(bag.ozonStocksTimer); bag.ozonStocksTimer = undefined; }
    // ВАЖНО: ozonOrdersTimer здесь не трогаем — жизненным циклом таймера списаний
    // управляет только блок заказов ниже. Иначе выключение autoSync (или единичный
    // непрочитанный findFirst) стирает таймер, а сигнатура заказов не меняется —
    // списание молча умирает до рестарта воркера (инцидент 28.12.2026).
    bag.ozonSig = '';
  }

  // --- OZON: списание склада по заказам (независимо от «Авто синхронизация») ---
  // Корректность остатков не должна зависеть от расписания товаров/цен: задача
  // планируется при включённом плагине; в режиме stocksMode 'from_ozon' она сама
  // возвращает пустой итог (остатками целиком управляет кабинет OZON).
  const ozonOrdersSig = ozonSettings?.isActive ? 'on' : '';
  if (bag.ozonOrdersSig !== ozonOrdersSig) {
    if (bag.ozonOrdersTimer) { clearInterval(bag.ozonOrdersTimer); bag.ozonOrdersTimer = undefined; }
    if (ozonOrdersSig) {
      const runOzonOrdersJob = async () => {
        console.log(`[Worker] OZON orders sync start (${key})`);
        const t0 = Date.now();
        try {
          const summary = await syncOzonOrderStocks();
          console.log(`[Worker] OZON orders sync done (${key}) in ${((Date.now() - t0) / 1000).toFixed(1)}s:`, JSON.stringify(summary).slice(0, 250));
        } catch (e: any) {
          console.error(`[Worker] OZON orders sync error (${key}) after ${((Date.now() - t0) / 1000).toFixed(1)}s:`, e.message);
        }
      };
      bag.ozonOrdersTimer = setInterval(() => { withTenant(t, runOzonOrdersJob).catch((e: any) => console.error(`[Worker] OZON orders sync error (${key}):`, e.message)); }, 10 * 60 * 1000);
      console.log(`[Worker] OZON orders stock write-off scheduled every 10 min (${key})`);
      // Первый прогон через 30 секунд после старта/перепланирования: после рестарта
      // воркера списания по накопленным заказам не должны ждать 10 минут.
      setTimeout(() => { withTenant(t, runOzonOrdersJob).catch((e: any) => console.error(`[Worker] OZON orders sync error (${key}):`, e.message)); }, 30 * 1000);
    }
    bag.ozonOrdersSig = ozonOrdersSig;
  }

  // --- VK Market sync: три независимые задачи (товары, цены, остатки) по своим расписаниям ---
  // Направление каждой задачи — из режимов синхронизации («В ВК» / «С ВК»).
  // Остатки «С ВК» недоступны: API ВК не возвращает остатки (только скрытие/восстановление «В ВК»).
  // Авто-синхронизация запускается только при включённой опции «Авто синхронизация»;
  // ручной импорт/экспорт из настроек плагина доступен независимо от неё.
  const vkMarketSettings = await prisma.vkMarketSettings.findFirst();
  // Сигнатура настроек: смена режима («В ВК»/«С ВК») или интервала пересоздаёт таймеры
  const vkSig = vkMarketSettings?.isActive && vkMarketSettings.autoSync
    ? `vk|${vkMarketSettings.productsMode}|${vkMarketSettings.pricesMode}|${vkMarketSettings.stocksMode}|${vkMarketSettings.productsIntervalMinutes}|${vkMarketSettings.pricesIntervalMinutes}|${vkMarketSettings.stocksIntervalMinutes}`
    : '';
  if (vkSig) {
    const runVkJob = (kind: 'products' | 'prices' | 'stocks', job: () => Promise<unknown>) => async () => {
      try {
        const summary = await job();
        console.log(`[Worker] VK ${kind} sync done (${key}):`, JSON.stringify(summary).slice(0, 250));
      } catch (e: any) {
        console.error(`[Worker] VK ${kind} sync error (${key}):`, e.message);
      }
    };
    const vkJobFor = (kind: 'products' | 'prices' | 'stocks') =>
      kind === 'products'
        ? (vkMarketSettings!.productsMode === 'from_vk' ? () => importMarketItems() : () => syncProductsToVk())
        : kind === 'prices'
          ? (vkMarketSettings!.pricesMode === 'from_vk' ? () => syncPricesFromVk() : () => syncPricesToVk())
          : () => syncStocksToVk();
    const vkIntervalFor = (kind: 'products' | 'prices' | 'stocks') =>
      Math.max(5, (kind === 'products' ? vkMarketSettings!.productsIntervalMinutes : kind === 'prices' ? vkMarketSettings!.pricesIntervalMinutes : vkMarketSettings!.stocksIntervalMinutes) || 60) * 60 * 1000;

    if (bag.vkSig !== vkSig) {
      if (bag.vkProductsTimer) { clearInterval(bag.vkProductsTimer); bag.vkProductsTimer = undefined; }
      if (bag.vkPricesTimer) { clearInterval(bag.vkPricesTimer); bag.vkPricesTimer = undefined; }
      if (bag.vkStocksTimer) { clearInterval(bag.vkStocksTimer); bag.vkStocksTimer = undefined; }
      bag.vkProductsTimer = setInterval(runVkJob('products', vkJobFor('products')), vkIntervalFor('products'));
      console.log(`[Worker] VK products sync scheduled every ${vkIntervalFor('products') / 60000} min, mode=${vkMarketSettings!.productsMode} (${key})`);
      bag.vkPricesTimer = setInterval(runVkJob('prices', vkJobFor('prices')), vkIntervalFor('prices'));
      console.log(`[Worker] VK prices sync scheduled every ${vkIntervalFor('prices') / 60000} min, mode=${vkMarketSettings!.pricesMode} (${key})`);
      bag.vkStocksTimer = setInterval(runVkJob('stocks', vkJobFor('stocks')), vkIntervalFor('stocks'));
      console.log(`[Worker] VK stocks sync scheduled every ${vkIntervalFor('stocks') / 60000} min (${key})`);
      bag.vkSig = vkSig;
    }
  } else {
    if (bag.vkProductsTimer) { clearInterval(bag.vkProductsTimer); bag.vkProductsTimer = undefined; }
    if (bag.vkPricesTimer) { clearInterval(bag.vkPricesTimer); bag.vkPricesTimer = undefined; }
    if (bag.vkStocksTimer) { clearInterval(bag.vkStocksTimer); bag.vkStocksTimer = undefined; }
    bag.vkSig = '';
  }

  // --- Авито: три независимые задачи (товары, цены, остатки) по своим расписаниям ---
  // Подключение по API-ключам приложения (client_credentials), без пользовательского токена.
  const avitoSettings = await prisma.avitoSettings.findFirst();
  // Сигнатура настроек: смена режима («В Авито»/«С Авито») или интервала пересоздаёт таймеры
  const avitoSig = avitoSettings?.isActive && avitoSettings.autoSync
    ? `avito|${avitoSettings.productsMode}|${avitoSettings.pricesMode}|${avitoSettings.productsIntervalMinutes}|${avitoSettings.pricesIntervalMinutes}|${avitoSettings.stocksIntervalMinutes}`
    : '';
  if (avitoSig) {
    const runAvitoJob = (kind: 'products' | 'prices' | 'stocks', job: () => Promise<unknown>) => async () => {
      try {
        const summary = await job();
        console.log(`[Worker] Avito ${kind} sync done (${key}):`, JSON.stringify(summary).slice(0, 250));
      } catch (e: any) {
        console.error(`[Worker] Avito ${kind} sync error (${key}):`, e.message);
      }
    };
    const avitoJobFor = (kind: 'products' | 'prices' | 'stocks') =>
      kind === 'products'
        ? (avitoSettings!.productsMode === 'from_avito' ? () => importAvitoItems() : () => syncProductsToAvito())
        : kind === 'prices'
          ? (avitoSettings!.pricesMode === 'from_avito' ? () => syncPricesFromAvito() : () => syncPricesToAvito())
          : () => syncProductsToAvito(); // статус/остатки — через XML-фид Автозагрузки; задача обновляет фид
    const avitoIntervalFor = (kind: 'products' | 'prices' | 'stocks') =>
      Math.max(5, (kind === 'products' ? avitoSettings!.productsIntervalMinutes : kind === 'prices' ? avitoSettings!.pricesIntervalMinutes : avitoSettings!.stocksIntervalMinutes) || 60) * 60 * 1000;

    if (bag.avitoSig !== avitoSig) {
      if (bag.avitoProductsTimer) { clearInterval(bag.avitoProductsTimer); bag.avitoProductsTimer = undefined; }
      if (bag.avitoPricesTimer) { clearInterval(bag.avitoPricesTimer); bag.avitoPricesTimer = undefined; }
      if (bag.avitoStocksTimer) { clearInterval(bag.avitoStocksTimer); bag.avitoStocksTimer = undefined; }
      bag.avitoProductsTimer = setInterval(runAvitoJob('products', avitoJobFor('products')), avitoIntervalFor('products'));
      console.log(`[Worker] Avito products sync scheduled every ${avitoIntervalFor('products') / 60000} min, mode=${avitoSettings!.productsMode} (${key})`);
      bag.avitoPricesTimer = setInterval(runAvitoJob('prices', avitoJobFor('prices')), avitoIntervalFor('prices'));
      console.log(`[Worker] Avito prices sync scheduled every ${avitoIntervalFor('prices') / 60000} min, mode=${avitoSettings!.pricesMode} (${key})`);
      bag.avitoStocksTimer = setInterval(runAvitoJob('stocks', avitoJobFor('stocks')), avitoIntervalFor('stocks'));
      console.log(`[Worker] Avito stocks sync scheduled every ${avitoIntervalFor('stocks') / 60000} min (${key})`);
      bag.avitoSig = avitoSig;
    }
  } else {
    if (bag.avitoProductsTimer) { clearInterval(bag.avitoProductsTimer); bag.avitoProductsTimer = undefined; }
    if (bag.avitoPricesTimer) { clearInterval(bag.avitoPricesTimer); bag.avitoPricesTimer = undefined; }
    if (bag.avitoStocksTimer) { clearInterval(bag.avitoStocksTimer); bag.avitoStocksTimer = undefined; }
    bag.avitoSig = '';
  }

  // --- Авито сообщения: опрос чатов (задача + обсуждение) ---
  // Свои учётные данные: клиент включает плагин только после сохранения ключей и входа в Авито
  const avitoMsgSettings = await prisma.avitoMessagesSettings.findFirst();
  if (avitoMsgSettings?.isActive && avitoMsgSettings?.clientId && avitoMsgSettings?.userAccessToken) {
    if (!bag.avitoChatsTimer) {
      bag.avitoChatsTimer = setInterval(async () => {
        try {
          const summary = await pollAvitoMessages();
          if (summary.messages > 0 || summary.errors.length) {
            console.log(`[Worker] Avito messages (${key}):`, JSON.stringify(summary).slice(0, 250));
          }
        } catch (e: any) {
          console.error(`[Worker] Avito messages error (${key}):`, e.message);
        }
      }, 60_000);
      console.log(`[Worker] Avito messages polling every 60s (${key})`);
    }
  } else {
    if (bag.avitoChatsTimer) { clearInterval(bag.avitoChatsTimer); bag.avitoChatsTimer = undefined; }
  }

  // --- Яндекс Маркет: цены, остатки и импорт заказов по своим расписаниям ---
  // Подключение по OAuth-токену из кабинета Маркета; новый заказ = задача,
  // смена статуса = комментарий в обсуждении. Дедуп по Task.yandexMarketOrderId.
  const ymSettings = await prisma.yandexMarketSettings.findFirst();
  // Сигнатура настроек: смена режима цен, интервалов или флага импорта заказов пересоздаёт таймеры
  const ymSig = ymSettings?.isActive && ymSettings.autoSync
    ? `ym|${ymSettings.pricesMode}|${ymSettings.pricesIntervalMinutes}|${ymSettings.stocksIntervalMinutes}|${ymSettings.importOrders ? 1 : 0}|${ymSettings.ordersIntervalMinutes}`
    : '';
  if (ymSig) {
    const runYmJob = (kind: string, job: () => Promise<unknown>) => async () => {
      try {
        const summary = await job();
        console.log(`[Worker] YandexMarket ${kind} sync done (${key}):`, JSON.stringify(summary).slice(0, 250));
      } catch (e: any) {
        console.error(`[Worker] YandexMarket ${kind} sync error (${key}):`, e.message);
      }
    };
    if (bag.ymSig !== ymSig) {
      if (bag.ymPricesTimer) { clearInterval(bag.ymPricesTimer); bag.ymPricesTimer = undefined; }
      if (bag.ymStocksTimer) { clearInterval(bag.ymStocksTimer); bag.ymStocksTimer = undefined; }
      if (bag.ymOrdersTimer) { clearInterval(bag.ymOrdersTimer); bag.ymOrdersTimer = undefined; }
      bag.ymPricesTimer = setInterval(runYmJob('prices', () => ymSettings!.pricesMode === 'from_ym' ? syncPricesFromYm() : syncPricesToYm()), Math.max(5, ymSettings!.pricesIntervalMinutes || 60) * 60 * 1000);
      console.log(`[Worker] YandexMarket prices sync scheduled every ${Math.max(5, ymSettings!.pricesIntervalMinutes || 60)} min, mode=${ymSettings!.pricesMode} (${key})`);
      bag.ymStocksTimer = setInterval(runYmJob('stocks', () => syncStocksToYm()), Math.max(5, ymSettings!.stocksIntervalMinutes || 60) * 60 * 1000);
      console.log(`[Worker] YandexMarket stocks sync scheduled every ${Math.max(5, ymSettings!.stocksIntervalMinutes || 60)} min (${key})`);
      if (ymSettings!.importOrders) {
        bag.ymOrdersTimer = setInterval(runYmJob('orders', () => pollYandexMarketOrders()), Math.max(1, ymSettings!.ordersIntervalMinutes || 15) * 60 * 1000);
        console.log(`[Worker] YandexMarket orders import scheduled every ${Math.max(1, ymSettings!.ordersIntervalMinutes || 15)} min (${key})`);
      }
      bag.ymSig = ymSig;
    }
  } else {
    if (bag.ymPricesTimer) { clearInterval(bag.ymPricesTimer); bag.ymPricesTimer = undefined; }
    if (bag.ymStocksTimer) { clearInterval(bag.ymStocksTimer); bag.ymStocksTimer = undefined; }
    if (bag.ymOrdersTimer) { clearInterval(bag.ymOrdersTimer); bag.ymOrdersTimer = undefined; }
    bag.ymSig = '';
  }

  // --- WB Seller sync: три независимые задачи (товары, цены, остатки) по своим расписаниям ---
  // Каждая задача работает в направлении из настроек режима («В WB» / «С WB»).
  // По умолчанию всё «С WB»: карточки, цены и остатки вытягиваются из кабинета в складской учёт CRM.
  const wbSettings = await prisma.wbSellerSettings.findFirst();
  // Сигнатура настроек: смена режима («В WB»/«С WB») или интервала пересоздаёт таймеры
  const wbSig = wbSettings?.isActive && wbSettings.autoSync
    ? `wb|${wbSettings.productsMode}|${wbSettings.pricesMode}|${wbSettings.stocksMode}|${wbSettings.productsIntervalMinutes}|${wbSettings.pricesIntervalMinutes}|${wbSettings.stocksIntervalMinutes}`
    : '';
  if (wbSig) {
    const runWbJob = (kind: 'products' | 'prices' | 'stocks', job: () => Promise<unknown>) => async () => {
      try {
        const summary = await job();
        console.log(`[Worker] WB ${kind} sync done (${key}):`, JSON.stringify(summary).slice(0, 250));
      } catch (e: any) {
        console.error(`[Worker] WB ${kind} sync error (${key}):`, e.message);
      }
    };
    const wbJobFor = (kind: 'products' | 'prices' | 'stocks') =>
      kind === 'products'
        ? (wbSettings!.productsMode === 'from_wb' ? () => importWbProducts() : () => syncProductsToWb())
        : kind === 'prices'
          ? (wbSettings!.pricesMode === 'from_wb' ? () => syncPricesFromWb() : () => syncPricesToWb())
          : (wbSettings!.stocksMode === 'from_wb' ? () => syncStocksFromWb() : () => syncStocksToWb());
    const wbIntervalFor = (kind: 'products' | 'prices' | 'stocks') =>
      Math.max(5, (kind === 'products' ? wbSettings!.productsIntervalMinutes : kind === 'prices' ? wbSettings!.pricesIntervalMinutes : wbSettings!.stocksIntervalMinutes) || 60) * 60 * 1000;

    if (bag.wbSig !== wbSig) {
      if (bag.wbProductsTimer) { clearInterval(bag.wbProductsTimer); bag.wbProductsTimer = undefined; }
      if (bag.wbPricesTimer) { clearInterval(bag.wbPricesTimer); bag.wbPricesTimer = undefined; }
      if (bag.wbStocksTimer) { clearInterval(bag.wbStocksTimer); bag.wbStocksTimer = undefined; }
      bag.wbProductsTimer = setInterval(runWbJob('products', wbJobFor('products')), wbIntervalFor('products'));
      console.log(`[Worker] WB products sync scheduled every ${wbIntervalFor('products') / 60000} min, mode=${wbSettings!.productsMode} (${key})`);
      bag.wbPricesTimer = setInterval(runWbJob('prices', wbJobFor('prices')), wbIntervalFor('prices'));
      console.log(`[Worker] WB prices sync scheduled every ${wbIntervalFor('prices') / 60000} min, mode=${wbSettings!.pricesMode} (${key})`);
      bag.wbStocksTimer = setInterval(runWbJob('stocks', wbJobFor('stocks')), wbIntervalFor('stocks'));
      console.log(`[Worker] WB stocks sync scheduled every ${wbIntervalFor('stocks') / 60000} min, mode=${wbSettings!.stocksMode} (${key})`);
      bag.wbSig = wbSig;
    }
  } else {
    if (bag.wbProductsTimer) { clearInterval(bag.wbProductsTimer); bag.wbProductsTimer = undefined; }
    if (bag.wbPricesTimer) { clearInterval(bag.wbPricesTimer); bag.wbPricesTimer = undefined; }
    if (bag.wbStocksTimer) { clearInterval(bag.wbStocksTimer); bag.wbStocksTimer = undefined; }
    bag.wbSig = '';
  }

  // --- Парсинг RSS (только главная организация: архив «Коротко о свежем» живёт в её БД) ---
  const rssSettings = t.isMain ? await prisma.rssSettings.findFirst() : null;
  if (rssSettings?.isActive && rssSettings.autoSync) {
    if (!bag.rssTimer) {
      const runRssJob = async () => {
        if (isRssSyncRunning()) {
          console.log(`[Worker] RSS sync already running (${key}), skipped`);
          return;
        }
        try {
          const summary = await syncRssFeeds();
          console.log(`[Worker] RSS sync done (${key}):`, JSON.stringify(summary).slice(0, 300));
        } catch (e: any) {
          console.error(`[Worker] RSS sync error (${key}):`, e.message);
        }
      };
      const rssIntervalMin = Math.max(5, rssSettings.intervalMinutes || 15);
      bag.rssTimer = setInterval(runRssJob, rssIntervalMin * 60 * 1000);
      console.log(`[Worker] RSS sync scheduled every ${rssIntervalMin} min (${key})`);
    }
  } else if (bag.rssTimer) {
    clearInterval(bag.rssTimer);
    bag.rssTimer = undefined;
  }

  // --- Новости Google News по ключевым словам (КАЖДЫЙ тенант — со своими словами:
  //     rss_settings с ключевыми словами живёт в БД каждой организации) ---
  const googleNewsSettings = await prisma.rssSettings.findFirst();
  const hasGoogleNewsKeywords = !!googleNewsSettings?.googleNewsKeywords?.trim();
  if (googleNewsSettings?.isActive && googleNewsSettings.autoSync && hasGoogleNewsKeywords) {
    if (!bag.googleNewsTimer) {
      const runGoogleNewsJob = async () => {
        if (isGoogleNewsSyncRunning()) {
          console.log(`[Worker] Google News sync already running (${key}), skipped`);
          return;
        }
        try {
          const summary = await syncGoogleNews();
          console.log(`[Worker] Google News sync done (${key}):`, JSON.stringify(summary).slice(0, 300));
        } catch (e: any) {
          console.error(`[Worker] Google News sync error (${key}):`, e.message);
        }
      };
      const googleNewsIntervalMin = Math.max(5, googleNewsSettings.intervalMinutes || 15);
      bag.googleNewsTimer = setInterval(runGoogleNewsJob, googleNewsIntervalMin * 60 * 1000);
      console.log(`[Worker] Google News sync scheduled every ${googleNewsIntervalMin} min (${key})`);
    }
  } else if (bag.googleNewsTimer) {
    clearInterval(bag.googleNewsTimer);
    bag.googleNewsTimer = undefined;
  }

}

async function reconcile() {
  const tenants = await listWorkerTenants();
  const wanted = new Map(tenants.map((t) => [tenantKey(t), t]));
  for (const [key, bag] of [...instances]) {
    if (!wanted.has(key)) stopBag(key, bag);
  }
  for (const t of tenants) {
    const key = tenantKey(t);
    try {
      await withTenant(t, () => syncTenant(t));
    } catch (e: any) {
      console.error(`[Worker] Sync error (${key}):`, e.message);
    }
  }
}

async function main() {
  console.log('[Worker] Starting multitenancy workers...');

  // Первая синхронизация сразу, далее по расписанию
  for (;;) {
    await reconcile().catch((e: any) => console.error('[Worker] Reconcile error:', e.message));
    await new Promise((r) => setTimeout(r, SYNC_MS));
  }
}

function shutdown(signal: string) {
  console.log(`[Worker] ${signal} received, shutting down...`);
  for (const [key, bag] of [...instances]) stopBag(key, bag);
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

main().catch((err) => {
  console.error('[Worker] Unhandled error:', err);
  process.exit(0);
});
