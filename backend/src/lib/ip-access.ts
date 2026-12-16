import type { NextFunction, Request, Response } from 'express';
import { recordAuthEvent } from './auth-events.js';
import { getClientIp, ipMatchesRules, normalizeIpAddress } from './security.js';
import { platformPrisma } from './tenant.js';

export const IP_BLOCKED_MESSAGE = 'Ваш IP-адрес заблокирован администратором';

let blacklistCache: { rules: string[]; expires: number } | null = null;

export function invalidateIpAccessCache(): void {
  blacklistCache = null;
}

export async function isIpBlacklisted(value: string): Promise<boolean> {
  const ip = normalizeIpAddress(value);
  if (!ip || ip === '127.0.0.1') return false;
  // Короткий кэш позволяет проверять чёрный список на каждом /api-запросе без обращения к БД.
  if (!blacklistCache || blacklistCache.expires <= Date.now()) {
    const rules = await (platformPrisma as any).ipAccessRule.findMany({
      where: { listType: 'black' },
      select: { ipAddress: true },
    });
    blacklistCache = {
      rules: rules.map((rule: { ipAddress: string }) => rule.ipAddress),
      expires: Date.now() + 5_000,
    };
  }
  return ipMatchesRules(ip, blacklistCache.rules);
}

/** Блокирует IP из чёрного списка; белый список намеренно не отменяет чёрный. */
export async function rejectBlockedIp(req: Request, res: Response, next: NextFunction) {
  try {
    const ip = getClientIp(req);
    if (!(await isIpBlacklisted(ip))) return next();

    // В журнал входов пишем только попытки авторизации, чтобы заблокированный клиент
    // не заспамил БД событиями при обращении к остальным /api-маршрутам.
    if (req.originalUrl.startsWith('/api/auth/')) {
      await recordAuthEvent(req, {
        login: String(req.body?.login || req.body?.email || 'не указан'),
        authMethod: 'blocked-ip',
        success: false,
      });
    }
    if (req.path === '/callback') return res.redirect('/?vk_error=ip_blocked');
    return res.status(403).json({ error: IP_BLOCKED_MESSAGE, code: 'IP_BLOCKED', ipAddress: ip });
  } catch (err: any) {
    // Ошибка БД не должна блокировать вход всем пользователям платформы.
    console.error('[security] Не удалось проверить чёрный список IP:', err?.message || err);
    return next();
  }
}
