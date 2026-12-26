import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { api } from '../api/client';
import { CallConference } from '../types';
import { startRingtone, stopRingtone } from '../lib/callSound';
import { setConferenceBusy } from '../lib/callBusy';
import { useCall } from './CallContext';
import { loadSoundSettings } from '../lib/soundSettings';

// Контекст видеоконференций групповых чатов (mesh WebRTC, многосторонняя).
// Сигналинг — тот же WebSocket /api/calls/ws (сообщения conf_signal ретранслирует
// бэкенд между участниками комнаты), управление — REST /api/calls/conference*.
//
// Топология: каждый участник держит RTCPeerConnection на каждого остального
// (mesh). Офферы всегда создаёт ВСТУПАЮЩИЙ участник — на каждого, кто уже
// в звонке; «старшие» участники только отвечают. Коллизий офферов нет.
// Входящее приглашение при закрытой CRM приходит web-push с кнопками, клик
// открывает CRM с ?conference=<id> — здесь автоматически вступаем.

export type ConfPhase = 'idle' | 'incoming' | 'active';

// Тема окна видеоконференции (выбирается пользователем в самом окне, звонок
// применяет её мгновенно) — хранится локально на устройстве
export type ConfTheme = 'grid-dark' | 'light-panel' | 'speaker';
const CONF_THEME_KEY = 'confWindowTheme';

function loadTheme(): ConfTheme {
  const v = localStorage.getItem(CONF_THEME_KEY);
  return v === 'light-panel' || v === 'speaker' ? v : 'grid-dark';
}

export interface ConfPeer {
  user: { id: string; name: string; avatar?: string | null };
  stream: MediaStream | null;
  connecting: boolean;
}

interface ConfSignalData {
  kind: 'sdp' | 'ice';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface ConfContextValue {
  phase: ConfPhase;
  conference: CallConference | null;
  peers: Record<string, ConfPeer>;
  localStream: MediaStream | null;
  muted: boolean;
  videoOff: boolean;
  duration: number;
  info: string | null;
  isHost: boolean;
  theme: ConfTheme;
  setTheme: (t: ConfTheme) => void;
  startConference: (chat: { id: string; title?: string | null }) => Promise<void>;
  requestJoinOrStart: (chat: { id: string; title?: string | null }) => Promise<void>;
  joinActiveConference: (chat: { id: string; title?: string | null }) => Promise<void>;
  joinRequests: Array<{ conferenceId: string; chatName: string; user: { id: string; name: string; avatar?: string | null } }>;
  respondJoinRequest: (conferenceId: string, userId: string, allow: boolean) => Promise<void>;
  joinRequestState: { status: 'waiting' | 'rejected'; conferenceId: string; chatName?: string } | null;
  cancelJoinWait: () => void;
  accept: () => Promise<void>;
  decline: () => void;
  leave: () => void;
  toggleMute: () => void;
  toggleVideo: () => void;
}

const ConfContext = createContext<ConfContextValue | null>(null);

// Несколько независимых STUN-серверов (Cloudflare + Google): если один закрыт провайдером,
// srflx-кандидаты всё равно собираются с остальных. Недоступный внешний TURN из списка убран —
// он не давал relay-кандидатов и только увеличивал время установки соединения.
// STUN (Cloudflare/Google) + свой TURN over TLS через порт 443 (работает за строгими NAT,
// корпоративными файрволами и на iOS Safari без прямого UDP-доступа).
const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
  { urls: ['stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  {
    urls: ['turns:www.welans.ru:443?transport=tcp'],
    username: 'turnuser',
    credential: '15c11c77b26caf727ad684d1270531d6',
  },
];

// Отправка критических ошибок WebRTC в серверный журнал (дедупликация 60 с, чтобы не спамить)
const reportedConfErrors = new Map<string, number>();
function reportConfDiag(tag: string, err: unknown) {
  try {
    const text = String((err as any)?.message || err || '').slice(0, 260);
    const key = tag + ':' + text;
    const now = Date.now();
    if (now - (reportedConfErrors.get(key) || 0) < 60000) return;
    reportedConfErrors.set(key, now);
    fetch('/api/client-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `conf-webrtc:${tag}: ${text}`, stack: '', extra: String(text), url: location.pathname }),
      keepalive: true,
    }).catch(() => {});
  } catch { /* диагностика не должна мешать звонку */ }
}

