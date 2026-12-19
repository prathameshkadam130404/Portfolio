import { pins } from './pins.mjs';
import { stops, order } from './layout.mjs';
const N = order.length;

// Keep page navigation and the still edition available independently of WebGL.
export function mount() {
  const wall = document.querySelector('.workroom'),
    img = wall.querySelector('img'),
    sources = wall.querySelectorAll('source');
  const blocks = Array.from(document.querySelectorAll('[data-shot]'));
  const root = document.documentElement;
  const targets = pins(document.querySelector('.sheet-targets'));
  const reduced = matchMedia('(prefers-reduced-motion:reduce)');
  const pause = document.querySelector('#pause'),
    hoverLabel = document.querySelector('.point-at');
  const articles = Array.from(document.querySelectorAll('[data-index]'));
  const links = articles.map((el) => el.querySelector('.action'));
  let paused = false,
    view = null,
    lastStill = 'home',
    pos = 0,
    waiting = 0;
  function still() {
    targets.still(Math.round(pos));
    const key = stops[Math.round(pos)];
    if (key === lastStill) return;
    lastStill = key;
    img.classList.toggle('focused', key !== 'home');
    for (const source of sources) {
      const suffix = source.hasAttribute('data-intro') && key !== 'home' ? '' : source.dataset.suffix;
      source.srcset = wall.dataset.root + key + suffix + '.webp';
    }
    img.src = wall.dataset.root + key + '.webp';
  }
  function measure() {
    waiting = 0;
    const height = window.innerHeight;
    const top = blocks.map((b) => b.getBoundingClientRect().top);
    let i = 0;
    while (i < blocks.length - 1 && top[i + 1] <= 0) i++;
    const start = Math.min(0, top[i] + blocks[i].offsetHeight - height);
    let fraction = 0;
    if (i + 1 < blocks.length) {
      const extent = Math.max(1, top[i + 1] - start);
      fraction = Math.max(0, Math.min(1, (-start / extent - 0.06) / 0.86));
    }
    pos = i + fraction;
    root.classList.toggle('off-cover', top[0] < -height * 0.1);
    document.body.classList.remove('over-print');
    hoverLabel.hidden = true;
    if (view) view.go(pos);
    else still();
  }
  function queue() {
    if (!waiting) waiting = requestAnimationFrame(measure);
  }
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  window.addEventListener('pageshow', queue);
  const observer = new ResizeObserver(queue);
  for (const b of blocks) observer.observe(b);
  function pauseState() {
    root.classList.toggle('paused', paused);
    pause.setAttribute('aria-pressed', String(paused));
    pause.textContent = paused ? 'Resume motion' : 'Pause motion';
    view?.pause(paused);
  }
  pause.addEventListener('click', () => {
    paused = !paused;
    pauseState();
  });
  function fallback() {
    root.classList.remove('live');
    pause.hidden = true;
    view = null;
    hoverLabel.hidden = true;
    document.body.classList.remove('over-print');
    still();
  }
  function launch() {
    view?.dispose();
    fallback();
    if (reduced.matches || !window.WebGL2RenderingContext) return;
    const token = ++generation;
    import('./runtime.mjs')
      .then(async (mod) => {
        if (token !== generation || reduced.matches) return;
        const api = await mod.start(
          wall,
          matchMedia('(max-width:760px)'),
          articles,
          pos,
          fallback,
          targets.place,
        );
        if (token !== generation || reduced.matches) {
          api.dispose();
          return;
        }
        view = api;
        pauseState();
        view.go(pos);
        pause.hidden = false;
        root.classList.add('live');
      })
      .catch((err) => {
        console.warn('Using still views of the workbench.', err);
        fallback();
      });
  }
  let generation = 0;
  measure();
  launch();
  reduced.addEventListener('change', () => {
    generation++;
    launch();
  });
  wall.querySelector('canvas').addEventListener('webglcontextrestored', launch);
  function hit(e) {
    const sheet = e.target.closest('[data-print]');
    if (sheet) return articles.findIndex((el) => el.dataset.index === sheet.dataset.print);
    if (
      !view ||
      document.querySelector('dialog[open]') ||
      e.target.closest('a,button,dialog,summary,details,.spread,.compass-bar,.signature')
    )
      return -1;
    return view.pick(e.clientX, e.clientY);
  }
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      const action = e.target.closest('.launch');
      if (action) {
        view?.hover(links.indexOf(action), e.clientX, e.clientY);
        hoverLabel.hidden = true;
        document.body.classList.remove('over-print');
        return;
      }
      const i = hit(e);
      view?.hover(i, e.clientX, e.clientY);
      document.body.classList.toggle('over-print', i >= 0);
      hoverLabel.hidden = i < 0 || (pos > 0.2 && !e.target.closest('[data-print]'));
      if (!hoverLabel.hidden) {
        hoverLabel.textContent =
          'Open ' +
          (i >= N ? ['Research', 'About', 'Contact'][i - N] : articles[i].querySelector('h2').textContent) +
          ' ↗';
        hoverLabel.style.left =
          Math.max(8, Math.min(innerWidth - hoverLabel.offsetWidth - 18, e.clientX + 19)) + 'px';
        hoverLabel.style.top = Math.min(innerHeight - 56, e.clientY + 16) + 'px';
      }
    },
    { passive: true },
  );
  document.addEventListener('pointerleave', () => {
    hoverLabel.hidden = true;
    document.body.classList.remove('over-print');
    view?.hover(-1, innerWidth / 2, innerHeight / 2);
  });
  let down = null;
  window.addEventListener(
    'pointerdown',
    (e) => {
      down = [e.clientX, e.clientY];
    },
    { passive: true },
  );
  window.addEventListener('pointercancel', () => {
    down = null;
  });
  window.addEventListener('click', (e) => {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.target.closest('a') ||
      !down ||
      Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 10
    )
      return;
    const i = hit(e);
    if (i < 0) return;
    e.preventDefault();
    if (i >= N) {
      document.querySelector('.compass-bar a[href="#' + stops[i + 1] + '"]')?.click();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.shiftKey) window.open(links[i].href, '_blank', 'noopener');
    else links[i].click();
  });
  for (const link of document.querySelectorAll('a[data-visit]')) {
    const target = articles.findIndex((el) => el.dataset.shot === link.dataset.visit);
    const highlight = () => view?.hover(target, innerWidth / 2, innerHeight / 2);
    const clear = () => view?.hover(-1, innerWidth / 2, innerHeight / 2);
    link.addEventListener('focus', highlight);
    link.addEventListener('blur', clear);
    link.addEventListener('click', (e) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        !view ||
        paused
      )
        return;
      if (target < 0) return;
      e.preventDefault();
      view.enter(target);
      const release = () => {
        view?.enter(-1);
        window.removeEventListener('pageshow', release);
      };
      window.addEventListener('pageshow', release);
      setTimeout(() => location.assign(link.getAttribute('href')), 310);
    });
  }
}
