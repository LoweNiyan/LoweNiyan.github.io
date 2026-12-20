#version 300 es
precision highp float;
uniform sampler2D picture;
uniform float time;
uniform vec2 size;
out vec4 color;

float noiseAt(vec2 p) {
  vec3 v = fract(p.xyx * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

void main() {
  vec2 uv = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
  vec2 centered = uv - .5;
  float tick = floor(time * 24.);
  float line = floor(uv.y * 480.);
  float jitter = noiseAt(vec2(line, tick)) - .5;
  float snow = noiseAt(floor(gl_FragCoord.xy) + tick * 37.);

  // A travelling tracking error, with occasional loss of vertical sync.
  float phase = fract(time * .21 + .96);
  float dist = abs(fract(uv.y - phase + .5) - .5);
  float band = 1. - smoothstep(.0, .065, dist);
  float burst = smoothstep(.72, .98, sin(time * 1.79) * .68 + sin(time * 3.1) * .32);
  float block = noiseAt(vec2(floor(uv.y * 37.), floor(time * 12.))) - .5;
  float stress = band + burst * .75;
  float tear = (.085 * block + .024 * jitter) * stress;
  tear += (1.2 * jitter + 1.1 * sin(uv.y * 91. + time * 7.)) / size.x;
  tear += .032 * band * sin(dist * 82. + time * 6.);
  vec2 p = uv + centered * (dot(centered, centered) - .5) * .042;
  p.x += tear;
  p.y += .012 * burst * sin(time * 17.) + .001 * jitter * band;

  // Chroma lags the brightness signal. Wrap torn lines to the opposite edge.
  vec2 skew = vec2(.85 / size.x + stress * .009, 0.);
  vec3 rgb = texture(picture, fract(p)).rgb;
  rgb.r = texture(picture, fract(p + skew)).r;
  rgb.b = texture(picture, fract(p - skew)).b;
  rgb = mix(rgb, texture(picture, fract(p - vec2(.015, 0.))).rgb, .08 + .12 * stress);
  float dropout = smoothstep(.3, .49, jitter) * band;
  rgb = mix(rgb, vec3(snow), min(.85, .045 + dropout * .78 + .16 * stress));
  rgb += (snow - .5) * .075 + jitter * (.04 + .13 * stress);
  color = vec4(rgb, 1.);
}
