import glow from './phosphor-glow.frag?raw';
import fragment from './phosphor.frag?raw';
import { createProgram } from './fullscreen-program.js';
import downsample from './video-signal.frag?raw';
import { crt, phosphorGrid } from './phosphor-settings.js';
import { installCursor } from './retro-cursor.js';

function texture(gl) {
  const image = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, image);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return image;
}

class PhosphorScreen extends HTMLElement {
  connectedCallback() {
    this.cursor = installCursor(this);
    if (!window.WebGL2RenderingContext || !WebGL2RenderingContext.prototype.texElementSubImage2D ||
        !HTMLCanvasElement.prototype.requestPaint || !HTMLCanvasElement.prototype.updateElementGeometry ||
        !HTMLCanvasElement.prototype.getElementImageDefaultSize) return;
    window.addEventListener('resize', this.update);
    window.addEventListener('beforeprint', this.beforePrint);
    window.addEventListener('afterprint', this.afterPrint);
    this.watchDensity();
  }

  watchDensity = () => {
    this.density = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    this.density.addEventListener('change', this.watchDensity, { once: true });
    this.update();
  };

  update = () => {
    // Use the visible short edge, not the height of a long scrollable page.
    const shortEdge = Math.round(Math.min(innerWidth, innerHeight) * devicePixelRatio);
    const enabled = !this.printing && shortEdge >= 1080;
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    cancelAnimationFrame(this.frame);
    if (enabled) this.frame = requestAnimationFrame(() => this.mount());
    else this.restore?.();
  };

  beforePrint = () => { this.printing = true; this.update(); };
  afterPrint = () => { this.printing = false; this.update(); };