export function ConferenceProvider({ children }: { children: React.ReactNode }) {
  // Персональный звук вызова: грузим настройки проекта, держим URL в ref
  // (синхронно нужен в обработчиках WS-сигналов)
  const soundCallRef = useRef<string | null>(null);
  useEffect(() => {
    loadSoundSettings().then((s) => { soundCallRef.current = s.call; }).catch(() => {});
  }, []);
  const [phase, setPhase] = useState<ConfPhase>('idle');
  const [conference, setConference] = useState<CallConference | null>(null);
  const [peers, setPeers] = useState<Record<string, ConfPeer>>({});
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [duration, setDuration] = useState(0);
  const [info, setInfo] = useState<string | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [theme, setThemeState] = useState<ConfTheme>(loadTheme);
  const [joinRequests, setJoinRequests] = useState<Array<{ conferenceId: string; chatName: string; user: { id: string; name: string; avatar?: string | null } }>>([]);
  const [joinRequestState, setJoinRequestState] = useState<{ status: 'waiting' | 'rejected'; conferenceId: string; chatName?: string } | null>(null);
  const joinWaitRef = useRef<{ conferenceId: string } | null>(null);

  const setTheme = useCallback((t: ConfTheme) => {
    try { localStorage.setItem(CONF_THEME_KEY, t); } catch { /* приватный режим */ }
    setThemeState(t);
  }, []);

  const { phase: callPhase } = useCall();

  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef<Record<string, RTCPeerConnection>>({});
  const pendingSignalsRef = useRef<Record<string, ConfSignalData[]>>({});
  // Последовательная очередь сигналов на каждого пира (защита от параллельной обработки SDP/ICE)
  const signalQueueRef = useRef<Record<string, Promise<void>>>({});
  // ICE-кандидаты, пришедшие до установки remoteDescription
  const iceQueueRef = useRef<Record<string, RTCIceCandidateInit[]>>({});
  // Данные пользователей для плиток (на случай, если поток придёт раньше списка участников)
  const peerUsersRef = useRef<Record<string, { id: string; name: string; avatar?: string | null }>>({});
  // Perfect Negotiation (MDN) per peer — исключает коллизии офферов (glare) и wrong state: stable
  const makingOfferRef = useRef<Record<string, boolean>>({});
  const ignoreOfferRef = useRef<Record<string, boolean>>({});
  const isSettingRemoteAnswerPendingRef = useRef<Record<string, boolean>>({});
  // Исходящие сигналы, если WebSocket ещё не успел открыться
  const outboxRef = useRef<Array<{ toUserId: string; data: ConfSignalData }>>([]);
  const joinInFlightRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const confRef = useRef<CallConference | null>(null);
  const meIdRef = useRef<string>('');
  const phaseRef = useRef<ConfPhase>('idle');
  const isHostRef = useRef(false);
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectDelayRef = useRef(3000);
  const mountedRef = useRef(true);
  // Это устройство само обработало приглашение в конференцию (вступило/
  // отклонило) — событие conference_handled_elsewhere для него игнорируется,
  // для остальных устройств того же пользователя означает «перестань звонить»
  const handledHereRef = useRef(false);

  phaseRef.current = phase;
  confRef.current = conference;
  isHostRef.current = isHost;

  useEffect(() => {
    setConferenceBusy(phase !== 'idle');
  }, [phase]);

  const showInfo = (text: string) => {
    setInfo(text);
    setTimeout(() => setInfo((cur) => (cur === text ? null : cur)), 5000);
  };

  const patchPeer = useCallback((userId: string, patch: Partial<ConfPeer>) => {
    setPeers((prev) => {
      const cur = prev[userId];
      const baseUser = cur?.user || peerUsersRef.current[userId] || { id: userId, name: 'Участник' };
      const nextPeer: ConfPeer = {
        user: baseUser,
        stream: cur ? cur.stream : null,
        connecting: cur ? cur.connecting : true,
        ...patch,
      };
      return { ...prev, [userId]: nextPeer };
    });
  }, []);

  const removePeer = useCallback((userId: string) => {
    const pc = pcsRef.current[userId];
    if (pc) {
      try { pc.close(); } catch { /* уже закрыт */ }
      delete pcsRef.current[userId];
    }
    delete pendingSignalsRef.current[userId];
    delete makingOfferRef.current[userId];
    delete ignoreOfferRef.current[userId];
    delete isSettingRemoteAnswerPendingRef.current[userId];
    setPeers((prev) => {
      if (!prev[userId]) return prev;
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  }, []);

  const cleanupMedia = useCallback(() => {
    stopRingtone();
    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    Object.keys(pcsRef.current).forEach((uid) => {
      try { pcsRef.current[uid].close(); } catch { /* уже закрыт */ }
    });
    pcsRef.current = {};
    pendingSignalsRef.current = {};
    signalQueueRef.current = {};
    iceQueueRef.current = {};
    outboxRef.current = [];
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setPeers({});
    setLocalStream(null);
    setMuted(false);
    setVideoOff(false);
    setDuration(0);
  }, []);

  const resetToIdle = useCallback(() => {
    handledHereRef.current = false;
    cleanupMedia();
    setPhase('idle');
    setConference(null);
    setIsHost(false);
  }, [cleanupMedia]);

  // === Сигналинг ===
  const sendConfSignal = useCallback((toUserId: string, data: ConfSignalData) => {
    const ws = wsRef.current;
    const conf = confRef.current;
    if (!conf) return;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'conf_signal', conferenceId: conf.id, toUserId, data }));
    } else {
      // Не теряем офферы/ответы, пока WebSocket в состоянии CONNECTING
      outboxRef.current.push({ toUserId, data });
    }
  }, []);

  const isPolitePeer = useCallback((myId: string, otherId: string): boolean => {
    return (myId || '') < (otherId || '');
  }, []);

  const createPeerConnection = useCallback(
    (userId: string): RTCPeerConnection => {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

      // Perfect Negotiation: офферы создаются автоматически по событию negotiationneeded
      pc.onnegotiationneeded = async () => {
        if (pcsRef.current[userId] !== pc) return;
        try {
          makingOfferRef.current[userId] = true;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (pcsRef.current[userId] === pc && pc.localDescription) {
            sendConfSignal(userId, { kind: 'sdp', sdp: pc.localDescription.toJSON() });
          }
        } catch (err) {
          console.error('[Conf] negotiationneeded error:', err);
        } finally {
          makingOfferRef.current[userId] = false;
        }
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) sendConfSignal(userId, { kind: 'ice', candidate: e.candidate.toJSON() });
      };

      pc.ontrack = (e) => {
        const stream = e.streams[0] || new MediaStream([e.track]);
        patchPeer(userId, { stream, connecting: false });
      };

      pc.onconnectionstatechange = () => {
        if (!mountedRef.current) return;
        if (pc.connectionState === 'connected') {
          patchPeer(userId, { connecting: false });
        } else if (pc.connectionState === 'failed') {
          reportConfDiag('ice_failed_restart', userId);
          // Пробуем ICE restart при смене сети (Wi-Fi/LTE)
          if (pc.signalingState === 'stable') {
            try { pc.restartIce(); } catch { removePeer(userId); }
            patchPeer(userId, { connecting: true });
          } else {
            removePeer(userId);
          }
        } else if (pc.connectionState === 'closed') {
          removePeer(userId);
        }
      };

      pcsRef.current[userId] = pc;
      return pc;
    },
    [sendConfSignal, patchPeer, removePeer]
  );

  // Создаёт pc для пира и подключает локальные медиатреки (это инициирует negotiationneeded)
  const ensurePeer = useCallback(
    (userId: string): RTCPeerConnection | null => {
      const existing = pcsRef.current[userId];
      if (existing) {
        if (existing.signalingState === 'closed' || existing.connectionState === 'closed') {
          try { existing.close(); } catch { /* уже закрыт */ }
          delete pcsRef.current[userId];
        } else {
          // Если локальные треки ещё не добавлены (медиа готово позже) — добавим
          const stream = streamRef.current;
          if (stream && existing.getSenders().length === 0) {
            stream.getTracks().forEach((t) => existing.addTrack(t, stream));
          }
          return existing;
        }
      }
      const stream = streamRef.current;
      if (!stream) return null;
      const pc = createPeerConnection(userId);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      return pc;
    },
    [createPeerConnection]
  );

  const flushIceQueue = useCallback(async (fromUserId: string, pc: RTCPeerConnection) => {
    const list = iceQueueRef.current[fromUserId] || [];
    if (!list.length || !pc.remoteDescription) return;
    iceQueueRef.current[fromUserId] = [];
    for (const c of list) {
      try {
        await pc.addIceCandidate(c);
      } catch (err) {
        if (!ignoreOfferRef.current[fromUserId]) console.warn('[Conf] addIceCandidate (queued):', err);
      }
    }
  }, []);

  // Perfect Negotiation обработка одного сигнала (вызывается строго последовательно на пира)
  const processConfSignal = useCallback(
    async (fromUserId: string, data: ConfSignalData) => {
      let pc: RTCPeerConnection | null = pcsRef.current[fromUserId] || null;
      if (data.kind === 'sdp' && data.sdp) {
        if (!pc && data.sdp.type === 'offer') {
          pc = ensurePeer(fromUserId);
        }
        if (!pc) {
          (pendingSignalsRef.current[fromUserId] ||= []).push(data);
          return;
        }
        const readyForOffer =
          !makingOfferRef.current[fromUserId] &&
          (pc.signalingState === 'stable' || isSettingRemoteAnswerPendingRef.current[fromUserId]);
        const offerCollision = data.sdp.type === 'offer' && !readyForOffer;
        const polite = isPolitePeer(meIdRef.current, fromUserId);

        ignoreOfferRef.current[fromUserId] = offerCollision && !polite;
        if (ignoreOfferRef.current[fromUserId]) return;

        try {
          isSettingRemoteAnswerPendingRef.current[fromUserId] = (data.sdp.type === 'answer');
          await pc.setRemoteDescription(data.sdp);
          isSettingRemoteAnswerPendingRef.current[fromUserId] = false;
          await flushIceQueue(fromUserId, pc);
          if (data.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pcsRef.current[fromUserId] === pc && pc.localDescription) {
              sendConfSignal(fromUserId, { kind: 'sdp', sdp: pc.localDescription.toJSON() });
            }
          }
        } catch (err) {
          isSettingRemoteAnswerPendingRef.current[fromUserId] = false;
          if (!ignoreOfferRef.current[fromUserId]) throw err;
        }
      } else if (data.kind === 'ice' && data.candidate) {
        if (!pc || !pc.remoteDescription) {
          (iceQueueRef.current[fromUserId] ||= []).push(data.candidate);
        } else {
          try {
            await pc.addIceCandidate(data.candidate);
          } catch (err) {
            if (!ignoreOfferRef.current[fromUserId]) console.warn('[Conf] addIceCandidate:', err);
          }
        }
      }
    },
    [ensurePeer, flushIceQueue, isPolitePeer, sendConfSignal]
  );

  // Сигналы одному пиру обрабатываются строго по очереди
  const handleConfSignal = useCallback(
    (fromUserId: string, data: ConfSignalData) => {
      const prev = signalQueueRef.current[fromUserId] || Promise.resolve();
      signalQueueRef.current[fromUserId] = prev
        .catch(() => {})
        .then(() => processConfSignal(fromUserId, data))
        .catch((err) => {
          console.error('[Conf] Signal handling error:', err);
          reportConfDiag('signal', err);
        });
    },
    [processConfSignal]
  );

  const flushPendingSignals = useCallback(() => {
    const queue = pendingSignalsRef.current;
    pendingSignalsRef.current = {};
    for (const [userId, datas] of Object.entries(queue)) {
      for (const data of datas) handleConfSignal(userId, data);
    }
  }, [handleConfSignal]);

  // === Медиа ===
  const setupMedia = useCallback(async (): Promise<boolean> => {
    const conf = confRef.current;
    if (!conf) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: conf.type === 'video',
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      streamRef.current = stream;
      setLocalStream(stream);
      return true;
    } catch (err: any) {
      reportConfDiag('media', err);
      showInfo('Нет доступа к микрофону или камере');
      return false;
    }
  }, []);

  const startDurationTimer = useCallback(() => {
    if (durationTimerRef.current) return;
    const start = Date.now();
    durationTimerRef.current = setInterval(() => {
      setDuration(Math.floor((Date.now() - start) / 1000));
    }, 1000);
  }, []);

  // Вступление в конференцию: accept на бэке + медиа + pc ко всем уже вступившим
  const joinConference = useCallback(async () => {
    if (joinInFlightRef.current || phaseRef.current === 'active') return;
    joinInFlightRef.current = true;
    try {
      const conf = confRef.current;
      if (!conf) return;
      if (!meIdRef.current) {
        try { meIdRef.current = (await api.auth.me()).id; } catch { /* оставим офферы на поток */ }
      }
      const updated = await api.calls.conference.accept(conf.id);
      if (!mountedRef.current) return;
      setConference(updated);
      confRef.current = updated;
      const ok = await setupMedia();
      if (!ok) {
        api.calls.conference.leave(conf.id).catch(() => {});
        resetToIdle();
        return;
      }
      setPhase('active');
      phaseRef.current = 'active';
      startDurationTimer();
      const meId = meIdRef.current;
      for (const p of updated.participants) {
        if (p.user) peerUsersRef.current[p.userId] = p.user;
        if (p.userId !== meId && p.status === 'joined') {
          const uid = p.userId;
          setPeers((prev) =>
            prev[uid]
              ? { ...prev, [uid]: { ...prev[uid], user: p.user || prev[uid].user } }
              : { ...prev, [uid]: { user: p.user || { id: uid, name: 'Участник' }, stream: null, connecting: true } }
          );
          // Подключаем pc — офферы создаст negotiationneeded
          ensurePeer(uid);
        }
      }
      flushPendingSignals();
    } catch (err: any) {
      showInfo(err.message || 'Не удалось вступить в конференцию');
      resetToIdle();
    } finally {
      joinInFlightRef.current = false;
    }
  }, [setupMedia, resetToIdle, ensurePeer, flushPendingSignals, startDurationTimer]);

  // === WebSocket ===
  const connectWs = useCallback(() => {
    const token = localStorage.getItem('token');
    if (!token || !mountedRef.current) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/api/calls/ws?token=${encodeURIComponent(token)}`);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectDelayRef.current = 3000;
      const pendingOut = outboxRef.current.splice(0, outboxRef.current.length);
      for (const item of pendingOut) {
        if (ws.readyState === WebSocket.OPEN && confRef.current) {
          ws.send(JSON.stringify({ type: 'conf_signal', conferenceId: confRef.current.id, toUserId: item.toUserId, data: item.data }));
        }
      }
    };

    ws.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      const conf = confRef.current;
      switch (msg.type) {
        case 'conference_incoming': {
          // Уже в конференции или в 1-на-1 звонке — автоматически отклоняем
          if (phaseRef.current !== 'idle' || callPhase !== 'idle') {
            api.calls.conference.decline(msg.conference.id).catch(() => {});
            return;
          }
          setConference(msg.conference);
          confRef.current = msg.conference;
          setIsHost(false);
          setPhase('incoming');
          startRingtone('incoming', soundCallRef.current);
          break;
        }
        case 'conf_signal': {
          if (!conf || conf.id !== msg.conferenceId) return;
          handleConfSignal(msg.fromUserId, msg.data);
          break;
        }
        case 'conference_participant_joined': {
          if (!conf || conf.id !== msg.conferenceId || !msg.user) return;
          peerUsersRef.current[msg.user.id] = msg.user;
          setConference((cur) => {
            if (!cur) return cur;
            const exists = cur.participants.some((p) => p.userId === msg.user.id);
            return {
              ...cur,
              participants: exists
                ? cur.participants.map((p) =>
                    p.userId === msg.user.id ? { ...p, status: 'joined' as const, joinedAt: new Date().toISOString() } : p
                  )
                : [...cur.participants, { userId: msg.user.id, status: 'joined' as const, joinedAt: new Date().toISOString(), user: msg.user }],
            };
          });
          // Вступивший сам пришлёт нам оффер — плитку показываем сразу, существующий поток не затираем
          if (msg.user.id !== meIdRef.current) {
            setPeers((prev) =>
              prev[msg.user.id]
                ? { ...prev, [msg.user.id]: { ...prev[msg.user.id], user: msg.user } }
                : { ...prev, [msg.user.id]: { user: msg.user, stream: null, connecting: true } }
            );
          }
          break;
        }
        // Приглашение принято/отклонено на ДРУГОМ устройстве этого же пользователя
        case 'conference_handled_elsewhere': {
          const conf2 = confRef.current;
          if (!conf2 || conf2.id !== msg.conferenceId || phaseRef.current !== 'incoming') return;
          if (handledHereRef.current) return; // обработали мы — событие своё
          stopRingtone();
          resetToIdle();
          showInfo(msg.action === 'accepted' ? 'Конференция принята на другом устройстве' : 'Конференция отклонена на другом устройстве');
          break;
        }
        case 'conference_participant_left':
        case 'conference_participant_declined': {
          if (!conf || conf.id !== msg.conferenceId) return;
          removePeer(msg.userId);
          setConference((cur) =>
            cur
              ? {
                  ...cur,
                  participants: cur.participants.map((p) =>
                    p.userId === msg.userId
                      ? { ...p, status: msg.type === 'conference_participant_left' ? ('left' as const) : ('declined' as const) }
                      : p
                  ),
                }
              : cur
          );
          break;
        }
        case 'conference_join_request': {
          if (!msg.conferenceId || !msg.user) break;
          setJoinRequests(prev => prev.some(x => x.conferenceId === msg.conferenceId && x.user.id === msg.user.id)
            ? prev
            : [...prev, { conferenceId: msg.conferenceId, chatName: msg.chatName || 'Групповой чат', user: msg.user }]);
          break;
        }
        case 'conference_join_cancelled': {
          if (msg.conferenceId && msg.userId) {
            setJoinRequests(prev => prev.filter(x => !(x.conferenceId === msg.conferenceId && x.user.id === msg.userId)));
          }
          break;
        }
        case 'conference_join_approved': {
          if (joinWaitRef.current?.conferenceId === msg.conferenceId) {
            joinWaitRef.current = null;
            setJoinRequestState(null);
            const stub = { id: msg.conferenceId, type: 'video', status: 'ongoing', participants: [] } as unknown as CallConference;
            confRef.current = stub;
            setConference(stub);
            joinConference();
          }
          break;
        }
        case 'conference_join_rejected': {
          if (joinWaitRef.current?.conferenceId === msg.conferenceId) {
            joinWaitRef.current = null;
            setJoinRequestState({ status: 'rejected', conferenceId: msg.conferenceId });
            showInfo('Создатель группы отклонил запрос на подключение');
          }
          break;
        }
        case 'conference_ended': {
          if (joinWaitRef.current?.conferenceId === msg.conferenceId) {
            joinWaitRef.current = null;
            setJoinRequestState(null);
          }
          setJoinRequests(prev => prev.filter(x => x.conferenceId !== msg.conferenceId));
          if (!conf || conf.id !== msg.conferenceId) return;
          const wasIncoming = phaseRef.current === 'incoming';
          resetToIdle();
          if (wasIncoming) showInfo('Конференция завершена');
          break;
        }
      }
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      wsRef.current = null;
      const delay = reconnectDelayRef.current;
      reconnectTimerRef.current = setTimeout(connectWs, delay);
      reconnectDelayRef.current = Math.min(delay * 2, 60000);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [handleConfSignal, removePeer, resetToIdle, callPhase, joinConference]);

  useEffect(() => {
    mountedRef.current = true;

    api.auth.me().then((u) => {
      meIdRef.current = u.id;
    }).catch(() => {});

    connectWs();

    // Восстановление состояния: перезагрузка страницы / открытие CRM по клику
    // из push-уведомления (?conference=<id> — автовступление)
    const params = new URLSearchParams(window.location.search);
    const pushConfId = params.get('conference');
    const pushReject = params.get('reject');
    if (pushConfId) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    api.calls.conference.active()
      .then(async (active) => {
        if (!mountedRef.current || !active) return;
        if (pushConfId && active.conference.id !== pushConfId) return;
        if (pushReject) {
          api.calls.conference.decline(active.conference.id).catch(() => {});
          return;
        }
        setConference(active.conference);
        // ref синхронно: joinConference ниже читает confRef до перерендера
        confRef.current = active.conference;
        setIsHost(active.role === 'host');
        if (active.myStatus === 'joined' || pushConfId) {
          // Перезагрузка во время конференции или пришли из push — вступаем
          // (rejoin на бэке идемпотентен)
          await joinConference();
        } else {
          setPhase('incoming');
          startRingtone('incoming', soundCallRef.current);
        }
      })
      .catch(() => {});

    return () => {
      mountedRef.current = false;
      setConferenceBusy(false);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
      cleanupMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // === Публичные действия ===
  const startConference = useCallback(
    async (chat: { id: string; title?: string | null }) => {
      if (phaseRef.current !== 'idle') {
        showInfo('Вы уже участвуете в конференции');
        return;
      }
      if (callPhase !== 'idle') {
        showInfo('Сначала завершите текущий звонок');
        return;
      }
      try {
        const created = await api.calls.conference.start(chat.id, 'video');
        if (!mountedRef.current) return;
        setConference(created);
        // ref обновляем синхронно: setupMedia ниже читает тип конференции из
        // confRef, а перерендер после setConference ещё не случился
        confRef.current = created;
        setIsHost(true);
        const ok = await setupMedia();
        if (!ok) {
          api.calls.conference.end(created.id).catch(() => {});
          resetToIdle();
          return;
        }
        setPhase('active');
        phaseRef.current = 'active';
        startDurationTimer();
        // Офферы, пришедшие пока пользователь выдавал доступ к камере — обрабатываем сразу
        for (const p of created.participants || []) {
          if (p.user) peerUsersRef.current[p.userId] = p.user;
        }
        flushPendingSignals();
      } catch (err: any) {
        showInfo(err.message || 'Не удалось начать конференцию');
      }
    },
    [setupMedia, resetToIdle, callPhase, startDurationTimer, flushPendingSignals]
  );

  const accept = useCallback(async () => {
    if (phaseRef.current !== 'incoming') return;
    stopRingtone();
    // Вступили именно на этом устройстве — событие
    // conference_handled_elsewhere, которое придёт всем устройствам
    // пользователя, для нас должно быть проигнорировано
    handledHereRef.current = true;
    await joinConference();
  }, [joinConference]);

  const decline = useCallback(() => {
    const conf = confRef.current;
    stopRingtone();
    handledHereRef.current = true; // отклонено именно на этом устройстве
    if (conf) api.calls.conference.decline(conf.id).catch(() => {});
    resetToIdle();
  }, [resetToIdle]);

  const leave = useCallback(() => {
    const conf = confRef.current;
    stopRingtone();
    if (conf) {
      // Уход хоста завершает конференцию — бэкенд сам решает по роли
      const action = isHostRef.current ? api.calls.conference.end : api.calls.conference.leave;
      action(conf.id).catch(() => {});
    }
    resetToIdle();
  }, [resetToIdle]);

  const toggleMute = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  }, [muted]);

  const toggleVideo = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const next = !videoOff;
    stream.getVideoTracks().forEach((t) => (t.enabled = !next));
    setVideoOff(next);
  }, [videoOff]);

  const requestJoinOrStart = useCallback(
    async (chat: { id: string; title?: string | null }) => {
      if (phaseRef.current !== 'idle') { showInfo('Вы уже участвуете в конференции'); return; }
      if (callPhase !== 'idle') { showInfo('Сначала завершите текущий звонок'); return; }
      try {
        const active = await api.calls.conference.activeForChat(chat.id);
        if (!active) {
          await startConference(chat);
          return;
        }
        const myStatus = active.myStatus;
        if (myStatus === 'invited' || myStatus === 'joined') {
          setConference(active.conference);
          confRef.current = active.conference;
          setIsHost(false);
          await joinConference();
          return;
        }
        // Внешний гость и конференция уже идёт — запрашиваем разрешение у создателя группы
        await api.calls.conference.requestJoin(active.conference.id);
        joinWaitRef.current = { conferenceId: active.conference.id };
        setJoinRequestState({ status: 'waiting', conferenceId: active.conference.id, chatName: active.conference.chatName || chat.title || undefined });
      } catch (err: any) {
        showInfo(err.message || 'Не удалось подключиться к видеоконференции');
      }
    },
    [callPhase, startConference, joinConference]
  );

  // Вступление в идущую конференцию группы (для участников CRM — сразу; если конференции нет — начинает её)
  const joinActiveConference = useCallback(
    async (chat: { id: string; title?: string | null }) => {
      if (phaseRef.current !== 'idle') { showInfo('Вы уже участвуете в конференции'); return; }
      if (callPhase !== 'idle') { showInfo('Сначала завершите текущий звонок'); return; }
      try {
        const active = await api.calls.conference.activeForChat(chat.id);
        if (!active) {
          await startConference(chat);
          return;
        }
        try {
          await api.calls.conference.joinActive(active.conference.id);
        } catch (e: any) {
          // Внешний гость без прямого вступления — переходим на согласованный запрос разрешения создателя
          if (e?.status === 403) {
            await requestJoinOrStart(chat);
            return;
          }
          throw e;
        }
        const confToJoin = active.conference;
        confRef.current = confToJoin;
        setConference(confToJoin);
        setIsHost(confToJoin.host?.id === meIdRef.current);
        await joinConference();
      } catch (err: any) {
        showInfo(err.message || 'Не удалось войти в конференцию');
      }
    },
    [callPhase, startConference, joinConference, requestJoinOrStart]
  );

  const cancelJoinWait = useCallback(() => {
    const w = joinWaitRef.current;
    joinWaitRef.current = null;
    setJoinRequestState(null);
    if (w) api.calls.conference.cancelJoinRequest(w.conferenceId).catch(() => {});
  }, []);

  const respondJoinRequest = useCallback(async (conferenceId: string, userId: string, allow: boolean) => {
    try {
      await api.calls.conference.respondJoin(conferenceId, userId, allow);
    } catch (err: any) {
      showInfo(err.message || 'Не удалось ответить на запрос');
    } finally {
      setJoinRequests(prev => prev.filter(x => !(x.conferenceId === conferenceId && x.user.id === userId)));
    }
  }, []);

  // Дополнительно опрашиваем неотвеченные запросы для групп создателя (если WS пропустил запрос)
  useEffect(() => {
    const tick = () => {
      api.calls.conference.pendingRequests().then(list => {
        if (!list?.length) return;
        setJoinRequests(prev => {
          const next = [...prev];
          for (const r of list) {
            if (!next.some(x => x.conferenceId === r.conferenceId && x.user.id === r.user.id)) next.push(r);
          }
          return next;
        });
      }).catch(() => {});
    };
    tick();
    const t = setInterval(tick, 20000);
    return () => clearInterval(t);
  }, []);

  const value: ConfContextValue = {
    phase, conference, peers, localStream, muted, videoOff, duration, info, isHost,
    theme, setTheme,
    startConference, accept, decline, leave, toggleMute, toggleVideo,
    requestJoinOrStart, joinActiveConference, joinRequests, respondJoinRequest, joinRequestState, cancelJoinWait,
  };

  return <ConfContext.Provider value={value}>{children}</ConfContext.Provider>;
}

export function useConference() {
  const ctx = useContext(ConfContext);
  if (!ctx) throw new Error('useConference must be used within ConferenceProvider');
  return ctx;
}
