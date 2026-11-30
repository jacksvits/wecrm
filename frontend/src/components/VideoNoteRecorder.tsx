import { useEffect, useRef, useState } from 'react';

// Модалка записи видеокружочка (как в Telegram): круглое превью с камеры,
// запись до 60 секунд, по остановке — отправка файла через onSend.
// Кнопка ⟳ переключает камеру (фронталка ↔ основная) — до и во время записи,
// на телефонах заметно удобнее, чем начинать запись заново
export function VideoNoteRecorder({ isDark, onSend, onClose }: {
  isDark: boolean;
  onSend: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const facingRef = useRef<'user' | 'environment'>('user');
  const [sec, setSec] = useState(0);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [switching, setSwitching] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;

    (async () => {
      try {
        // Сколько камер есть вообще — если одна, кнопку переключения не показываем
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          setCanSwitch(devs.filter(d => d.kind === 'videoinput').length > 1);
        } catch { setCanSwitch(true); }

        const vs = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 640, facingMode: 'user' }, audio: false });
        const as = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) { vs.getTracks().forEach(t => t.stop()); as.getTracks().forEach(t => t.stop()); return; }
        audioStreamRef.current = as;
        // Поток для записи: видео + аудио в одном объекте, чтобы MediaRecorder писал оба
        vs.getAudioTracks().forEach(t => vs.removeTrack(t));
        as.getAudioTracks().forEach(t => vs.addTrack(t));
        streamRef.current = vs;
        if (videoRef.current) videoRef.current.srcObject = vs;
        // iOS Safari скрывает список устройств до выдачи разрешения — пересчитываем после getUserMedia
        try {
          const devs2 = await navigator.mediaDevices.enumerateDevices();
          setCanSwitch(devs2.filter(d => d.kind === 'videoinput').length > 1);
        } catch { setCanSwitch(true); }

        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus'
          : MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : '';
        const rec = new MediaRecorder(vs, mime ? { mimeType: mime } : undefined);
        recorderRef.current = rec;
        rec.ondataavailable = e => { if (e.data.size) chunksRef.current.push(e.data); };
        rec.start(250);
        timer = setInterval(() => setSec(s => {
          if (s + 1 >= 60) rec.stop(); // лимит как в Telegram — 60 секунд
          return s + 1;
        }), 1000);
        rec.onstop = async () => {
          if (timer) clearInterval(timer);
          streamRef.current?.getTracks().forEach(t => t.stop());
          const type = rec.mimeType || 'video/webm';
          const blob = new Blob(chunksRef.current, { type });
          if (!blob.size) { setError('Запись пуста'); return; }
          setSending(true);
          try {
            await onSend(new File([blob], `video_note_${Date.now()}.webm`, { type }));
            onClose();
          } catch (e: any) {
            setSending(false);
            setError(e?.message || 'Ошибка отправки');
          }
        };
      } catch (e: any) {
        setError(e?.name === 'NotAllowedError' ? 'Нет доступа к камере/микрофону' : (e?.message || 'Ошибка камеры'));
      }
    })();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      try { if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop(); } catch { /* ignore */ }
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  // Переключение камеры: заменяем видеотрек в потоке записи — запись продолжается
  const switchCamera = async () => {
    const next: 'user' | 'environment' = facingRef.current === 'user' ? 'environment' : 'user';
    if (switching || !streamRef.current) return;
    setSwitching(true);
    try {
      const fresh = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 640, facingMode: { ideal: next } }, audio: false });
      const newTrack = fresh.getVideoTracks()[0];
      const old = streamRef.current.getVideoTracks()[0];
      if (old) { streamRef.current.removeTrack(old); old.stop(); }
      streamRef.current.addTrack(newTrack);
      if (videoRef.current) videoRef.current.srcObject = streamRef.current;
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
  const switchBtn: React.CSSProperties = {
    position: 'absolute', top: 12, right: 12,
    width: 40, height: 40, borderRadius: '50%',
    background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,255,255,0.35)',
    color: '#fff', fontSize: 18, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    opacity: switching ? 0.5 : 1,
  };

  return (
    <div style={overlay} onClick={() => !sending && onClose()}>
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <div style={{ position: 'relative' }}>
          <video ref={videoRef} autoPlay muted playsInline
            style={{ width: 260, height: 260, borderRadius: '50%', objectFit: 'cover', background: '#000', boxShadow: '0 8px 32px rgba(0,0,0,0.5)' }} />
          {canSwitch && !error && (
            <button title={facing === 'user' ? 'Переключить на заднюю камеру' : 'Переключить на фронтальную камеру'}
              onClick={switchCamera} disabled={switching} style={switchBtn}>
              {switching ? '…' : '⟳'}
            </button>
          )}
        </div>
        {error ? <div style={{ color: '#ff6b6b', fontSize: 14 }}>{error}</div> : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ color: '#fff', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{sec} / 60</span>
            <button style={btn} disabled={sending} onClick={() => recorderRef.current?.stop()}>
              {sending ? 'Отправка...' : '⏹ Стоп и отправить'}
            </button>
          </div>
        )}
        {!error && (
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', fontSize: 13 }}>
            Отмена
          </button>
        )}
      </div>
    </div>
  );
}
