// Glitch-free macOS Genie (lamp funnel) minimize & restore via WAAPI.
// Fixes the 1-frame snap-back flash by hiding before cancel and guarding double-triggers.

const EASE_GENIE_IN = 'cubic-bezier(0.36, 0, 0.24, 1)';
const EASE_GENIE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

const activeAnims = new WeakSet<HTMLElement>();

function prefersReduced(appStill: boolean): boolean {
  if (appStill) return true;
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getDelta(el: HTMLElement, target: HTMLElement | null): { dx: number; dy: number; dir: number } {
  const er = el.getBoundingClientRect();
  if (!target) {
    return { dx: -er.left - er.width / 2 + 32, dy: 0, dir: 1 };
  }
  const tr = target.getBoundingClientRect();
  const dx = tr.left + tr.width / 2 - (er.left + er.width / 2);
  const dy = tr.top + tr.height / 2 - (er.top + er.height / 2);
  return { dx, dy, dir: dy >= 0 ? 1 : -1 };
}

export function pulseDockIcon(target: HTMLElement | null, appStill = false) {
  if (!target || prefersReduced(appStill)) return;
  target.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(0.88)', offset: 0.28 },
      { transform: 'scale(1.09)', offset: 0.68 },
      { transform: 'scale(1)' },
    ],
    { duration: 300, easing: EASE_GENIE_OUT }
  );
}

// Smooth 8-point funnel clip-path polygons for authentic curved lamp pull toward the left dock
const CLIP_FULL = 'polygon(0% 0%, 50% 0%, 100% 0%, 100% 50%, 100% 100%, 50% 100%, 0% 100%, 0% 50%)';
const CLIP_PINCH_1 = 'polygon(0% 16%, 55% 4%, 100% 0%, 100% 50%, 100% 100%, 55% 96%, 0% 84%, 0% 50%)';
const CLIP_PINCH_2 = 'polygon(0% 34%, 52% 18%, 100% 8%, 100% 50%, 100% 92%, 52% 82%, 0% 66%, 0% 50%)';
const CLIP_SPOUT = 'polygon(0% 42%, 48% 30%, 100% 22%, 100% 50%, 100% 78%, 48% 70%, 0% 58%, 0% 50%)';

export function runGenieMinimize(
  el: HTMLElement | null,
  target: HTMLElement | null,
  appStill: boolean,
  onDone: () => void
) {
  if (!el || prefersReduced(appStill)) {
    onDone();
    return;
  }
  if (activeAnims.has(el)) return;
  activeAnims.add(el);

  const { dx, dy, dir } = getDelta(el, target);
  el.style.pointerEvents = 'none';
  el.style.animation = 'none';
  el.style.willChange = 'transform, clip-path, opacity';
  el.style.transformOrigin = 'center center';
  el.style.backfaceVisibility = 'hidden';

  const anim = el.animate(
    [
      {
        clipPath: CLIP_FULL,
        transform: 'translate3d(0px, 0px, 0px) scale(1, 1) skewY(0deg)',
        opacity: 1,
      },
      {
        clipPath: CLIP_PINCH_1,
        transform: `translate3d(${dx * 0.22}px, ${dy * 0.14}px, 0px) scale(0.82, 0.88) skewY(${dir * 4}deg)`,
        opacity: 0.96,
        offset: 0.32,
      },
      {
        clipPath: CLIP_PINCH_2,
        transform: `translate3d(${dx * 0.68}px, ${dy * 0.62}px, 0px) scale(0.38, 0.44) skewY(${dir * 6.5}deg)`,
        opacity: 0.72,
        offset: 0.7,
      },
      {
        clipPath: CLIP_SPOUT,
        transform: `translate3d(${dx}px, ${dy}px, 0px) scale(0.08, 0.12) skewY(${dir * 4}deg)`,
        opacity: 0,
      },
    ],
    {
      duration: 360,
      easing: EASE_GENIE_IN,
      fill: 'forwards',
    }
  );

  const bounceTimer = window.setTimeout(() => pulseDockIcon(target, appStill), 240);

  anim.onfinish = () => {
    window.clearTimeout(bounceTimer);
    // Critical fix: keep element invisible BEFORE cancelling the WAAPI fill so React unmount NEVER flashes 1 frame!
    el.style.opacity = '0';
    el.style.visibility = 'hidden';
    el.style.willChange = 'auto';
    activeAnims.delete(el);
    onDone();
    // Clean up on next microtask/frame after React commits removal
    requestAnimationFrame(() => {
      try {
        anim.cancel();
      } catch {
        // already detached
      }
      el.style.visibility = '';
      el.style.opacity = '';
      el.style.pointerEvents = '';
      el.style.clipPath = '';
      el.style.transform = '';
      el.style.animation = '';
    });
  };
}

export function runGenieRestore(
  el: HTMLElement | null,
  target: HTMLElement | null,
  appStill: boolean
) {
  if (!el || prefersReduced(appStill)) return;
  if (activeAnims.has(el)) return;
  activeAnims.add(el);

  const { dx, dy, dir } = getDelta(el, target);
  el.style.animation = 'none';
  el.style.visibility = 'visible';
  el.style.opacity = '1';
  el.style.pointerEvents = 'none';
  el.style.willChange = 'transform, clip-path, opacity';
  el.style.transformOrigin = 'center center';
  el.style.backfaceVisibility = 'hidden';
  pulseDockIcon(target, appStill);

  const anim = el.animate(
    [
      {
        clipPath: CLIP_SPOUT,
        transform: `translate3d(${dx}px, ${dy}px, 0px) scale(0.08, 0.12) skewY(${dir * 4}deg)`,
        opacity: 0,
      },
      {
        clipPath: CLIP_PINCH_2,
        transform: `translate3d(${dx * 0.56}px, ${dy * 0.48}px, 0px) scale(0.5, 0.56) skewY(${dir * 6}deg)`,
        opacity: 0.85,
        offset: 0.34,
      },
      {
        clipPath: CLIP_PINCH_1,
        transform: `translate3d(${dx * 0.14}px, ${dy * 0.1}px, 0px) scale(0.94, 0.96) skewY(${dir * 2}deg)`,
        opacity: 0.98,
        offset: 0.72,
      },
      {
        clipPath: CLIP_FULL,
        transform: 'translate3d(0px, 0px, 0px) scale(1, 1) skewY(0deg)',
        opacity: 1,
      },
    ],
    {
      duration: 380,
      easing: EASE_GENIE_OUT,
    }
  );

  anim.onfinish = () => {
    activeAnims.delete(el);
    el.style.willChange = 'auto';
    el.style.pointerEvents = '';
    el.style.clipPath = '';
    el.style.transform = '';
    el.style.animation = '';
  };
}
