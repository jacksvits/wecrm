import fs from 'fs';
import path from 'path';

/**
 * Загрузка файлов во ВКонтакте как нативных вложений (photo/doc).
 *
 * ВК не разворачивает внешние ссылки в превью: если приклеить к сообщению
 * ссылку https://welans.cc/uploads/..., клиент увидит голый текст. Поэтому
 * файлы загружаем на серверы VK и отправляем через параметр attachment:
 *  - изображения (jpg/png/gif/webp): photos.getMessagesUploadServer →
 *    multipart POST (поле photo) → photos.saveMessagesPhoto → photo{owner}_{id}
 *  - остальные файлы: docs.getMessagesUploadServer → multipart POST
 *    (поле file) → docs.save → doc{owner}_{id}
 */

const UPLOAD_DIR = '/app/uploads';

// Возвращает абсолютный путь к загруженному файлу на диске по его публичному пути (/uploads/...)
function resolveUploadDiskPath(publicPath: string): string | null {
  if (!publicPath || !publicPath.startsWith('/uploads/')) return null;
  return path.join(UPLOAD_DIR, publicPath.slice('/uploads/'.length));
}

async function vkApi(method: string, params: Record<string, any>, accessToken: string): Promise<any> {
  const res = await fetch(`https://api.vk.com/method/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      v: '5.199',
      access_token: accessToken,
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
    }),
  });
  const json: any = await res.json();
  if (json.error) {
    throw new Error(`VK API error in ${method}: ${json.error.error_msg} (code ${json.error.error_code})`);
  }
  return json.response;
}

// Имя файла для VK-загрузчика: только ASCII без пробелов, иначе загрузка падает
// (кириллица/пробелы в multipart-имени дают ошибку сервера загрузки)
function vkSafeFilename(name: string): string {
  const ext = path.extname(name).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const base = path.basename(name, path.extname(name))
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'file';
  return `${base}${ext || '.bin'}`;
}

async function uploadOne(
  file: { path: string; originalName: string; mimeType: string },
  accessToken: string,
  peerId: number,
): Promise<string> {
  const diskPath = resolveUploadDiskPath(file.path);
  if (!diskPath || !fs.existsSync(diskPath)) {
    throw new Error(`File not found on disk: ${file.path}`);
  }
  const isImage = (file.mimeType || '').startsWith('image/') || /\.(jpe?g|png|gif|webp)$/i.test(file.originalName || '');
  const filename = vkSafeFilename(file.originalName || 'file');

  // Шаг 1: URL сервера загрузки
  const uploadServer = await vkApi(
    isImage ? 'photos.getMessagesUploadServer' : 'docs.getMessagesUploadServer',
    isImage ? { peer_id: peerId } : { peer_id: peerId, type: 'doc' },
    accessToken,
  );
  if (!uploadServer?.upload_url) {
    throw new Error(`No upload_url in ${isImage ? 'photos' : 'docs'}.getMessagesUploadServer response`);
  }

  // Шаг 2: multipart-загрузка файла (поле photo для изображений, file для документов)
  const form = new FormData();
  form.append(
    isImage ? 'photo' : 'file',
    new Blob([fs.readFileSync(diskPath)], { type: file.mimeType || 'application/octet-stream' }),
    filename,
  );
  const upRes = await fetch(uploadServer.upload_url, { method: 'POST', body: form });
  const upBody: any = await upRes.json();
  if (!upRes.ok || upBody.error) {
    throw new Error(`VK upload failed: HTTP ${upRes.status} ${JSON.stringify(upBody).slice(0, 300)}`);
  }

  // Шаг 3: сохранение во вложения группы → строка attachment
  if (isImage) {
    // photo приходит либо строкой (JSON), либо объектом — VK принимает только строку
    const photoStr = typeof upBody.photo === 'string' ? upBody.photo : JSON.stringify(upBody.photo);
    const saved = await vkApi(
      'photos.saveMessagesPhoto',
      { server: upBody.server, photo: photoStr, hash: upBody.hash },
      accessToken,
    );
    const photo = Array.isArray(saved) ? saved[0] : saved;
    if (!photo?.owner_id || !photo?.id) {
      throw new Error(`photos.saveMessagesPhoto returned no photo: ${JSON.stringify(saved).slice(0, 300)}`);
    }
    return `photo${photo.owner_id}_${photo.id}`;
  }

  const saved = await vkApi(
    'docs.save',
    { file: upBody.file, title: file.originalName || filename },
    accessToken,
  );
  const doc = saved?.doc || (Array.isArray(saved) ? saved[0] : saved);
  if (!doc?.owner_id || !doc?.id) {
    throw new Error(`docs.save returned no doc: ${JSON.stringify(saved).slice(0, 300)}`);
  }
  return `doc${doc.owner_id}_${doc.id}`;
}

/**
 * Загружает список файлов в VK и возвращает строку для параметра attachment
 * (через запятую). Не бросает исключения: незагрузившиеся файлы возвращаются
 * в failed, чтобы вызывающий код мог отправить на них ссылки.
 */
export async function uploadVkAttachments(
  files: { path: string; originalName: string; mimeType: string }[],
  accessToken: string,
  peerId: number,
): Promise<{ attachment: string; failed: typeof files }> {
  const ids: string[] = [];
  const failed: typeof files = [];
  for (const file of files) {
    try {
      ids.push(await uploadOne(file, accessToken, peerId));
    } catch (err: any) {
      console.error('[VK Upload] Failed for', file.originalName || file.path, ':', err?.message || err);
      failed.push(file);
    }
  }
  return { attachment: ids.join(','), failed };
}

// Отправляет сообщение в диалог VK (POST, attachment — нативные вложения)
export async function sendVkMessage(
  peerId: number,
  text: string,
  accessToken: string,
  attachment = '',
): Promise<number | null> {
  const randomId = Date.now() + Math.floor(Math.random() * 1000);
  const response = await vkApi(
    'messages.send',
    {
      peer_id: peerId,
      message: text,
      random_id: randomId,
      ...(attachment ? { attachment } : {}),
    },
    accessToken,
  );
  const msgId = Array.isArray(response) ? response[0] : response;
  return typeof msgId === 'number' ? msgId : null;
}
