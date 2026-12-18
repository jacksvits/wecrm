import { Request } from 'express';
import { randomBytes } from 'crypto';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from './jwt.js';

const TICKET_TTL_MS = 120_000;
const MAX_TICKETS = 5000;
const ALLOWED_TARGETS = new Set([
  '/api/client-devices/installer',
  '/api/files/download',
  '/api/files/download-folder',
  '/api/files/games/download',
  '/api/files/games/download-folder',
]);

interface TicketUser {
  id: string;
  impersonatorId?: string;
  ghost?: boolean;
}

interface DownloadTicket {
  authJwt: string;
  host: string;
  path: string;
  query: string;
  expiresAt: number;
}

// В URL попадает только случайный одноразовый идентификатор, не JWT пользователя.
// Хранение в памяти процесса достаточно: билет живёт 2 минуты и используется тем же backend.
const tickets = new Map<string, DownloadTicket>();

function cleanupTickets() {
  const now = Date.now();
  for (const [id, ticket] of tickets) {
    if (ticket.expiresAt <= now) tickets.delete(id);
  }
  while (tickets.size >= MAX_TICKETS) {
    const oldest = tickets.keys().next().value;
    if (!oldest) break;
    tickets.delete(oldest);
  }
}

function normalizeTarget(target: string) {
  if (!target || target.length > 4096 || target.includes('#')) {
    throw new Error('Некорректный адрес скачивания');
  }
  const url = new URL(target, 'http://download.local');
  if (url.origin !== 'http://download.local' || !ALLOWED_TARGETS.has(url.pathname)) {
    throw new Error('Этот адрес не разрешён для прямого скачивания');
  }
  if (url.searchParams.has('token') || url.searchParams.has('downloadToken')) {
    throw new Error('Адрес не должен содержать токен авторизации');
  }
  url.searchParams.sort();
  return { path: url.pathname, query: url.searchParams.toString() };
}

export function createDownloadUrl(req: Request, user: TicketUser, target: string): string {
  cleanupTickets();
  const normalized = normalizeTarget(target);
  const id = randomBytes(32).toString('base64url');
  const authJwt = jwt.sign(
    {
      id: user.id,
      ...(user.impersonatorId ? { imp: user.impersonatorId } : {}),
      ...(user.ghost ? { ghost: true } : {}),
    },
    JWT_SECRET,
    { expiresIn: Math.floor(TICKET_TTL_MS / 1000) },
  );
  tickets.set(id, {
    authJwt,
    host: (req.get('host') || '').toLowerCase(),
    path: normalized.path,
    query: normalized.query,
    expiresAt: Date.now() + TICKET_TTL_MS,
  });

  const url = new URL(normalized.path, 'http://download.local');
  url.search = normalized.query;
  url.searchParams.set('downloadToken', id);
  return `${url.pathname}${url.search}`;
}

export function consumeDownloadTicket(req: Request): string | undefined {
  if (typeof req.query.downloadToken !== 'string') return undefined;
  cleanupTickets();
  const id = req.query.downloadToken;
  const ticket = tickets.get(id);
  // Одноразовость действует даже при неверном пути или уже истёкшем билете.
  tickets.delete(id);
  if (!ticket || ticket.expiresAt <= Date.now()) return undefined;
  if ((req.get('host') || '').toLowerCase() !== ticket.host) return undefined;

  const url = new URL(req.originalUrl, 'http://download.local');
  url.searchParams.delete('downloadToken');
  url.searchParams.sort();
  if (url.pathname !== ticket.path || url.searchParams.toString() !== ticket.query) return undefined;
  return ticket.authJwt;
}
