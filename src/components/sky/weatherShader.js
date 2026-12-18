/**
 * Full-screen weather, drawn in one fragment shader over the sky gradient:
 * clouds on a receding plane that drift with the real wind, an overcast
 * wash, ground fog, rain streaks, snow, and lightning. Output is
 * premultiplied alpha so the CSS sky shows through wherever it is clear.
 */

export const VERTEX = /* glsl */ `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

export const FRAGMENT = /* glsl */ `
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform float uCloud;   // 0-1 cover
uniform float uRain;    // 0-1 intensity
uniform float uSnow;    // 0-1 intensity
uniform float uFog;     // 0-1 density
uniform float uStorm;   // 0-1 darkness
uniform float uFlash;   // 0-1 lightning
uniform float uLight;   // 0 night, 1 day
uniform float uWarm;    // 0-1 sunrise/sunset glow
uniform vec2 uWind;     // drift direction * strength
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uBottom;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = r * p;
    a *= 0.5;
  }
  return v;
}

// Paint (c, a) over the premultiplied accumulator.
void over(inout vec4 acc, vec3 c, float a) {
  acc.rgb = c * a + acc.rgb * (1.0 - a);
  acc.a = a + acc.a * (1.0 - a);
}

float rainLayer(vec2 uv, float scale, float speed, float seed, float aspect) {
  uv.x *= aspect;
  uv.x += uv.y * uWind.x * 0.12;           // slant with the wind
  vec2 st = uv * vec2(scale, scale * 0.18);
  st.y += uTime * speed;
  vec2 id = floor(st);
  vec2 f = fract(st);
  if (hash(id + seed) > uRain * 0.9 + 0.05) return 0.0;
  float x = 0.15 + 0.7 * hash(id + seed + 1.3);
  float y0 = 0.6 * hash(id + seed + 2.7);
  float t = f.y - y0;
  float len = 0.35;
  float body = step(0.0, t) * smoothstep(len, 0.0, t);
  float width = 0.06;
  float line = smoothstep(width, 0.0, abs(f.x - x));
  return line * body;
}

float snowLayer(vec2 uv, float scale, float speed, float seed, float aspect) {
  uv.x *= aspect;
  uv.y += uTime * speed;
  uv.x += uWind.x * uTime * 0.01 + sin(uTime * 0.7 + uv.y * 4.0 + seed) * 0.015;
  vec2 st = uv * scale;
  vec2 id = floor(st);
  vec2 f = fract(st) - 0.5;
  if (hash(id + seed) > uSnow * 0.45 + 0.03) return 0.0;
  vec2 o = (vec2(hash(id + seed + 1.0), hash(id + seed + 2.0)) - 0.5) * 0.6;
  float d = length(f - o);
  return smoothstep(0.09, 0.0, d);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;      // 0-1, y up
  float aspect = uRes.x / uRes.y;
  vec4 acc = vec4(0.0);

  // ---- Overcast wash: greys the sky out as cover closes in ----
  float luma = dot(uMid, vec3(0.3, 0.59, 0.11));
  // Overcast nights glow a faint grey, lit from below by towns and cities.
  vec3 grey = mix(vec3(0.12, 0.13, 0.17), mix(vec3(luma), uMid, 0.25), uLight);
  grey *= 1.0 - 0.45 * uStorm;
  float wash = smoothstep(0.45, 1.0, uCloud) * 0.6 + uStorm * 0.25 + uFog * 0.35;
  over(acc, grey, clamp(wash, 0.0, 0.85));

  // ---- Clouds on a plane receding to a horizon just below the screen ----
  if (uCloud > 0.01) {
    float h = uv.y + 0.22;
    float depth = 1.0 / h;
    vec2 p = vec2((uv.x - 0.5) * aspect * depth, depth) * 0.9;
    vec2 q = p + uWind * uTime * 0.015;
    vec2 w = vec2(fbm(q * 1.2 + uTime * 0.008), fbm(q * 1.2 + 5.2 - uTime * 0.01));
    float n = fbm(q * 1.5 + w * 0.7);
    float n2 = fbm(q * 1.5 + w * 0.7 + vec2(0.05, -0.09));

    float threshold = mix(0.74, 0.18, uCloud);
    float d = smoothstep(threshold, threshold + 0.22, n);
    float shade = clamp((n - n2) * 4.0 + 0.55, 0.0, 1.0);

    vec3 litDay = mix(vec3(1.0, 0.99, 0.97), uBottom * 1.15, uWarm * 0.7);
    vec3 shadowDay = mix(vec3(0.62, 0.66, 0.74), uMid, 0.3);
    vec3 litNight = uMid * 1.7 + 0.04;
    vec3 shadowNight = uTop * 0.9;
    vec3 lit = mix(litNight, litDay, uLight);
    vec3 shadow = mix(shadowNight, shadowDay, uLight);
    lit *= 1.0 - 0.45 * uStorm;
    shadow *= 1.0 - 0.6 * uStorm;

    vec3 col = mix(shadow, lit, shade) + uFlash * 0.7;
    float near = smoothstep(7.0, 2.2, depth);          // fade into the distance
    col = mix(mix(uBottom, grey, uCloud), col, 0.35 + 0.65 * near);
    over(acc, col, d * mix(0.45, 0.97, near));
  }

  // ---- Ground fog, thickest low on the screen ----
  if (uFog > 0.01) {
    float f1 = fbm(vec2(uv.x * aspect * 1.6 + uTime * 0.025, uv.y * 2.5));
    float f2 = fbm(vec2(uv.x * aspect * 3.0 - uTime * 0.04, uv.y * 4.0 + 3.0));
    float body = 0.5 * f1 + 0.5 * f2;
    float low = clamp(1.35 - uv.y * 0.95, 0.0, 1.0);
    vec3 fogCol = mix(uMid * 1.25 + 0.06, mix(vec3(0.88, 0.89, 0.91), uBottom, 0.2), uLight);
    // A flat milky veil everywhere, with drifting banks thickest low down.
    over(acc, fogCol, uFog * 0.45);
    over(acc, fogCol, uFog * clamp(low * (0.3 + 0.95 * body), 0.0, 0.95));
  }

  // Precipitation thins out behind the hero text so it stays readable.
  vec2 c = (uv - vec2(0.5, 0.48)) * vec2(aspect, 1.0);
  float clearing = 1.0 - 0.55 * exp(-dot(c, c) * 9.0);

  // ---- Rain, three depths ----
  if (uRain > 0.01) {
    float r = rainLayer(uv, 26.0, 7.0, 1.0, aspect) * 0.45
            + rainLayer(uv, 42.0, 9.0, 7.0, aspect) * 0.32
            + rainLayer(uv, 70.0, 11.0, 13.0, aspect) * 0.22;
    vec3 rainCol = mix(vec3(0.7, 0.75, 0.85), vec3(0.92, 0.95, 1.0), uLight);
    over(acc, rainCol, clamp(r * (0.5 + 0.6 * uRain) * clearing, 0.0, 0.8));
  }

  // ---- Snow, three depths ----
  if (uSnow > 0.01) {
    float s = snowLayer(uv, 11.0, 0.05, 2.0, aspect) * 0.85
            + snowLayer(uv, 19.0, 0.035, 5.0, aspect) * 0.6
            + snowLayer(uv, 32.0, 0.022, 9.0, aspect) * 0.4;
    over(acc, vec3(1.0), clamp(s * clearing, 0.0, 0.9));
  }

  // ---- Lightning lights the whole sky ----
  over(acc, vec3(0.9, 0.93, 1.0), uFlash * 0.35);

  gl_FragColor = acc;
}
`
