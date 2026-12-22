import { prisma } from './prisma.js';
import { broadcast, CHANNELS } from './events.js';
import { htmlToText } from './html-to-text.js';
import { telegramFetch } from './telegram-api.js';

// === Обработчик: автоматические сообщения в обсуждение задачи ===
// Условие срабатывания: задача пришла из канала (Telegram/MAX/VK), у которого
// в настройках плагина включена опция «Автоматические ответы» (autoReply).
// Задачи без канала-источника (созданные вручную или из почты) авто-сообщения не получают.
//
// Пользовательские условия отправки: JSON в колонке handler_settings.rules формата
//   { greeting: HandlerRuleSet, completion: HandlerRuleSet }
//   HandlerRuleSet = { mode: 'always' | 'rules', rules: HandlerRule[] }
//   HandlerRule    = { logic: 'and' | 'or', conditions: HandlerCondition[] }
//   HandlerCondition = { param, op, value? }
// Правила объединяются по ИЛИ: сообщение отправляется, если сработало хотя бы одно правило.
// В текстах поддерживаются условные блоки: [if phone]…[/if], [if !phone], [if email], [if !email], [if org], [if !org] —
// блок вырезается из сообщения, если условие не выполнено (например, телефон уже известен — вопрос не задаём).

export interface HandlerCondition { param: string; op: string; value?: string; }
export interface HandlerRule { logic: 'and' | 'or'; conditions: HandlerCondition[]; text?: string; }
export interface HandlerRuleSet { mode: 'always' | 'rules'; rules: HandlerRule[]; }

const stripHtml = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

async function getHandlerConfig() {
  const settings = await prisma.handlerSettings.findFirst();
  if (!settings) return null;
  const [max, telegram, vk] = await Promise.all([
    prisma.maxSettings.findFirst({ select: { isActive: true, autoReply: true } }),
    prisma.telegramSettings.findFirst({ select: { isActive: true, autoReply: true } }),
    prisma.vkCommunitySettings.findFirst({ select: { isActive: true, autoReply: true } }),
  ]);
  return {
    settings,
    plugins: {
      max: (max?.isActive ?? false) && (max?.autoReply ?? false),
      telegram: (telegram?.isActive ?? false) && (telegram?.autoReply ?? false),
      vk: (vk?.isActive ?? false) && (vk?.autoReply ?? false),
    },
  };
}

// Проверка условия для конкретной задачи: канал-источник задачи должен быть
// с включённой опцией «Автоматические ответы» в соответствующем плагине
function isChannelAllowed(task: any, plugins: { max: boolean; telegram: boolean; vk: boolean }): boolean {
  const fromTelegram = !!(task?.telegramMessageId || task?.telegramChatId);
  const fromMax = !!(task?.maxMessageId || task?.maxChatId);
  const fromVk = !!(task?.vkMessageId || task?.vkPeerId || task?.vkGroupId);
  if (fromTelegram) return plugins.telegram;
  if (fromMax) return plugins.max;
  if (fromVk) return plugins.vk;
  // Задача без канала-источника — авто-ответы не применяются
  return false;
}

// Подстановка переменных из данных задачи:
// [name] — имя контакта, который обратился; [task] — номер задачи (ticketNumber)
function applyTaskVariables(content: string, task: any): string {
  const contactName = task?.contact?.name?.trim() || 'клиент';
  const ticket = task?.ticketNumber != null ? String(task.ticketNumber) : '';
  return content
    .replace(/\[name\]/gi, contactName)
    .replace(/\[task\]/gi, ticket);
}

