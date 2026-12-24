import { navigate } from 'astro:transitions/client';
import { transitionsEnabled } from './preferences';

// 以门宽为单位，门槛左端为原点。地面向观众为正，门向里开。
function doorFrame(angle) {
  const x = Math.cos(angle);
  const depth = Math.sin(angle);
  const reach = 1.35; // 门顶投到地面的纵深
  const slope = .55; // 光每向前走一个单位，向左偏移的距离
  const shift = reach * slope;

  // 门扇用中心透视，地面用平行投影，保持光带两侧平行。
  const scale = 1 / (1 + depth / 2.6);
  const edge = .5 + (x - .5) * scale;
  const inset = .75 * (1 - scale);
  const point = (u, v) => `${(1 + u) * 50}% ${v * 50}%`;
  const floor = (u, z) => point(u, 1.5 + z * .32);
  const right = floor(1, 0);
  const top = [point(0, 0), point(1, 0)];
  const side = [point(edge, 1.5 - inset), point(edge, inset)];
  // 白色底图跨过门槛一次绘制，避免两块独立裁剪的抗锯齿接缝。
  const silhouette = [
    ...top, right,
    floor(1 - shift, reach), floor(-shift, reach),
    // 地面折点直接连到门扇右下角，不在门槛处额外转折。
    floor(x - shift, reach - depth),
    ...side,
  ];
  const glow = [...top, point(1, 1.5 - inset), ...side];
  return { silhouette, glow, glowHeight: (1.5 - inset) * 50 };
}

const lead = 100;
const openingTime = 1140;
const hold = 300;
const closingTime = 230;
const openAndHold = lead + openingTime + hold;

function doorFrames(closing) {
  const frames = closing ? [] : [{ ...doorFrame(0), offset: 0 }];
  const maxAngle = 42 * Math.PI / 180;
  const steps = Math.ceil((closing ? closingTime : openingTime) * 120 / 1000);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // 开门平滑减速，关门持续加速，撞上门框时骤停。
    const u = t + 0.25 * t * (1 - t);
    const progress = closing ? 1 - t ** 3 : u ** 3 * (10 + u * (6 * u - 15));
    frames.push({
      ...doorFrame(maxAngle * progress),
      offset: closing ? t : (lead + openingTime * t) / openAndHold,
    });
  }
  if (!closing) frames.push({ ...frames.at(-1), offset: 1 });
  return frames;
}

function createDoor() {
  const screen = document.createElement('div');
  screen.className = 'portal-intro';
  screen.setAttribute('aria-hidden', 'true');
  const scene = document.createElement('div');
  screen.append(scene);
  // 门留在 body 外，Astro 换页、执行脚本时仍显示打开的门。
  document.documentElement.append(screen);
  if (screen.showPopover) {
    screen.popover = 'manual';
    screen.showPopover();
  }

  function layer(name) {
    const surface = document.createElement('div');
    surface.className = name;
    surface.append(document.createElement('div'));
    scene.append(surface);
    return surface;
  }
  const floor = layer('door-light');
  const doorway = layer('doorway');

  function play(closing) {
    const frames = doorFrames(closing);
    const timing = { duration: closing ? closingTime : openAndHold, fill: 'both' };
    const clip = (surface, shape) => surface.firstElementChild.animate(
      frames.map(frame => ({
        offset: frame.offset,
        clipPath: `polygon(${frame[shape].join(',')})`,
      })), timing);
    const animations = [
      clip(floor, 'silhouette'),
      clip(doorway, 'glow'),
      doorway.animate(frames.map(({ offset, glowHeight }) => ({
        offset,
        maskSize: `100% ${glowHeight}%`,
      })), timing),
    ];
    return Promise.allSettled(animations.map(animation => animation.finished));
  }

  const cleanup = () => {
    if (!screen.isConnected) return;
    screen.remove();
    document.dispatchEvent(new Event('portal:reveal'));
    document.removeEventListener('motionchange', cleanup);
    document.removeEventListener('astro:before-preparation', cleanup);
    window.removeEventListener('pagehide', cleanup);
  };
  document.addEventListener('motionchange', cleanup);
  document.addEventListener('astro:before-preparation', cleanup);
  window.addEventListener('pagehide', cleanup);
  async function finish() {
    try {
      const images = [...document.images].filter(image => image.loading !== 'lazy');
      // 联系页的天空用作 CSS 背景，不在 document.images 中。
      for (const link of document.querySelectorAll('link[rel="preload"][as="image"][href]')) {
        const image = new Image();
        image.src = link.href;
        images.push(image);
      }
      await Promise.allSettled([document.fonts.ready, ...images.map(image => image.decode())]);
      if (screen.isConnected) await play(true);
    } finally {
      cleanup();
    }
  }
  return { opening: play(false), finish, cleanup };
}

const isPortal = url => /^\/portal\/*$/.test(url.pathname);
function destination(url) {
  const path = url.searchParams.get('to');
  if (path) {
    try {
      const target = new URL(path, url.origin);
      if (target.origin === url.origin && target.protocol === url.protocol && !isPortal(target)) {
        return target;
      }
    } catch { /* 无效地址回到枢纽 */ }
  }
  return new URL('/hub', url.origin);
}

document.addEventListener('astro:before-swap', event => {
  if (!isPortal(event.to) && !event.info?.portal) return;
  event.viewTransition.ready?.catch(() => {});
  event.viewTransition.skipTransition();
});

document.addEventListener('astro:before-preparation', event => {
  if (!event.info?.portal || !transitionsEnabled()) return;
  const load = event.loader;
  const { signal } = event;
  // 在 loader 内启动，避免本次导航自己的 before-preparation 清理掉门。
  event.loader = async () => {
    const door = createDoor();
    signal.addEventListener('abort', door.cleanup, { once: true });
    try {
      await Promise.all([door.opening, load()]);
      if (signal.aborted) return;
      document.addEventListener('astro:page-load', door.finish, { once: true, signal });
    } catch (error) {
      door.cleanup();
      throw error;
    }
  };
});

document.addEventListener('astro:page-load', () => {
  const body = document.body;
  if (!body.hasAttribute('data-portal') || body.hasAttribute('data-started')) return;
  body.setAttribute('data-started', '');
  navigate(destination(new URL(location.href)).href, {
    history: 'replace',
    info: { portal: true },
  });
});
