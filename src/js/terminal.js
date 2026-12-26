import { navigate } from 'astro:transitions/client';
import { redirects } from '../redirects.mjs';
import { setupSession } from './admin-session.js';

// Keep the detached dialog (including scrollback and draft) across ClientRouter swaps.
const terminal = document.createElement('dialog');
terminal.id = 'site-terminal';
terminal.setAttribute('aria-label', '终端');
terminal.innerHTML = `
  <div class="terminal-panel">
    <div class="terminal-history">
      <div role="log" aria-label="终端记录"></div>
      <div class="terminal-line">
        <span class="terminal-prompt"><span>guest@nyan.work</span>:<span>~</span>$ </span>
        <span class="terminal-field">
          <input aria-label="命令" autofocus autocomplete="off" autocapitalize="off" spellcheck="false">
          <span aria-hidden="true"></span>
        </span>
      </div>
    </div>
  </div>`;

const historyView = terminal.querySelector('.terminal-history');
const log = historyView.querySelector('[role="log"]');
const prompt = terminal.querySelector('.terminal-prompt');
const input = terminal.querySelector('input');
const mirror = input.nextElementSibling;
const commands = [];
let historyIndex = 0;
let draft = '';
let pendingPage;
const session = setupSession(prompt, message => {
  const line = document.createElement('div');
  line.textContent = message;
  log.append(line);
  scrollToLatest();
});

function scrollToLatest() {
  historyView.scrollTop = 0;
}

function closeTerminal() {
  if (!terminal.open) return;
  pendingPage?.abort();
  pendingPage = undefined;
  terminal.close();
  document.dispatchEvent(new Event('terminal:close'));
}

function openTerminal() {
  if (!terminal.isConnected) document.body.append(terminal);
  terminal.showModal();
  scrollToLatest();
  document.dispatchEvent(new Event('terminal:open'));
}

function reportError(command, message) {
  const error = document.createElement('div');
  error.textContent = `Nyash: ${command}: ${message}`;
  log.append(error);
  scrollToLatest();
}

async function openPage(path) {
  const url = URL.parse(path, location.origin);
  if (!url || url.origin !== location.origin || /^\/[\/\\]/.test(path)) {
    return reportError(path, 'invalid site path');
  }

  const target = new URL(redirects[url.pathname.replace(/\/$/, '')] ?? url.href, location.origin);
  if (target.origin !== location.origin) return reportError(path, 'invalid site path');
  const controller = new AbortController();
  pendingPage = controller;
  try {
    const response = await fetch(target, {
      method: 'HEAD', mode: 'same-origin', redirect: 'follow', signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    if (response.status !== 200) return reportError(path, `HTTP ${response.status}`);
    if (!response.headers.get('content-type')?.startsWith('text/html')) {
      return reportError(path, 'not an HTML page');
    }
    if (response.redirected) {
      const hash = target.hash;
      target.href = response.url;
      target.hash = hash;
    }
  } catch {
    if (!controller.signal.aborted) reportError(path, 'network error');
    return;
  } finally {
    if (pendingPage === controller) pendingPage = undefined;
  }
  closeTerminal();
  await navigate(target.href);
}

function recallCommand(direction) {
  const next = historyIndex + direction;
  if (next < 0 || next > commands.length) return;
  if (historyIndex === commands.length) draft = input.value;
  historyIndex = next;
  input.value = commands[next] ?? draft;
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
  input.scrollLeft = input.scrollWidth;
  updateCursor();
  scrollToLatest();
}

function submit() {
  if (pendingPage) return;
  const line = document.createElement('div');
  line.append(prompt.cloneNode(true), input.value);
  log.append(line);
  const command = input.value.trim();
  if (command) commands.push(input.value);
  historyIndex = commands.length;
  draft = '';
  input.value = '';
  updateCursor();
  scrollToLatest();
  if (session.command(command)) return;
  if (command.startsWith('/')) openPage(command);
  else if (command) reportError(command.split(/\s+/, 1)[0], 'command not found');
}

// Use the native caret for selections and edits in the middle of the line.
function updateCursor() {
  mirror.textContent = input.value;
  mirror.style.transform = `translateX(${-input.scrollLeft}px)`;
  input.classList.toggle('at-end', input.selectionStart === input.value.length);
}
input.addEventListener('input', updateCursor);
input.addEventListener('selectionchange', updateCursor);
input.addEventListener('scroll', updateCursor);
input.addEventListener('focus', updateCursor);
input.addEventListener('input', scrollToLatest);

terminal.addEventListener('click', event => {
  event.stopPropagation();
  if (event.target === terminal) closeTerminal();
  else if (window.getSelection()?.isCollapsed) input.focus({ preventScroll: true });
});
terminal.addEventListener('cancel', event => {
  event.preventDefault();
  closeTerminal();
});

// Capture before the hub, sidebar and game handle the same keystroke.
window.addEventListener('keydown', event => {
  const toggle = event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey
    && event.key.toLowerCase() === 'k';
  if (!terminal.open && !toggle) return;
  event.stopImmediatePropagation();
  if (session.modal) {
    if (toggle) event.preventDefault();
    return;
  }
  if (event.isComposing || event.keyCode === 229) return;
  if (toggle || event.key === 'Escape') {
    event.preventDefault();
    if (!event.repeat) terminal.open ? closeTerminal() : openTerminal();
  } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown')
    && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    event.preventDefault();
    recallCommand(event.key === 'ArrowUp' ? -1 : 1);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (!event.repeat) submit();
  } else if (event.key === 'Tab') {
    event.preventDefault();
    input.focus();
  }
}, true);

document.addEventListener('astro:before-swap', () => {
  closeTerminal();
  terminal.remove();
});
