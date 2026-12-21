import { reducedMotion } from './preferences.js';
// Astro keeps this module alive across client-side navigations until a full reload.
const played = new Set();
const introSpeed = 1.5;
const topics = [
  '生物学', '计算机科学', '猫猫踩奶', '天体物理学', '相对论', '量子物理', '猫爪肉垫',
  '光合作用', '晒太阳', '递归', '引力波', '呼噜声', '时空曲率', '量子纠缠',
  '线粒体', '猫薄荷', '图灵机', '中子星', '洛伦兹变换', '飞机耳', '波粒二象性',
  '基因表达', '神经网络', '橘猫', '暗物质', '事件视界', '量子隧穿', '猫猫钻箱',
  '细胞分裂', '编译原理', '键盘上的猫', '白矮星', '时间膨胀', '凌晨跑酷', '薛定谔的猫',
];

// A slash is a possible commit, not a mandatory break between words.
function* phrases(text, spelling) {
  const parts = spelling.split('/');
  let syllables = [];
  let start = 0;
  for (const [index, part] of parts.entries()) {
    syllables.push(...part.split("'"));
    if (index < parts.length - 1 && Math.random() < 0.6) continue;
    const end = start + syllables.length;
    yield [text.slice(start, end), syllables];
    start = end;
    syllables = [];
  }
}

function* inputSteps(words) {
  let committed = '';
  for (const [word, pinyin] of words) {
    if (word.startsWith('[[')) {
      yield [committed, '', 300 * introSpeed];
      committed += word;
      yield [committed, '', 200 * introSpeed];
      continue;
    }
    if (!pinyin) {
      for (const letter of word) {
        committed += letter;
        yield [committed, '', letter === '，' ? 230 + Math.random() * 180 : 95];
      }
      continue;
    }

    for (const [text, syllables] of phrases(word, pinyin)) {
      // Longer phrases are easier to predict. Spell the uncommon name in full.
      const last = syllables.length - 1;
      if (last > 0 && text !== '洛濔' && Math.random() < (last >= 2 ? 0.7 : 0.35)) {
        const tail = syllables[last];
        const initial = tail.match(/^(?:[zcs]h|[bpmfdtnlgkhjqxzcsryw])/);
        if (initial) syllables[last] = initial[0];
      }

      const pace = 32 + Math.random() * 24;
      let composing = '';
      for (const syllable of syllables) {
        if (composing) composing += "'";
        for (const letter of syllable) {
          composing += letter;
          yield [committed, composing, pace + Math.random() * 25];
        }
      }
      yield [committed, composing, 90 + Math.random() * 110];
      committed += text;
      yield [committed, '', 65 + Math.random() * 90];
    }
  }
}

function* lineSteps(line) {
  yield* inputSteps(JSON.parse(line.dataset.words));
  const aside = line.querySelector('.intro-text .aside');
  if (aside) {
    for (const step of inputSteps([[aside.textContent, aside.dataset.pinyin]])) {
      yield [...step, true];
    }
  }
}

