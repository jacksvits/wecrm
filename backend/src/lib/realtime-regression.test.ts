import test from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import type { TenantInfo } from './tenant.js';
import type { SupportNotificationDeps } from '../routes/platform-support.js';

// Тест не использует production-секреты и не открывает соединения с БД/push.
process.env.JWT_SECRET = 'regression-test-secret-32-chars-minimum';
const vapid = webpush.generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;

const { broadcast, broadcastToUsers, subscribeClient } = await import('./events.js');
const { withTenant } = await import('./tenant.js');
const { menuBadgeCacheKey } = await import('../routes/menu-badges.js');
const { notifyPlatformSupportMessage } = await import('../routes/platform-support.js');

const mainTenant: TenantInfo = {
  id: 'main', slug: 'main', name: 'Main', dbName: 'wecrm', status: 'active', isMain: true,
};
const otherTenant: TenantInfo = {
  id: 'other', slug: 'other', name: 'Other', dbName: 'wecrm_t_other', status: 'active', isMain: false,
};

function fakeResponse() {
  const handlers = new Map<string, () => void>();
  const writes: string[] = [];
  const res = {
    on(event: string, handler: () => void) { handlers.set(event, handler); return this; },
    write(chunk: string) { writes.push(chunk); return true; },
    flush() {},
  };
  return { res: res as any, writes, close: () => handlers.get('close')?.() };
}

test('SSE не пересекает tenant и доставляет targeted-событие только получателю', async () => {
  const main = fakeResponse();
  const other = fakeResponse();
  await withTenant(mainTenant, async () => { subscribeClient(main.res, ['mail', 'chat'], 'main-user'); });
  await withTenant(otherTenant, async () => { subscribeClient(other.res, ['mail', 'chat'], 'other-user'); });
  try {
    await withTenant(otherTenant, async () => {
      broadcastToUsers('mail', ['other-user'], { action: 'mail_changed' });
      broadcast('chat', { action: 'new_message' });
    });
    assert.equal(main.writes.length, 0);
    assert.equal(other.writes.length, 2);
    assert.match(other.writes[0], /mail_changed/);
    assert.match(other.writes[1], /new_message/);
  } finally {
    main.close();
    other.close();
  }
});

test('Ключ кэша пилюль различает организации и главный домен', async () => {
  const mainKey = await withTenant(mainTenant, async () => menuBadgeCacheKey('same-user'));
  const otherKey = await withTenant(otherTenant, async () => menuBadgeCacheKey('same-user'));
  assert.equal(mainKey, 'main:same-user');
  assert.equal(otherKey, 'wecrm_t_other:same-user');
  assert.notEqual(mainKey, otherKey);
});

test('Поддержка создаёт один comment/push-канал на человека без дублей', async () => {
  const created: any[] = [];
  const invalidations: string[][] = [];
  const broadcasts: Array<{ ids: string[]; payload: any }> = [];
  const deps: SupportNotificationDeps = {
    recipients: async () => ['admin-1', 'admin-1', 'admin-2', 'author'],
    create: async input => { created.push(input); return input; },
    invalidate: ids => { invalidations.push(ids); },
    broadcast: (ids, payload) => { broadcasts.push({ ids, payload }); },
  };
  const ids = await notifyPlatformSupportMessage({
    tenant: 'other',
    tenantName: 'Организация',
    chatId: 'chat-1',
    fromName: 'Клиент',
    content: 'Новое сообщение',
    excludeUserId: 'author',
  }, deps);
  assert.deepEqual(ids, ['admin-1', 'admin-2']);
  assert.equal(created.length, 2);
  assert.deepEqual(created.map(n => n.userId), ['admin-1', 'admin-2']);
  for (const notification of created) {
    assert.equal(notification.type, 'comment');
    assert.equal(notification.pushType, 'chat');
    assert.equal(notification.pushKind, 'chat');
    assert.equal(notification.entityType, 'support_chat');
    assert.equal(notification.entityId, 'other:chat-1');
    assert.equal(notification.sendPush, undefined); // createNotification отправляет ровно один push
  }
  assert.equal(broadcasts.length, 1);
  assert.deepEqual(broadcasts[0].ids, ['admin-1', 'admin-2']);
  assert.equal(broadcasts[0].payload.message.tenant, 'other');
  assert.deepEqual(invalidations, [['admin-1', 'admin-2'], ['admin-1', 'admin-2']]);
});
