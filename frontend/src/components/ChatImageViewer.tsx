import { useCallback, useEffect, useRef, useState } from 'react';

interface ChatImageViewerImage {
  id: string;
  path: string;
  originalName?: string;
  // Тип медиа: по умолчанию image. video — плеер с управлением, audio — панель
  // с голосовыми/аудио (управление как у изображений-слайдов: стрелки, свайпы)
  kind?: 'image' | 'video' | 'audio';
}

interface ChatImageViewerProps {
  images: ChatImageViewerImage[];
  index: number;
  onClose: () => void;
}

// Модальный просмотр изображений чата со слайдами: стрелки ‹ ›, клавиши
// Esc/←/→, свайпы на сенсорных экранах, зум по клику, счётчик «N из M»
export function ChatImageViewer({ images, index, onClose }: ChatImageViewerProps) {
  const [i, setI] = useState(index);
  const [zoom, setZoom] = useState(false);
  const touchX = useRef<number | null>(null);
  const img = images[i];

  const prev = useCallback(() => {
    setZoom(false);
    setI((v) => (v - 1 + images.length) % images.length);
  }, [images.length]);
  const next = useCallback(() => {
    setZoom(false);
    setI((v) => (v + 1) % images.length);
  }, [images.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && images.length > 1) prev();
      else if (e.key === 'ArrowRight' && images.length > 1) next();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose, prev, next, images.length]);

  if (!img) return null;

  const arrowBtn: React.CSSProperties = {
    position: 'absolute', top: '50%', transform: 'translateY(-50%)',
    width: 48, height: 48, borderRadius: '50%', border: 'none',
    background: 'rgba(255,255,255,0.14)', color: '#fff', fontSize: 28,
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
    zIndex: 2, userSelect: 'none',
  };

  return (
    <div
      onClick={onClose}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current == null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 50) { if (dx < 0) next(); else prev(); }
      }}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.88)',
        zIndex: 2147483000, display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      {img.kind === 'video' ? (
        <video
          key={img.id}
          src={img.path}
          controls
          autoPlay
          onClick={(e) => e.stopPropagation()}
          style={{ maxWidth: '92vw', maxHeight: '86vh', outline: 'none' }}
        />
      ) : img.kind === 'audio' ? (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24,
            background: 'rgba(255,255,255,0.06)', padding: '36px 28px', borderRadius: 20,
          }}
        >
          <span style={{ fontSize: 56 }}>🎵</span>
          <audio key={img.id} src={img.path} controls autoPlay style={{ width: 'min(70vw, 420px)', outline: 'none' }} />
        </div>
      ) : (
        <img
          key={img.id}
          src={img.path}
          alt={img.originalName || ''}
          onClick={(e) => { e.stopPropagation(); setZoom((z) => !z); }}
          style={{
            maxWidth: '92vw', maxHeight: '86vh', objectFit: 'contain',
            cursor: zoom ? 'zoom-out' : 'zoom-in',
            transform: zoom ? 'scale(1.6)' : 'scale(1)',
            transition: 'transform .15s ease',
          }}
        />
      )}
      {images.length > 1 && (
        <>
          <button onClick={(e) => { e.stopPropagation(); prev(); }} style={{ ...arrowBtn, left: 16 }} title='Назад'>‹</button>
          <button onClick={(e) => { e.stopPropagation(); next(); }} style={{ ...arrowBtn, right: 16 }} title='Вперёд'>›</button>
          <div style={{
            position: 'absolute', top: 18, left: '50%', transform: 'translateX(-50%)',
            color: 'rgba(255,255,255,0.9)', fontSize: 14,
            background: 'rgba(0,0,0,0.45)', padding: '4px 12px', borderRadius: 12,
          }}>
            {i + 1} из {images.length}
          </div>
        </>
      )}
      <button
        onClick={onClose}
        title='Закрыть'
        style={{
          position: 'absolute', top: 14, right: 16, width: 40, height: 40, borderRadius: '50%',
          border: 'none', background: 'rgba(255,255,255,0.14)', color: '#fff', fontSize: 18,
          cursor: 'pointer', zIndex: 2,
        }}
      >✕</button>
      {img.originalName && (
        <div style={{
          position: 'absolute', bottom: 16, left: '50%', transform: 'translateX(-50%)',
          color: 'rgba(255,255,255,0.75)', fontSize: 12, maxWidth: '80vw',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {img.originalName}
        </div>
      )}
    </div>
  );
}
