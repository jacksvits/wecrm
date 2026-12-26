import crypto from 'crypto';
import { JWT_SECRET } from './jwt.js';

// Внешние гости группового чата, вошедшие по пригласительной ссылке без регистрации в CRM.
// Их профили помечаются служебным доменом почты, в котором зашит id группы.
export const GROUP_INVITE_DOMAIN = '@group-invite.local';
export const GUEST_ROLE_NAME = 'chat_invite_guest';

export function isGroupInviteEmail(email?: string | null): boolean {
  return !!email && email.endsWith(GROUP_INVITE_DOMAIN);
}

export function guestChatIdFromEmail(email?: string | null): string | null {
  if (!email) return null;
  const m = /^inv_([a-z0-9]+)_[a-f0-9]+@group-invite\.local$/.exec(email);
  return m ? m[1] : null;
}

function sign(chatId: string): string {
  return crypto.createHmac('sha256', JWT_SECRET).update('group-chat-invite:' + chatId).digest('base64url');
}

// Ссылочный код без хранения в БД: chatId.HMAC — подписан секретом сервера, подделать нельзя
export function makeInviteCode(chatId: string): string {
  return `${chatId}.${sign(chatId)}`;
}

export function verifyInviteCode(code: string): string | null {
  if (!code || typeof code !== 'string') return null;
  const idx = code.lastIndexOf('.');
  if (idx <= 0) return null;
  const chatId = code.slice(0, idx);
  const sig = code.slice(idx + 1);
  const expected = sign(chatId);
  if (sig.length !== expected.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    return null;
  }
  return chatId;
}