// Отправка авто-ответа клиенту в канал-источник задачи (MAX / Telegram / ВК).
// HTML из WYSIWYG-редактора конвертируется в чистый текст — мессенджеры его не понимают.
// Возвращает id отправленного сообщения ВК (или null — для других каналов / при ошибке),
// чтобы вызывающий код мог пометить комментарий и воркер не импортировал его повторно.
export async function sendToChannel(task: any, text: string): Promise<number | null> {
  // MAX: user_id задачи
  if (task.maxUserId || task.maxChatId) {
    try {
      const maxSettings = await prisma.maxSettings.findFirst();
      const userId = task.maxUserId || task.maxChatId;
      if (maxSettings?.isActive && maxSettings?.apiToken && userId) {
        const response = await fetch(`https://platform-api2.max.ru/messages?user_id=${userId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': maxSettings.apiToken },
          body: JSON.stringify({ text }),
        });
        if (!response.ok) {
          console.error('[Handler] MAX send failed:', response.status, (await response.text()).substring(0, 200));
        } else {
          console.log('[Handler] MAX auto-reply sent to user', userId);
        }
      }
    } catch (err: any) {
      console.error('[Handler] MAX send error:', err?.message || err);
    }
    return null;
  }

  // Telegram: chat_id задачи
  if (task.telegramChatId) {
    try {
      const tgSettings = await prisma.telegramSettings.findFirst();
      if (tgSettings?.isActive && tgSettings?.botToken) {
        const response = await telegramFetch(`https://api.telegram.org/bot${tgSettings.botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: task.telegramChatId, text }),
        });
        if (!response.ok) {
          console.error('[Handler] Telegram send failed:', response.status, (await response.text()).substring(0, 200));
        } else {
          console.log('[Handler] Telegram auto-reply sent to chat', task.telegramChatId);
        }
      }
    } catch (err: any) {
      console.error('[Handler] Telegram send error:', err?.message || err);
    }
    return null;
  }

  // ВК сообщество: peer_id задачи
  if (task.vkPeerId && task.vkGroupId) {
    try {
      const vkSettings = await prisma.vkCommunitySettings.findFirst({ where: { groupId: task.vkGroupId, isActive: true } });
      if (vkSettings?.accessToken) {
        const randomId = Date.now() + Math.floor(Math.random() * 1000);
        const vkUrl = `https://api.vk.com/method/messages.send?peer_id=${task.vkPeerId}&message=${encodeURIComponent(text)}&random_id=${randomId}&access_token=${vkSettings.accessToken}&v=5.199`;
        const vkResponse = await fetch(vkUrl, { method: 'POST' });
        const vkData: any = await vkResponse.json();
        if (vkData.error) {
          console.error('[Handler] VK send failed:', vkData.error.error_msg, '(code', vkData.error.error_code, ')');
        } else {
          console.log('[Handler] VK auto-reply sent to peer', task.vkPeerId, 'msg_id:', vkData.response);
          const vkMsgId = Array.isArray(vkData.response) ? vkData.response[0] : vkData.response;
          if (typeof vkMsgId === 'number') return vkMsgId;
        }
      }
    } catch (err: any) {
      console.error('[Handler] VK send error:', err?.message || err);
    }
  }
  return null;
}

// --- Пользовательские условия отправки ---

function normalizeRuleSet(raw: any): HandlerRuleSet {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rules)) return { mode: 'always', rules: [] };
  return {
    mode: raw.mode === 'rules' ? 'rules' : 'always',
    rules: raw.rules
      .filter((r: any) => r && Array.isArray(r.conditions))
      .map((r: any) => ({
        logic: r.logic === 'or' ? 'or' : 'and',
        text: typeof r.text === 'string' ? r.text : '',
        conditions: r.conditions
          .filter((c: any) => c && typeof c.param === 'string')
          .map((c: any) => ({ param: c.param, op: String(c.op || ''), value: c.value != null ? String(c.value) : '' })),
      })),
  };
}

// Разбор колонки rules: { greeting: RuleSet, completion: RuleSet }
export function parseHandlerRules(raw: string | null | undefined): { greeting: HandlerRuleSet; completion: HandlerRuleSet } {
  const fallback = { greeting: { mode: 'always' as const, rules: [] }, completion: { mode: 'always' as const, rules: [] } };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { greeting: normalizeRuleSet(parsed.greeting), completion: normalizeRuleSet(parsed.completion) };
    }
  } catch { /* повреждённый JSON — как «всегда» */ }
  return fallback;
}

interface HandlerFacts {
  hasPhone: boolean;
  hasEmail: boolean;
  hasOrg: boolean;
  contactType: string;
  contactTags: string[];
  channel: string;
  managerReplied: boolean;
  greetedAlready: boolean;
  countRecentGreetedTasks: (hours: number) => Promise<number>;
  nowMinutes: number;
}

function channelOf(task: any): string {
  if (task?.telegramMessageId || task?.telegramChatId) return 'telegram';
  if (task?.maxMessageId || task?.maxChatId) return 'max';
  if (task?.vkMessageId || task?.vkPeerId || task?.vkGroupId) return 'vk';
  return 'other';
}

