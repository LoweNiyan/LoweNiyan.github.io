function sprite(x, y, rows) {
  // One pair of bit masks per row, shared by WebGL and the CSS fallback.
  const bits = new Int32Array(20 * 2);
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] !== '.') bits[j * 2 + Number(row[i] === 'w')] |= 1 << i;
    }
  });
  return { x, y, rows, bits };
}

const arrow = sprite(0, 0, [
  '#',
  '##',
  '#w#',
  '#ww#',
  '#www#',
  '#wwww#',
  '#wwwww#',
  '#wwwwww#',
  '#wwwwwww#',
  '#wwwwwwww#',
  '#wwwwwwwww#',
  '#wwwwwwwwww#',
  '#wwwwww#####',
  '#www#ww#',
  '#ww#.#ww#',
  '#w#..#ww#',
  '##....#ww#',
  '#.....#ww#',
  '.......##',
]);

const hand = sprite(5, 0, [
  '.....##',
  '....#ww#',
  '....#ww#',
  '....#ww#',
  '....#ww#',
  '....#ww###',
  '....#ww#ww###',
  '....#ww#ww#ww##',
  '.##.#ww#ww#ww#w#',
  '#ww##wwwwwwww#w#',
  '#www#wwwwwwwwww#',
  '.#wwwwwwwwwwwww#',
  '..#wwwwwwwwwwww#',
  '...#www#w#w#www#',
  '...#www#w#w#www#',
  '....#ww#w#w#ww#',
  '....#wwwwwwwww#',
  '.....#wwwwwww#',
  '.....#########',
]);

const text = sprite(3, 7, [
  '###.###',
  ...Array(13).fill('...#...'),
  '###.###',
]);

export function installCursor(screen) {
  const overlay = document.createElement('canvas');
  overlay.className = 'retro-cursor';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.hidden = true;
  const ctx = overlay.getContext('2d');
  if (!ctx) return;
  document.body.append(overlay);
  const controller = new AbortController();
  const options = { signal: controller.signal, capture: true };
  let point, shape, drawn, scale, inCanvas = false;

  function update(target = point && document.elementFromPoint(point.x, point.y)) {
    const visible = target && target !== document.documentElement;
    const previous = inCanvas;
    inCanvas = !!(visible && screen.hasAttribute('data-active') && screen.contains(target));
    document.body.toggleAttribute('data-retro-cursor', !!visible);
    overlay.hidden = !visible || inCanvas;
    if (previous || inCanvas) screen.paintCursor?.();
    if (!visible) return;

    shape = target.closest('a[href], button, label, summary, [role="button"]') ? hand
      : !target.matches('img') && target.closest('p, h1, h2, dd, dt, small, .byline, .location, footer') ? text : arrow;
    if (inCanvas) return;
    const ratio = devicePixelRatio;
    const unit = Math.max(1, Math.round(ratio));
    if (drawn !== shape || scale !== unit) {
      drawn = shape;
      scale = unit;
      overlay.width = 16 * unit;
      overlay.height = 20 * unit;
      shape.rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          if (row[i] === '.') continue;
          ctx.fillStyle = row[i] === '#' ? '#000' : '#fff';
          ctx.fillRect(i * unit, j * unit, unit, unit);
        }
      });
    }
    overlay.style.width = overlay.width / ratio + 'px';
    overlay.style.height = overlay.height / ratio + 'px';
    overlay.style.left = (Math.round(point.x * ratio) - shape.x * unit) / ratio + 'px';
    overlay.style.top = (Math.round(point.y * ratio) - shape.y * unit) / ratio + 'px';
    overlay.style.zIndex = screen.contains(target) ? 9996 : 10002;
  }

  function move(event) {
    point = event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : null;
    update(point && !event.target.hasPointerCapture(event.pointerId) ? event.target : undefined);
  }
  function hide() {
    point = null;
    update();
  }
  for (const type of ['pointerover', 'pointermove', 'pointerdown'])
    document.addEventListener(type, move, options);
  document.addEventListener('pointerleave', hide, { signal: controller.signal });
  window.addEventListener('blur', hide, { signal: controller.signal });
  window.addEventListener('resize', () => update(), options);
  document.addEventListener('scroll', () => update(), options);

  return {
    update,
    bind(gl, program) {
      const position = gl.getUniformLocation(program, 'cursor');
      const rows = gl.getUniformLocation(program, 'cursorRows[0]');
      let last;
      return (root, sx, sy) => {
        if (!inCanvas) return;
        const unit = Math.max(1, Math.round(devicePixelRatio));
        const x = Math.round((point.x - root.left) * sx) - shape.x * unit;
        const y = Math.round((point.y - root.top) * sy) - shape.y * unit;
        gl.uniform3i(position, x, y, unit);
        if (last !== shape) gl.uniform2iv(rows, shape.bits);
        last = shape;
        return { x, y, width: 16 * unit, height: 20 * unit };
      };
    },
    destroy() {
      controller.abort();
      overlay.parentElement?.removeAttribute('data-retro-cursor');
      overlay.remove();
    },
  };
}
