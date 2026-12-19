// Полноэкранный сканер QR-кодов товаров (шапка Каталога → кнопка «Сканер»).
// Распознавание в браузере через jsqr: видео с камеры → кадры на canvas → decode.
// При отказе камеры доступен ручной ввод артикула/ссылки.
import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export function QrScanner({ onClose, onScan }: { onClose: () => void; onScan: (text: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const [torch, setTorch] = useState(false);
  const doneRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' }, audio: false,
        });
        if (cancelled) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const tick = () => {
          if (doneRef.current || cancelled) return;
          const video = videoRef.current;
          if (video && ctx && video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (code && code.data) {
              doneRef.current = true;
              try { navigator.vibrate && navigator.vibrate(120); } catch { /* ignore */ }
              onScan(code.data);
              return;
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (e: any) {
        setError(e?.name === 'NotAllowedError'
          ? 'Нет доступа к камере — разрешите доступ в браузере или введите артикул вручную'
          : 'Камера недоступна — введите артикул вручную');
      }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, [onScan]);

  const submitManual = () => {
    const t = manual.trim();
    if (t) { doneRef.current = true; onScan(t); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 400, background: '#000', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 20 }}>
      <div style={{ position: 'absolute', top: 16, right: 16, display: 'flex', gap: 8 }}>
        <button onClick={() => setTorch(v => { try { (streamRef.current?.getVideoTracks()[0] as any)?.applyConstraints?.({ advanced: [{ torch: !v }] }); } catch { /* ignore */ } return !v; })}
          title="Фонарик" style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid #444', background: '#1a1a1a', color: '#fff', fontSize: 18, cursor: 'pointer', opacity: torch ? 1 : 0.7 }}>🔦</button>
        <button onClick={onClose} title="Закрыть" style={{ width: 44, height: 44, borderRadius: '50%', border: 'none', background: '#1a1a1a', color: '#fff', fontSize: 20, cursor: 'pointer' }}>×</button>
      </div>
      <div style={{ color: '#fff', fontSize: 16, fontWeight: 600 }}>Сканер товаров</div>
      <div style={{ position: 'relative', width: 'min(80vw, 420px)', aspectRatio: '1', borderRadius: 16, overflow: 'hidden', border: '2px solid #333' }}>
        <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: '60%', height: '60%', border: '2px solid rgba(255,255,255,0.9)', borderRadius: 12, boxShadow: '0 0 0 4000px rgba(0,0,0,0.35)' }} />
        </div>
      </div>
      <div style={{ color: '#999', fontSize: 13, textAlign: 'center', maxWidth: 420 }}>Наведите камеру на QR-код этикетки товара</div>
      {error && <div style={{ color: '#f87171', fontSize: 13, textAlign: 'center', maxWidth: 420 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, width: 'min(80vw, 420px)' }}>
        <input
          value={manual}
          onChange={e => setManual(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && submitManual()}
          placeholder="Артикул или ссылка из QR"
          style={{ flex: 1, padding: '12px 14px', borderRadius: 12, border: '1px solid #333', background: '#111', color: '#fff', fontSize: 14 }}
        />
        <button onClick={submitManual} style={{ padding: '12px 18px', borderRadius: 12, border: 'none', background: '#16a34a', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Найти</button>
      </div>
    </div>
  );
}
