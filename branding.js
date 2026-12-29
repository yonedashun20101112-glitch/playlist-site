(() => {
  'use strict';
  const christmas = Date.parse('2026-11-21T00:00:00+09:00');
  const normal = Date.parse('2026-12-28T00:00:00+09:00');
  const newYear = Date.parse('2027-01-01T00:00:00+09:00');
  let timer;

  function apply() {
    clearTimeout(timer);
    const now = Date.now();
    const annual = now >= newYear;
    const holiday = now >= christmas && now < normal && !location.pathname.endsWith('/admin.html');
    const opening = annual ? 'dsl-2027-1024.png' : holiday ? 'DSL_Christmas.gif' : '';
    document.documentElement.classList.toggle('dsl-logo-opening-active', !!opening);

    function setAsset(el, attr, value) {
      if (!el) return;
      if (!el.hasAttribute('data-original-' + attr)) el.setAttribute('data-original-' + attr, el.getAttribute(attr) || '');
      const target = value || el.getAttribute('data-original-' + attr);
      if (target && el.getAttribute(attr) !== target) el.setAttribute(attr, target);
    }
    document.querySelectorAll('link[rel="icon"]').forEach(link => {
      const size = {'32x32':32, '192x192':192}[link.getAttribute('sizes')] || 512;
      setAsset(link, 'href', annual ? 'dsl-2027-' + size + '.png' : holiday ? opening : '');
      link.type = holiday ? 'image/gif' : 'image/png';
    });
    const touch = document.querySelector('link[rel="apple-touch-icon"]');
    setAsset(touch, 'href', annual ? 'dsl-2027-180.png' : holiday ? 'DSL_Christmas.png' : '');
    setAsset(touch, 'sizes', annual ? '180x180' : '');
    setAsset(document.querySelector('link[rel="manifest"]'), 'href', annual ? 'site-2027.webmanifest' : holiday ? 'site-christmas.webmanifest' : '');
    document.querySelectorAll('.brand-logo,.admin-brand img').forEach(img => setAsset(img, 'src', annual ? 'dsl-2027-192.png' : holiday ? opening : ''));
    const img = document.querySelector('.dsl-opening-logo');
    if (img && opening) {
      img.alt = annual ? 'DailySoundLog 2027' : 'DSL Christmas 2026';
      if (img.getAttribute('src') !== opening) img.src = opening;
    }
    const next = [christmas, normal, newYear].find(time => time > now);
    if (next) timer = setTimeout(apply, Math.min(next - now, 2147483647));
  }
  apply();
  document.addEventListener('DOMContentLoaded', apply);
  window.addEventListener('pageshow', apply);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); });
})();
