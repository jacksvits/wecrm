import React, { useEffect, useRef, useState } from 'react';
import { useConference, ConfPeer, ConfTheme } from '../context/ConferenceContext';
import { Avatar } from './Avatar';

// Окно видеоконференции группового чата. Три темы оформления (выбор — кнопка
// ⚙️ в панели управления, хранится на устройстве):
//   grid-dark  — тёмная сетка видео + PiP (WhatsApp/Zoom-стиль)
//   light-panel — светлая тема + правая панель участников
//   speaker    — спикер-режим: крупно говорящий (по уровню микрофона),
//                остальные — лента миниатюр
// В фазе incoming — диалог принятия приглашения (вне тем).

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

interface ThemeColors {
  bg: string;
  text: string;
  textMuted: string;
  tileBg: string;
  tileNameBg: string;
  tileNameText: string;
  ctrlBg: string;
  ctrlOffBg: string;
  ctrlOffText: string;
}

const COLORS: Record<ConfTheme, ThemeColors> = {
  'grid-dark': {
    bg: '#111318', text: '#fff', textMuted: 'rgba(160,160,168,0.9)',
    tileBg: '#1c1f26', tileNameBg: 'rgba(0,0,0,0.45)', tileNameText: '#fff',
    ctrlBg: 'rgba(255,255,255,0.2)', ctrlOffBg: '#fff', ctrlOffText: '#111',
  },
  'light-panel': {
    bg: '#f6f7f9', text: '#1e2025', textMuted: 'rgba(110,112,120,0.95)',
    tileBg: '#dcdfe6', tileNameBg: 'rgba(255,255,255,0.85)', tileNameText: '#33363d',
    ctrlBg: 'rgba(30,32,37,0.08)', ctrlOffBg: '#1e2025', ctrlOffText: '#fff',
  },
  speaker: {
    bg: '#111318', text: '#fff', textMuted: 'rgba(160,160,168,0.9)',
    tileBg: '#363a44', tileNameBg: 'rgba(0,0,0,0.45)', tileNameText: '#fff',
    ctrlBg: 'rgba(255,255,255,0.2)', ctrlOffBg: '#fff', ctrlOffText: '#111',
  },
};

const THEME_OPTIONS: Array<{ id: ConfTheme; name: string; hint: string }> = [
  { id: 'grid-dark', name: 'Тёмная сетка', hint: 'Все участники равными плитками' },
  { id: 'light-panel', name: 'Светлая с панелью', hint: 'Список участников справа' },
  { id: 'speaker', name: 'Спикер-режим', hint: 'Крупно говорящий, остальные — лента' },
];

// Одна плитка участника: видео (если поток есть) или аватар + «соединение…»
function PeerTile({
  peer, colors, style,
}: {
  peer: ConfPeer;
  colors: ThemeColors;
  style?: React.CSSProperties;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && peer.stream) {
      videoRef.current.srcObject = peer.stream;
    }
  }, [peer.stream]);

  return (
    <div style={{
      position: 'relative', borderRadius: 12, overflow: 'hidden',
      background: colors.tileBg, minHeight: 0, ...style,
    }}>
      {peer.stream ? (
        <video ref={videoRef} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: colors.textMuted }}>
          <Avatar name={peer.user.name} avatar={peer.user.avatar} size={56} />
          <div style={{ fontSize: 13, opacity: 0.8 }}>{peer.connecting ? 'Соединение…' : peer.user.name}</div>
        </div>
      )}
      <div style={{
        position: 'absolute', left: 8, bottom: 8, fontSize: 12, color: colors.tileNameText,
        background: colors.tileNameBg, padding: '2px 8px', borderRadius: 6,
      }}>
        {peer.user.name}
      </div>
    </div>
  );
}