  mount() {
    const page = this.firstElementChild;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('content', 'drawable');
    // Cursor frames only replace two small rectangles in the last complete frame.
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true,
    });
    if (!gl) return;
    const program = createProgram(gl, fragment);
    const encoder = createProgram(gl, downsample);
    const compose = createProgram(gl, glow);
    if (!program || !encoder || !compose) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return;
    }
    const source = texture(gl);
    gl.activeTexture(gl.TEXTURE1);
    const video = texture(gl);
    gl.activeTexture(gl.TEXTURE2);
    const emission = texture(gl);
    const glowStrength = Number.isFinite(crt.glow) ? Math.max(0, crt.glow) : 1;
    if (glowStrength > 0) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const screen = gl.createFramebuffer();
    const patch = texture(gl);
    if (glowStrength > 0) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, emission);
    const patchBuffer = gl.createFramebuffer();
    const hdr = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    // On RGBA8 reserve headroom for overbright emitters, not just display white.
    const range = hdr ? 1 : 6;
    gl.useProgram(compose);
    gl.uniform1i(gl.getUniformLocation(compose, 'emission'), 2);
    gl.uniform1f(gl.getUniformLocation(compose, 'rangeScale'), range);
    gl.uniform1f(gl.getUniformLocation(compose, 'glowStrength'), glowStrength);
    const nearLevel = gl.getUniformLocation(compose, 'nearLevel');
    gl.useProgram(program);
    gl.uniform1f(gl.getUniformLocation(program, 'rangeScale'), range);
    gl.uniform1i(gl.getUniformLocation(program, 'signalImage'), 1);
    // Source stays on unit 0 for both the encoder and unfiltered UI pixels.
    gl.activeTexture(gl.TEXTURE0);
    const bounds = gl.getUniformLocation(program, 'regions[0]');
    const count = gl.getUniformLocation(program, 'regionCount');
    // A masthead is already composited with the sky. A separate link rectangle
    // would change the beam on transparent pixels between and around glyphs.
    const regions = page.querySelectorAll('header, img:not(header img, .blue-frame), h1, .article-body, .service, .promo button, .promo small');
    const boxes = new Float32Array(16 * 4);
    const kinds = new Int32Array(16);
    const kindLocation = gl.getUniformLocation(program, 'regionKind[0]');
    const pixelRatio = gl.getUniformLocation(program, 'pixelRatio');
    const drawCursor = this.cursor?.bind(gl, program);
    const cursor = gl.getUniformLocation(program, 'cursor');
    const origin = gl.getUniformLocation(program, 'patchOrigin');
    const glowOrigin = gl.getUniformLocation(compose, 'patchOrigin');
    const buffer = gl.createFramebuffer();
    const signal = gl.getUniformLocation(encoder, 'signalSize');
    const output = gl.getUniformLocation(program, 'outputSize');
    const stepPx = gl.getUniformLocation(program, 'stepPx');
    const gain = gl.getUniformLocation(program, 'beamGain');
    let grid, density;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    let w = 0, h = 0, cols = 0, rows = 0, sourceWidth = 0, sourceHeight = 0;
    const controller = new AbortController();
    // Keep the existing page visible until a non-black frame has been produced.
    // The live DOM goes into the canvas; only this temporary cover is inert.
    let cover = page.cloneNode(true);
    cover.inert = true;
    cover.setAttribute('aria-hidden', 'true');
    cover.style.cssText = 'position:absolute;inset:0 auto auto 0;width:100%;pointer-events:none';
    const probe = new Uint8Array(8 * 8 * 4);
    let nextProbe = 0;
    let previous, patchWidth, patchHeight, cursorFrame, deferredPaint;
    let lastMove = -Infinity, lastPaint = -Infinity;
    // The full emission texture and its mip levels never contain the pointer.
    // Restore its old rectangle from that cache, then run both CRT passes in
    // global pixel coordinates on a small tile with room for the far halo.
    const renderCursor = (root) => {
      if (previous) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...previous);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
        previous = null;
      }
      gl.useProgram(program);
      const rect = drawCursor?.(root, w / root.width, h / root.height);
      if (rect) {
        // Align the tile to the coarsest sampled mip so the background
        // doesn't shimmer as the pointer crosses neighbouring pixels.
        const block = glowStrength ? 2 ** Math.ceil(Math.log2(Math.max(grid.width, grid.height)) + 2) : 1;
        const pad = glowStrength ? 2 * block : 0;
        const tileSize = size => Math.ceil((size + 4 * pad) / block) * block + block;
        const pw = Math.min(w, tileSize(rect.width));
        const ph = Math.min(h, tileSize(rect.height));
        const bottom = h - rect.y - rect.height;
        const alignTile = value => Math.floor(value / block) * block - 2 * pad;
        const x = Math.max(0, Math.min(w - pw, alignTile(rect.x)));
        const y = Math.max(0, Math.min(h - ph, alignTile(bottom)));
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, patch);
        gl.bindFramebuffer(gl.FRAMEBUFFER, patchBuffer);
        if (pw !== patchWidth || ph !== patchHeight) {
          patchWidth = pw;
          patchHeight = ph;
          gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, pw, ph, 0,
            gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, patch, 0);
        }
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, screen);
        gl.blitFramebuffer(x, y, x + pw, y + ph, 0, 0, pw, ph, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.viewport(0, 0, pw, ph);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(rect.x - x, bottom - y, rect.width, rect.height);
        gl.uniform2f(origin, x, y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
        gl.uniform2f(origin, 0, 0);
        gl.uniform3i(cursor, 0, 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (glowStrength) gl.generateMipmap(gl.TEXTURE_2D);
        gl.viewport(0, 0, w, h);
        gl.useProgram(compose);
        gl.uniform2f(glowOrigin, x, y);
        previous = [rect.x - pad, bottom - pad, rect.width + 2 * pad, rect.height + 2 * pad];
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...previous);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
        gl.uniform2f(glowOrigin, 0, 0);
        gl.bindTexture(gl.TEXTURE_2D, emission);
        gl.activeTexture(gl.TEXTURE0);
      } else gl.useProgram(compose);
    };
    this.paintCursor = () => {
      lastMove = performance.now();
      if (cursorFrame) return;
      cursorFrame = requestAnimationFrame(() => {
        cursorFrame = 0;
        if (grid && !gl.isContextLost()) renderCursor(page.getBoundingClientRect());
      });
    };
    const firstPaint = setTimeout(() => this.restore?.(), 1500);
    const observer = new ResizeObserver(() => {
      const height = page.getBoundingClientRect().height;
      canvas.style.height = height + 'px';
      align();
      canvas.requestPaint();
    });
    // The drawable subtree establishes a containing block for fixed popups.
    const align = () => {
      if (page.classList.contains('portal'))
        page.style.setProperty('--screen-bottom', (page.getBoundingClientRect().bottom - innerHeight) + 'px');
    };
    document.addEventListener('scroll', align, { capture: true, signal: controller.signal });
    const restore = this.restore = () => {
      this.paintCursor = null;
      cancelAnimationFrame(cursorFrame);
      clearTimeout(deferredPaint);
      clearTimeout(firstPaint);
      controller.abort();
      observer.disconnect();
      canvas.onpaint = null;
      cover?.remove();
      page.removeAttribute('drawable');
      page.style.removeProperty('width');
      page.style.removeProperty('--screen-bottom');
      canvas.replaceWith(page);
      delete this.dataset.active;
      this.cursor?.update();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      this.restore = null;
    };
    canvas.addEventListener('webglcontextlost', restore, { signal: controller.signal });
    canvas.onpaint = () => {
      try {
        // Integer CSS layout metrics lose fractional pixels at non-integral zoom.
        const root = page.getBoundingClientRect();
        const x = Math.round(root.width * devicePixelRatio);
        const y = Math.round(root.height * devicePixelRatio);
        if (!x || !y || gl.isContextLost()) return restore();
        if (Math.max(x, y) > limit || x * y > 16000000) return restore();
        gl.bindTexture(gl.TEXTURE_2D, source);
        const resized = x !== w || y !== h;
        // Animated backgrounds also invalidate the drawable. While tracking
        // the pointer, reserve the other refreshes for the cursor alone.
        const time = performance.now();
        const remaining = 1000 / 30 - (time - lastPaint);
        if (!resized && time - lastMove < 90 && remaining > 0) {
          deferredPaint ??= setTimeout(() => {
            deferredPaint = null;
            canvas.requestPaint();
          }, remaining);
          return;
        }
        clearTimeout(deferredPaint);
        deferredPaint = null;
        lastPaint = time;
        if (resized) {
          canvas.width = w = x;
          canvas.height = h = y;
          if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) return restore();
          align();
          gl.activeTexture(gl.TEXTURE2);
          gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0,
            gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, screen);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, emission, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return restore();
          gl.activeTexture(gl.TEXTURE0);
        }
        // The DOM upload is sized in canvas coordinates, after the backing store resize.
        const image = canvas.getElementImageDefaultSize(page);
        const sw = Math.ceil(image.width), sh = Math.ceil(image.height);
        if (!sw || !sh || Math.max(sw, sh) > limit || sw * sh > 16000000) return restore();
        if (sw !== sourceWidth || sh !== sourceHeight) {
          sourceWidth = sw;
          sourceHeight = sh;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
        gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, page);
        // WebGL reports invalid copies via the error flag, not a JS exception.
        if (gl.getError() !== gl.NO_ERROR) return restore();

        // Aim for XGA at desktop size, keeping at least 0.8 samples per CSS pixel.
        const cssWidth = page.offsetWidth;
        const target = Math.max(cssWidth * .8, Math.min(1024, cssWidth * 1.35));
        const columns = Math.min(w, Math.round(target));
        if (density !== devicePixelRatio) {
          density = devicePixelRatio;
          grid = phosphorGrid(density);
        }
        const lines = Math.max(1, Math.round(h / grid.height));
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        if (cols !== columns || rows !== lines) {
          cols = columns;
          rows = lines;
          gl.activeTexture(gl.TEXTURE1);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, video, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return restore();
          gl.activeTexture(gl.TEXTURE0);
        }
        gl.viewport(0, 0, cols, rows);
        gl.useProgram(encoder);
        gl.uniform2f(signal, cols, rows);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.bindFramebuffer(gl.FRAMEBUFFER, screen);
        gl.viewport(0, 0, w, h);
        gl.useProgram(program);
        // Frontmost regions override the pictures underneath (titles, floating controls).
        const sx = w / root.width, sy = h / root.height;
        let n = 0;
        for (const el of regions) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height || n === boxes.length) continue;
          const photo = el.matches('img');
          const heading = el.matches('header, h1, [data-text-size="20"] .article-body');
          kinds[n / 4] = photo ? 1 : heading ? 2 : 0;
          const inset = photo ? el.clientLeft : 0;
          boxes[n++] = (r.left - root.left + inset) * sx;
          boxes[n++] = (r.top - root.top + inset) * sy;
          boxes[n++] = (r.right - root.left - inset) * sx;
          boxes[n++] = (r.bottom - root.top - inset) * sy;
        }
        gl.uniform1i(count, n / 4);
        gl.uniform4fv(bounds, boxes);
        gl.uniform1iv(kindLocation, kinds);
        gl.uniform1f(pixelRatio, devicePixelRatio);
        gl.uniform2f(output, w, h);
        gl.uniform2f(stepPx, grid.width, grid.height);
        gl.uniform4fv(gain, grid.gain);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.activeTexture(gl.TEXTURE2);
        if (glowStrength > 0) gl.generateMipmap(gl.TEXTURE_2D);
        gl.activeTexture(gl.TEXTURE0);
        gl.useProgram(compose);
        gl.uniform1f(nearLevel, Math.log2(Math.max(grid.width, grid.height)));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        previous = null;
        cancelAnimationFrame(cursorFrame);
        cursorFrame = 0;
        renderCursor(root);
        // Both pages have a light background. Check the first frame and resizes,
        // then sample at most once per second while the page is repainting.
        const now = performance.now();
        if (resized || now >= nextProbe) {
          nextProbe = now + 1000;
          gl.readPixels((w >> 1) - 4, (h >> 1) - 4, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, probe);
          if (!probe.some((value, i) => i % 4 !== 3 && value > 8)) return restore();
        }
        if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) return restore();
        canvas.updateElementGeometry(page, { canvasTransform: new DOMMatrix() });
        if (!this.hasAttribute('data-active')) {
          clearTimeout(firstPaint);
          cover.remove();
          cover = null;
          this.dataset.active = '';
          this.cursor?.update();
        }
      } catch (error) {
        console.warn('CRT rendering unavailable', error);
        restore();
      }
    };
    canvas.style.height = page.getBoundingClientRect().height + 'px';
    page.replaceWith(canvas, cover);
    page.setAttribute('drawable', '');
    page.style.width = '100%';
    canvas.append(page);
    observer.observe(page);
    canvas.requestPaint();
  }

  disconnectedCallback() {
    this.cursor?.destroy();
    this.cursor = null;
    window.removeEventListener('resize', this.update);
    window.removeEventListener('beforeprint', this.beforePrint);
    window.removeEventListener('afterprint', this.afterPrint);
    this.density?.removeEventListener('change', this.watchDensity);
    this.enabled = this.printing = false;
    cancelAnimationFrame(this.frame);
    this.restore?.();
  }
}

if (!customElements.get('phosphor-screen')) customElements.define('phosphor-screen', PhosphorScreen);
