// 关于页和联系页共用。改完保存，刷新开发预览即可。
export const crt = {
  glow: 1.5,                         // 泛光倍数，0 关闭，建议 0～3
  pixel: { width: 1.5, height: 2 }, // 每组 RGB 荧光点的宽、扫描线的高，单位 CSS px
};

// Sample the same Gaussian as phosphor.frag over one repeating lattice.
// Include the device pixel aperture and the actual offset of the scan lines.
function samples(step, sigma, horizontal) {
  const variance = sigma ** 2 + 1 / (12 * step ** 2);
  const origin = horizontal || step === 2.5 ? step / 2 : Math.floor(step / 2) + .5;
  const count = Math.round(step * 2); // integer or half-pixel periods
  const values = [];
  for (const offset of horizontal ? [-.19, 0, .19] : [0]) {
    for (let i = 0; i < count; i++) {
      const phase = (i + .5 - origin) / step;
      const d = phase - Math.round(phase) - offset;
      const spot = x => Math.exp(-x * x / (2 * variance));
      values.push((spot(d - 1) + spot(d) + spot(d + 1)) / Math.sqrt(2 * Math.PI * variance));
    }
  }
  return values;
}

// Normalized spots conserve linear energy, but bright centres lose more of
// it to highlight compression than dark gaps. Match the C preset after that
// compression, separately for photographs and text. Runs only on DPR changes.
function exposure(width, height, reference, photo, energy) {
  function field(w, h) {
    const xs = samples(w, .20 + .085 * energy, true);
    const ys = samples(h, photo ? .095 + .085 * energy : .14 + .078 * energy, false);
    return xs.flatMap(x => ys.map(y => energy * (photo ? 1.32 * x * y : .88 * 1.19 * x * y + .12)));
  }
  function mean(values, gain) {
    let sum = 0;
    for (const v of values) {
      const flux = v * gain;
      const peak = Math.max(flux - .84, 0);
      sum += Math.min(flux, .84) + peak / (1 + 5 * peak);
    }
    return sum / values.length;
  }
  const target = mean(field(...reference), 1);
  const values = field(width, height);
  let low = .5, high = 2;
  for (let i = 0; i < 13; i++) {
    const mid = (low + high) / 2;
    if (mean(values, mid) < target) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function phosphorGrid(dpr) {
  const positive = (n, fallback) => Number.isFinite(n) && n > 0 ? n : fallback;
  const pitch = (size, min) => Math.min(32, Math.max(min, Math.round(size * dpr * 2) / 2));
  const width = pitch(positive(crt.pixel.width, 1.5), 1.5);
  const height = pitch(positive(crt.pixel.height, 2), 2.5);
  const reference = [pitch(1.5, 1.5), pitch(2, 2.5)];
  const gain = width === reference[0] && height === reference[1]
    ? [1, 1, 1, 1]
    : [false, true].flatMap(photo => [.35, 1].map(e => exposure(width, height, reference, photo, e)));
  return { width, height, gain };
}
