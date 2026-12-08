// Воркер транскрибации звонков: локальный Whisper (OpenAI-совместимый endpoint,
// faster-whisper-server). Файлы записей уже лежат локально (recordLocalPath) —
// аудио и текст наружу не отправляются. Подсветка фактов — регэкспы, без облачного AI.
import fs from 'fs';
import { prisma } from './prisma.js';
import { broadcast, CHANNELS } from './events.js';

const API = process.env.WHISPER_API_URL || 'http://127.0.0.1:8899';
const MODEL = process.env.WHISPER_MODEL || 'Systran/faster-whisper-small';
const POLL_MS = Number(process.env.WHISPER_POLL_MS || 5 * 60 * 1000);
const BATCH = Number(process.env.WHISPER_BATCH || 3);
const MIN_DURATION = Number(process.env.WHISPER_MIN_DURATION || 10); // сек: меньше — не расшифровываем

function extractHighlights(text: string) {
  const sums: string[] = [];
  const dates: string[] = [];
  const actions: string[] = [];
  const sumRe = /(\d[\d\s]{0,10})\s*(руб(?:лей|ля)?|₽)/gi;
  let m: RegExpExecArray | null;
  while ((m = sumRe.exec(text)) && sums.length < 10) sums.push(m[0].trim());
  const dateRe = /(сегодня|завтра|послезавтра|понедельник(?:а)?|вторник(?:а)?|сред(?:а|ы)|четверг(?:а)?|пятниц(?:а|ы)|суббот(?:а|ы)|воскресень(?:е|я)|\d{1,2}\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)|\d{1,2}[\-.]\d{1,2}(?:[\-.]\d{2,4})?)/gi;
  while ((m = dateRe.exec(text)) && dates.length < 10) dates.push(m[0].trim());
  const actRe = /(перезвон[а-я]*|согласовал[а-я]*|договорили[а-я]*|ожида(?:ет|ем)|отказал[а-я]*|встреч[а-я]*|выезд[а-я]*|договор[её]н)/gi;
  while ((m = actRe.exec(text)) && actions.length < 10) actions.push(m[0].trim());
  return { sums: [...new Set(sums)], dates: [...new Set(dates)], actions: [...new Set(actions)] };
}

async function transcribeOne(callId: string, filePath: string): Promise<void> {
  const started = Date.now();
  const buf = fs.readFileSync(filePath);
  const ext = (filePath.split('.').pop() || 'm4a').toLowerCase();
  const form = new FormData();
  form.append('file', new Blob([buf], { type: ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4' }), `record.${ext}`);
  form.append('model', MODEL);
  const res = await fetch(`${API}/v1/audio/transcriptions`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`whisper HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data: any = await res.json();
  const text = String(data.text || '').trim();
  if (!text) return;
  const highlights = extractHighlights(text);
  const durationMs = Date.now() - started;
  await prisma.callTranscription.upsert({
    where: { callId },
    create: { callId, text, highlights, model: MODEL, durationMs },
    update: { text, highlights, model: MODEL, durationMs },
  });
  console.log(`[transcribe] call ${callId}: ${text.length} chars, ${durationMs}ms`);

  // Автокомментарий в задачу звонка: расшифровка видна там, где идёт работа (обсуждение задачи)
  try {
    const call = await prisma.call.findUnique({ where: { id: callId }, select: { taskId: true } });
    if (call?.taskId) {
      const hl = highlights as any;
      const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      let html = `<b>Расшифровка звонка</b>`;
      if (hl?.sums?.length) html += `<div><b>Суммы:</b> ${hl.sums.map(esc).join(', ')}</div>`;
      if (hl?.dates?.length) html += `<div><b>Даты:</b> ${hl.dates.map(esc).join(', ')}</div>`;
      if (hl?.actions?.length) html += `<div><b>Договорённости:</b> ${hl.actions.map(esc).join(', ')}</div>`;
      html += `<div style="margin-top:4px">${esc(text).replace(/\n/g, '<br/>')}</div>`;
      const data: any = { content: html, taskId: call.taskId, isInternal: false };
      await prisma.comment.create({ data });
      broadcast(CHANNELS.TASKS, { action: 'new_comment', entity: 'task', id: call.taskId });
    }
  } catch (e: any) {
    console.error(`[transcribe] не удалось добавить комментарий в задачу:`, e.message);
  }
}

export function startTranscriptionWorker(): void {
  if (process.env.WHISPER_DISABLED === '1') { console.log('[transcribe] отключён (WHISPER_DISABLED=1)'); return; }
  console.log(`[transcribe] воркер запущен, API=${API}, модель=${MODEL}, период=${POLL_MS / 60000} мин`);
  const tick = async () => {
    try {
      const candidates = await prisma.call.findMany({
        where: {
          recordLocalPath: { not: null },
          recordDownloadedAt: { not: null },
          duration: { gte: MIN_DURATION },
          transcription: null,
        },
        select: { id: true, recordLocalPath: true },
        orderBy: { createdAt: 'desc' },
        take: BATCH,
      });
      for (const c of candidates) {
        try {
          if (c.recordLocalPath && fs.existsSync(c.recordLocalPath)) {
            await transcribeOne(c.id, c.recordLocalPath);
          }
        } catch (e: any) {
          console.error(`[transcribe] ошибка для ${c.id}:`, e.message);
        }
      }
    } catch (e: any) {
      console.error('[transcribe] ошибка тика:', e.message);
    }
  };
  setTimeout(() => { void tick(); }, 20_000);
  setInterval(() => { void tick(); }, POLL_MS);
}
