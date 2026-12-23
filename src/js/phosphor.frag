#version 300 es
precision highp float;
uniform sampler2D signalImage;
uniform sampler2D page;
uniform float rangeScale;
uniform vec4 regions[16];
uniform int regionCount;

// Positive bottom edges mark photos, negative ones mark overlaid controls.
bool isPhoto(vec2 pixel) {
  for (int i = regionCount - 1; i >= 0; --i) {
    vec4 r = regions[i];
    if (pixel.x >= r.x && pixel.y >= r.y && pixel.x < r.z && pixel.y < abs(r.w))
      return r.w > 0.;
  }
  return false;
}
uniform vec2 outputSize;
uniform vec2 stepPx;
out vec4 color;

// Beam current for each stripe at its own horizontal position on a scan line.
// The scan signal and the phosphor spacing are independent.
vec3 current(vec3 x, float y) {
  vec3 voltage = vec3(texture(signalImage, vec2(x.r, y)).r,
                      texture(signalImage, vec2(x.g, y)).g,
                      texture(signalImage, vec2(x.b, y)).b);
  return pow(voltage, vec3(2.2));
}

// Steepen the coverage ramp on high-contrast strokes without moving their centres.
vec3 uiPixel(ivec2 p, out float edge) {
  ivec2 last = textureSize(page, 0) - 1;
  vec3 c = texelFetch(page, p, 0).rgb;
  vec3 lo = c, hi = c;
  const ivec2 axis[4] = ivec2[4](ivec2(-1,0), ivec2(1,0), ivec2(0,-1), ivec2(0,1));
  for (int i=0; i<4; ++i) {
    vec3 neighbour = texelFetch(page, clamp(p+axis[i], ivec2(0), last), 0).rgb;
    lo = min(lo, neighbour);
    hi = max(hi, neighbour);
  }
  vec3 span = hi-lo;
  edge = smoothstep(.07, .5, max(max(span.r, span.g), span.b));
  vec3 coverage = (c-lo) / max(span, vec3(.001));
  vec3 hard = lo + span*smoothstep(.24, .76, coverage);
  return mix(c, hard, .65*smoothstep(.15, .52, span));
}

void main() {
  vec2 size = vec2(textureSize(signalImage, 0));
  vec2 pixel = vec2(gl_FragCoord.x, outputSize.y - gl_FragCoord.y);
  bool photo = isPhoto(pixel);
  float edge = 0.;
  vec3 native = vec3(0.);
  if (!photo) native = uiPixel(ivec2(pixel), edge);
  vec3 local = pow(native, vec3(2.2));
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
      // UI strokes drive only their own output pixel, without sampling neighbours.
      vec3 energy = photo ? current(strip/outputSize.x, (line+.5)/size.y) : local;
      // Beam blooming and lateral light diffusion in the faceplate.
      vec3 sx = .20 + .085 * energy;
      vec3 sy = .095 + .085 * energy;
      vec3 vx = sx*sx + aperture.x;
      vec3 vy = sy*sy + aperture.y;
      vec3 radius2 = dx*dx/vx + dy*dy/vy;
      // Normalized Gaussian: a focused spot is brighter at its centre.
      light += energy * exp(-.5*radius2) / (6.283185*sqrt(vx*vy));
    }
  }
  // Store linear emission before highlight compression. Keep a little direct
  // drive on the UI so a one-pixel stroke survives a scan-line trough.
  vec3 flux = mix(1.32*light, local, .46*edge);
  color = vec4(flux / rangeScale, 1.-edge);
}
