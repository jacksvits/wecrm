import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authMiddleware } from '../middleware/auth.js';
import { loadTokens } from './tochka.js';
import { CRM_PLUGINS } from '../lib/plugins.js';

const router = Router();

// GET /api/integrations/registry — единый реестр плагинов.
// Источник списка «Доступные интеграции» в карточках подписок: новый плагин
// появляется там автоматически после добавления в backend/src/lib/plugins.ts.
router.get('/registry', (_req, res) => {
  res.json(CRM_PLUGINS);
});

router.use(authMiddleware);

// GET /api/integrations/status — статус активности интеграций («плагинов»)
router.get('/status', async (_req, res) => {
  try {
    const [email, telephony, max, telegram, vkAuth, vkMarket, vkCommunity, yandex, dgis, beget, pskovline, onec, tochka, vpn, diadoc, tochkaAcquiring, ozon, wb, avito, avitoMessages, hikvision, cdek, tapo, rss, yandexMetrika, computer, wordpress] = await Promise.all([
      prisma.emailSettings.findFirst({ select: { isActive: true } }),
      prisma.telephonySettings.findFirst({ select: { isActive: true } }),
      prisma.maxSettings.findFirst({ select: { isActive: true } }),
      prisma.telegramSettings.findFirst({ select: { isActive: true } }),
      prisma.vkAuthSettings.findFirst({ select: { isActive: true } }),
      prisma.vkMarketSettings.findFirst({ select: { isActive: true } }),
      prisma.vkCommunitySettings.findFirst({ select: { isActive: true } }),
      prisma.yandexSettings.findFirst({ select: { apiKey: true } }),
      prisma.dgisSettings.findFirst({ select: { apiKey: true } }),
      prisma.begetSettings.findFirst({ select: { isActive: true } }),
      prisma.pskovlinePluginSettings.findFirst({ select: { isActive: true } }),
      prisma.oneCPluginSettings.findFirst({ select: { isActive: true } }),
      Promise.resolve(!!loadTokens()?.access_token),
      prisma.vpnSettings.findFirst({ select: { isActive: true } }),
      prisma.diadocPluginSettings.findFirst({ select: { isActive: true } }),
      prisma.tochkaAcquiringSettings.findFirst({ select: { isActive: true } }),
      prisma.ozonSellerSettings.findFirst({ select: { isActive: true } }),
      prisma.wbSellerSettings.findFirst({ select: { isActive: true } }),
      prisma.avitoSettings.findFirst({ select: { isActive: true } }),
      prisma.avitoMessagesSettings.findFirst({ select: { isActive: true } }),
      prisma.hikvisionPluginSettings.findFirst({ select: { isActive: true } }),
      prisma.cdekSettings.findFirst({ select: { isActive: true } }),
      prisma.tapoPluginSettings.findFirst({ select: { isActive: true } }),
      prisma.rssSettings.findFirst({ select: { isActive: true, sources: { where: { isActive: true }, select: { id: true } } } }),
      prisma.yandexMetrikaSettings.findFirst({ select: { isActive: true, token: true, counterId: true } }),
      prisma.computerPluginSettings.findFirst({ select: { isActive: true } }),
      prisma.wordpressSettings.findFirst({ select: { isActive: true } }),
    ]);
    res.json({
      email: email?.isActive ?? false,
      telephony: telephony?.isActive ?? false,
      max: max?.isActive ?? false,
      telegram: telegram?.isActive ?? false,
      vkAuth: vkAuth?.isActive ?? false,
      vkMarket: vkMarket?.isActive ?? false,
      vkCommunity: vkCommunity?.isActive ?? false,
      // SMS через Novofon — зависит от телефонии
      sms: telephony?.isActive ?? false,
      yandex: !!yandex?.apiKey,
      dgis: !!dgis?.apiKey,
      beget: beget?.isActive ?? false,
      pskovline: pskovline?.isActive ?? false,
      onec: onec?.isActive ?? false,
      tochka: tochka === true,
      vpn: vpn?.isActive ?? false,
      diadoc: diadoc?.isActive ?? false,
      tochkaAcquiring: tochkaAcquiring?.isActive ?? false,
      ozon: ozon?.isActive ?? false,
      wb: wb?.isActive ?? false,
      avito: avito?.isActive ?? false,
      avitoMessages: avitoMessages?.isActive ?? false,
      hikvision: hikvision?.isActive ?? false,
      cdek: cdek?.isActive ?? false,
      tapo: tapo?.isActive ?? false,
      computer: computer?.isActive ?? false,
      wordpress: wordpress?.isActive ?? false,
      rss: (rss?.isActive ?? false) && (rss?.sources?.length ?? 0) > 0,
      yandexMetrika: (yandexMetrika?.isActive ?? false) && !!yandexMetrika?.token && !!yandexMetrika?.counterId,
      // «Скачивание из Threads» — плагин без настроек, доступен всегда
      threadsDownload: true,
    });
  } catch (err: any) {
    console.error('[integrations] status error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
