// Анимированный стикер: .tgs — это gzip-сжатый Lottie JSON (Telegram).
// Распаковка через DecompressionStream, рендер через lottie-web (SVG).
import { useEffect, useRef } from 'react';
import lottie from 'lottie-web';

export function LottieSticker({ path, size = 200 }: { path: string; size?: number }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let anim: any = null;
    let alive = true;
    (async () => {
      try {
        const buf = await fetch(path).then(r => r.arrayBuffer());
        let text: string;
        if (path.endsWith('.tgs')) {
          // .tgs = gzip(Lottie JSON)
          const ds = new DecompressionStream('gzip');
          text = await new Response(new Blob([buf]).stream().pipeThrough(ds)).text();
        } else {
          text = new TextDecoder().decode(buf);
        }
        const data = JSON.parse(text);
        if (!alive || !ref.current) return;
        anim = lottie.loadAnimation({
          container: ref.current,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData: data,
        });
      } catch { /* тихо — показываем пустой квадрат */ }
    })();
    return () => { alive = false; if (anim) anim.destroy(); };
  }, [path]);

  return <div ref={ref} style={{ width: size, height: size, pointerEvents: 'none' }} />;
}