async function computeFacts(task: any, handlerUserId: string): Promise<HandlerFacts> {
  const contact = task.contact;
  const [managerComment, handlerComment] = await Promise.all([
    prisma.comment.findFirst({ where: { taskId: task.id, authorId: { not: handlerUserId } }, select: { id: true } }),
    prisma.comment.findFirst({ where: { taskId: task.id, authorId: handlerUserId }, select: { id: true } }),
  ]);
  const now = new Date();
  return {
    hasPhone: !!(contact?.phone?.trim() || (Array.isArray(contact?.phones) && contact.phones.length > 0)),
    hasEmail: !!(contact?.email?.trim() || (Array.isArray(contact?.emails) && contact.emails.length > 0)),
    hasOrg: !!(contact?.organizationId || contact?.kind === 'organization'),
    contactType: contact?.type || '',
    contactTags: Array.isArray(contact?.tags) ? contact.tags : [],
    channel: channelOf(task),
    managerReplied: !!managerComment,
    greetedAlready: !!handlerComment,
    countRecentGreetedTasks: async (hours: number) => {
      if (!task.contactId) return 0;
      const since = new Date(Date.now() - hours * 3600_000);
      const recentTasks = await prisma.task.findMany({
        where: { contactId: task.contactId, id: { not: task.id }, createdAt: { gte: since } },
        select: { id: true },
      });
      if (!recentTasks.length) return 0;
      const greeted = await prisma.comment.findMany({
        where: { taskId: { in: recentTasks.map((t: any) => t.id) }, authorId: handlerUserId },
        select: { taskId: true },
        distinct: ['taskId'],
      });
      return greeted.length;
    },
    nowMinutes: now.getHours() * 60 + now.getMinutes(),
  };
}

function inTimeRange(nowMinutes: number, range: string): boolean {
  const m = /^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/.exec((range || '').trim());
  if (!m) return true; // некорректный диапазон — не блокируем отправку
  const start = (+m[1]) * 60 + (+m[2]);
  const end = (+m[3]) * 60 + (+m[4]);
  if (start === end) return true;
  // Поддержка диапазонов через полночь (например 22:00-08:00)
  return start < end ? (nowMinutes >= start && nowMinutes < end) : (nowMinutes >= start || nowMinutes < end);
}

async function evalCondition(cond: HandlerCondition, facts: HandlerFacts): Promise<boolean> {
  const v = (cond.value ?? '').toString().trim();
  switch (cond.param) {
    case 'contact.phone':
      return cond.op === 'not_set' ? !facts.hasPhone : facts.hasPhone;
    case 'contact.email':
      return cond.op === 'not_set' ? !facts.hasEmail : facts.hasEmail;
    case 'contact.org':
      return cond.op === 'not_set' ? !facts.hasOrg : facts.hasOrg;
    case 'contact.type': {
      const same = (facts.contactType || '').toLowerCase() === v.toLowerCase();
      return cond.op === 'neq' ? !same : same;
    }
    case 'contact.tags': {
      const needle = v.toLowerCase();
      const has = !!needle && facts.contactTags.some((t) => t.toLowerCase().includes(needle));
      return cond.op === 'not_contains' ? !has : has;
    }
    case 'task.channel': {
      const same = facts.channel === v.toLowerCase();
      return cond.op === 'neq' ? !same : same;
    }
    case 'task.manager_replied':
      return cond.op === 'is_not' ? !facts.managerReplied : facts.managerReplied;
    case 'task.greeted':
      return cond.op === 'is_not' ? !facts.greetedAlready : facts.greetedAlready;
    case 'contact.recent': {
      const hours = parseInt(v, 10);
      if (!hours || hours < 1) return false;
      const count = await facts.countRecentGreetedTasks(hours);
      return cond.op === 'not_within' ? count === 0 : count > 0;
    }
    case 'time.range': {
      const inside = inTimeRange(facts.nowMinutes, v);
      return cond.op === 'not_in' ? !inside : inside;
    }
    default:
      return true; // неизвестный параметр — не блокируем
  }
}

