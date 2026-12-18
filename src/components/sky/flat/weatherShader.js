/**
 * Full-screen weather, drawn in one fragment shader over the CSS sky
 * gradient. Clouds come in three heights, each with its own form:
 *
 *   high  cirrus (wind-combed streaks) thickening into a cirrostratus veil
 *   mid   altocumulus (rows of small puffs) thickening into altostratus
 *   low   cumulus (heaped puffs) through stratocumulus to a flat stratus deck
 *
 * Sunlight changes colour with the sun's altitude, and higher clouds stay
 * lit longer after sunset than lower ones — which is why cirrus glows pink
 * and orange while the low clouds have already gone grey. On top: fog,
 * rain, snow, lightning, and the odd contrail.
 *
 * Output is premultiplied alpha, so the CSS sky shows through wherever it
 * is clear.
 */

export const VERTEX = /* glsl */ `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

export const FRAGMENT = /* glsl */ `
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform float uLow;      // 0-1 cover, low layer
uniform float uMidC;     // 0-1 cover, mid layer
uniform float uHigh;     // 0-1 cover, high layer
uniform float uRain;
uniform float uSnow;
uniform float uFog;
uniform float uStorm;
uniform float uFlash;
uniform float uSunAlt;   // degrees
uniform float uLight;    // 0 night, 1 day
uniform float uSunset;   // 0-1 sunset forecast score
uniform float uHorizon;  // 0-1 how open the horizon toward the sun is
uniform float uWarmth;   // 0-1 haze and dust reddening the light
uniform vec2 uWind;      // drift direction * strength
uniform vec4 uTrail;     // contrail: origin.xy, angle, how far it has flown
uniform float uTrailAge; // 0 fresh, 1 gone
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

// Round puffs scattered on a grid: 1 at a puff's centre, falling to 0 at its
// edge. \`fill\` is the share of cells with a puff, \`size\` scales them, so
// sparse small puffs read as fair-weather cumulus and dense large ones
// merge into a lumpy layer.
float puffs(vec2 p, float fill, float size, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float best = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 id = i + g;
      if (hash(id + seed) > fill) continue;
      vec2 o = vec2(hash(id + seed + 1.7), hash(id + seed + 3.1));
      float r = size * (0.45 + 0.4 * hash(id + seed + 5.3));
      best = max(best, sqrt(max(0.0, 1.0 - length(g + o - f) / r)));   // dome, not cone
    }
  }
  return best;
}

float fbm6(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    v += a * noise(p);
    p = r * p;
    a *= 0.5;
  }
  return v;
}

void over(inout vec4 acc, vec3 c, float a) {
  acc.rgb = c * a + acc.rgb * (1.0 - a);
  acc.a = a + acc.a * (1.0 - a);
}

// Colour of direct sunlight on a cloud. \`lift\` is how many degrees higher
// the cloud sees the sun than the ground does: high cloud catches the last
// light after sunset, so it lights up pink while lower cloud is in shadow.
vec3 sunlight(float lift) {
  float a = uSunAlt + lift;
  vec3 c = vec3(1.0, 0.97, 0.93);                                  // midday white
  c = mix(vec3(1.0, 0.8, 0.52), c, smoothstep(8.0, 22.0, a));      // gold
  c = mix(vec3(1.0, 0.56, 0.24), c, smoothstep(1.0, 9.0, a));      // orange
  c = mix(vec3(0.95, 0.4, 0.45), c, smoothstep(-4.0, 1.5, a));     // pink
  // Near sunset the light is only as good as the forecast: a blocked
  // horizon shades it grey, haze and dust deepen it toward red.
  float low = 1.0 - smoothstep(2.0, 14.0, a);
  vec3 grey = vec3(dot(c, vec3(0.3, 0.5, 0.2)));
  c = mix(c, mix(grey, c, 0.35 + 0.65 * uSunset), low);
  c *= mix(1.0, 0.45 + 0.55 * uHorizon, low);
  c = mix(c, c * vec3(1.05, 0.88, 0.72), low * uWarmth * 0.6);
  return c * smoothstep(-8.0, -2.5, a);
}

// Light that isn't direct sun: the blue of the sky by day, dim at night.
vec3 ambient() {
  vec3 day = mix(vec3(0.58, 0.63, 0.74), uMid, 0.35);
  vec3 night = uMid * 1.3 + vec3(0.03, 0.035, 0.05);
  return mix(night, day, uLight) * (1.0 - 0.5 * uStorm);
}

// Screen point to a point on a cloud plane seen in perspective. A higher
// plane has its horizon further down, so it looks flatter and finer.
vec2 plane(vec2 uv, float aspect, float horizon, float scale) {
  float depth = 1.0 / (uv.y + horizon);
  return vec2((uv.x - 0.5) * aspect * depth, depth) * scale;
}

mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float rainLayer(vec2 uv, float scale, float speed, float seed, float aspect) {
  uv.x *= aspect;
  uv.x += uv.y * uWind.x * 0.12;
  vec2 st = uv * vec2(scale, scale * 0.18);
  st.y += uTime * speed;
  vec2 id = floor(st);
  vec2 f = fract(st);
  if (hash(id + seed) > uRain * 0.9 + 0.05) return 0.0;
  float x = 0.15 + 0.7 * hash(id + seed + 1.3);
  float t = f.y - 0.6 * hash(id + seed + 2.7);
  float body = step(0.0, t) * smoothstep(0.35, 0.0, t);
  return smoothstep(0.06, 0.0, abs(f.x - x)) * body;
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
  return smoothstep(0.09, 0.0, length(f - o));
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;      // 0-1, y up
  float aspect = uRes.x / uRes.y;
  vec4 acc = vec4(0.0);
  vec3 amb = ambient();
  float windAngle = atan(uWind.y, uWind.x);

  // ---- Overcast wash: a thick deck greys out the whole sky ----
  float luma = dot(uMid, vec3(0.3, 0.59, 0.11));
  vec3 grey = mix(vec3(0.12, 0.13, 0.17), mix(vec3(luma), uMid, 0.25), uLight) * (1.0 - 0.45 * uStorm);
  float deck = max(uLow, uMidC * 0.9);
  float wash = smoothstep(0.6, 1.0, deck) * 0.65 + uStorm * 0.25 + uFog * 0.35;
  over(acc, grey, clamp(wash, 0.0, 0.85));

  // Clouds thin out toward the bottom of the screen, where they are far off.
  float distant = smoothstep(-0.05, 0.4, uv.y);

  // ---- High: cirrus streaks, combed out along the wind ----
  if (uHigh > 0.01) {
    vec2 p = plane(uv, aspect, 0.8, 1.6);
    p += uWind * uTime * 0.004;
    p = rot(-windAngle) * p;
    vec2 s = p * vec2(0.5, 5.5);                           // stretch along the wind
    float curl = fbm(s * 0.3 + 3.1);
    s.y += curl * 2.2;                                     // hooked, curling strands
    float n = fbm(s + 9.0);
    float hair = pow(1.0 - abs(2.0 * fbm(s * vec2(1.0, 2.6) + 4.0) - 1.0), 3.0);
    float threshold = mix(0.64, 0.34, uHigh);
    float d = smoothstep(threshold, threshold + 0.14, n) * (0.25 + 0.75 * hair);
    vec3 col = amb * 0.25 + sunlight(6.0) * 1.05;
    // Cirrostratus: the strands merge into a thin, even, milky veil.
    float veilAmount = smoothstep(0.7, 1.0, uHigh);
    over(acc, col, d * 0.9 * (0.5 + 0.5 * distant) * (1.0 - 0.75 * veilAmount));
    float veil = veilAmount * (0.26 + 0.12 * n);
    over(acc, amb * 0.5 + sunlight(6.0) * 0.6, veil);
  }

  // ---- Mid: altocumulus, rows of small puffs (a "mackerel sky") ----
  if (uMidC > 0.01) {
    vec2 p = plane(uv, aspect, 0.6, 1.2);
    p += uWind * uTime * 0.007;
    vec2 cellP = rot(-windAngle + 1.2) * p * vec2(20.0, 13.0);   // rows across the wind
    cellP += vec2(fbm(cellP * 0.25), fbm(cellP * 0.25 + 4.0)) * 1.2;
    float patches = fbm(p * 0.9 + 11.0);
    float group = smoothstep(0.62 - uMidC * 0.45, 0.72 - uMidC * 0.4, patches);
    float pf = puffs(cellP, mix(0.5, 1.0, uMidC), mix(0.75, 1.15, uMidC), 21.0);
    float rough = (fbm(cellP * 3.0) - 0.5) * 0.6;
    float sheet = smoothstep(0.75, 1.0, uMidC);
    float d = smoothstep(0.05, 0.45, pf + rough) * group * (1.0 - 0.9 * sheet);
    float shade = clamp(0.4 + pf * 0.9 + rough, 0.0, 1.0);
    vec3 col = amb * 0.6 + sunlight(3.0) * (0.3 + 0.7 * shade);
    over(acc, col, d * 0.92 * distant);

    // Altostratus: a featureless grey sheet that dims the sun.
    over(acc, amb * 0.85 + sunlight(3.0) * 0.18, sheet * (0.62 + 0.2 * patches));
  }

  // ---- Low: heaped cumulus, stratocumulus, and a flat stratus deck ----
  if (uLow > 0.01) {
    vec2 p = plane(uv, aspect, 0.45, 1.3);
    vec2 q = p + uWind * uTime * 0.012;

    // Cover is cut out of fractal noise with an exponential edge (Hugo
    // Elias's method): firm, detailed edges on fair-weather cumulus, softer
    // and wider as it closes in toward stratocumulus.
    vec2 w = vec2(fbm(q * 0.7 + uTime * 0.004), fbm(q * 0.7 + 5.2 - uTime * 0.005));
    float n = fbm6(q * 2.2 + w * 0.45);
    float nUp = fbm6((q + vec2(0.0, -0.035)) * 2.2 + w * 0.45);
    float threshold = mix(0.66, 0.3, uLow);
    float c = max(0.0, n - threshold);
    float d = 1.0 - exp(-c * mix(26.0, 9.0, uLow));
    float stratus = smoothstep(0.85, 1.0, uLow);
    float mass = fbm(q * 1.2);
    d = max(d, stratus * (0.88 + 0.12 * mass));

    // Sunlit where the cloud thins upward; thick middles fall into grey.
    float thick = 1.0 - exp(-c * 7.0);
    float shade = clamp(0.62 + (n - nUp) * 7.0 - thick * 0.3, 0.0, 1.0);
    shade = mix(shade, 0.3 + 0.2 * mass, stratus);
    vec3 ambientCol = amb * mix(0.62, 0.8, uLight);
    vec3 col = ambientCol + sunlight(0.0) * shade * (0.9 - 0.5 * stratus);
    col *= 1.0 - 0.55 * uStorm;
    col += uFlash * 0.7;

    col = mix(mix(uBottom, grey, uLow), col, 0.45 + 0.55 * distant);
    over(acc, col, d * mix(0.6, 0.98, distant));
  }

  // ---- Contrail: a thin line drawn across the sky that slowly spreads ----
  if (uTrailAge < 1.0 && uTrail.w > 0.0) {
    vec2 o = uTrail.xy * vec2(aspect, 1.0);
    vec2 dir = vec2(cos(uTrail.z), sin(uTrail.z));
    vec2 rel = uv * vec2(aspect, 1.0) - o;
    float along = dot(rel, dir);
    float across = abs(dot(rel, vec2(-dir.y, dir.x)));
    float behind = uTrail.w - along;                       // distance behind the plane
    if (along > 0.0 && behind > 0.0) {
      float spread = 0.0015 + behind * 0.006 + uTrailAge * 0.012;
      float wobble = 1.0 + 0.4 * (fbm(vec2(along * 6.0, uTrailAge * 3.0)) - 0.5);
      float line = smoothstep(spread * wobble, 0.0, across);
      float fade = (1.0 - uTrailAge) * smoothstep(0.0, 0.02, behind) * (0.55 + 0.45 * fbm(vec2(along * 14.0, 2.0)));
      over(acc, amb * 0.5 + sunlight(8.0) * 0.9, line * fade * 0.75);
    }
  }

  // ---- Ground fog, thickest low on the screen ----
  if (uFog > 0.01) {
    float f1 = fbm(vec2(uv.x * aspect * 1.6 + uTime * 0.025, uv.y * 2.5));
    float f2 = fbm(vec2(uv.x * aspect * 3.0 - uTime * 0.04, uv.y * 4.0 + 3.0));
    float body = 0.5 * f1 + 0.5 * f2;
    float low = clamp(1.35 - uv.y * 0.95, 0.0, 1.0);
    vec3 fogCol = mix(uMid * 1.25 + 0.06, mix(vec3(0.88, 0.89, 0.91), uBottom, 0.2), uLight);
    over(acc, fogCol, uFog * 0.45);
    over(acc, fogCol, uFog * clamp(low * (0.3 + 0.95 * body), 0.0, 0.95));
  }

  // Precipitation thins out behind the hero text so it stays readable.
  vec2 c = (uv - vec2(0.5, 0.5)) * vec2(aspect, 1.0);
  float clearing = 1.0 - 0.55 * exp(-dot(c, c) * 9.0);

  if (uRain > 0.01) {
    float r = rainLayer(uv, 26.0, 7.0, 1.0, aspect) * 0.45
            + rainLayer(uv, 42.0, 9.0, 7.0, aspect) * 0.32
            + rainLayer(uv, 70.0, 11.0, 13.0, aspect) * 0.22;
    vec3 rainCol = mix(vec3(0.7, 0.75, 0.85), vec3(0.92, 0.95, 1.0), uLight);
    over(acc, rainCol, clamp(r * (0.5 + 0.6 * uRain) * clearing, 0.0, 0.8));
  }

  if (uSnow > 0.01) {
    float s = snowLayer(uv, 11.0, 0.05, 2.0, aspect) * 0.85
            + snowLayer(uv, 19.0, 0.035, 5.0, aspect) * 0.6
            + snowLayer(uv, 32.0, 0.022, 9.0, aspect) * 0.4;
    over(acc, vec3(1.0), clamp(s * clearing, 0.0, 0.9));
  }

  over(acc, vec3(0.9, 0.93, 1.0), uFlash * 0.35);

  gl_FragColor = acc;
}
`
