// Полноэкранный сканер QR-кодов товаров (шапка Каталога → кнопка «Сканер»).
// Два режима:
//  - «Одна позиция» — скан → карточка товара на витрине (как у покупателя);
//  - «Несколько» — сканы копятся в список с количеством → массово в корзину / в резерв.
// Распознавание в браузере через jsqr; после каждого скана — пауза 1,5 с против двойного считывания.
import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { playScanSuccess, playScanError } from '../lib/sound';

export interface ScannedItem { product: any; qty: number; }

export function QrScanner({
  onClose, findProduct, onSingle, onAddToCart, onReserve,
}: {
  onClose: () => void;
  /** Артикул/URL → товар из каталога (null если не найден) */
  findProduct: (text: string) => any | null;
  /** Режим «Одна позиция»: товар найден или исходный текст (URL — открыть в новой вкладке) */
  onSingle: (product: any | null, raw: string) => void;
  onAddToCart: (items: ScannedItem[]) => void;
  onReserve: (items: ScannedItem[]) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const [mode, setMode] = useState<'single' | 'multi'>('single');
  const [items, setItems] = useState<ScannedItem[]>([]);
  const [flash, setFlash] = useState('');
  const [torch, setTorch] = useState(false);
  const doneRef = useRef(false);
  const cooldownRef = useRef(0);

  const notify = (msg: string) => { setFlash(msg); setTimeout(() => setFlash(''), 1200); };

  const handleCode = (text: string) => {
    const now = Date.now();
    if (now - cooldownRef.current < 1500) return; // пауза против двойного сканирования
    const raw = text.trim();
    if (!raw) return;
    if (mode === 'single') {
      doneRef.current = true;
      try { navigator.vibrate && navigator.vibrate(120); } catch { /* ignore */ }
      playScanSuccess();
      onSingle(findProduct(raw), raw);
      return;
    }
    // Режим «Несколько»
    const p = findProduct(raw);
    if (!p) {
      if (/^https?:\/\//i.test(raw)) { window.open(raw, '_blank'); cooldownRef.current = now; }
      else { notify('Товар не найден'); playScanError(); }
      return;
    }
    cooldownRef.current = now;
    try { navigator.vibrate && navigator.vibrate(60); } catch { /* ignore */ }
    playScanSuccess();
    setItems(prev => {
      const ex = prev.find(i => i.product.id === p.id);
      return ex
        ? prev.map(i => (i.product.id === p.id ? { ...i, qty: Math.min(i.qty + 1, i.product.kind === 'service' ? 9999 : 9999) } : i))
        : [...prev, { product: p, qty: 1 }];
    });
    notify(`+ ${p.name}`);
  };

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
            if (code && code.data) handleCode(code.data);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const submitManual = () => {
    const t = manual.trim();
    if (t) { setManual(''); handleCode(t); }
  };

  const changeQty = (id: string, d: number) =>
    setItems(prev => prev
      .map(i => (i.product.id === id ? { ...i, qty: Math.max(1, i.qty + d) } : i)));
  const removeItem = (id: string) => setItems(prev => prev.filter(i => i.product.id !== id));

  const modeBtn = (m: 'single' | 'multi', label: string): React.CSSProperties => ({
    padding: '10px 18px', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer', border: 'none',
    background: mode === m ? '#16a34a' : '#1a1a1a', color: '#fff',
  });

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 400, background: '#000', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: 20, paddingTop: 'calc(16px + env(safe-area-inset-top, 0px))', overflowY: 'auto' }}>
      <div style={{ position: 'absolute', top: 'calc(14px + env(safe-area-inset-top, 0px))', right: 16, display: 'flex', gap: 8, zIndex: 2 }}>
        <button onClick={() => setTorch(v => { try { (streamRef.current?.getVideoTracks()[0] as any)?.applyConstraints?.({ advanced: [{ torch: !v }] }); } catch { /* ignore */ } return !v; })}
          title="Фонарик" style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid #444', background: '#1a1a1a', color: '#fff', fontSize: 18, cursor: 'pointer', opacity: torch ? 1 : 0.7 }}>🔦</button>
        <button onClick={onClose} title="Закрыть" style={{ width: 44, height: 44, borderRadius: '50%', border: 'none', background: '#1a1a1a', color: '#fff', fontSize: 20, cursor: 'pointer' }}>×</button>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <button style={modeBtn('single', 'Одна позиция')} onClick={() => setMode('single')}>Одна позиция</button>
        <button style={modeBtn('multi', 'Несколько')} onClick={() => setMode('multi')}>Несколько{items.length > 0 ? ` (${items.reduce((s, i) => s + i.qty, 0)})` : ''}</button>
      </div>

      <div style={{ color: '#fff', fontSize: 15, fontWeight: 600 }}>Сканер товаров</div>
      <div style={{ position: 'relative', width: 'min(70vw, 360px)', aspectRatio: '1', borderRadius: 16, overflow: 'hidden', border: '2px solid #333' }}>
        <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: '60%', height: '60%', border: '2px solid rgba(255,255,255,0.9)', borderRadius: 12, boxShadow: '0 0 0 4000px rgba(0,0,0,0.35)' }} />
        </div>
        {flash && (
          <div style={{ position: 'absolute', top: 10, left: 0, right: 0, textAlign: 'center', color: '#4ade80', fontSize: 13, fontWeight: 600, textShadow: '0 1px 2px #000' }}>{flash}</div>
        )}
      </div>
      <div style={{ color: '#999', fontSize: 13, textAlign: 'center', maxWidth: 420 }}>
        {mode === 'single' ? 'Наведите камеру на QR-код этикетки товара' : 'Сканируйте товары подряд — они добавятся в список ниже'}
      </div>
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

      {mode === 'multi' && items.length > 0 && (
        <div style={{ width: 'min(92vw, 560px)', background: '#0d0d0d', border: '1px solid #333', borderRadius: 16, padding: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
            <div style={{ color: '#fff', fontSize: 14, fontWeight: 600, flex: 1 }}>Список ({items.reduce((s, i) => s + i.qty, 0)})</div>
            <button onClick={() => setItems([])} style={{ background: 'none', border: 'none', color: '#f87171', fontSize: 13, cursor: 'pointer' }}>Очистить</button>
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {items.map(i => (
              <div key={i.product.id} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#161616', borderRadius: 10, padding: '8px 10px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: '#fff', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.product.name}</div>
                  <div style={{ color: '#888', fontSize: 11 }}>{i.product.article ? `Арт. ${i.product.article}` : ''}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button onClick={() => changeQty(i.product.id, -1)} style={{ width: 28, height: 28, borderRadius: 8, border: '1px solid #333', background: '#1a1a1a', color: '#fff', cursor: 'pointer' }}>−</button>
                  <span style={{ color: '#fff', fontSize: 14, minWidth: 24, textAlign: 'center' }}>{i.qty}</span>
                  <button onClick={() => changeQty(i.product.id, 1)} style={{ width: 28, height: 28, borderRadius: 8, border: '1px solid #333', background: '#1a1a1a', color: '#fff', cursor: 'pointer' }}>+</button>
                </div>
                <button onClick={() => removeItem(i.product.id)} style={{ background: 'none', border: 'none', color: '#f87171', fontSize: 16, cursor: 'pointer', padding: '0 4px' }}>×</button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button onClick={() => { onAddToCart(items); setItems([]); }}
              style={{ flex: 1, padding: '12px', borderRadius: 12, border: 'none', background: '#2563eb', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              🛒 В корзину ({items.reduce((s, i) => s + i.qty, 0)})
            </button>
            <button onClick={() => { onReserve(items); setItems([]); }}
              style={{ flex: 1, padding: '12px', borderRadius: 12, border: 'none', background: '#16a34a', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              📦 В резерв ({items.reduce((s, i) => s + i.qty, 0)})
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
