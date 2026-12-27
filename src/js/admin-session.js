import { reducedMotion } from './preferences.js';

const dialog = document.createElement('dialog');
dialog.id = 'nyan-auth';
dialog.setAttribute('aria-labelledby', 'auth-title');
dialog.innerHTML = `
  <h2 id="auth-title">Authentication</h2>
  <div class="auth-digits">
    <input id="auth-otp" type="text" inputmode="numeric" autocomplete="one-time-code" spellcheck="false"
      aria-label="TOTP code" aria-describedby="auth-status" autofocus>
    ${'<span aria-hidden="true"></span>'.repeat(6)}
  </div>
  <div id="auth-status" role="status"></div>
  <button type="button">[ Cancel ]</button>`;

const otp = dialog.querySelector('input');
const cells = dialog.querySelectorAll('span');
const status = dialog.querySelector('[role=status]');
const cancel = dialog.querySelector('button');
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('nyan-auth') : null;

async function api(action, body) {
  const response = await fetch('/api/auth/' + action, {
    mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error();
  const data = await response.json();
  if (response.ok && typeof data.authenticated !== 'boolean') throw new Error();
  return { ...data, status: response.status };
}

export function setupSession(prompt, print) {
  let authenticated = false;
  let version = 0;
  let busy = false;
  let nextRenew = 0;
  let countdown;
  let deadline = 0;

  function render(active) {
    authenticated = active;
    prompt.firstElementChild.textContent = active ? 'root@nyan.work' : 'guest@nyan.work';
    prompt.lastChild.textContent = active ? '# ' : '$ ';
    const profile = document.getElementById('nav-admin');
    if (!profile) return;
    const button = profile.querySelector('#nav-logout');
    if (!active && document.activeElement === button) {
      document.getElementById('nav-toggle')?.focus({ preventScroll: true });
    }
    profile.hidden = !active;
    button.onclick = () => logout(false, button);
    if (!active) button.textContent = '登出';
  }

  async function refresh(renew = false) {
    if (busy) return;
    const current = ++version;
    try {
      const result = renew ? await api('renew', {}) : await api('session');
      if (current === version) render(result.authenticated === true);
    } catch {
      if (current === version) render(false);
    }
  }

  function activity(event) {
    if (!event.isTrusted || !authenticated || document.hidden || busy || Date.now() < nextRenew ||
        event.target?.id === 'nav-logout') return;
    nextRenew = Date.now() + 60000;
    refresh(true);
  }
  for (const event of ['pointerdown', 'keydown', 'wheel']) {
    window.addEventListener(event, activity, { capture: true, passive: true });
  }

  const check = () => refresh();
  channel?.addEventListener('message', check);
  document.addEventListener('terminal:open', check);
  document.addEventListener('sidebar:open', check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  window.addEventListener('pageshow', e => { if (e.persisted) check(); });
  document.addEventListener('astro:after-swap', check);
  check();

  let shuffleFrame;
  let lastTick = -1;
  function shuffleDigits(now) {
    shuffleFrame = requestAnimationFrame(shuffleDigits);
    const tick = Math.floor(now * 24 / 1000);
    if (tick === lastTick) return;
    lastTick = tick;
    for (let i = otp.value.length; i < cells.length; i++) {
      const cell = cells[i];
      const previous = Number(cell.dataset.random ?? 0);
      cell.dataset.random = (previous + 1 + Math.floor(Math.random() * 9)) % 10;
    }
  }

  function draw() {
    cancelAnimationFrame(shuffleFrame);
    const shuffle = dialog.open && !document.hidden && !otp.disabled && !otp.readOnly &&
      otp.value.length < cells.length && !reducedMotion();
    const index = Math.min(otp.selectionStart ?? 0, 5);
    cells.forEach((cell, i) => {
      const digit = otp.value[i] ?? '';
      cell.dataset.digit = digit;
      cell.style.setProperty('--index', i);
      if (!shuffle || digit) cell.removeAttribute('data-random');
      cell.classList.toggle('current', i === index);
    });
    if (shuffle) shuffleFrame = requestAnimationFrame(shuffleDigits);
  }
  document.addEventListener('motionchange', draw);
  document.addEventListener('visibilitychange', draw);

  let errorTimer;
  function clearResult() {
    clearTimeout(errorTimer);
    delete dialog.dataset.result;
  }

  function close() {
    clearInterval(countdown);
    otp.value = '';
    dialog.close();
    clearResult();
    draw();
    dialog.remove();
  }

  function cooldown() {
    const seconds = Math.ceil((deadline - Date.now()) / 1000);
    otp.disabled = seconds > 0;
    draw();
    status.textContent = seconds > 0 ? `Retry in ${seconds}s` : '';
    if (seconds <= 0) {
      clearInterval(countdown);
      clearResult();
      otp.focus();
    }
  }

  async function authenticate(code) {
    busy = true;
    version++;
    otp.readOnly = cancel.disabled = true;
    status.textContent = 'Verifying...';
    const result = await api('login', { code }).catch(() => ({}));
    otp.value = '';
    if (result.authenticated) {
      render(true);
      channel?.postMessage('changed');
      if (dialog.open) {
        dialog.dataset.result = 'success';
        status.textContent = 'Verified';
        draw();
        await new Promise(resolve => setTimeout(resolve, reducedMotion() ? 650 : 1100));
        if (dialog.open) {
          close();
          print('Authentication successful.');
        }
      }
    }
    busy = false;
    otp.readOnly = cancel.disabled = false;
    if (result.authenticated) return;
    if (dialog.open) {
      dialog.dataset.result = 'error';
      errorTimer = setTimeout(clearResult, 350);
    }
    if (result.status === 429) {
      deadline = Date.now() + result.retryAfter * 1000;
      if (dialog.open) {
        cooldown();
        countdown = setInterval(cooldown, 1000);
      }
    } else {
      draw();
      status.textContent = result.status === 401 ? 'Invalid or expired code.' : 'Authentication unavailable.';
      if (dialog.open) otp.focus();
    }
  }

  // One native control keeps mobile autofill, paste and backspace consistent across all six cells.
  otp.addEventListener('input', () => {
    if (busy) return;
    clearResult();
    const digits = otp.value.replace(/\D/g, '');
    if (digits.length > 6) {
      otp.value = '';
      status.textContent = 'Enter six digits.';
      draw();
      return;
    }
    if (digits !== otp.value) otp.value = digits;
    status.textContent = '';
    draw();
    if (otp.value.length === 6) authenticate(otp.value);
  });
  otp.addEventListener('selectionchange', draw);
  otp.addEventListener('click', () => {
    otp.setSelectionRange(otp.value.length, otp.value.length);
    draw();
  });
  dialog.addEventListener('click', e => e.stopPropagation());
  dialog.addEventListener('cancel', e => {
    e.preventDefault();
    if (!busy) close();
  });
  cancel.addEventListener('click', close);
  document.addEventListener('astro:before-swap', close);

  async function logout(all, button) {
    if (busy) return;
    busy = true;
    version++;
    if (button) {
      button.setAttribute('aria-disabled', 'true');
      button.textContent = '登出中';
    }
    try {
      const result = await api('logout', { all });
      if (result.authenticated !== false) throw new Error();
      render(false);
      channel?.postMessage('changed');
      if (!button) print(result.status === 401 ? 'Session expired. Sign in to log out all devices.' : 'logout');
    } catch {
      if (button) button.textContent = '重试登出';
      else print('Logout failed. Please retry.');
    } finally {
      button?.removeAttribute('aria-disabled');
      busy = false;
    }
  }

  return {
    get modal() { return dialog.open; },
    command(value) {
      if (!['sudo su', 'exit', 'logout --all'].includes(value)) return false;
      if (busy) return true;
      if (value === 'sudo su') {
        if (authenticated) print('Already logged in.');
        else {
          document.body.append(dialog);
          dialog.showModal();
          cooldown();
          if (otp.disabled) countdown = setInterval(cooldown, 1000);
        }
      } else logout(value === 'logout --all');
      return true;
    },
  };
}
