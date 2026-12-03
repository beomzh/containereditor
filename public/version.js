// The version of the running editor next to its name, with the time it started as a tooltip.

export function attachVersion(element, t) {
  let info = null;
  const draw = () => {
    if (!info) return;
    element.textContent = `v${info.version}`;
    element.title = t('ui.started', { time: new Date(info.started).toLocaleString() });
  };
  fetch('/api/version').then((res) => res.json()).then((answer) => { info = answer; draw(); })
    .catch((e) => console.warn('[VERSION] not available:', e.message));
  return draw;
}
