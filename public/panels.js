// The side panels around the editor: drag the bar to change the width, or fold a panel away.
// Widths and folding are remembered in this browser.

const KEY = 'containereditor.v1.panels';
const MIN = 220;
const MAX_SHARE = 0.45; // of the window, so the editor keeps room
const STEP = 24;

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch (e) {
    console.warn('[PANELS] not readable:', e.message);
    return {};
  }
}

export function attachPanels(main, t) {
  const saved = read();
  const sides = ['left', 'right'].map((side) => ({
    side,
    panel: main.querySelector(side === 'left' ? '#left' : '#side'),
    width: Number.isFinite(saved[side]?.width) ? saved[side].width : null,
    folded: saved[side]?.folded === true,
  }));

  const remember = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(sides.map((s) => [s.side, { width: s.width, folded: s.folded }]))));
    } catch (e) {
      console.warn('[PANELS] not saved:', e.message);
    }
  };
  const clamp = (px) => Math.round(Math.min(Math.max(px, MIN), Math.max(MIN, window.innerWidth * MAX_SHARE)));

  function apply(s) {
    if (s.folded) main.style.setProperty(`--${s.side}-width`, '0px');
    else if (s.width) main.style.setProperty(`--${s.side}-width`, `${clamp(s.width)}px`);
    else main.style.removeProperty(`--${s.side}-width`);
    main.classList.toggle(`${s.side}-folded`, s.folded);
    s.toggle.textContent = (s.side === 'left') === s.folded ? '›' : '‹';
    s.toggle.setAttribute('aria-expanded', String(!s.folded));
  }

  for (const s of sides) {
    s.bar = document.createElement('div');
    s.bar.className = `splitter ${s.side}`;
    s.bar.tabIndex = 0;
    s.bar.setAttribute('role', 'separator');
    s.bar.setAttribute('aria-orientation', 'vertical');
    s.toggle = document.createElement('button');
    s.toggle.type = 'button';
    s.bar.append(s.toggle);
    main.append(s.bar);

    const set = (width) => { s.folded = false; s.width = clamp(width); apply(s); };
    const fold = () => { s.folded = !s.folded; apply(s); remember(); };
    s.toggle.addEventListener('click', fold);
    s.toggle.addEventListener('pointerdown', (e) => e.stopPropagation());
    s.bar.addEventListener('dblclick', (e) => { if (e.target !== s.toggle) { s.width = null; s.folded = false; apply(s); remember(); } });
    s.bar.addEventListener('keydown', (e) => {
      if (e.target !== s.bar) return;
      const towards = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (towards) set(s.panel.getBoundingClientRect().width + towards * STEP * (s.side === 'left' ? 1 : -1));
      else if (e.key === 'Enter' || e.key === ' ') s.folded = !s.folded;
      else return;
      e.preventDefault();
      apply(s);
      remember();
    });
    s.bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      s.bar.setPointerCapture(e.pointerId);
      document.body.classList.add('resizing');
      const box = main.getBoundingClientRect();
      const move = (event) => set(s.side === 'left' ? event.clientX - box.left : box.right - event.clientX);
      const stop = () => {
        s.bar.removeEventListener('pointermove', move);
        document.body.classList.remove('resizing');
        remember();
      };
      s.bar.addEventListener('pointermove', move);
      s.bar.addEventListener('pointerup', stop, { once: true });
      s.bar.addEventListener('pointercancel', stop, { once: true });
    });
    apply(s);
  }

  /** Names for screen readers and tooltips, in the current language. */
  return function relabel() {
    for (const s of sides) {
      const name = t(`panel.${s.side}`);
      s.bar.setAttribute('aria-label', name);
      s.bar.title = t('panel.hint');
      s.toggle.setAttribute('aria-label', name);
      s.toggle.title = name;
    }
  };
}
