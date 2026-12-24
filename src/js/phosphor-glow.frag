#version 300 es
precision highp float;
uniform sampler2D emission;
uniform float rangeScale;
uniform float nearLevel;
uniform float glowStrength;
uniform vec2 patchOrigin;
out vec4 color;

// The mip pyramid contains area averages of actual RGB phosphor emission.
// Four bilinear taps soften the block boundaries at each diffusion radius.
vec4 scatter(vec2 uv, float level) {
  vec2 d = .45 * exp2(level) / vec2(textureSize(emission, 0));
  return .25 * (
    textureLod(emission, uv + d, level) +
    textureLod(emission, uv - d, level) +
    textureLod(emission, uv + vec2(d.x,-d.y), level) +
    textureLod(emission, uv - vec2(d.x,-d.y), level));
}

// Only light arriving from a brighter neighbourhood forms a halo.
// A uniform field and the centre of a bright emitter receive no extra gain.
vec3 halo(vec4 light, float local) {
  float excess = max(light.a - local - .001, 0.);
  return light.rgb * rangeScale * (excess / max(light.a, .001));
}

void main() {
  vec2 coord = gl_FragCoord.xy - patchOrigin;
  vec2 uv = coord / vec2(textureSize(emission, 0));
  vec4 sample0 = texelFetch(emission, ivec2(coord), 0);
  vec3 core = sample0.rgb * rangeScale;
  vec3 flux = core;
  if (glowStrength > 0.) {
    vec3 nearGlow = halo(scatter(uv, nearLevel), sample0.a);
    vec3 farGlow = halo(scatter(uv, nearLevel + 2.), sample0.a);
    float edge = smoothstep(.07, .5, fwidth(sample0.a));
    flux += glowStrength * (.087*nearGlow + .034*farGlow) * mix(1., .38, edge);
  }
  vec3 peak = max(flux - .84, 0.);
  flux = min(flux, .84) + peak / (1. + peak * 5.);
  color = vec4(pow(flux, vec3(1./2.2)), 1.);
}
