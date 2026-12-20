import fragment from './signal.frag?raw';

const vertex = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

function createProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('404 signal shader:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

// Rasterize the real labels at their layout positions only when the layout changes.
function uploadPicture(gl, size, host, image, labels) {
  const rect = host.getBoundingClientRect();
  const scale = Math.min(devicePixelRatio, 1.5, 1600 / Math.max(rect.width, rect.height));
  const frame = document.createElement('canvas');
  frame.width = gl.canvas.width = Math.round(rect.width * scale);
  frame.height = gl.canvas.height = Math.round(rect.height * scale);
  const ctx = frame.getContext('2d');
  ctx.scale(scale, scale);
  ctx.drawImage(image, 0, 0, rect.width, rect.height);
  for (const label of labels) {
    const style = getComputedStyle(label);
    const box = label.getBoundingClientRect();
    const x = box.left - rect.left;
    const y = box.top - rect.top;
    ctx.fillStyle = 'rgba(5,5,5,.94)';
    ctx.fillRect(x, y, box.width, box.height);
    ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    ctx.letterSpacing = style.letterSpacing;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(label.textContent.trim(), x + parseFloat(style.paddingLeft), y + box.height / 2);
  }
  gl.viewport(0, 0, frame.width, frame.height);
  gl.uniform2f(size, frame.width, frame.height);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
}

class SignalScreen extends HTMLElement {
  async connectedCallback() {
    const controller = this.controller = new AbortController();
    const { signal } = controller;
    const image = this.querySelector('img');
    const canvas = this.querySelector('canvas');
    const labels = this.parentElement.querySelectorAll('.nf-title, .nf-home');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    try {
      await Promise.all([image.decode(), document.fonts.ready]);
    } catch {
      return;
    }
    if (signal.aborted) return;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
    if (!gl) return;
    const program = createProgram(gl);
    if (!program) return;
    gl.useProgram(program);
    const time = gl.getUniformLocation(program, 'time');
    const size = gl.getUniformLocation(program, 'size');
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    let request, last = 0, dirty = true;
    const draw = now => {
      if (dirty || now - last >= 1000 / 30) {
        if (dirty) uploadPicture(gl, size, this, image, labels);
        dirty = false;
        last = now;
        gl.uniform1f(time, now / 1000);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        this.toggleAttribute('data-ready', true);
      }
      request = requestAnimationFrame(draw);
    };
    const update = () => {
      cancelAnimationFrame(request);
      this.removeAttribute('data-ready');
      if (motion.matches || document.hidden) return;
      dirty = true;
      request = requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(() => { dirty = true; });
    resize.observe(this);
    labels.forEach(label => resize.observe(label));
    motion.addEventListener('change', update, { signal });
    document.addEventListener('visibilitychange', update, { signal });
    canvas.addEventListener('webglcontextlost', () => controller.abort(), { signal });
    signal.addEventListener('abort', () => {
      cancelAnimationFrame(request);
      resize.disconnect();
      this.removeAttribute('data-ready');
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    });
    update();
  }

  disconnectedCallback() {
    this.controller?.abort();
  }
}

if (!customElements.get('nf-signal')) customElements.define('nf-signal', SignalScreen);
