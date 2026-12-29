import { prisma } from '../lib/prisma.js';
import { processVkMessage, syncExistingVkMessage, VkMessage } from './processor.js';

export class VkCommunityWorker {
  private timer?: NodeJS.Timeout;
  private isRunning = false;
  private settings: any = null;

  async start() {
    this.settings = await prisma.vkCommunitySettings.findFirst();
    if (!this.settings || !this.settings.isActive) {
      console.log('[VK Community Worker] No active VK group settings found. Exiting.');
      return;
    }
    console.log(`[VK Community Worker] Starting polling for group ${this.settings.groupId}`);
    this.isRunning = true;
    await this.loop();
  }

  stop() {
    this.isRunning = false;
    if (this.timer) clearTimeout(this.timer);
  }

  private async loop() {
    console.log('[VK Community Worker] loop() called, isRunning=' + this.isRunning);
    if (!this.isRunning) return;
    try {
      console.log('[VK Community Worker] Calling tick()...');
      await this.tick();
      console.log('[VK Community Worker] tick() completed');
    } catch (err) {
      console.error('[VK Community Worker] Tick error:', err);
    }
    console.log('[VK Community Worker] Scheduling next tick in 60s');
    this.timer = setTimeout(() => this.loop(), 60000);
  }

  private async tick() {
    console.log('[VK Community Worker] tick() started');

    // Get all unique peerIds from existing tasks (including completed ones)
    const taskPeers = await prisma.task.findMany({
      where: { vkGroupId: this.settings.groupId, vkPeerId: { not: null } },
      distinct: ['vkPeerId'],
      select: { vkPeerId: true },
    });
    const peerIds = new Set<bigint | number>(taskPeers.map(t => t.vkPeerId!).filter(Boolean));

    // Also add peers from getConversations (for new clients)
    try {
      const convs = await this.api('messages.getConversations', { count: 200 });
      if (convs?.items) {
        for (const item of convs.items) {
          peerIds.add(item.conversation.peer.id);
        }
        console.log('[VK Community Worker] Conversations peers: ' + convs.items.length);
      }
    } catch (e) {
      console.log('[VK Community Worker] getConversations error:', e);
    }

    console.log('[VK Community Worker] Total peers to check: ' + peerIds.size);

    for (const peerId of peerIds) {
      try {
        const history = await this.api('messages.getHistory', { peer_id: peerId, count: 50 });
        if (!history?.items?.length) continue;

        // Исходящие (out = 1) тоже обрабатываем — обсуждение должно быть полной
        // перепиской. Отправленные из CRM не дублируются: у таких комментариев
        // выставлен vkMessageId (см. routes/comments.ts, lib/handler-messages.ts)
        const messages = history.items
          .sort((a: VkMessage, b: VkMessage) => a.id - b.id);
        const maxId = messages[messages.length - 1].id;

        // Вотермарк диалога: старше него — старая переписка, НЕ импортируем.
        // Раньше воркер грузил все 50 сообщений истории — при первом контакте
        // с новым клиентом вся старая переписка превращалась в новые
        // комментарии и заваливала уведомлениями
        let lastId: number | null = null;
        const state = await prisma.vkPeerState.findUnique({
          where: { groupId_peerId: { groupId: this.settings.groupId, peerId } },
        });
        if (state) {
          lastId = state.lastMessageId;
        } else {
          // Первый контакт с диалогом: вотермарк = максимум уже импортированного
          // vk_message_id по задачам/комментариям собеседника (покрывает
          // диалоги, ранее созданные webhook'ом Callback API)
          const peerTasks = await prisma.task.findMany({
            where: { vkGroupId: this.settings.groupId, vkPeerId: peerId },
            select: { id: true, vkMessageId: true },
          });
          const taskIds = peerTasks.map(t => t.id);
          const maxComment = taskIds.length
            ? (await prisma.comment.aggregate({
                where: { taskId: { in: taskIds }, vkMessageId: { not: null } },
                _max: { vkMessageId: true },
              }))._max.vkMessageId
            : null;
          const maxTask = peerTasks.reduce((m, t) => Math.max(m, t.vkMessageId ?? 0), 0);
          const dbMax = Math.max(maxComment ?? 0, maxTask);
          // Диалога в CRM нет вообще — берём ТОЛЬКО самое свежее сообщение
          // как точку входа; вся старая история остаётся неимпортированной
          lastId = dbMax > 0 ? dbMax : maxId - 1;
        }

        for (const msg of messages) {
          const isNew = msg.id > lastId;
          // Не импортируем старую переписку, но не пропускаем правки: ВК
          // сохраняет исходный id и выставляет update_time. Синхронизируем
          // только сообщения, которые уже есть в CRM.
          if (!isNew && !msg.update_time) continue;
          try {
            if (isNew) {
              await processVkMessage(msg, this.settings);
            } else {
              await syncExistingVkMessage(msg, this.settings.accessToken);
            }
          } catch (err) {
            console.error(`[VK Community Worker] processVkMessage error for msg ${msg.id} peer ${msg.peer_id}:`, err);
          }
        }

        await prisma.vkPeerState.upsert({
          where: { groupId_peerId: { groupId: this.settings.groupId, peerId } },
          update: { lastMessageId: maxId },
          create: { groupId: this.settings.groupId, peerId, lastMessageId: maxId },
        });
      } catch (e) {
        console.error('[VK Community Worker] History error for peer ' + peerId + ':', e);
      }
      // Sleep 350ms between peers to avoid VK flood control
      await new Promise(r => setTimeout(r, 350));
    }
  }

  private async api(method: string, params: Record<string, any> = {}) {
    console.log('[VK Community Worker] API call: ' + method);
    const qs = new URLSearchParams({
      v: '5.199',
      access_token: this.settings.accessToken,
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    });
    const url = `https://api.vk.com/method/${method}?${qs.toString()}`;
    const res = await fetch(url);
    const json: any = await res.json();
    if (json.error) {
      throw new Error(`VK API error: ${json.error.error_msg} (code ${json.error.error_code})`);
    }
    return json.response;
  }
}
