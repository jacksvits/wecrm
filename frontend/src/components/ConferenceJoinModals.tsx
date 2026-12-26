// Модалки запроса подключения к идущей видеоконференции:
// — создателю группы: «Разрешить / Отклонить»;
// — гостю: экран ожидания ответа создателя (с кнопкой «Отменить запрос»).
import { useConference } from '../context/ConferenceContext';

export function ConferenceJoinModals() {
  const { joinRequests, respondJoinRequest, joinRequestState, cancelJoinWait } = useConference();

  return (
    <>
      {joinRequests.map(req => (
        <div key={`${req.conferenceId}:${req.user.id}`} style={{
          position: 'fixed', inset: 0, zIndex: 2500, background: 'rgba(0,0,0,0.45)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }}>
          <div style={{
            width: 400, maxWidth: '100%', background: 'var(--bg-card)', border: '1px solid var(--border-color)',
            borderRadius: 16, boxShadow: '0 20px 60px rgba(0,0,0,0.35)', padding: '22px 20px', color: 'var(--text-primary)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
              {req.user.avatar ? (
                <img src={req.user.avatar} alt='' style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover' }} />
              ) : (
                <div style={{ width: 44, height: 44, borderRadius: '50%', background: '#0077ff', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19, fontWeight: 700 }}>
                  {(req.user.name || 'Г')[0]}
                </div>
              )}
              <div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>Запрос на видеоконференцию</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{req.chatName}</div>
              </div>
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.45, color: 'var(--text-primary)', marginBottom: 20 }}>
              <b>{req.user.name}</b> просится присоединиться к уже идущей видеоконференции группы. Разрешить подключение?
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type='button' onClick={() => respondJoinRequest(req.conferenceId, req.user.id, true)}
                style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: 'none', background: 'var(--accent-color, #2e7d6b)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                Разрешить
              </button>
              <button type='button' onClick={() => respondJoinRequest(req.conferenceId, req.user.id, false)}
                style={{ flex: 1, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'transparent', color: '#ff3b30', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                Отклонить
              </button>
            </div>
          </div>
        </div>
      ))}

      {joinRequestState?.status === 'waiting' && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 2500, background: 'rgba(0,0,0,0.45)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        }}>
          <div style={{
            width: 380, maxWidth: '100%', background: 'var(--bg-card)', border: '1px solid var(--border-color)',
            borderRadius: 16, boxShadow: '0 20px 60px rgba(0,0,0,0.35)', padding: '26px 22px', textAlign: 'center', color: 'var(--text-primary)',
          }}>
            <div style={{ fontSize: 34, marginBottom: 10 }}>📹</div>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Ожидание разрешения создателя</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: 20 }}>
              Запрос на подключение к идущей видеоконференции{joinRequestState.chatName ? ` группы «${joinRequestState.chatName}»` : ''} отправлен создателю группы. Как только он разрешит, вы подключитесь автоматически.
            </div>
            <button type='button' onClick={cancelJoinWait}
              style={{ padding: '10px 18px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
              Отменить запрос
            </button>
          </div>
        </div>
      )}
    </>
  );
}
