import { useEffect, useRef, useState } from 'react';

// Модалка записи видеокружочка (как в Telegram):
//   превью → ⏺ запись (⏸ пауза/продолжить, ⏹ стоп) → предпросмотр записи
//   → «Отправить» / «Записать заново» / «Отмена».
// Запись идёт через canvas.captureStream(): переключение камеры (кнопка ⟳)
// меняет только поток превью, MediaRecorder не затрагивается — на iOS/WebKit
// остановка трека в записываемом потоке завершала запись (автоотправка).
type Phase = 'init' | 'preview' | 'recording' | 'recorded';

export function VideoNoteRecorder({ isDark, onSend, onClose }: {
  isDark: boolean;
  onSend: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const playbackRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const blobUrlRef = useRef<string>('');
  const camStreamRef = useRef<MediaStream | null>(null);  // камера — только для превью и кадров
  const micStreamRef = useRef<MediaStream | null>(null);  // микрофон — аудиодорожка записи
  const recStreamRef = useRef<MediaStream | null>(null);  // canvas + микрофон — то, что пишем
  const rafRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const cancelledRef = useRef(false); // отмена — ничего не отправляем
  const discardRef = useRef(false);   // стоп без отправки (перезапись/отмена)
  const facingRef = useRef<'user' | 'environment'>('user');
  const [phase, setPhase] = useState<Phase>('init');
  const [paused, setPaused] = useState(false);
  const [sec, setSec] = useState(0);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [switching, setSwitching] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);

  const stopTracks = () => {
    cancelAnimationFrame(rafRef.current);
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = undefined; }
    camStreamRef.current?.getTracks().forEach(t => t.stop());
    micStreamRef.current?.getTracks().forEach(t => t.stop());
  };

  // Подготовка: камера (превью) + микрофон + canvas-поток для записи
  const acquire = async () => {
    const canvas = canvasRef.current!;
    if (typeof canvas.captureStream !== 'function') {
      setError('Браузер не поддерживает запись видео (нужен iOS 15+ или современный Chrome)');
      return;
    }
    const cam = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 720 }, height: { ideal: 720 }, facingMode: facingRef.current }, audio: false,
    });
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

    const recStream: MediaStream = canvas.captureStream(25);
    mic.getAudioTracks().forEach(t => recStream.addTrack(t));
    recStreamRef.current = recStream;
    setPhase('preview');
  };

  useEffect(() => {
    let cancelled = false;
    cancelledRef.current = false;
    (async () => {
      try { if (!cancelled) await acquire(); }
      catch (e: any) {
        if (!cancelled) setError(e?.name === 'NotAllowedError' ? 'Нет доступа к камере/микрофону' : (e?.message || 'Ошибка камеры'));
      }
    })();
    return () => {
      cancelled = true;
      cancelledRef.current = true;
      try { if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop(); } catch { /* ignore */ }
      stopTracks();
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  // ⏺ старт записи
  const startRecording = () => {
    const recStream = recStreamRef.current;
    if (!recStream || recorderRef.current) return;
    chunksRef.current = [];
    discardRef.current = false;
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm') ? 'video/webm'
      : MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : '';
    const rec = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = rec;
    rec.ondataavailable = e => { if (e.data.size) chunksRef.current.push(e.data); };
    rec.onstop = () => {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = undefined; }
      const type = rec.mimeType || 'video/webm';
      const blob = new Blob(chunksRef.current, { type });
      recorderRef.current = null;
      if (discardRef.current || cancelledRef.current) return; // отмена/перезапись — просто выходим
      stopTracks(); // камеру и микрофон отпускаем, запись готова
      if (!blob.size) { setError('Запись пуста'); setPhase('preview'); return; }
      blobRef.current = blob;
      blobUrlRef.current = URL.createObjectURL(blob);
      setPaused(false);
      setPhase('recorded');
      setTimeout(() => playbackRef.current?.play().catch(() => { /* ignore */ }), 50);
    };
    rec.start(250);
    setPaused(false);
    setSec(0);
    setPhase('recording');
    timerRef.current = setInterval(() => setSec(s => {
      if (s + 1 >= 60) rec.stop(); // лимит как в Telegram — 60 секунд
      return s + 1;
    }), 1000);
  };

  // ⏸ пауза / ▶ продолжить
  const togglePause = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (paused) {
      try { rec.resume(); } catch { return; }
      timerRef.current = setInterval(() => setSec(s => {
        if (s + 1 >= 60) rec.stop();
        return s + 1;
      }), 1000);
      setPaused(false);
    } else {
      try { rec.pause(); } catch { return; }
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = undefined; }
      setPaused(true);
    }
  };

  // ⏹ стоп → предпросмотр записи
  const stopRecording = () => { recorderRef.current?.stop(); };

  // «Отправить»
  const send = async () => {
    const blob = blobRef.current;
    if (!blob || sending) return;
    setSending(true);
    const type = blob.type || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    try {
      await onSend(new File([blob], `video_note_${Date.now()}.${ext}`, { type }));
      onClose();
    } catch (e: any) {
      setSending(false);
      setError(e?.message || 'Ошибка отправки');
    }
  };

  // «Отмена» — на любом этапе, без отправки
  const cancel = () => {
    cancelledRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      discardRef.current = true;
      try { recorderRef.current.stop(); } catch { /* ignore */ }
    }
    onClose();
  };

  // «Записать заново» — обратно к превью с новым захватом камеры/микрофона
  const rerecord = async () => {
    if (blobUrlRef.current) { URL.revokeObjectURL(blobUrlRef.current); blobUrlRef.current = ''; }
    blobRef.current = null;
    setError('');
    setSec(0);
    setPaused(false);
    setPhase('init');
    try { await acquire(); }
    catch (e: any) { setError(e?.message || 'Ошибка камеры'); }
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
  const ghostBtn: React.CSSProperties = {
    padding: '10px 22px', borderRadius: 22, cursor: 'pointer',
    background: 'transparent', border: '1px solid rgba(255,255,255,0.4)',
    color: '#fff', fontSize: 15, fontWeight: 600,
  };
  const recBtn: React.CSSProperties = {
    width: 64, height: 64, borderRadius: '50%', border: 'none', cursor: 'pointer',
    background: '#ff3b30', color: '#fff',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 4px 18px rgba(255,59,48,0.45)',
    animation: 'wm-pulse 1.6s ease-in-out infinite',
  };
  const roundBtn: React.CSSProperties = {
    width: 48, height: 48, borderRadius: '50%', border: 'none', cursor: 'pointer',
    background: 'rgba(255,255,255,0.15)', color: '#fff', fontSize: 18,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  const switchBtn: React.CSSProperties = {
    position: 'absolute', top: 12, right: 12,
    width: 40, height: 40, borderRadius: '50%',
    background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.35)',
    color: '#fff', fontSize: 18, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    opacity: switching ? 0.5 : 1,
  };

  const canCloseByOverlay = (phase === 'preview' || phase === 'recorded') && !sending;

  return (
    <div style={overlay} onClick={() => canCloseByOverlay && onClose()}>
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <div style={{ position: 'relative' }}>
          {phase === 'recorded' ? (
            <video ref={playbackRef} src={blobUrlRef.current} playsInline muted loop
              style={{
                width: 260, height: 260, borderRadius: '50%', objectFit: 'cover', background: '#000',
                boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
              }} />
          ) : (
            <>
              {/* Превью: фронталка зеркалится как в Telegram (CSS, на кадры записи не влияет) */}
              <video ref={videoRef} autoPlay muted playsInline
                style={{
                  width: 260, height: 260, borderRadius: '50%', objectFit: 'cover', background: '#000',
                  boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                  transform: facing === 'user' ? 'scaleX(-1)' : 'none',
                }} />
              <canvas ref={canvasRef} style={{ display: 'none' }} />
            </>
          )}
          {canSwitch && !error && phase !== 'recorded' && (
            <button title={facing === 'user' ? 'Переключить на заднюю камеру' : 'Переключить на фронтальную камеру'}
              onClick={switchCamera} disabled={switching} style={switchBtn}>
              {switching ? '…' : '⟳'}
            </button>
          )}
        </div>
        {error ? <div style={{ color: '#ff6b6b', fontSize: 14 }}>{error}</div> : phase === 'init' ? (
          <div style={{ color: '#fff', fontSize: 14 }}>Подготовка камеры…</div>
        ) : phase === 'preview' ? (
          <>
            <button title='Начать запись' onClick={startRecording} style={recBtn}>
              <span style={{ fontSize: 26 }}>⏺</span>
            </button>
            <button onClick={cancel} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', fontSize: 13 }}>
              Отмена
            </button>
          </>
        ) : phase === 'recording' ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <button title={paused ? 'Продолжить' : 'Пауза'} onClick={togglePause} style={roundBtn}>
                {paused ? '▶' : '⏸'}
              </button>
              <span style={{ color: '#fff', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{sec} / 60</span>
              <button title='Завершить запись' onClick={stopRecording} style={roundBtn}>⏹</button>
            </div>
            <button onClick={cancel} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', fontSize: 13 }}>
              Отмена
            </button>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button style={btn} disabled={sending} onClick={send}>
                {sending ? 'Отправка...' : '➤ Отправить'}
              </button>
              <button style={ghostBtn} disabled={sending} onClick={rerecord}>Записать заново</button>
            </div>
            <button onClick={cancel} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', fontSize: 13 }}>
              Отмена
            </button>
          </>
        )}
      </div>
    </div>
  );
}
