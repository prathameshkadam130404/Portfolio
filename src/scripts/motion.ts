/**
 * Motion core: one GSAP + Lenis setup for the whole document.
 *
 * The markup without JS (or with reduced motion) is the Print Edition:
 * everything registered, drawn and visible. Motion is layered on only inside
 * gsap.matchMedia('(prefers-reduced-motion: no-preference)'), so a user who turns
 * reduced motion on mid-visit gets every tween and ScrollTrigger reverted.
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

const MOTION_OK = '(prefers-reduced-motion: no-preference)';
const mm = gsap.matchMedia();
let lenis: Lenis | null = null;

/** Two clocks. Drawn things move on twos (12 fps); reading things move smoothly. */
export const FPS_TWOS = 12;

/** Duration + stepped ease for an element that should feel drawn, not tweened. */
export function twos(seconds: number) {
  const frames = Math.max(1, Math.round(seconds * FPS_TWOS));
  return { duration: frames / FPS_TWOS, ease: `steps(${frames})` };
}

/** Smooth ease for reading content. */
export const read = { duration: 0.32, ease: 'power3.out' };

/**
 * Run a motion setup only when motion is allowed. Anything created inside
 * (tweens, timelines, ScrollTriggers) is reverted automatically when the user's
 * preference changes. Return a function for any extra cleanup.
 */
export function withMotion(setup: () => void | (() => void)) {
  mm.add(MOTION_OK, () => setup());
}

export function getLenis() {
  return lenis;
}

// Global setup: smooth scroll slaved to GSAP's ticker so ScrollTrigger and
// Lenis share one clock (no tearing on pinned sections).
withMotion(() => {
  document.documentElement.classList.add('motion');
  const instance = new Lenis({ lerp: 0.12, wheelMultiplier: 1 });
  lenis = instance;
  instance.on('scroll', ScrollTrigger.update);
  const tick = (time: number) => instance.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);

  // In-page anchors go through Lenis so they ease instead of jumping.
  const onClick = (e: MouseEvent) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (!a) return;
    const target = document.querySelector(a.getAttribute('href')!);
    if (!target) return;
    e.preventDefault();
    instance.scrollTo(target as HTMLElement, { offset: -16 });
    (target as HTMLElement).focus?.({ preventScroll: true });
  };
  document.addEventListener('click', onClick);

  return () => {
    document.removeEventListener('click', onClick);
    gsap.ticker.remove(tick);
    instance.destroy();
    lenis = null;
    document.documentElement.classList.remove('motion');
  };
});

export { gsap, ScrollTrigger };
