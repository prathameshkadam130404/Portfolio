/**
 * Page wiring shared by every journey page (docs/3D-JOURNEYS.md section 11.6): caption cards, the
 * stage rail, the free area the camera centres on, the scroll trigger and the Print Edition still.
 *
 * Markup contract (see src/pages/lab/acr.astro): a `[data-journey]` section holding `[data-canvas]`,
 * `[data-tags]`, `nav.rail` with `[data-rail=i]` buttons and `li[data-card=i]` cards. A card with
 * `data-variant` shows only when the page's current variant matches (a route, a band, over or under).
 */
import { withMotion, ScrollTrigger, getLenis } from '../../scripts/motion';
import type { Safe } from './engine';

export interface JourneyLike {
  setProgress(p: number): void;
  setSafe(s: Safe): void;
  still(p: number): void;
  start(): void;
  stop(): void;
  resize(): void;
}

export function mountJourney<J extends JourneyLike>(o: {
  section: HTMLElement;
  create: (args: { canvas: HTMLCanvasElement; tags: HTMLElement | null; onStage: (stage: number) => void }) => Promise<J>;
  stillAt: (stage: number) => number;
  /** The stage the Print Edition still shows. */
  printStage: number;
  /** Index of the last stage that has a card (the closing pull-back keeps it). */
  lastCard: number;
  variant?: () => string;
  onShow?: (stage: number) => void;
  name: string;
}) {
  const { section } = o;
  const canvas = section.querySelector<HTMLCanvasElement>('[data-canvas]')!;
  const cards = [...section.querySelectorAll<HTMLElement>('[data-card]')];
  const rail = [...section.querySelectorAll<HTMLButtonElement>('[data-rail]')];
  const railEl = section.querySelector<HTMLElement>('.rail');
  const mast = document.querySelector<HTMLElement>('.masthead');
  let current = 0;
  let journey: J | null = null;

  // the free area of the canvas: below the masthead (and the rail on phones), clear of the caption card
  const computeSafe = (): Safe => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!document.documentElement.classList.contains('motion')) return { top: 0, bottom: h, left: 0, right: w };
    const card = cards.find((c) => c.classList.contains('is-current'));
    const mastH = mast?.getBoundingClientRect().height ?? 0;
    if (w <= 640) {
      const top = railEl ? railEl.offsetTop + railEl.offsetHeight + 8 : mastH;
      return { top, bottom: card ? card.offsetTop - 8 : h, left: 0, right: w };
    }
    return {
      top: mastH + 8,
      bottom: h - 8,
      left: card ? card.offsetLeft + card.offsetWidth + 12 : 0,
      right: railEl ? railEl.offsetLeft - 16 : w,
    };
  };
  const syncSafe = () => journey?.setSafe(computeSafe());

  const show = () => {
    const s = Math.min(current, o.lastCard);
    const v = o.variant?.();
    for (const card of cards) {
      const on = Number(card.dataset.card) === s && (!card.dataset.variant || card.dataset.variant === v);
      card.classList.toggle('is-current', on);
    }
    rail.forEach((b, i) => {
      b.classList.toggle('is-current', i === s);
      b.classList.toggle('is-done', i < s);
      if (i === s) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    o.onShow?.(s);
    syncSafe();
  };
  show();

  const progressToY = (p: number) => section.offsetTop + p * (section.offsetHeight - window.innerHeight);
  const ready = o
    .create({
      canvas,
      tags: section.querySelector<HTMLElement>('[data-tags]'),
      onStage: (stage) => {
        if (stage !== current) {
          current = stage;
          show();
        }
      },
    })
    .then((j) => {
      journey = j;
      j.setSafe(computeSafe());
      j.still(o.stillAt(o.printStage)); // Print Edition first
      new ResizeObserver(() => {
        j.resize();
        syncSafe();
      }).observe(canvas);
      withMotion(() => {
        const st = ScrollTrigger.create({
          trigger: section,
          start: 'top top',
          end: 'bottom bottom',
          onUpdate: (self) => j.setProgress(self.progress),
        });
        const onRail = (e: Event) => {
          const i = Number((e.currentTarget as HTMLElement).dataset.rail);
          const y = progressToY(o.stillAt(i));
          const lenis = getLenis();
          if (lenis) lenis.scrollTo(y);
          else window.scrollTo({ top: y });
        };
        rail.forEach((b) => b.addEventListener('click', onRail));
        j.setProgress(st.progress);
        syncSafe();
        j.start();
        return () => {
          rail.forEach((b) => b.removeEventListener('click', onRail));
          st.kill();
          j.stop();
          j.still(o.stillAt(o.printStage));
        };
      });
      return j;
    })
    .catch((err) => {
      console.error(`[${o.name} journey]`, err);
      return null;
    });

  return {
    /** Re-show cards after the page's variant changed. */
    refresh: show,
    ready,
  };
}
