import { ImapFlow } from 'imapflow';
import { prisma } from './prisma.js';
import { TenantInfo, withTenant } from './tenant.js';
import { broadcastToUsers } from './events.js';
import { invalidateMenuBadges } from '../routes/menu-badges.js';

// IMAP IDLE держит по одному соединению на почтовый аккаунт и сообщает меню
// сразу после EXISTS/FLAGS/EXPUNGE. Это относится и к письмам, прочитанным или
// полученным вне CRM: внешний почтовый клиент тоже меняет счётчик без перезагрузки.
type MailAccount = {
  id: string;
  userId: string;
  imapHost: string;
  imapPort: number;
  imapUser: string;
  imapPass: string;
  secure: boolean;
  rejectUnauthorized: boolean;
};

type Watcher = {
  tenant: TenantInfo;
  account: MailAccount;
  signature: string;
  stopped: boolean;
  client: ImapFlow | null;
  notifyTimer: NodeJS.Timeout | null;
};

const watchers = new Map<string, Watcher>();
const RETRY_MS = 5000;

function signature(account: MailAccount): string {
  return JSON.stringify([
    account.userId,
    account.imapHost,
    account.imapPort,
    account.imapUser,
    account.imapPass,
    account.secure,
    account.rejectUnauthorized,
  ]);
}

function imapSecure(account: MailAccount): boolean {
  if (account.imapPort === 993) return true;
  if (account.imapPort === 143) return false;
  return account.secure;
}

function emitChanged(watcher: Watcher) {
  if (watcher.stopped) return;
  void withTenant(watcher.tenant, async () => {
    invalidateMenuBadges([watcher.account.userId]);
    broadcastToUsers('mail', [watcher.account.userId], {
      action: 'mail_changed',
      accountId: watcher.account.id,
    });
  }).catch(() => {});
}

function scheduleEmit(watcher: Watcher) {
  if (watcher.stopped || watcher.notifyTimer) return;
  // Несколько IMAP-событий одной операции объединяем в один запрос счётчиков.
  watcher.notifyTimer = setTimeout(() => {
    watcher.notifyTimer = null;
    emitChanged(watcher);
  }, 250);
  watcher.notifyTimer.unref();
}

async function runWatcher(watcher: Watcher) {
  const { account } = watcher;
  while (!watcher.stopped) {
    const client = new ImapFlow({
      host: account.imapHost,
      port: account.imapPort,
      secure: imapSecure(account),
      auth: { user: account.imapUser, pass: account.imapPass },
      logger: false,
      tls: { rejectUnauthorized: account.rejectUnauthorized },
      connectionTimeout: 20000,
      greetingTimeout: 20000,
      // У ImapFlow 0 означает «default», а не бесконечность. Ставим сутки:
      // автоматический IDLE сам поддерживает соединение, а watchdog остаётся.
      socketTimeout: 24 * 60 * 60 * 1000,
    });
    watcher.client = client;
    let lock: Awaited<ReturnType<ImapFlow['getMailboxLock']>> | null = null;
    try {
      client.on('error', () => {}); // ошибка также прерывает connect/idle и обрабатывается ниже
      await client.connect();
      lock = await client.getMailboxLock('INBOX');
      const onChange = () => scheduleEmit(watcher);
      client.on('exists', onChange);
      client.on('flags', onChange);
      client.on('expunge', onChange);
      console.log(`[MailRealtime] IDLE ${watcher.tenant.slug}/${account.id}`);
      scheduleEmit(watcher); // изменения, произошедшие пока backend был недоступен
      while (!watcher.stopped && client.usable) {
        await client.idle();
      }
    } catch (err: any) {
      if (!watcher.stopped) {
        console.warn(`[MailRealtime] Переподключение ${watcher.tenant.slug}/${account.id}: ${err?.message || err}`);
      }
    } finally {
      try { lock?.release(); } catch {}
      try { await client.logout(); } catch {}
      if (watcher.client === client) watcher.client = null;
    }
    if (!watcher.stopped) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, RETRY_MS);
        timer.unref();
      });
    }
  }
}

function stopWatcher(key: string) {
  const watcher = watchers.get(key);
  if (!watcher) return;
  watcher.stopped = true;
  if (watcher.notifyTimer) clearTimeout(watcher.notifyTimer);
  watcher.notifyTimer = null;
  try { watcher.client?.close(); } catch {}
  watchers.delete(key);
}

// Вызывается активным backend из tenant-loop. Standby этот цикл не запускает,
// поэтому blue-green не создаёт двойные IDLE-подключения и дубли событий.
export async function syncMailBadgeWatchers(tenants: TenantInfo[]): Promise<void> {
  const desired = new Map<string, { tenant: TenantInfo; account: MailAccount; signature: string }>();
  for (const tenant of tenants) {
    const accounts = await withTenant(tenant, async () =>
      prisma.mailAccount.findMany({ where: {}, orderBy: { createdAt: 'asc' } }) as unknown as MailAccount[]
    );
    for (const account of accounts) {
      const key = `${tenant.dbName}:${account.id}`;
      desired.set(key, { tenant, account, signature: signature(account) });
    }
  }

  for (const [key, watcher] of watchers) {
    const next = desired.get(key);
    if (!next || next.signature !== watcher.signature) stopWatcher(key);
  }
  for (const [key, next] of desired) {
    if (watchers.has(key)) continue;
    const watcher: Watcher = {
      tenant: next.tenant,
      account: next.account,
      signature: next.signature,
      stopped: false,
      client: null,
      notifyTimer: null,
    };
    watchers.set(key, watcher);
    void runWatcher(watcher);
  }
}

export function getMailRealtimeWatcherCount(): number {
  return watchers.size;
}
