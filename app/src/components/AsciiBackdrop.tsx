import React, { useEffect, useRef } from 'react';

interface Props {
  dark: boolean;
  motion: boolean;
  volatility: number;
  shockActive: boolean;
}

const GLYPHS = ' .:-+=xX#';

export const AsciiBackdrop: React.FC<Props> = ({ dark, motion, volatility, shockActive }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let phase = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) return;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cell = 16;
      const cols = Math.ceil(w / cell);
      const rows = Math.ceil(h / cell);
      const midY = h * 0.54;
      const amp = Math.min(h * 0.16, 110) * (shockActive ? 1.45 : 1 + Math.min(volatility * 30, 0.25));

      ctx.font = '500 9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const baseColor = dark ? 'rgba(243,242,237,0.08)' : 'rgba(17,19,17,0.09)';
      const accentColor = shockActive
        ? dark
          ? 'rgba(226,135,76,0.34)'
          : 'rgba(194,98,39,0.28)'
        : dark
        ? 'rgba(79,209,165,0.20)'
        : 'rgba(15,107,75,0.18)';

      for (let r = 0; r < rows; r++) {
        const y = r * cell + cell / 2;
        if (Math.abs(y - midY) > amp * 2.0) continue;
        for (let c = 0; c < cols; c++) {
          const x = c * cell + cell / 2;
          const nx = x / w;
          const wave =
            Math.sin(nx * 5.2 + phase) * amp * 0.62 +
            Math.cos(nx * 10.6 - phase * 1.2) * amp * 0.3;
          const dist = Math.abs(y - (midY + wave));
          const envelope = Math.exp(-Math.pow((nx - 0.52) / 0.45, 2));
          const intensity = Math.max(0, 1 - dist / (amp * 0.68)) * envelope;
          if (intensity < 0.2) continue;
          const idx = Math.min(GLYPHS.length - 1, Math.floor(intensity * GLYPHS.length));
          const ch = GLYPHS[idx];
          if (ch === ' ') continue;
          ctx.fillStyle = intensity > 0.72 || shockActive ? accentColor : baseColor;
          ctx.fillText(ch, x, y);
        }
      }

      if (motion) {
        phase += shockActive ? 0.04 : 0.009;
        raf = requestAnimationFrame(draw);
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [dark, motion, volatility, shockActive]);

  return <canvas ref={canvasRef} className="dc-ascii-canvas" aria-hidden="true" />;
};
