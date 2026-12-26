// Плагин «Скачивание из Threads» — панель без настроек: вставка ссылки на пост,
// резолв медиа (видео/фото) и скачивание файлов. Прямые строки, без useLang
// (в проекте нет i18n — иначе сборка фронта падает, см. грабли DromBazaSettings).
import { useState } from 'react';
import { api } from '../api/client';

interface MediaItem {
  kind: 'video' | 'image';
  url: string;
  width?: number;
  height?: number;
}

export default function ThreadsSettings() {
  const [url, setUrl] = useState('');
  const [postUrl, setPostUrl] = useState('');
  const [title, setTitle] = useState('');
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 12px',
    borderRadius: 8,
    border: '1px solid var(--border-color)',
    background: 'var(--bg-input)',
    color: 'var(--text-primary)',
    fontSize: 13,
    outline: 'none',
  };
  const btnStyle: React.CSSProperties = {
    padding: '8px 16px',
    borderRadius: 8,
    border: 'none',
    background: 'var(--text-primary)',
    color: 'var(--bg-card)',
    fontSize: 13,
    fontWeight: 500,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };

  const resolve = async () => {
    setLoading(true); setErr(''); setMsg(''); setMedia([]); setPostUrl(''); setTitle('');
    try {
      const r = await api.threadsPlugin.resolve(url);
      setPostUrl(r.postUrl || '');
      setTitle(r.title || '');
      setMedia(Array.isArray(r.media) ? r.media : []);
      if (!r.media?.length) setMsg('Медиа в посте не найдены');
    } catch (e: any) {
      setErr(e.message || 'Ошибка резолва ссылки');
    }
    setLoading(false);
  };

  const download = async (m: MediaItem) => {
    setDownloading(m.url); setErr('');
    try {
      await api.threadsPlugin.download(m.url);
    } catch (e: any) {
      setErr(e.message || 'Ошибка скачивания');
    }
    setDownloading(null);
  };

  const videos = media.filter((m) => m.kind === 'video');
  const images = media.filter((m) => m.kind === 'image');

  return (
    <div style={{ maxWidth: 640 }}>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
        Вставьте ссылку на пост Threads (share-ссылку вида{' '}
        <code>threads.com/share/...</code> или пост <code>threads.com/@user/post/...</code>) —
        плагин найдёт видео и фото и даст их скачать. Настроек не требуется.
      </p>

      <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
        <input
          style={inputStyle}
          placeholder="https://www.threads.com/share/..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && url.trim() && !loading) resolve(); }}
        />
        <button style={btnStyle} disabled={loading || !url.trim()} onClick={resolve}>
          {loading ? 'Ищем…' : 'Найти медиа'}
        </button>
      </div>

      {err && <div style={{ color: 'var(--danger, #e5484d)', fontSize: 13, marginBottom: 12 }}>{err}</div>}
      {msg && <div style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 12 }}>{msg}</div>}

      {postUrl && (
        <div style={{ fontSize: 13, marginBottom: 12 }}>
          <div style={{ marginBottom: 4, color: 'var(--text-secondary)' }}>Пост:</div>
          <a href={postUrl} target="_blank" rel="noreferrer" style={{ wordBreak: 'break-all' }}>{postUrl}</a>
          {title && <div style={{ marginTop: 6, color: 'var(--text-secondary)' }}>{title.slice(0, 200)}</div>}
        </div>
      )}

      {videos.map((m, i) => (
        <div key={m.url} style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Видео {videos.length > 1 ? `№${i + 1}` : ''}</div>
          <video controls preload="metadata" src={m.url} style={{ width: '100%', maxHeight: 320, borderRadius: 8, background: '#000' }} />
          <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
            <button style={btnStyle} disabled={downloading !== null} onClick={() => download(m)}>
              {downloading === m.url ? 'Скачиваем…' : 'Скачать MP4'}
            </button>
          </div>
        </div>
      ))}

      {images.length > 0 && (
        <div style={{ border: '1px solid var(--border-color)', borderRadius: 12, padding: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Фото ({images.length})</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
            {images.map((m) => (
              <div key={m.url} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <img src={m.url} alt="" style={{ width: '100%', borderRadius: 8, objectFit: 'cover' }} loading="lazy" />
                <button
                  style={{ ...btnStyle, padding: '6px 10px', fontSize: 12 }}
                  disabled={downloading !== null}
                  onClick={() => download(m)}
                >
                  {downloading === m.url ? '…' : 'Скачать'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
