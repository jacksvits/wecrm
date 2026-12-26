// Анимированный стикер: .tgs — это gzip-сжатый Lottie JSON (Telegram).
// Распаковка через DecompressionStream, рендер через lottie-web (SVG).
// static=true — только первый кадр без воспроизведения (для панели выбора).
// В режиме анимации воспроизведение ставится на паузу, когда стикер вне экрана.
import { useEffect, useRef } from 'react';
import lottie from 'lottie-web';

// Кэш загруженных и распакованных JSON по URL — повторное открытие панели мгновенное
const dataCache = new Map<string, Promise<any>>();

function loadLottieData(path: string): Promise<any> {
  const cached = dataCache.get(path);
  if (cached) return cached;
  const p = (async () => {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    let text: string;
    if (path.endsWith('.tgs')) {
      const ds = new DecompressionStream('gzip');
      text = await new Response(new Blob([buf]).stream().pipeThrough(ds)).text();
    } else {
      text = new TextDecoder().decode(buf);
    }
    return JSON.parse(text);
  })().catch(err => {
    dataCache.delete(path);
    throw err;
  });
  dataCache.set(path, p);
  // Ограничиваем размер кэша, чтобы не раздувать память на очень больших коллекциях
  if (dataCache.size > 300) {
    const oldest = dataCache.keys().next().value;
    if (oldest) dataCache.delete(oldest);
  }
  return p;
}

export function LottieSticker({ path, size = 200, static: isStatic = false }: { path: string; size?: number; static?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let anim: any = null;
    let io: IntersectionObserver | null = null;
    let alive = true;
    (async () => {
      try {
        const data = await loadLottieData(path);
        if (!alive || !ref.current) return;
        if (isStatic) {
          anim = lottie.loadAnimation({
            container: ref.current,
            renderer: 'svg',
            loop: false,
            autoplay: false,
            animationData: data,
          });
          // Рисуем первый кадр строго после построения SVG (DOMLoaded) — без цикла анимации
          const renderFirstFrame = () => {
            if (!anim) return;
            anim.goToAndStop(0, true);
            anim.pause();
          };
          anim.addEventListener('DOMLoaded', renderFirstFrame);
          renderFirstFrame();
        } else {
          anim = lottie.loadAnimation({
            container: ref.current,
            renderer: 'svg',
            loop: true,
            autoplay: true,
            animationData: data,
          });
        }
        if (!isStatic && anim && typeof IntersectionObserver !== 'undefined') {
          io = new IntersectionObserver(entries => {
            if (!anim) return;
            for (const entry of entries) {
              if (entry.isIntersecting) anim.play();
              else anim.pause();
            }
          }, { threshold: 0.05 });
          io.observe(ref.current);
        }
      } catch { /* тихо — показываем пустой квадрат */ }
    })();
    return () => {
      alive = false;
      if (io) io.disconnect();
      if (anim) anim.destroy();
    };
  }, [path, isStatic]);

  return <div ref={ref} style={{ width: size, height: size, pointerEvents: 'none' }} />;
}