export function ConferenceWindow() {
  const {
    phase, conference, peers, localStream, muted, videoOff, duration, isHost, theme, setTheme,
    accept, decline, leave, toggleMute, toggleVideo,
  } = useConference();

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [isNarrow, setIsNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // === Спикер-режим: доминантный говорящий по уровню микрофона ===
  const [dominantId, setDomininantId] = useState<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer> }>>(new Map());

  useEffect(() => {
    const map = analysersRef.current;
    for (const [id, peer] of Object.entries(peers)) {
      if (peer.stream && !map.has(id)) {
        try {
          audioCtxRef.current ||= new (window.AudioContext || (window as any).webkitAudioContext)();
          const src = audioCtxRef.current.createMediaStreamSource(peer.stream);
          const analyser = audioCtxRef.current.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          map.set(id, { analyser, data: new Uint8Array(analyser.frequencyBinCount) });
        } catch { /* аудиотрек недоступен */ }
      }
    }
    for (const id of [...map.keys()]) {
      if (!peers[id]?.stream) map.delete(id);
    }
  }, [peers]);

  useEffect(() => {
    if (theme !== 'speaker') return;
    const iv = setInterval(() => {
      let best: string | null = null;
      let bestLevel = 0.015; // порог тишины
      analysersRef.current.forEach(({ analyser, data }, id) => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        if (rms > bestLevel) {
          bestLevel = rms;
          best = id;
        }
      });
      setDomininantId((cur) => (cur === best ? cur : best));
    }, 400);
    return () => clearInterval(iv);
  }, [theme, peers]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, phase]);

  if (phase === 'idle' || !conference) return null;

  // === Входящее приглашение (вне тем оформления) ===
  if (phase === 'incoming') {
    return (
      <div style={{
        position: 'fixed', inset: 0, zIndex: 1001, background: '#111318',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        color: '#fff', gap: 8,
      }}>
        <Avatar name={conference.host?.name || '?'} avatar={conference.host?.avatar} size={96} />
        <div style={{ fontSize: 20, fontWeight: 600 }}>Видеоконференция «{conference.chatName || 'Групповой чат'}»</div>
        <div style={{ fontSize: 14, opacity: 0.8 }}>
          {conference.host?.name || 'Пользователь'} приглашает вас
        </div>
        <div style={{ display: 'flex', gap: 24, marginTop: 24 }}>
          <button onClick={decline} title="Отклонить" style={{ width: 56, height: 56, borderRadius: '50%', border: 'none', background: '#e53935', color: '#fff', fontSize: 24, cursor: 'pointer' }}>
            ✕
          </button>
          <button onClick={accept} title="Принять" style={{ width: 56, height: 56, borderRadius: '50%', border: 'none', background: '#43a047', color: '#fff', fontSize: 24, cursor: 'pointer' }}>
            ✓
          </button>
        </div>
      </div>
    );
  }

  const colors = COLORS[theme];
  const peerList = Object.values(peers);
  const count = peerList.length;
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  const waiting = (conference.participants || []).filter((p) => p.status === 'invited');
  const joinedParticipants = (conference.participants || []).filter(
    (p) => (p.status === 'joined' || p.status === 'left') && p.user
  );

  const controlButton = (danger = false, off = false): React.CSSProperties => ({
    width: 52, height: 52, borderRadius: '50%', border: 'none',
    background: danger ? '#e53935' : off ? colors.ctrlOffBg : colors.ctrlBg,
    color: danger ? '#fff' : off ? colors.ctrlOffText : colors.text,
    fontSize: 22, cursor: 'pointer', display: 'flex', alignItems: 'center',
    justifyContent: 'center', flexShrink: 0,
  });

  const header = (
    <div style={{
      padding: 'calc(12px + env(safe-area-inset-top, 0px)) 16px 10px',
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexShrink: 0,
      color: colors.text,
    }}>
      <div style={{ fontSize: 16, fontWeight: 600 }}>{conference.chatName || 'Видеоконференция'}</div>
      <div style={{ fontSize: 13, color: colors.textMuted }}>{formatDuration(duration)}</div>
    </div>
  );

  const emptyState = (
    <div style={{
      gridColumn: '1 / -1', display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 10, color: colors.textMuted,
    }}>
      <div style={{ fontSize: 46 }}>🎥</div>
      <div style={{ fontSize: 15 }}>Ожидание участников…</div>
      {waiting.length > 0 && <div style={{ fontSize: 13 }}>Приглашено: {waiting.length}</div>}
    </div>
  );

  // Своя камера — всегда внизу справа над кнопками управления, чтобы не перекрывать шапку
  const localPip = localStream && (
    <video
      ref={localVideoRef}
      autoPlay
      playsInline
      muted
      style={{
        position: 'absolute',
        right: 12,
        bottom: 'calc(92px + env(safe-area-inset-bottom, 0px))',
        top: 'auto',
        width: isNarrow ? 88 : 112, height: isNarrow ? 118 : 150, objectFit: 'cover', borderRadius: 12,
        zIndex: 3, background: '#000',
        boxShadow: '0 2px 10px rgba(0,0,0,0.5)',
        opacity: videoOff ? 0.4 : 1,
      }}
    />
  );

  const controls = (
    <div style={{
      padding: '12px 16px calc(26px + env(safe-area-inset-bottom, 0px))',
      display: 'flex', justifyContent: 'center', gap: 20, flexShrink: 0,
      position: 'relative',
    }}>
      <button onClick={toggleMute} title={muted ? 'Включить микрофон' : 'Выключить микрофон'} style={controlButton(false, muted)}>
        {muted ? '🔇' : '🎙️'}
      </button>
      <button onClick={toggleVideo} title={videoOff ? 'Включить камеру' : 'Выключить камеру'} style={controlButton(false, videoOff)}>
        {videoOff ? '🚫📷' : '📷'}
      </button>
      <button
        onClick={() => setShowThemePicker((v) => !v)}
        title='Тема окна'
        style={{ ...controlButton(false, showThemePicker), fontSize: 20 }}>
        ⚙️
      </button>
      <button onClick={leave} title={isHost ? 'Завершить для всех' : 'Выйти'} style={controlButton(true)}>
        📞
      </button>
      {showThemePicker && (
        <div style={{
          position: 'absolute', bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))', left: '50%',
          transform: 'translateX(-50%)', zIndex: 5,
          background: theme === 'light-panel' ? '#fff' : '#1c1f26',
          border: '1px solid rgba(128,128,128,0.35)', borderRadius: 14, padding: 8,
          display: 'flex', flexDirection: 'column', gap: 4, minWidth: 240,
          boxShadow: '0 6px 24px rgba(0,0,0,0.35)', color: colors.text,
        }}>
          <div style={{ fontSize: 12, color: colors.textMuted, padding: '2px 10px 6px' }}>Тема окна конференции</div>
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => { setTheme(opt.id); setShowThemePicker(false); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left',
                background: theme === opt.id ? (theme === 'light-panel' ? 'rgba(30,32,37,0.08)' : 'rgba(255,255,255,0.12)') : 'transparent',
                border: 'none', borderRadius: 10, padding: '8px 10px', cursor: 'pointer',
                color: colors.text, fontSize: 14,
              }}>
              <span style={{ fontSize: 18 }}>{opt.id === 'grid-dark' ? '⬛' : opt.id === 'light-panel' ? '⬜' : '🔍'}</span>
              <span>
                <div style={{ fontWeight: 600 }}>{opt.name}</div>
                <div style={{ fontSize: 12, color: colors.textMuted }}>{opt.hint}</div>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  // === Тема: спикер-режим ===
  if (theme === 'speaker') {
    const main = dominantId && peers[dominantId] ? peers[dominantId] : peerList[0] || null;
    const others = peerList.filter((p) => main && p.user.id !== main.user.id);
    const speakerName = main ? main.user.name : null;
    return (
      <div style={{
        position: 'fixed', inset: 0, zIndex: 1001, background: colors.bg,
        display: 'flex', flexDirection: 'column', color: colors.text,
      }}>
        <div style={{
          padding: 'calc(12px + env(safe-area-inset-top, 0px)) 14px 8px', flexShrink: 0,
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: isNarrow ? '3px 8px' : '4px 12px', color: colors.text,
        }}>
          <div style={{
            fontSize: 15, fontWeight: 600, minWidth: 0, flex: '1 1 180px',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>«{conference.chatName || 'Конференция'}»</div>
          <div style={{ fontSize: 12, color: colors.textMuted, flexShrink: 0 }}>
            {speakerName ? `${speakerName} говорит` : 'Слушаем…'}
          </div>
          <div style={{ fontSize: 13, color: colors.textMuted, marginLeft: 'auto', flexShrink: 0 }}>{formatDuration(duration)}</div>
        </div>
        <div style={{ flex: 1, minHeight: 0, padding: '0 12px', display: 'flex', flexDirection: 'column' }}>
          {main ? (
            <PeerTile peer={main} colors={colors} style={{ flex: 1, marginBottom: 12 }} />
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {emptyState}
            </div>
          )}
          {others.length > 0 && (
            <div style={{
              display: 'flex', gap: 10, paddingBottom: 10,
              height: 150, flexShrink: 0, overflowX: 'auto',
            }}>
              {others.map((p) => (
                <PeerTile key={p.user.id} peer={p} colors={colors} style={{ width: 200, height: 140, flexShrink: 0 }} />
              ))}
            </div>
          )}
          {!main && waiting.length > 0 && (
            <div style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingBottom: 8 }}>
              Приглашено: {waiting.length}
            </div>
          )}
        </div>
        {localPip}
        {controls}
      </div>
    );
  }

  // === Тема: светлая с панелью участников ===
  if (theme === 'light-panel') {
    const panelW = isNarrow ? 0 : 280;
    return (
      <div style={{
        position: 'fixed', inset: 0, zIndex: 1001, background: colors.bg,
        display: 'flex', flexDirection: 'column', color: colors.text,
      }}>
        {header}
        <div style={{ flex: 1, minHeight: 0, display: 'flex', padding: '0 12px', gap: 12 }}>
          <div style={{
            flex: 1, minWidth: 0, display: 'grid',
            gridTemplateColumns: `repeat(${Math.min(cols, 2)}, 1fr)`,
            gap: 10, alignContent: 'center', alignItems: 'stretch',
          }}>
            {peerList.length === 0 ? emptyState : peerList.map((p) => <PeerTile key={p.user.id} peer={p} colors={colors} />)}
          </div>
          {!isNarrow && <div style={{
            width: panelW, flexShrink: 0, borderRadius: 14, padding: '12px 10px',
            background: theme === 'light-panel' ? '#fff' : '#1c1f26',
            border: '1px solid rgba(128,128,128,0.25)',
            display: 'flex', flexDirection: 'column', gap: 4, overflowY: 'auto',
          }}>
            <div style={{ fontSize: 13, fontWeight: 600, padding: '0 8px 8px' }}>
              Участники ({joinedParticipants.length})
            </div>
            {joinedParticipants.map((p) => {
              const peer = peers[p.userId];
              return (
                <div key={p.userId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', borderRadius: 10 }}>
                  <Avatar name={p.user!.name} avatar={p.user!.avatar} size={32} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.user!.name}</div>
                    <div style={{ fontSize: 11, color: colors.textMuted }}>
                      {peer ? (peer.connecting && !peer.stream ? 'соединение…' : 'в эфире') : 'в эфире'}
                    </div>
                  </div>
                </div>
              );
            })}
            {waiting.length > 0 && (
              <>
                <div style={{ fontSize: 12, color: colors.textMuted, padding: '8px 8px 2px' }}>
                  Ждут ответа ({waiting.length})
                </div>
                {waiting.map((p) => (
                  <div key={p.userId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', opacity: 0.75 }}>
                    <Avatar name={p.user?.name || '?'} avatar={p.user?.avatar} size={32} />
                    <div style={{ fontSize: 13 }}>{p.user?.name || 'Пользователь'}</div>
                  </div>
                ))}
              </>
            )}
          </div>}
        </div>
        {localPip}
        {controls}
      </div>
    );
  }

  // === Тема: тёмная сетка ===
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1001, background: colors.bg,
      display: 'flex', flexDirection: 'column', color: colors.text,
    }}>
      {header}
      <div style={{
        flex: 1, minHeight: 0, padding: '0 12px',
        display: 'grid', gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gap: 10, alignContent: 'center',
      }}>
        {peerList.length === 0 ? emptyState : peerList.map((p) => <PeerTile key={p.user.id} peer={p} colors={colors} />)}
      </div>
      {localPip}
      {controls}
    </div>
  );
}
