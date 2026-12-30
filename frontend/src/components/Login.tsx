import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useBrandLogo } from '../lib/branding';
import { LoginSlide } from '../types'
import { safeHtml } from '../lib/safeHtml';
import { CookieConsent } from './CookieConsent';
import { PasswordField } from './PasswordField';

const API_URL = ''

const vkIcon = (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M15.684 0H8.316C1.592 0 0 1.592 0 8.316v7.368C0 22.408 1.592 24 8.316 24h7.368C22.408 24 24 22.408 24 15.684V8.316C24 1.592 22.408 0 15.684 0zm3.692 17.123h-1.744c-.66 0-.864-.525-2.05-1.727-1.033-1-1.49-1.135-1.744-1.135-.356 0-.458.102-.458.593v1.575c0 .424-.135.678-1.253.678-1.846 0-3.896-1.118-5.335-3.202C4.624 10.857 4 8.57 4 8.098c0-.254.102-.491.593-.491h1.744c.44 0 .61.203.78.678.863 2.49 2.303 4.675 2.896 4.675.22 0 .322-.102.322-.66V9.721c-.068-1.186-.695-1.287-.695-1.71 0-.203.17-.407.44-.407h2.744c.373 0 .508.203.508.643v3.473c0 .372.17.508.271.508.22 0 .407-.136.814-.542 1.254-1.406 2.151-3.574 2.151-3.574.119-.254.322-.491.763-.491h1.744c.525 0 .644.27.525.643-.22 1.017-2.354 4.031-2.354 4.031-.186.305-.254.44 0 .78.186.254.796.779 1.203 1.253.745.847 1.32 1.558 1.473 2.05.17.49-.085.744-.576.744z"/></svg>
)

/* Текст внизу левой панели авторизации.
   Редактируется в «Настройки → Системные настройки → Слайдер авторизации».
   Пустые/не заданные поля — дефолтные тексты. */
const DEFAULT_TITLE = 'Управляйте бизнесом'
const DEFAULT_ACCENT = 'в одном окне'
const DEFAULT_SUBTITLE = 'Клиенты, сделки, задачи и коммуникации — всё под рукой.<br />CRM, которая работает на вас.'

// Quill оборачивает строку в <p> — для заголовка убираем обёртку, оставляем инлайн-разметку
const inlineHtml = (html?: string | null) => (html || '').replace(/<\/?p[^>]*>/g, '').trim()

function LoginBrandText() {
  const [text, setText] = useState<{ title?: string | null; accent?: string | null; subtitle?: string | null } | null>(null)

  useEffect(() => {
    fetch(`${API_URL}/api/login-slides/text`)
      .then(r => (r.ok ? r.json() : null))
      .then(setText)
      .catch(() => setText({}))
  }, [])

  const title = inlineHtml(text?.title) || DEFAULT_TITLE
  const accent = inlineHtml(text?.accent) || DEFAULT_ACCENT
  const subtitle = text?.subtitle?.trim() || DEFAULT_SUBTITLE

  return (
    <>
      <h2 className="login-brand-title">
        <span dangerouslySetInnerHTML={{ __html: safeHtml(title) }} />
        <br />
        <span className="accent" dangerouslySetInnerHTML={{ __html: safeHtml(accent) }} />
      </h2>
      <p className="login-brand-sub" dangerouslySetInnerHTML={{ __html: safeHtml(subtitle) }} />
    </>
  )
}

/* Слайдер левой (зелёной) панели авторизации.
   Слайды настраиваются в «Настройки → Системные настройки → Слайдер авторизации».
   Автоматическая смена, без стрелок и индикаторов. */
