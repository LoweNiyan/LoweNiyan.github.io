// Inverse lens map: each screen pixel samples the unwarped page at this point.
function source(x, y) {
  return [x * (1.02 + .18 * y * y + .04 * x * x),
          y * (1.02 + .44 * x * x + .04 * y * y)];
}

// SVG displacement changes paint, not hit testing. Solve the inverse for
// each control's centre and shift its transparent pointer target with it.
function alignControls(tube) {
  const bounds = tube.getBoundingClientRect();
  for (const el of tube.querySelectorAll('a, button:not(.screen)')) {
    const rect = el.getBoundingClientRect();
    const x = (2 * (rect.left - bounds.left) + rect.width) / bounds.width - 1;
    const y = (2 * (rect.top - bounds.top) + rect.height) / bounds.height - 1;
    if (Math.abs(x) > 1 || Math.abs(y) > 1) continue;
    let u = x, v = y;
    for (let i = 0; i < 10; i++) {
      const [sx, sy] = source(u, v);
      u += (x - sx) * .65;
      v += (y - sy) * .65;
    }
    el.style.setProperty('--hit-x', (u - x) * bounds.width / 2 + 'px');
    el.style.setProperty('--hit-y', (v - y) * bounds.height / 2 + 'px');
    el.classList.add('tube-control');
  }
}

class NyanTube extends HTMLElement {
  connectedCallback() {
    const filter = document.getElementById('tube-warp');
    const image = filter.querySelector('feImage');
    const displacement = filter.querySelector('feDisplacementMap');
    const map = document.createElement('canvas');
    map.width = map.height = 256;
    const ctx = map.getContext('2d');
    const pixels = ctx.createImageData(map.width, map.height);
    const controller = this.controller = new AbortController();
    const { signal } = controller;
    const redraw = () => {
      const { width, height } = this.getBoundingClientRect();
      if (!width || !height) return;
      const scale = Math.max(.18 * width, .34 * height);
      for (let j = 0; j < map.height; j++) {
        for (let i = 0; i < map.width; i++) {
          const x = 2 * (i + .5) / map.width - 1;
          const y = 2 * (j + .5) / map.height - 1;
          const [sx, sy] = source(x, y);
          const offset = (j * map.width + i) * 4;
          pixels.data[offset] = 127.5 * (1 + (sx - x) * width / scale);
          pixels.data[offset + 1] = 127.5 * (1 + (sy - y) * height / scale);
          pixels.data[offset + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
      image.setAttribute('href', map.toDataURL());
      displacement.setAttribute('scale', String(scale));
      this.setAttribute('data-ready', '');
      alignControls(this);
    };
    const resize = new ResizeObserver(redraw);
    resize.observe(this);
    resize.observe(this.querySelector('nyan-run'));
    this.addEventListener('transitionend', event => {
      if (['right', 'transform'].includes(event.propertyName)) alignControls(this);
    }, { signal });
    const sidebar = new MutationObserver(() => alignControls(this));
    sidebar.observe(this.querySelector('#nav-bar'), { attributes: true, attributeFilter: ['class'] });
    signal.addEventListener('abort', () => {
      resize.disconnect();
      sidebar.disconnect();
    });
  }

  disconnectedCallback() {
    this.controller.abort();
  }
}

if (!customElements.get('nyan-tube')) customElements.define('nyan-tube', NyanTube);
