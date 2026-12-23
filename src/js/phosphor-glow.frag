#version 300 es
precision highp float;
uniform sampler2D emission;
uniform float rangeScale;
uniform float nearLevel;
out vec4 color;

// The mip pyramid contains area averages of actual RGB phosphor emission.
// Four bilinear taps soften the block boundaries at each diffusion radius.
vec3 scatter(vec2 uv, float level) {
  vec2 d = .45 * exp2(level) / vec2(textureSize(emission, 0));
  return .25 * rangeScale * (
    textureLod(emission, uv + d, level).rgb +
    textureLod(emission, uv - d, level).rgb +
    textureLod(emission, uv + vec2(d.x,-d.y), level).rgb +
    textureLod(emission, uv - vec2(d.x,-d.y), level).rgb);
}

void main() {
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(emission, 0));
  vec4 sample0 = texelFetch(emission, ivec2(gl_FragCoord.xy), 0);
  vec3 core = sample0.rgb * rangeScale;
  vec3 nearGlow = scatter(uv, nearLevel);
  vec3 farGlow = scatter(uv, nearLevel + 2.);
  // Limit veiling glare over small type, especially dark strokes on white.
  vec3 flux = core + (.087*nearGlow + .034*farGlow) * mix(.38, 1., sample0.a);
  vec3 peak = max(flux - .84, 0.);
  flux = min(flux, .84) + peak / (1. + peak * 5.);
  color = vec4(pow(flux, vec3(1./2.2)), 1.);
}
