// Light / dark / follow the system. A classic script in <head>, so the page does not flash.
(function theme() {
  const KEY = 'containereditor.v1.theme';
  const read = () => {
    try {
      return localStorage.getItem(KEY);
    } catch (e) {
      console.warn('[THEME] not readable:', e.message);
      return null;
    }
  };
  const apply = (value) => {
    if (value === 'light' || value === 'dark') document.documentElement.dataset.theme = value;
    else delete document.documentElement.dataset.theme;
  };
  apply(read());
  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('theme');
    if (!select) return;
    select.value = ['light', 'dark'].includes(read()) ? read() : 'auto';
    select.addEventListener('change', () => {
      apply(select.value);
      try {
        localStorage.setItem(KEY, select.value);
      } catch (e) {
        console.warn('[THEME] not saved:', e.message);
      }
    });
  });
  // The other page may be open in another tab.
  window.addEventListener('storage', (e) => { if (e.key === KEY) apply(e.newValue); });
}());
