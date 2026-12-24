import { commentTheme } from './comment-theme';
import { PAGE_EFFECTS } from '../consts';

const effects = Object.keys(PAGE_EFFECTS);
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
const systemLight = matchMedia('(prefers-color-scheme: light)');
const preferences = { theme: 'dark', effect: 'random', reduce: false };
const storageKey = 'nyan.preferences';
let previous;

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
  if (['system', 'light'].includes(saved.theme)) preferences.theme = saved.theme;
  if (saved.effect === 'none' || effects.includes(saved.effect)) preferences.effect = saved.effect;
  preferences.reduce = saved.reduce === true;
} catch {
  // 存储不可用时仍可在当前标签页调整设置。
}

export function reducedMotion() {
  return systemMotion.matches || preferences.reduce;
}

export function transitionsEnabled() {
  return preferences.effect !== 'none' && !reducedMotion();
}

function apply() {
  const root = document.documentElement;
  const { theme } = preferences;
  const light = theme === 'light' || (theme === 'system' && systemLight.matches);
  root.dataset.theme = light ? 'light' : 'dark';
  const comments = document.querySelector('.blog-page giscus-widget');
  if (comments) comments.setAttribute('theme', commentTheme(light));
  root.toggleAttribute('data-reduce-motion', reducedMotion());

  const settings = document.querySelector('#nav-settings');
  if (!settings) return;
  settings.querySelector(`input[name="theme"][value="${theme}"]`).checked = true;
  const effect = settings.querySelector('select');
  effect.value = preferences.effect;
  effect.disabled = reducedMotion();
  const toggle = settings.querySelector('[role="switch"]');
  toggle.checked = reducedMotion();
  toggle.disabled = systemMotion.matches;
  settings.querySelector('.motion-note').hidden = !systemMotion.matches;
}

function updateMotion() {
  apply();
  document.dispatchEvent(new Event('motionchange'));
}

systemMotion.addEventListener('change', updateMotion);
systemLight.addEventListener('change', apply);
document.addEventListener('astro:page-load', apply);
document.addEventListener('astro:after-swap', () => {
  apply();
  let effect = preferences.effect;
  if (effect === 'random') {
    const choices = effects.filter(name => name !== previous);
    effect = choices[Math.floor(Math.random() * choices.length)];
  }
  document.documentElement.dataset.effect = reducedMotion() ? 'none' : effect;
  previous = effect;
});

document.addEventListener('change', event => {
  const control = event.target;
  if (!(control instanceof Element) || !control.closest('#nav-settings')) return;
  if (control.name === 'theme') preferences.theme = control.value;
  if (control.name === 'effect') preferences.effect = control.value;
  if (control.name === 'reduce') {
    preferences.reduce = control.checked;
    updateMotion();
  } else {
    apply();
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(preferences));
  } catch {
    // 保留内存中的选择。
  }
});

apply();
