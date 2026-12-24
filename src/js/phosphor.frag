#version 300 es
precision highp float;
uniform sampler2D signalImage;
uniform sampler2D page;
uniform float rangeScale;
uniform vec4 regions[16];
uniform int regionKind[16];
uniform int regionCount;
uniform float pixelRatio;
uniform ivec3 cursor;
uniform vec2 patchOrigin;
uniform ivec2 cursorRows[20];

// Use integer output pixels even over the low-resolution photo signal.
float cursorInk(ivec2 pixel) {
  ivec2 p = pixel - cursor.xy;
  if (cursor.z == 0 || any(lessThan(p, ivec2(0))) ||
      any(greaterThanEqual(p, ivec2(16, 20) * cursor.z))) return -1.;
  p /= cursor.z;
  ivec2 ink = cursorRows[p.y] & ivec2(1 << p.x);
  return ink.x != 0 ? 0. : ink.y != 0 ? 1. : -1.;
}

// Last matching element wins, so controls can cover a photo or a heading.
int kindAt(vec2 pixel) {
  for (int i = regionCount - 1; i >= 0; --i) {
    vec4 r = regions[i];
    if (pixel.x >= r.x && pixel.y >= r.y && pixel.x < r.z && pixel.y < r.w)
      return regionKind[i];
  }
  return 0;
}
uniform vec2 outputSize;
uniform vec2 stepPx;
uniform vec4 beamGain;
out vec4 color;

// Beam current for each stripe at its own horizontal position on a scan line.
// The scan signal and the phosphor spacing are independent.
vec3 current(vec3 x, float y) {
  vec3 voltage = vec3(texture(signalImage, vec2(x.r, y)).r,
                      texture(signalImage, vec2(x.g, y)).g,
                      texture(signalImage, vec2(x.b, y)).b);
  return pow(voltage, vec3(2.2));
}

// Rasterize large outlines on the CSS grid at integral scales. At fractional
// scales keep browser coverage, avoiding irregular one/two-pixel strokes.
vec3 uiSample(ivec2 p, bool grid) {
  if (!grid) return texelFetch(page, p, 0).rgb;
  vec2 centre = (floor(vec2(p) / pixelRatio) + .5) * pixelRatio;
  return texture(page, centre / vec2(textureSize(page, 0))).rgb;
}

vec3 uiPixel(ivec2 p, bool grid, out float edge) {
  ivec2 last = textureSize(page, 0) - 1;
  vec3 c = uiSample(p, grid);
  vec3 surround = vec3(0.);
  vec3 lo = c, hi = c;
  const ivec2 axis[4] = ivec2[4](ivec2(-1,0), ivec2(1,0), ivec2(0,-1), ivec2(0,1));
  for (int i=0; i<4; ++i) {
    vec3 neighbour = uiSample(clamp(p+axis[i], ivec2(0), last), grid);
    surround += .25 * neighbour;
    lo = min(lo, neighbour);
    hi = max(hi, neighbour);
  }
  vec3 span = hi-lo;
  edge = smoothstep(.07, .5, max(max(span.r, span.g), span.b));
  vec3 coverage = (c-lo) / max(span, vec3(.001));
  vec3 hard = lo + span*smoothstep(.24, .76, coverage);
  vec3 ink = mix(c, hard, .08*smoothstep(.15, .52, span));
  return mix(pow(ink, vec3(2.2)), pow(surround, vec3(2.2)), .21);
}

void main() {
  vec2 size = vec2(textureSize(signalImage, 0));
  vec2 coord = gl_FragCoord.xy + patchOrigin;
  vec2 pixel = vec2(coord.x, outputSize.y - coord.y);
  int kind = kindAt(pixel);
  bool photo = kind == 1;
  bool grid = kind == 2 && pixelRatio >= 2. && pixelRatio == floor(pixelRatio);
  float edge = 0.;
  vec3 local = vec3(0.);
  float ink = cursorInk(ivec2(pixel));
  if (ink >= 0.) {
    photo = false;
    local = vec3(ink);
    edge = 1.;
  } else if (!photo) local = uiPixel(ivec2(pixel), grid, edge);
  float pitch = stepPx.x;
  // At 2.5 px, alternate quarter-pixel offsets for equal brightness on both lines.
  vec2 origin = vec2(.5*pitch, stepPx.y == 2.5 ? 1.25 : floor(stepPx.y * .5) + .5);
  vec2 nearest = floor((pixel-origin)/stepPx + .5);
  vec3 light = vec3(0.);

  // Finite output pixels integrate the spots over their area (box variance 1/12).
  vec2 aperture = 1. / (12. * stepPx * stepPx);
  for (int x = -1; x <= 1; ++x) {
    vec3 strip = origin.x + (nearest.x + float(x) + vec3(-.19, 0., .19)) * pitch;
    vec3 dx = (pixel.x - strip) / pitch;
    for (int y = -1; y <= 1; ++y) {
      float line = nearest.y + float(y);
      float dy = (pixel.y - origin.y) / stepPx.y - line;
      // Keep the wider UI beam independent of the downsampled photo signal.
      vec3 energy = photo ? current(strip/outputSize.x, (line+.5)/size.y) : local;
      // Beam blooming and lateral light diffusion in the faceplate.
      vec3 sx = .20 + .085 * energy;
      vec3 sy = photo ? .095 + .085 * energy : .14 + .078 * energy;
      vec3 vx = sx*sx + aperture.x;
      vec3 vy = sy*sy + aperture.y;
      vec3 radius2 = dx*dx/vx + dy*dy/vy;
      // Normalized Gaussian: a focused spot is brighter at its centre.
      light += energy * exp(-.5*radius2) / (6.283185*sqrt(vx*vy));
    }
  }
  // Store linear emission before highlight compression. Keep a little direct
  // drive on the UI so a one-pixel stroke survives a scan-line trough.
  vec3 flux = photo ? 1.32*light : mix(1.19*light, local, .12 + .20*edge);
  // Use the pre-mask signal to distinguish a real light boundary from the
  // dark gap between two scan lines. Alpha carries this through the mip chain.
  vec3 drive = photo ? pow(texture(signalImage, pixel/outputSize).rgb, vec3(2.2)) : local;
  vec2 gain = photo ? beamGain.zw : beamGain.xy;
  vec3 mid = mix(vec3(1.), vec3(gain.x), smoothstep(.12, .35, drive));
  flux *= mix(mid, vec3(gain.y), clamp((drive-.35)/.65, 0., 1.));
  color = vec4(flux / rangeScale, dot(drive, vec3(.2126, .7152, .0722)));
}
