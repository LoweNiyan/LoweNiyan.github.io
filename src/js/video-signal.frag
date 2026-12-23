#version 300 es
precision highp float;
uniform sampler2D page;
uniform vec2 signalSize;
out vec4 color;

void main() {
  vec2 uv = gl_FragCoord.xy / signalSize;
  vec2 d = .24 / signalSize;
  vec3 a = texture(page, uv + d).rgb;
  vec3 b = texture(page, uv - d).rgb;
  vec3 c = texture(page, uv + vec2(d.x,-d.y)).rgb;
  vec3 e = texture(page, uv - vec2(d.x,-d.y)).rgb;
  // Keep the weight of fine dark strokes when a pixel straddles ink and paper.
  vec3 average = .25 * (a+b+c+e);
  vec3 darkest = min(min(a,b),min(c,e));
  vec3 drive = mix(average, darkest, .22);
  // Pre-emphasize fine detail before the finite beam spot softens it.
  vec2 pixel = 1. / signalSize;
  vec3 surround = .25 * (texture(page, uv + vec2(pixel.x,0.)).rgb
                       + texture(page, uv - vec2(pixel.x,0.)).rgb
                       + texture(page, uv + vec2(0.,pixel.y)).rgb
                       + texture(page, uv - vec2(0.,pixel.y)).rgb);
  color = vec4(drive + .24*(drive-surround), 1.);
}
