import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Candle, MarketDef, PositionSide, formatPrice } from '../lib/types';

interface Props {
  candles: Candle[];
  market: MarketDef;
  entryPrice: number | null;
  side: PositionSide;
  sealed: boolean;
  dark: boolean;
  shockBps: number;
  shockIndex?: number | null;
}

export const CandleChart: React.FC<Props> = ({
  candles,
  market,
  entryPrice,
  side,
  sealed,
  dark,
  shockBps,
  shockIndex,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

  const renderChart = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || candles.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 60 || h < 60) return;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const padTop = 36;
    const padBottom = 24;
    const padLeft = entryPrice && entryPrice > 0 ? 64 : 14;
    const padRight = 82;
    const chartW = Math.max(30, w - padLeft - padRight);
    const chartH = Math.max(30, h - padTop - padBottom);
    const volZoneH = Math.min(44, chartH * 0.22);

    let min = Infinity;
    let max = -Infinity;
    let maxRange = 0;
    for (const c of candles) {
      if (c.l < min) min = c.l;
      if (c.h > max) max = c.h;
      const rng = c.h - c.l;
      if (rng > maxRange) maxRange = rng;
    }
    if (entryPrice && entryPrice > 0) {
      min = Math.min(min, entryPrice);
      max = Math.max(max, entryPrice);
    }
    const span = Math.max(max - min, max * 0.0005);
    min -= span * 0.16;
    max += span * 0.14;

    const yOf = (price: number) => padTop + chartH - ((price - min) / (max - min)) * chartH;
    const n = candles.length;
    const step = chartW / Math.max(n, 1);
    const xOf = (idx: number) => padLeft + idx * step + step / 2;

    const upColor = dark ? '#34d399' : '#0d7a51';
    const downColor = dark ? '#f87171' : '#b83230';
    const accent = dark ? '#4fd1a5' : '#0f6b4b';
    const copper = dark ? '#e2874c' : '#c26227';
    const gridColor = dark ? 'rgba(255,255,255,0.065)' : 'rgba(17,19,17,0.065)';
    const labelColor = dark ? '#9fa49e' : '#5e625d';

    const last = candles[n - 1];
    const lastY = yOf(last.c);
    const lastX = xOf(n - 1);

    // 1. Subtle horizontal grid + Y-axis labels (skip overlapping labels!)
    const ySteps = Math.max(2, Math.min(5, Math.floor(chartH / 52)));
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= ySteps; i++) {
      const val = min + ((max - min) * i) / ySteps;
      const y = yOf(val);
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(w - padRight + 4, y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (Math.abs(y - lastY) >= 18 && (!entryPrice || Math.abs(y - yOf(entryPrice)) >= 14)) {
        ctx.fillStyle = labelColor;
        ctx.fillText(formatPrice(val, market.decimals), w - padRight + 8, y);
      }
    }

    // 2. Time axis labels at bottom
    const timeTicks = Math.min(4, Math.max(2, Math.floor(chartW / 140)));
    ctx.font = '400 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = labelColor;
    for (let i = 0; i < timeTicks; i++) {
      const idx = Math.min(n - 1, Math.round((i / (timeTicks - 1)) * (n - 1)));
      const x = xOf(idx);
      const secsAgo = Math.round((Date.now() - candles[idx].t) / 1000);
      const txt = secsAgo <= 2 ? 'NOW' : `-${secsAgo}s`;
      ctx.fillText(txt, x, h - 9);
    }
    ctx.textAlign = 'left';

    // 3. PnL shaded zone between entry price and current price
    if (entryPrice && entryPrice > 0 && !sealed && side !== 3) {
      const ey = yOf(entryPrice);
      const profitable = side === 1 ? last.c >= entryPrice : last.c <= entryPrice;
      ctx.fillStyle = profitable
        ? dark
          ? 'rgba(52,211,153,0.10)'
          : 'rgba(13,122,81,0.08)'
        : dark
        ? 'rgba(248,113,113,0.10)'
        : 'rgba(184,50,48,0.08)';
      const topY = Math.min(ey, lastY);
      const bandH = Math.abs(lastY - ey);
      ctx.fillRect(padLeft, topY, chartW, bandH);
    }

    // 4. Relative volume / volatility histogram bars tucked at bottom
    if (maxRange > 0) {
      candles.forEach((c, idx) => {
        const x = xOf(idx);
        const barW = Math.max(2, Math.min(12, step * 0.56));
        const bh = Math.max(3, ((c.h - c.l) / maxRange) * volZoneH);
        const isUp = c.c >= c.o;
        ctx.fillStyle = isUp
          ? dark
            ? 'rgba(52,211,153,0.16)'
            : 'rgba(13,122,81,0.13)'
          : dark
          ? 'rgba(248,113,113,0.16)'
          : 'rgba(184,50,48,0.13)';
        ctx.beginPath();
        ctx.roundRect(x - barW / 2, padTop + chartH - bh, barW, bh, 1.5);
        ctx.fill();
      });
    }

    // 5. Smooth EMA-9 line + faint area gradient underneath
    const ema: number[] = [];
    const k = 2 / (9 + 1);
    candles.forEach((c, i) => {
      if (i === 0) ema.push(c.c);
      else ema.push(c.c * k + ema[i - 1] * (1 - k));
    });

    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + chartH);
    grad.addColorStop(0, dark ? 'rgba(79,209,165,0.12)' : 'rgba(15,107,75,0.08)');
    grad.addColorStop(1, 'rgba(15,107,75,0)');
    ctx.beginPath();
    ema.forEach((v, i) => {
      const x = xOf(i);
      const y = yOf(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(n - 1), padTop + chartH);
    ctx.lineTo(xOf(0), padTop + chartH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ema.forEach((v, i) => {
      const x = xOf(i);
      const y = yOf(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = dark ? 'rgba(79,209,165,0.55)' : 'rgba(15,107,75,0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 6. VRF Shock vertical marker (if triggered)
    if (typeof shockIndex === 'number' && shockIndex >= 0 && shockIndex < n) {
      const sx = xOf(shockIndex);
      ctx.strokeStyle = copper;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(sx, padTop);
      ctx.lineTo(sx, padTop + chartH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 7. Entry price dashed line & pill
    if (entryPrice && entryPrice > 0) {
      const ey = yOf(entryPrice);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, ey);
      ctx.lineTo(w - padRight + 2, ey);
      ctx.stroke();
      ctx.setLineDash([]);

      const label = sealed ? 'SEALED' : side === 1 ? 'LONG' : side === 2 ? 'SHORT' : 'SHIELD';
      ctx.fillStyle = accent;
      const pw = 52;
      ctx.beginPath();
      ctx.roundRect(6, ey - 9, pw, 18, 5);
      ctx.fill();
      ctx.fillStyle = dark ? '#081711' : '#ffffff';
      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, 6 + pw / 2, ey + 0.5);
      ctx.textAlign = 'left';
    }

    // 8. Crisp Candlesticks
    const bodyW = Math.max(3, Math.min(18, step * 0.62));
    candles.forEach((c, idx) => {
      const x = xOf(idx);
      const isUp = c.c >= c.o;
      const color = isUp ? upColor : downColor;
      const isHovered = hoverIdx === idx;
      const hy = yOf(c.h);
      const ly = yOf(c.l);
      const oy = yOf(c.o);
      const cy = yOf(c.c);
      const top = Math.min(oy, cy);
      const bh = Math.max(2, Math.abs(cy - oy));

      if (isHovered) {
        ctx.fillStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(17,19,17,0.04)';
        ctx.fillRect(x - step / 2, padTop, step, chartH);
      }

      ctx.strokeStyle = color;
      ctx.lineWidth = isHovered ? Math.max(1.8, bodyW * 0.2) : Math.max(1.2, Math.min(2, bodyW * 0.16));
      ctx.beginPath();
      ctx.moveTo(x, hy);
      ctx.lineTo(x, ly);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x - bodyW / 2, top, bodyW, bh, 2);
      ctx.fill();
    });

    // 9. Live price horizontal guide + glowing dot + Y-axis pill
    const pulseColor = shockBps !== 0 ? copper : last.c >= last.o ? upColor : downColor;
    ctx.strokeStyle = pulseColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(lastX, lastY);
    ctx.lineTo(w - padRight + 4, lastY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    ctx.fillStyle = pulseColor;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pulseColor;
    ctx.beginPath();
    ctx.roundRect(w - padRight + 4, lastY - 10, 74, 20, 5);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      last.c >= 1000
        ? last.c.toFixed(0)
        : last.c >= 1
        ? last.c.toFixed(market.decimals)
        : last.c.toFixed(Math.min(6, market.decimals)),
      w - padRight + 41,
      lastY + 0.5
    );

    // 10. Interactive hover crosshair lines
    if (hoverPos && hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      const hx = xOf(hoverIdx);
      const hy = Math.max(padTop, Math.min(padTop + chartH, hoverPos.y));
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.22)' : 'rgba(17,19,17,0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + chartH);
      ctx.moveTo(padLeft, hy);
      ctx.lineTo(w - padRight + 4, hy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [candles, market, entryPrice, side, sealed, dark, shockBps, shockIndex, hoverIdx, hoverPos]);

  useEffect(() => {
    renderChart();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => renderChart());
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [renderChart]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const padLeft = entryPrice && entryPrice > 0 ? 64 : 14;
    const padRight = 82;
    const chartW = Math.max(30, rect.width - padLeft - padRight);
    const idx = Math.floor(((x - padLeft) / chartW) * candles.length);
    if (idx >= 0 && idx < candles.length) {
      setHoverIdx(idx);
      setHoverPos({ x, y });
    } else {
      setHoverIdx(null);
      setHoverPos(null);
    }
  };

  const hovered = hoverIdx !== null ? candles[hoverIdx] : null;
  const hoverDelta = hovered && hovered.o > 0 ? ((hovered.c - hovered.o) / hovered.o) * 100 : 0;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <canvas
        ref={canvasRef}
        className="dc-chart-canvas"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          setHoverIdx(null);
          setHoverPos(null);
        }}
        style={{ cursor: 'crosshair' }}
      />
      {hovered && (
        <div
          className="mono"
          style={{
            position: 'absolute',
            top: 9,
            right: shockBps !== 0 ? 156 : 12,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '3px 9px',
            borderRadius: 6,
            border: '1px solid var(--line)',
            background: 'var(--bar)',
            fontSize: 10.5,
            color: 'var(--soft)',
            backdropFilter: 'blur(8px)',
            pointerEvents: 'none',
          }}
        >
          <span>O {formatPrice(hovered.o, market.decimals)}</span>
          <span>H {formatPrice(hovered.h, market.decimals)}</span>
          <span>L {formatPrice(hovered.l, market.decimals)}</span>
          <strong style={{ color: hovered.c >= hovered.o ? 'var(--long)' : 'var(--short)' }}>
            C {formatPrice(hovered.c, market.decimals)} ({hoverDelta >= 0 ? '+' : ''}
            {hoverDelta.toFixed(2)}%)
          </strong>
        </div>
      )}
    </div>
  );
};
