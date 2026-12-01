import React, { useEffect, useRef } from 'react';
import { useConference } from '../context/ConferenceContext';
import { Avatar } from './Avatar';

// Окно видеоконференции группового чата: сетка видео участников (mesh),
// своя камера — картинка-в-картинке. В фазе incoming — диалог принятия
// приглашения. Управление — микрофон, камера, выйти/завершить.

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

const controlButtonStyle = (danger = false): React.CSSProperties => ({
  width: 56,
  height: 56,
  borderRadius: '50%',
  border: 'none',
  background: danger ? '#e53935' : 'rgba(255, 255, 255, 0.2)',
  color: '#fff',
  fontSize: 24,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backdropFilter: 'blur(4px)',
  flexShrink: 0,
});

// Одна плитка участника: видео (если поток есть) или аватар + «соединение…»
function PeerTile({ peer }: { peer: { user: { id: string; name: string; avatar?: string | null }; stream: MediaStream | null; connecting: boolean } }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && peer.stream) {
      videoRef.current.srcObject = peer.stream;
    }
  }, [peer.stream]);

  return (
    <div style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', background: '#1c1f26', minHeight: 0 }}>
      {peer.stream ? (
        <video ref={videoRef} autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      ) : (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <Avatar name={peer.user.name} avatar={peer.user.avatar} size={64} />
          <div style={{ fontSize: 13, opacity: 0.7 }}>{peer.connecting ? 'Соединение…' : peer.user.name}</div>
        </div>
      )}
      <div style={{
        position: 'absolute', left: 8, bottom: 8, fontSize: 12, color: '#fff',
        background: 'rgba(0,0,0,0.45)', padding: '2px 8px', borderRadius: 6,
      }}>
        {peer.user.name}
      </div>
    </div>
  );
}

export function ConferenceWindow() {
  const {
    phase, conference, peers, localStream, muted, videoOff, duration, isHost,
    accept, decline, leave, toggleMute, toggleVideo,
  } = useConference();

  const localVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, phase]);

  if (phase === 'idle' || !conference) return null;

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
          <button onClick={decline} title="Отклонить" style={controlButtonStyle(true)}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.02-.24c1.12.37 2.33.57 3.57.57a1 1 0 011 1V20a1 1 0 01-1 1A17 17 0 013 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.24.2 2.45.57 3.57a1 1 0 01-.25 1.02l-2.2 2.2z" transform="rotate(135 12 12)" />
            </svg>
          </button>
          <button onClick={accept} title="Принять" style={{ ...controlButtonStyle(), background: '#43a047' }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
              <path d="M17 10.5V7a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h12a1 1 0 001-1v-3.5l4 4v-11l-4 4z" />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  const peerList = Object.values(peers);
  // Сетка: 1 — во весь экран, 2 — 2 колонки, 3-4 — 2x2, 5-6 — 3x2, 7-9 — 3x3
  const count = peerList.length || 1;
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  const waitingCount = (conference.participants || []).filter((p) => p.status === 'invited').length;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1001, background: '#111318',
      display: 'flex', flexDirection: 'column', color: '#fff',
    }}>
      {/* Верхняя плашка: название и длительность */}
      <div style={{
        padding: 'calc(12px + env(safe-area-inset-top, 0px)) 16px 10px',
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
        flexShrink: 0,
      }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>{conference.chatName || 'Видеоконференция'}</div>
        <div style={{ fontSize: 13, opacity: 0.7 }}>{formatDuration(duration)}</div>
      </div>

      {/* Сетка участников */}
      <div style={{
        flex: 1, minHeight: 0, padding: '0 12px',
        display: 'grid',
        gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gap: 10,
        alignContent: 'center',
      }}>
        {peerList.length === 0 ? (
          <div style={{
            gridColumn: '1 / -1', display: 'flex', flexDirection: 'column',
            alignItems: 'center', justifyContent: 'center', gap: 10, opacity: 0.8,
          }}>
            <div style={{ fontSize: 46 }}>🎥</div>
            <div style={{ fontSize: 15 }}>Ожидание участников…</div>
            {waitingCount > 0 && (
              <div style={{ fontSize: 13, opacity: 0.7 }}>Приглашено: {waitingCount}</div>
            )}
          </div>
        ) : (
          peerList.map((p) => <PeerTile key={p.user.id} peer={p} />)
        )}
      </div>

      {/* Своя камера — картинка в картинке */}
      {localStream && (
        <video
          ref={localVideoRef}
          autoPlay
          playsInline
          muted
          style={{
            position: 'absolute',
            right: 16,
            bottom: 'calc(110px + env(safe-area-inset-bottom, 0px))',
            width: 110,
            height: 150,
            objectFit: 'cover',
            borderRadius: 12,
            zIndex: 2,
            background: '#000',
            boxShadow: '0 2px 10px rgba(0,0,0,0.5)',
            transform: videoOff ? 'scaleX(-1)' : undefined,
            opacity: videoOff ? 0.4 : 1,
          }}
        />
      )}

      {/* Панель управления */}
      <div style={{
        padding: '14px 16px calc(28px + env(safe-area-inset-bottom, 0px))',
        display: 'flex', justifyContent: 'center', gap: 24, flexShrink: 0,
      }}>
        <button
          onClick={toggleMute}
          title={muted ? 'Включить микрофон' : 'Выключить микрофон'}
          style={{ ...controlButtonStyle(), background: muted ? '#fff' : 'rgba(255,255,255,0.2)', color: muted ? '#111' : '#fff' }}
        >
          {muted ? '🔇' : '🎙️'}
        </button>
        <button
          onClick={toggleVideo}
          title={videoOff ? 'Включить камеру' : 'Выключить камеру'}
          style={{ ...controlButtonStyle(), background: videoOff ? '#fff' : 'rgba(255,255,255,0.2)', color: videoOff ? '#111' : '#fff' }}
        >
          {videoOff ? '📷❌' : '📷'}
        </button>
        <button onClick={leave} title={isHost ? 'Завершить для всех' : 'Выйти'} style={controlButtonStyle(true)}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.02-.24c1.12.37 2.33.57 3.57.57a1 1 0 011 1V20a1 1 0 01-1 1A17 17 0 013 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.24.2 2.45.57 3.57a1 1 0 01-.25 1.02l-2.2 2.2z" transform="rotate(135 12 12)" />
          </svg>
        </button>
      </div>
    </div>
  );
}