// Возвращает первое сработавшее правило (правила объединяются по ИЛИ) или null —
// режим 'always', отсутствие правил или пустое правило = отправлять безусловно
async function matchRule(ruleSet: HandlerRuleSet | undefined, facts: HandlerFacts): Promise<HandlerRule | null | undefined> {
  if (!ruleSet || ruleSet.mode !== 'rules' || !ruleSet.rules?.length) return undefined;
  for (const rule of ruleSet.rules) {
    const conds = rule.conditions || [];
    if (!conds.length) continue;
    const results = await Promise.all(conds.map((c) => evalCondition(c, facts)));
    const ok = rule.logic === 'or' ? results.some(Boolean) : results.every(Boolean);
    if (ok) return rule;
  }
  return null;
}

// Условные блоки в тексте: [if phone]…[/if], [if !phone], [if email], [if !email], [if org], [if !org]
function applyConditionBlocks(content: string, facts: HandlerFacts): string {
  return content.replace(/\[if\s+(!)?(phone|email|org)\]([\s\S]*?)\[\/if\]/gi, (_m, neg, key, body) => {
    const k = String(key).toLowerCase();
    const present = k === 'phone' ? facts.hasPhone : k === 'email' ? facts.hasEmail : facts.hasOrg;
    return neg ? (present ? '' : body) : (present ? body : '');
  });
}

// Публикация автоматического сообщения в обсуждение задачи от имени выбранного пользователя
async function postAutoMessage(taskId: string, content: string, ruleSet?: HandlerRuleSet): Promise<void> {
  const config = await getHandlerConfig();
  if (!config) return;
  const { settings, plugins } = config;
  if (!settings.userId) return;
  if (!stripHtml(content)) return;

  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      contact: {
        select: {
          name: true, phone: true, phones: true, email: true, emails: true,
          type: true, kind: true, organizationId: true, tags: true,
        },
      },
    },
  });
  if (!task) return;
  if (!isChannelAllowed(task, plugins)) return;

  // Пользовательские условия отправки (конструктор правил в настройках обработчика)
  const facts = await computeFacts(task, settings.userId);
  const matchedRule = await matchRule(ruleSet, facts);
  if (matchedRule === null) return; // правила есть, но ни одно не сработало

  const author = await prisma.user.findUnique({ where: { id: settings.userId }, select: { id: true } });
  if (!author) return;

  // У сработавшего правила может быть свой текст — он заменяет основной
  const contentToSend = matchedRule && stripHtml(matchedRule.text || '') ? (matchedRule.text as string) : content;
  const resolved = applyTaskVariables(applyConditionBlocks(contentToSend, facts), task);
  if (!stripHtml(resolved)) return; // после вырезания блоков текста не осталось
  const comment = await prisma.comment.create({
    data: {
      content: resolved,
      authorId: settings.userId,
      taskId,
    },
  });
  broadcast(CHANNELS.TASKS, { action: 'comment', entity: 'task', id: taskId });
  broadcast(CHANNELS.COMMENTS, { action: 'create', entity: 'comment', taskId });

  // Отправляем авто-ответ клиенту в канал-источник задачи
  const vkMsgId = await sendToChannel(task, htmlToText(resolved));
  // Запоминаем id сообщения ВК: воркер импортирует исходящие (out = 1),
  // без пометки авто-ответ продублировался бы в обсуждении
  if (typeof vkMsgId === 'number') {
    try {
      await prisma.comment.update({ where: { id: comment.id }, data: { vkMessageId: vkMsgId } });
    } catch (e: any) {
      console.error('[Handler] Failed to store vkMessageId:', e?.message || e);
    }
  }
}

// «Приветствие» — при создании новой задачи
export async function postHandlerGreeting(taskId: string): Promise<void> {
  try {
    const config = await getHandlerConfig();
    if (!config || !stripHtml(config.settings.greeting)) return;
    const ruleSets = parseHandlerRules((config.settings as any).rules);
    await postAutoMessage(taskId, config.settings.greeting, ruleSets.greeting);
  } catch (err: any) {
    console.error('[Handler] Failed to post greeting:', err?.message || err);
  }
}

// «Завершение задачи» — при смене статуса задачи на «Выполнена» (win)
export async function postHandlerCompletion(taskId: string): Promise<void> {
  try {
    const config = await getHandlerConfig();
    if (!config || !stripHtml(config.settings.completion)) return;
    const ruleSets = parseHandlerRules((config.settings as any).rules);
    await postAutoMessage(taskId, config.settings.completion, ruleSets.completion);
  } catch (err: any) {
    console.error('[Handler] Failed to post completion:', err?.message || err);
  }
}