function LoginBrandSlider() {
  const [slides, setSlides] = useState<LoginSlide[] | null>(null)
  const [index, setIndex] = useState(0)

  useEffect(() => {
    fetch(`${API_URL}/api/login-slides`)
      .then(r => (r.ok ? r.json() : []))
      .then((data: LoginSlide[]) => setSlides(Array.isArray(data) ? data.filter(sl => sl.imageUrl) : []))
      .catch(() => setSlides([]))
  }, [])

  useEffect(() => {
    if (!slides || slides.length < 2) return
    const timer = setInterval(() => setIndex(i => (i + 1) % slides.length), 6000)
    return () => clearInterval(timer)
  }, [slides])

  // Пока загружается или слайдов нет — ничего не рендерим
  // (статичный текст под слайдером выводится всегда)
  if (!slides || !slides.length) return null

  const go = (dir: -1 | 1) => {
    setIndex(i => (i + dir + slides.length) % slides.length)
  }

  return (
    <div className="login-slider" aria-live="polite"
      onContextMenu={e => e.preventDefault()}>
      {/* Парящие светящиеся шары поверх слайдера */}
      <div className="login-sphere login-sphere-1" />
      <div className="login-sphere login-sphere-2" />
      <div className="login-sphere login-sphere-3" />
      {/* Объёмные стрелки листания — в той же перспективе, что и карточка */}
      {slides.length > 1 && (
        <>
          <button type="button" className="login-slider-arrow login-slider-arrow-prev"
            aria-label="Предыдущий слайд" onClick={() => go(-1)}>‹</button>
          <button type="button" className="login-slider-arrow login-slider-arrow-next"
            aria-label="Следующий слайд" onClick={() => go(1)}>›</button>
        </>
      )}
      {slides.map((sl, i) => (
        <div key={sl.id} className={`login-slider-slide${i === index ? ' active' : ''}`}>
          <div className="login-slider-frame">
            <img src={sl.imageUrl!} alt="" loading={i === 0 ? 'eager' : 'lazy'} draggable={false} />
            <div className="login-slider-caption">
              <h3 className="login-slider-title">{sl.title}</h3>
              {sl.description && (
                <div
                  className="login-slider-desc"
                  dangerouslySetInnerHTML={{ __html: safeHtml(sl.description) }}
                />
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

/* Заставка при запуске — фоновое видео за слайдером левой панели авторизации.
   Включается опцией «Показать заставку» («Настройки → Системные настройки → Заставка при запуске»).
   Видео — первый слой панели: кольца (.login-orb), слайдер и зелёные пузыри
   (.login-sphere) остаются поверх и не затрагиваются. */
function LoginBrandSplash() {
  const [splash, setSplash] = useState<{ enabled: boolean; url: string } | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  // Десктоп — тот же брейкпоинт, что в CSS (левая панель скрыта на мобильных)
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 900px)').matches)

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px)')
    const onChange = () => setIsDesktop(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // В десктопной версии заставка идёт в 16 раз медленнее (плавный фон за слайдером)
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = isDesktop ? 0.0625 : 1
  }, [isDesktop, splash])

  useEffect(() => {
    fetch(`${API_URL}/api/branding`)
      .then(r => (r.ok ? r.json() : null))
      .then((b: any) => {
        if (!b) return setSplash(null)
        // splashUrl не задан — дефолтная заставка /splash.mp4
        setSplash({ enabled: b.splashEnabled ?? true, url: b.splashUrl || '/splash.mp4' })
      })
      .catch(() => setSplash(null))
  }, [])

  // Показ заставки — только в мобильной версии; на десктопе левая панель без заставки
  if (!splash?.enabled || isDesktop) return null

  return (
    <video
      ref={videoRef}
      className="login-splash-video"
      src={splash.url}
      autoPlay
      muted
      loop
      playsInline
      aria-hidden="true"
    />
  )
}


// Дефолтные ссылки футера страницы входа — совпадают с серверными
// (backend/src/routes/menu-links.ts). После загрузки из /api/menu-links заменяются настройками организации.
const DEFAULT_MENU_LINKS = [
  { key: 'presentation', title: 'Презентация', url: '/presentation', isActive: true },
  { key: 'tariffs', title: 'Тарифы', url: '/tariffs', isActive: true },
  { key: 'catalog', title: 'Каталог', url: 'https://welans.cc/shop', isActive: true },
  { key: 'files', title: 'Файлы', url: 'https://welans.click', isActive: true },
  { key: 'news', title: 'Новости', url: 'https://welans.ru/news', isActive: true },
  { key: 'about', title: 'О компании', url: 'https://welans.cc/welans/', isActive: true },
];

export function Login() {
  // Реферальный код (?ref=): запоминаем до завершения регистрации или входа через VK
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref')
    if (ref && /^[A-Za-z0-9]{4,16}$/.test(ref)) {
      try { localStorage.setItem('ref', ref.toUpperCase()) } catch { /* ignore */ }
    }
  }, [])
  const [menuLinks, setMenuLinks] = useState(DEFAULT_MENU_LINKS);
  useEffect(() => {
    fetch('/api/menu-links').then(r => (r.ok ? r.json() : null)).then(d => { if (Array.isArray(d) && d.length) setMenuLinks(d); }).catch(() => {});
  }, []);

  const { login, register } = useAuth()
  const [isRegister, setIsRegister] = useState(() => typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('register') === '1' || window.location.hash === '#register'))
  const [loginInput, setLoginInput] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [error, setError] = useState('')
  const [vkConfig, setVkConfig] = useState<{ appId: number; redirectUri: string; active?: boolean } | null>(null)
  const brandLogo = useBrandLogo(true)
  const [vkLoading, setVkLoading] = useState(false)
  const [showSoundPrompt, setShowSoundPrompt] = useState(false)
  const [pendingRedirect, setPendingRedirect] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const [blockedIp, setBlockedIp] = useState<string | null>(null)
  // Гостевой вход (демо) — только на главном домене платформы
  const isMainLoginHost = ['welans.cc', 'www.welans.cc'].includes(window.location.hostname)
  // Мультитенантность: название организации (tenant'а) и статус активации
  const [tenantInfo, setTenantInfo] = useState<{ name: string; isMain: boolean; allowedPages?: string[] | null } | null>(null)
  const showCatalogHint = isMainLoginHost || ((tenantInfo?.allowedPages || []).includes('/products'))
  const [tenantPending, setTenantPending] = useState(false)
  const [pay, setPay] = useState<any | null>(null)
  const [paySent, setPaySent] = useState(false)
  const [showPayDetails, setShowPayDetails] = useState(false)

  // Чёрный список применяется до показа формы и повторно проверяется сервером при входе.
  useEffect(() => {
    fetch(`${API_URL}/api/security/access-status`)
      .then((r) => r.ok ? r.json() : null)
      .then((data) => { if (data?.blocked) setBlockedIp(data.ipAddress || '') })
      .catch(() => {})
  }, [])

  // Информация об организации (tenant'е) текущего поддомена
  useEffect(() => {
    fetch(`${API_URL}/api/platform/me`)
      .then((r) => {
        if (r.status === 402) { setTenantPending(true); return null }
        return r.ok ? r.json() : null
      })
      .then((data) => { if (data) setTenantInfo(data) })
      .catch(() => {})
  }, [])

  // Экран ожидания активации: данные для оплаты по поддомену текущей организации
  useEffect(() => {
    if (!tenantPending) return
    const host = window.location.hostname
    const slug = host.split('.')[0]
    fetch(`/api/platform/pay-info?slug=${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((pi) => { if (pi) setPay(pi) })
      .catch(() => {})
  }, [tenantPending])

  useEffect(() => {
    fetch(`${API_URL}/api/vk/config`)
      .then(r => r.json())
      .then(data => {
        if (data.appId) setVkConfig(data)
      })
      .catch(() => {})
  }, [])

  // Серверный VK ID OAuth: бэкенд сам обменял код на JWT и вернул его в fragment
  // (/#vk_token=...). Fragment не уходит на сервер и не попадает в логи — забираем здесь.
  // PKCE verifier хранился на сервере, поэтому вход не зависит от localStorage устройства.
  useEffect(() => {
    if (!window.location.hash.startsWith('#vk_token=')) return
    const token = window.location.hash.slice('#vk_token='.length)
    if (!token) return
    localStorage.setItem('token', token)
    window.history.replaceState({}, document.title, window.location.pathname)
    // Показать запрос на звук после VK авторизации
    setShowSoundPrompt(true)
    setPendingRedirect(true)
  }, [])

  // Фолбэк VK ID: state в query (?vk_state=...) — обмениваем на токен через API.
  // Нужен, когда браузер (iOS Safari/PWA) теряет fragment #vk_token после
  // OAuth-редиректа: тогда вход «зацикливался» на странице логина.
  useEffect(() => {
    if (window.location.hash.startsWith('#vk_token=')) return
    const vkState = new URLSearchParams(window.location.search).get('vk_state')
    if (!vkState) return
    let cancelled = false
    fetch(`${API_URL}/api/vk/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: vkState }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return
        if (data?.token) {
          localStorage.setItem('token', data.token)
          // Полная перезагрузка: AuthContext подхватит токен при монтировании
          window.location.href = window.location.pathname
        } else {
          setError('Сессия входа устарела. Попробуйте ещё раз.')
          window.history.replaceState({}, document.title, window.location.pathname)
        }
      })
      .catch(() => {
        if (cancelled) return
        setError('Ошибка входа через VK. Попробуйте ещё раз.')
        window.history.replaceState({}, document.title, window.location.pathname)
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const vkError = params.get('vk_error')
    if (vkError) {
      const messages: Record<string, string> = {
        missing_params: 'Missing params from VK ID',
        token_error: 'Token exchange error',
        no_token: 'VK ID did not return token',
        user_info_error: 'Failed to get user info from VK',
        server_error: 'Server error during VK auth',
        invalid_state: 'Сессия входа устарела. Попробуйте ещё раз.',
        access_denied: 'Вход через VK отменён',
        disabled: 'Вход через VK отключён администратором',
        ip_blocked: 'Ваш IP-адрес заблокирован администратором',
        pkce_required: 'PKCE required. Use frontend redirect.',
      }
      setError(messages[vkError] || `VK error: ${vkError}`)
      window.history.replaceState({}, document.title, window.location.pathname)
    }
  }, [])

  // Ошибка обмена ?vk_state из AuthContext (передана через sessionStorage, т.к. URL уже очищен)
  useEffect(() => {
    try {
      const msg = sessionStorage.getItem('vk_login_error')
      if (msg) {
        sessionStorage.removeItem('vk_login_error')
        setError(msg)
      }
    } catch { /* ignore */ }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    setError('')
    try {
      if (isRegister) {
        await register(loginInput, password, name, username || undefined)
      } else {
        await login(loginInput, password)
      }
      // После успешного входа показываем запрос на разрешение звуков
      setShowSoundPrompt(true)
      setPendingRedirect(true)
    } catch (err: any) {
      setError(err.message || 'Auth error')
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  // Гостевой вход: демо-режим с правами обычного пользователя

  const enableSound = async () => {
    // Разблокировать AudioContext через user gesture
    try {
      const AudioContext = window.AudioContext || (window as any).webkitAudioContext
      if (AudioContext) {
        const ctx = new AudioContext()
        if (ctx.state === 'suspended') {
          await ctx.resume()
        }
        // Воспроизвести тихий звук для разблокировки
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        gain.gain.value = 0.001
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start()
        osc.stop(ctx.currentTime + 0.01)
      }
    } catch (e) {
      // ignore
    }
    localStorage.setItem('soundEnabled', 'true')
    window.location.href = '/'
  }

  const disableSound = () => {
    localStorage.setItem('soundEnabled', 'false')
    window.location.href = '/'
  }

  const handleVKLogin = async () => {
    if (!vkConfig) {
      setError('VK ID not configured')
      return
    }
    setVkLoading(true)
    setError('')
    try {
      // Серверный PKCE: code_verifier генерируется и хранится на бэкенде
      // (сессия привязана к state, TTL 10 минут) — localStorage не используем,
      // т.к. iOS Safari/PWA теряли verifier после редиректа на id.vk.ru.
      // Передаём текущий origin: сервер вернёт пользователя после VK OAuth
      // на этот же хост (тенантский поддомен), а не на главный домен
      const res = await fetch(`${API_URL}/api/vk/login-url?host=${encodeURIComponent(window.location.origin)}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        setError(data.error || 'VK ID not configured')
        setVkLoading(false)
        return
      }
      window.location.href = data.url
    } catch (err: any) {
      setError(err.message || 'VK auth error')
      setVkLoading(false)
    }
  }

  if (blockedIp !== null) {
    return (
      <div className="login-split">
        <section className="login-form-side" style={{ width: '100%' }}>
          <div className="login-form-wrap">
            <div className="login-form-content" style={{ textAlign: 'center', maxWidth: 460 }}>
              <h1>Доступ ограничен</h1>
              <p className="login-subtitle" style={{ lineHeight: 1.6 }}>
                Ваш IP-адрес заблокирован администратором.<br />
                {blockedIp && <span style={{ fontFamily: 'monospace' }}>{blockedIp}</span>}
              </p>
            </div>
          </div>
        </section>
      </div>
    )
  }

  // Организация зарегистрирована, но ещё не оплачена — доступ закрыт
  if (tenantPending) {
    return (
      <div className="login-split">
        <section className="login-form-side" style={{ width: '100%' }}>
          <div className="login-form-wrap">
            <div className="login-form-content" style={{ textAlign: 'center' }}>
              <h1>Организация ожидает активации</h1>
              <p className="login-subtitle">
                Регистрация завершена. Доступ будет открыт после оплаты подписки.<br />
                По вопросам оплаты: <a href="mailto:info@welans.ru">info@welans.ru</a>
              </p>
              {pay && (
                <div style={{
                  margin: '16px auto 0', maxWidth: 400, textAlign: 'left',
                  border: '1px solid var(--border-color)', borderRadius: 12, padding: '14px 16px',
                  background: 'var(--bg-secondary)',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                    <b style={{ fontSize: 15 }}>Тариф: {pay.planName}</b>
                    {pay.priceRub != null && (
                      <span style={{ fontSize: 15, color: '#16a34a', fontWeight: 600 }}>
                        {Number(pay.priceRub).toLocaleString('ru-RU')} ₽
                      </span>
                    )}
                  </div>
                                    <button
                    onClick={async () => {
                      try {
                        const r = await fetch('/api/platform/pay-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: pay.slug }) });
                        const d = await r.json();
                        if (d && d.paymentUrl) { window.open(d.paymentUrl, '_blank'); return }
                      } catch { /* fallback ниже */ }
                      if (pay.payLink) { window.open(pay.payLink, '_blank'); return }
                      setShowPayDetails(!showPayDetails)
                    }}
                    className='login-btn-primary'
                    style={{ width: '100%', padding: '12px', border: 'none', borderRadius: 10, cursor: 'pointer', fontSize: 15, fontWeight: 600 }}>
                    Оплатить {pay.priceRub != null ? Number(pay.priceRub).toLocaleString('ru-RU') + ' ₽' : 'подписку'}
                  </button>
                  {showPayDetails && !pay.payLink && (
                    <div style={{ marginTop: 10 }}>
                      {pay.paymentInfo && (
                        <div style={{ fontSize: 13, lineHeight: 1.6, marginBottom: 10, whiteSpace: 'pre-wrap' }}>{pay.paymentInfo}</div>
                      )}
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10 }}>
                        По вопросам оплаты: <a href='mailto:info@welans.ru'>info@welans.ru</a>
                      </div>
                      <button
                        onClick={() => {
                          fetch('/api/platform/pay-notify', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ slug: pay.slug }),
                          }).then((r) => { if (r.ok) setPaySent(true) }).catch(() => {})
                        }}
                        disabled={paySent}
                        style={{ width: '100%', padding: '10px', border: '1px solid var(--border-color)', borderRadius: 10, cursor: 'pointer', fontSize: 13, background: 'transparent', color: 'var(--text-primary)', opacity: paySent ? 0.7 : 1 }}>
                        {paySent ? 'Сообщение отправлено - ожидайте активации' : 'Я оплатил - сообщить поддержке'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="login-split">
      {/* Левая брендовая панель */}
      <section className="login-brand">
        <LoginBrandSplash />
        <div className="login-orb login-orb-1" />
        <div className="login-orb login-orb-2" />
        <div className="login-orb login-orb-3" />
        {/* Тёмные и зелёные шары по краям панели — вне зоны слайдера */}
        <div className="login-ash login-ash-1" />
        <div className="login-ash login-ash-2" />
        <div className="login-ash login-ash-3" />
        <div className="login-ash login-ash-4" />
        <div className="login-ash login-ash-5" />
        <div className="login-ash login-ash-6" />
        <div className="login-ash login-ash-7" />
        <div className="login-ash login-ash-green-1" />
        <div className="login-ash login-ash-green-2" />
        <img src={brandLogo} alt="Welans" className="login-brand-logo" />
        <div className="login-brand-middle">
          <LoginBrandSlider />
        </div>
        <LoginBrandText />
      </section>

      {/* Правая панель с формой */}
      <section className="login-form-side">
        <div className="login-form-wrap">
          <div className="login-form-content">
          <h1 style={{ textAlign: 'center' }}>{isRegister ? 'Регистрация' : 'Вход в систему'}</h1>
          {tenantInfo && !tenantInfo.isMain && (
            <div style={{ textAlign: 'center', margin: '0 0 12px' }}>
              <div style={{ fontSize: 12, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: 2 }}>
                CRM организации
              </div>
              <h2 style={{ margin: 0, fontSize: 24, fontWeight: 600, color: 'var(--text-primary)' }}>
                {tenantInfo.name}
              </h2>
            </div>
          )}
          {isRegister && (
            <p className="login-subtitle">Создайте аккаунт за пару минут</p>
          )}

          <form onSubmit={handleSubmit}>
            {isRegister && (
              <>
                <div className="login-field">
                  <label htmlFor="reg-name">Имя</label>
                  <input
                    id="reg-name"
                    type="text"
                    placeholder="Иван Иванов"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    required
                    autoComplete="name"
                  />
                </div>
                <div className="login-field">
                  <label htmlFor="reg-username">Логин (необязательно)</label>
                  <input
                    id="reg-username"
                    type="text"
                    placeholder="ivan"
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    autoComplete="username"
                  />
                </div>
              </>
            )}
            <div className="login-field">
              <label htmlFor="auth-login">{isRegister ? 'Email' : 'Email или логин'}</label>
              <input
                id="auth-login"
                type="text"
                placeholder={isRegister ? 'ivan@example.com' : 'ivan@example.com'}
                value={loginInput}
                onChange={e => setLoginInput(e.target.value)}
                required
                autoComplete="username"
              />
            </div>
            <div className="login-field">
              <label htmlFor="auth-password">Пароль</label>
              <PasswordField
                id="auth-password"
                
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                autoComplete={isRegister ? 'new-password' : 'current-password'}
              />
            </div>
            {error && <div className="login-error">{error}</div>}
            <button type="submit" className="login-btn-primary" disabled={submitting} style={{ marginTop: 10, opacity: submitting ? 0.7 : 1, cursor: submitting ? 'default' : 'pointer' }}>
              {submitting ? (isRegister ? 'Регистрация…' : 'Вход…') : (isRegister ? 'Зарегистрироваться' : 'Войти')}
            </button>
          </form>


{vkConfig && (isMainLoginHost || vkConfig.active !== false) && (
            <>
              <div className="login-divider"><span>или</span></div>
              <button onClick={handleVKLogin} disabled={vkLoading} className="login-btn-vk">
                {vkIcon}
                {vkLoading ? 'Перенаправление...' : 'Войти через VK'}
              </button>
            </>
          )}
          {!vkConfig && isMainLoginHost && (
            <div className="login-vk-hint">VK ID не настроен</div>
          )}

          {/* Кнопка «Регистрация» — в стиле бывшей кнопки «Войти как гость» */}
          {!isRegister && (
            <button type="button" onClick={() => { setIsRegister(true); setError('') }} className="login-btn-guest">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/></svg>
              Регистрация
            </button>
          )}

          {!isRegister && (window.location.hostname === 'welans.cc' || window.location.hostname === 'www.welans.cc') && (
            <button
              type="button"
              className="login-btn-guest"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
              onClick={() => {
                const cleanUrl = new URL(window.location.href);
                cleanUrl.searchParams.delete('sso_bridge');
                cleanUrl.hash = '';
                const back = cleanUrl.origin === 'https://www.welans.cc' ? cleanUrl.toString().replace('https://www.welans.cc', 'https://welans.cc') : cleanUrl.toString();
                window.location.href = 'https://welans.click/sso-bridge?back=' + encodeURIComponent(back);
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
              Войти через открытую сессию на welans.click
            </button>
          )}

          {isRegister && (
            <p className="login-register">
              Уже есть аккаунт? <button type="button" onClick={() => { setIsRegister(false); setError('') }}>Войти</button>
            </p>
          )}
          {tenantInfo?.isMain && (
            <>
              {/* Разделитель */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '18px 0 12px', color: 'var(--text-secondary)', fontSize: 13 }}>
                <span style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
                или
                <span style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
              </div>
              <a href="/org-login" className="login-btn-primary" style={{ display: 'block', textAlign: 'center', padding: '12px', borderRadius: 10, color: '#fff', textDecoration: 'none', fontSize: 15, fontWeight: 600, boxShadow: '0 2px 8px rgba(0,0,0,0.28)' }}>
                Войти в свою CRM
              </a>
              <a href="/register" className="login-btn-guest" style={{ display: 'flex', textDecoration: 'none' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                Регистрация своей CRM
              </a>
            </>
          )}
          </div>

          {showCatalogHint && (<>
          <p className="login-quick-links">
            {menuLinks.filter(l => l.isActive !== false).flatMap((l, i) => [
              ...(i > 0 ? [<span key={`sep-${l.key}`} aria-hidden="true">·</span>] : []),
              <a key={l.key} href={l.url} {...(l.url.startsWith('/') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>{l.title}</a>,
            ])}
          </p>

          <footer className="login-legal-footer" aria-label="Юридические документы">
            <span className="login-legal-group">
              <a href="/offer">Договор публичной оферты</a>
              <span aria-hidden="true">·</span>
              <a href="/privacy">Политика конфиденциальности</a>
            </span>
            <span aria-hidden="true">·</span>
            <a href="/cookies">Политика использования cookies</a>
          </footer>
          </>)}
        </div>
      </section>

      {/* Модальное окно запроса разрешения на звуки */}
      {showSoundPrompt && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000,
          padding: 'max(16px, env(safe-area-inset-top, 0)) max(16px, env(safe-area-inset-right, 0)) max(16px, env(safe-area-inset-bottom, 0)) max(16px, env(safe-area-inset-left, 0))',
        }}>
          <div style={{
            width: '100%',
            maxWidth: 360,
            padding: 28,
            background: 'var(--bg-card)',
            borderRadius: 20,
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
            textAlign: 'center',
          }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>🔔</div>
            <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12, color: 'var(--text-primary)' }}>
              Звуковые уведомления
            </h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 24 }}>
              Разрешить воспроизведение звуков при новых сообщениях, задачах и появлении пользователей онлайн?
            </p>
            <div style={{ display: 'flex', gap: 12 }}>
              <button
                onClick={enableSound}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  borderRadius: 12,
                  border: 'none',
                  background: 'linear-gradient(135deg, #6cc62e 0%, #3f8f0f 100%)',
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Разрешить
              </button>
              <button
                onClick={disableSound}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  borderRadius: 12,
                  border: '1px solid var(--border-color)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Пропустить
              </button>
            </div>
          </div>
        </div>
      )}

      <CookieConsent />
    </div>
  )
}