document.addEventListener('astro:page-load', () => {
  const button = document.getElementById('more_btn');
  if (!button) return;
  const panel = document.getElementById('more_container');
  const info = document.getElementById('more_info_content');
  const track = info.querySelector('.info-track');
  const lines = [...track.querySelectorAll('.info-line')];
  const links = [...panel.querySelectorAll('.more_menu a')];
  const hello = document.querySelector('.hello');
  const desktop = matchMedia('(hover: hover) and (pointer: fine)');
  const controller = new AbortController();
  const { signal } = controller;
  let timer, hoverTimer, topicTimer, frame;
  let topicIndex = 0;
  let current = 0;
  let lastSlot = 0;
  const pending = new Map();

  function updateTopics() {
    clearInterval(topicTimer);
    const line = lines[current];
    const topic = line.querySelector('.intro-text .topic');
    const preview = line.querySelector('.committed .topic');
    if (!topic || panel.inert || document.hidden || reducedMotion()) return;
    if (line.classList.contains('typing') && !preview) return;
    topicTimer = setInterval(() => {
      topicIndex = (topicIndex + 1) % topics.length;
      topic.textContent = `[[${topics[topicIndex]}]]`;
      if (preview) preview.textContent = topic.textContent;
    }, 60);
  }

  function finishLine() {
    clearTimeout(timer);
    pending.delete(current);
    played.add(current);
    lines[current].classList.remove('typing');
    updateTopics();
  }

  function showLine(index) {
    clearInterval(topicTimer);
    clearTimeout(timer);
    lines[current].setAttribute('aria-hidden', 'true');
    lines[current].inert = true;
    current = index;
    const line = lines[index];
    if (!line.dataset.slot) {
      line.dataset.slot = String(index === 0 ? 0 : ++lastSlot);
      line.style.setProperty('--slot', line.dataset.slot);
    }
    track.style.setProperty('--active', line.dataset.slot);
    line.setAttribute('aria-hidden', 'false');
    line.inert = false;
    if (played.has(index) || reducedMotion()) return finishLine();

    // Keep each unfinished composition at its current keystroke.
    if (!pending.has(index)) pending.set(index, lineSteps(line));
    const steps = pending.get(index);
    const committed = line.querySelector('.committed');
    const pinyin = line.querySelector('.pinyin');
    line.classList.add('typing');
    if (committed.querySelector('.topic')) updateTopics();
    timer = setTimeout(function advance() {
      const step = steps.next();
      if (step.done) return finishLine();
      const [text, composing, delay, isAside] = step.value;
      const marker = text.match(/\[\[.+?\]\]/);
      if (isAside) {
        let aside = line.querySelector('.intro-preview .aside');
        if (!aside) {
          aside = document.createElement('small');
          aside.className = 'aside';
          committed.after(aside);
          aside.append(document.createTextNode(''), pinyin);
        }
        aside.firstChild.data = text;
      } else if (marker) {
        // Paste the entire token once; later keystrokes only change its suffix.
        if (!committed.querySelector('.topic')) {
          const token = line.querySelector('.intro-text .topic').cloneNode(true);
          token.tabIndex = -1;
          committed.replaceChildren(text.slice(0, marker.index), token, document.createTextNode(''));
          updateTopics();
        }
        committed.lastChild.data = text.slice(marker.index + marker[0].length);
      } else {
        committed.textContent = text;
      }
      pinyin.textContent = composing;
      timer = setTimeout(advance, delay / introSpeed);
    }, index === 0 ? 550 / introSpeed : 240);
  }

  function schedule(index) {
    clearTimeout(hoverTimer);
    if (panel.inert || current === index) return;
    const delay = index === 0 ? 140 : played.has(index) ? 0 : 450;
    hoverTimer = setTimeout(() => {
      if (current === 0) finishLine();
      showLine(index);
    }, delay);
  }

  const topicLink = track.querySelector('.topic');
  topicLink.addEventListener('focus', () => {
    if (!topicLink.matches(':focus-visible')) return;
    clearTimeout(hoverTimer);
    finishLine();
  }, { signal });
  topicLink.addEventListener('blur', () => schedule(0), { signal });

  links.forEach((link, i) => {
    link.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') schedule(i + 1);
    }, { signal });
    link.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'touch') schedule(0);
    }, { signal });
    link.addEventListener('focus', () => {
      if (link.matches(':focus-visible')) schedule(i + 1);
    }, { signal });
    link.addEventListener('blur', () => schedule(0), { signal });
  });

  function toggle(open) {
    const rect = button.getBoundingClientRect();
    panel.style.setProperty('--origin', (rect.left + rect.width / 2) + 'px ' + (rect.top + rect.height / 2) + 'px');
    panel.inert = !open;
    panel.classList.toggle('active', open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'less↗' : 'more↗';
    clearTimeout(hoverTimer);
    if (open) showLine(0);
    else {
      clearInterval(topicTimer);
      clearTimeout(timer);
      played.add(0);
      lines[0].classList.remove('typing');
    }
  }

  button.addEventListener('click', () => toggle(panel.inert));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.inert) {
      toggle(false);
      button.focus();
    }
  }, { signal });

  let x, y;
  function move(event) {
    if (!panel.inert) return;
    x = event.clientX - innerWidth / 2;
    y = event.clientY - innerHeight / 2;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      hello.style.setProperty('--x', x + 'px');
      hello.style.setProperty('--y', y + 'px');
    });
  }
  function updateMotion() {
    if (reducedMotion() && !panel.inert) finishLine();
    cancelAnimationFrame(frame);
    frame = null;
    window.removeEventListener('mousemove', move);
    hello.removeAttribute('style');
    if (!reducedMotion() && desktop.matches) window.addEventListener('mousemove', move, { signal });
  }
  desktop.addEventListener('change', updateMotion, { signal });
  document.addEventListener('motionchange', updateMotion, { signal });
  document.addEventListener('motionchange', updateTopics, { signal });
  document.addEventListener('visibilitychange', updateTopics, { signal });
  updateMotion();
  document.addEventListener('astro:before-swap', () => {
    controller.abort();
    clearInterval(topicTimer);
    clearTimeout(hoverTimer);
    clearTimeout(timer);
    if (!panel.inert) played.add(0);
    cancelAnimationFrame(frame);
  }, { once: true });
});
