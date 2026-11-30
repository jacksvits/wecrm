import { useEffect, useRef, useState } from 'react';

// Модалка записи видеокружочка (как в Telegram): сначала живое превью,
// запись начинается по кнопке ⏺ и длится до 60 секунд; по «Стоп» — отправка через onSend.
// Запись идёт через canvas.captureStream(): переключение камеры (кнопка ⟳)
// меняет только поток превью, MediaRecorder не затрагивается — на iOS/WebKit
// остановка трека в записываемом потоке завершала запись (автоотправка).
export function VideoNoteRecorder({ isDark, onSend, onClose }: {
  isDark: boolean;
  onSend: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const camStreamRef = useRef<MediaStream | null>(null);  // камера — только для превью и кадров
  const micStreamRef = useRef<MediaStream | null>(null);  // микрофон — аудиодорожка записи
  const recStreamRef = useRef<MediaStream | null>(null);  // canvas + микрофон — то, что пишем
  const rafRef = useRef(0);
  const cancelledRef = useRef(false); // «Отмена» во время записи не должна отправлять файл
  const facingRef = useRef<'user' | 'environment'>('user');
  const [sec, setSec] = useState(0);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [switching, setSwitching] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);
  const [ready, setReady] = useState(false); // превью и поток записи подготовлены

  useEffect(() => {
    let cancelled = false;

    const stopAllTracks = () => {
      cancelAnimationFrame(rafRef.current);
      camStreamRef.current?.getTracks().forEach(t => t.stop());
      micStreamRef.current?.getTracks().forEach(t => t.stop());
    };

    (async () => {
      try {
        const canvas = canvasRef.current!;
        if (typeof canvas.captureStream !== 'function') {
          setError('Браузер не поддерживает запись видео (нужен iOS 15+ или современный Chrome)');
          return;
        }

        const cam = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 720 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false,
        });
        if (cancelled) { cam.getTracks().forEach(t => t.stop()); return; }
        camStreamRef.current = cam;
        if (videoRef.current) {
          videoRef.current.srcObject = cam;
          videoRef.current.play().catch(() => { /* ignore */ });
        }
        // iOS Safari скрывает список устройств до выдачи разрешения — пересчитываем после getUserMedia
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          setCanSwitch(devs.filter(d => d.kind === 'videoinput').length > 1);
        } catch { setCanSwitch(true); }

        const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) { mic.getTracks().forEach(t => t.stop()); return; }
        micStreamRef.current = mic;

        // Холст 480×480: кадры камеры (cover-crop в квадрат), 25 fps
        const SIZE = 480;
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext('2d')!;
        const draw = () => {
          const v = videoRef.current;
          if (v && v.readyState >= 2 && v.videoWidth) {
            const s = Math.min(v.videoWidth, v.videoHeight);
            ctx.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, SIZE, SIZE);
          }
          rafRef.current = requestAnimationFrame(draw);
        };
        rafRef.current = requestAnimationFrame(draw);

        // Поток для записи готовим сразу: canvas + микрофон. Сам старт — по кнопке ⏺
        const recStream: MediaStream = canvas.captureStream(25);
        mic.getAudioTracks().forEach(t => recStream.addTrack(t));
        recStreamRef.current = recStream;
        setReady(true);
      } catch (e: any) {
        setError(e?.name === 'NotAllowedError' ? 'Нет доступа к камере/микрофону' : (e?.message || 'Ошибка камеры'));
      }
    })();
    return () => {
      cancelled = true;
      cancelledRef.current = true;
      try { if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop(); } catch { /* ignore */ }
      stopAllTracks();
    };
  }, []);

  // Старт записи по кнопке
  const startRecording = () => {
    const recStream = recStreamRef.current;
    if (!recStream || recorderRef.current) return;
    chunksRef.current = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm') ? 'video/webm'
      : MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : '';
    const rec = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = rec;
    rec.ondataavailable = e => { if (e.data.size) chunksRef.current.push(e.data); };
    rec.onstop = async () => {
      stopAllTracksSafe();
      const type = rec.mimeType || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type });
      if (cancelledRef.current) return; // «Отмена» — ничего не отправляем
      if (!blob.size) { setError('Запись пуста'); setRecording(false); return; }
      setSending(true);
      try {
        await onSend(new File([blob], `video_note_${Date.now()}.${ext}`, { type }));
        onClose();
      } catch (e: any) {
        setSending(false);
        setRecording(false);
        setError(e?.message || 'Ошибка отправки');
      }
    };
    rec.start(250);
    setRecording(true);
    setSec(0);
    timerRef.current = setInterval(() => setSec(s => {
      if (s + 1 >= 60) rec.stop(); // лимит как в Telegram — 60 секунд
      return s + 1;
    }), 1000);
  };

  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const stopAllTracksSafe = () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = undefined; }
    cancelAnimationFrame(rafRef.current);
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current?.getTracks().forEach(t => t.stop());
  };

  // Переключение камеры: меняется только поток превью — запись (canvas+микрофон) продолжается.
  // iOS не отдаёт вторую камеру, пока занята первая: при неудаче освобождаем старую и пробуем ещё раз.
  const switchCamera = async () => {
    const next: 'user' | 'environment' = facingRef.current === 'user' ? 'environment' : 'user';
    if (switching) return;
    setSwitching(true);
    try {
      let fresh: MediaStream;
      const constraints = { video: { width: { ideal: 720 }, height: { ideal: 720 }, facingMode: { ideal: next } }, audio: false };
      try {
        fresh = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        camStreamRef.current?.getVideoTracks().forEach(t => t.stop());
        fresh = await navigator.mediaDevices.getUserMedia(constraints);
      }
      camStreamRef.current?.getTracks().forEach(t => t.stop());
      camStreamRef.current = fresh;
      if (videoRef.current) {
        videoRef.current.srcObject = fresh;
        videoRef.current.play().catch(() => { /* ignore */ });
      }
      facingRef.current = next;
      setFacing(next);
    } catch (e: any) {
      if (e?.name === 'NotAllowedError') setError('Нет доступа к камере');
      else setCanSwitch(false); // вторая камера недоступна — убираем кнопку
    } finally {
      setSwitching(false);
    }
  };

  const overlay: React.CSSProperties = {
    position: 'fixed', inset: 0, zIndex: 1000,
    background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  const btn: React.CSSProperties = {
    padding: '10px 22px', borderRadius: 22, border: 'none', cursor: 'pointer',
    background: 'linear-gradient(135deg, #007aff 0%, #5856d6 100%)',
    color: '#fff', fontSize: 15, fontWeight: 600,
  };
  const recBtn: React.CSSProperties = {
    width: 64, height: 64, borderRadius: '50%', border: 'none', cursor: 'pointer',
    background: '#ff3b30', color: '#fff',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 4px 18px rgba(255,59,48,0.45)',
    animation: recording ? 'none' : 'wm-pulse 1.6s ease-in-out infinite',
  };
  const switchBtn: React.CSSProperties = {
    position: 'absolute', top: 12, right: 12,
    width: 40, height: 40, borderRadius: '50%',
    background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.35)',
    color: '#fff', fontSize: 18, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    opacity: switching ? 0.5 : 1,
  };

  return (
    <div style={overlay} onClick={() => !sending && !recording && onClose()}>
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <div style={{ position: 'relative' }}>
          {/* Превью: фронталка зеркалится как в Telegram (CSS, на кадры записи не влияет) */}
          <video ref={videoRef} autoPlay muted playsInline
            style={{
              width: 260, height: 260, borderRadius: '50%', objectFit: 'cover', background: '#000',
              boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
              transform: facing === 'user' ? 'scaleX(-1)' : 'none',
            }} />
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          {canSwitch && !error && (
            <button title={facing === 'user' ? 'Переключить на заднюю камеру' : 'Переключить на фронтальную камеру'}
              onClick={switchCamera} disabled={switching} style={switchBtn}>
              {switching ? '…' : '⟳'}
            </button>
          )}
        </div>
        {error ? <div style={{ color: '#ff6b6b', fontSize: 14 }}>{error}</div> : !ready ? (
          <div style={{ color: '#fff', fontSize: 14 }}>Подготовка камеры…</div>
        ) : !recording ? (
          <button title='Начать запись' onClick={startRecording} disabled={sending} style={recBtn}>
            <span style={{ fontSize: 26 }}>⏺</span>
          </button>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ color: '#fff', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{sec} / 60</span>
            <button style={btn} disabled={sending} onClick={() => recorderRef.current?.stop()}>
              {sending ? 'Отправка...' : '⏹ Стоп и отправить'}
            </button>
          </div>
        )}
        {(!recording && !error) && (
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', fontSize: 13 }}>
            Отмена
          </button>
        )}
      </div>
    </div>
  );
}
