document.addEventListener('astro:page-load', () => {
  const labels = document.querySelectorAll('[data-views]');
  const total = document.querySelector('[data-column-total]');
  const entries = document.querySelectorAll('[data-column-path]');
  if ((!labels.length && !total) || location.hostname !== 'nyan.work') return;
  const path = document.querySelector('[data-count-read]')?.dataset.views;
  const endpoint = '/api/views' + (path ? '?path=' + encodeURIComponent(path) : '');
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  document.addEventListener('astro:before-swap', () => {
    clearTimeout(timer);
    controller.abort();
  }, { once: true });

  async function update(increment = false) {
    try {
      const response = await fetch(endpoint, {
        signal,
        ...(increment && { method: 'POST', headers: { 'X-Read': '1' } })
      });
      if (!response.ok) return false;
      const counts = await response.json();
      if (total && !signal.aborted) {
        const values = Array.from(entries, entry => counts[entry.dataset.columnPath] ?? 0);
        if (values.every(Number.isSafeInteger)) {
          total.textContent = ' · 累计 ' + values.reduce((sum, value) => sum + value, 0) + ' 阅读';
          total.hidden = false;
        }
      }
      for (const label of labels) {
        const count = counts[label.dataset.views] ?? 0;
        if (!Number.isSafeInteger(count)) continue;
        // A slow initial GET must not overwrite a newer POST result.
        if (!increment && !label.hidden) continue;
        label.textContent = (label.previousSibling ? ' · ' : '') + count + ' 阅读';
        label.hidden = false;
      }
      return true;
    } catch {
      return false;
    }
  }

  update();
  if (!path) return;
  const key = 'nyan.read:' + path;
  async function record() {
    if (signal.aborted || document.hidden) return;
    try {
      if (Date.now() - Number(localStorage.getItem(key)) < 30 * 60 * 1000) return;
    } catch { /* Storage may be disabled. */ }
    if (await update(true)) {
      try { localStorage.setItem(key, String(Date.now())); } catch {}
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(() => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', schedule);
      // Serialize simultaneous reads in multiple tabs where supported.
      if (navigator.locks) navigator.locks.request(key, record);
      else record();
    }, 5000);
  }
  document.addEventListener('visibilitychange', schedule, { signal });
  schedule();
});
