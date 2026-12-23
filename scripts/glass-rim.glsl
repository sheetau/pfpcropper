// Sample the low-frequency illumination independently of the 1px face frost.
// Suppress neutral light gradually, preserving the hue of each incident color.
uniform sampler2D uRimLight;
uniform vec4 uLocalToRimLight;

vec3 incidentColor(vec2 p) {
  vec2 uv = p * uLocalToRimLight.xy + uLocalToRimLight.zw;
  vec3 rgb = textureLod(uRimLight, uv, 0.0).rgb;
  float peak = max(rgb.r, max(rgb.g, rgb.b));
  float chroma = peak - min(rgb.r, min(rgb.g, rgb.b));
  return rgb * smoothstep(0.0, 0.2, chroma / max(peak, 0.001));
}

// Each circular arc shares a light direction. Along a straight side the
// sampling ring slides continuously with the nearest point on the contour.
vec3 reflectedLight(vec2 edge, Field f) {
  float r = min(f.r, 0.5 * REFLECTION_REACH);
  vec2 center = edge - r * f.n;
  vec2 x = vec2(r + 0.3 * REFLECTION_REACH, 0.0);
  vec2 y = x.yx;
  vec2 a = (x + y) * 0.70710678;
  vec2 b = (x - y) * 0.70710678;
  vec3 dx = incidentColor(center + x) - incidentColor(center - x);
  vec3 dy = incidentColor(center + y) - incidentColor(center - y);
  vec3 da = incidentColor(center + a) - incidentColor(center - a);
  vec3 db = incidentColor(center + b) - incidentColor(center - b);

  // First angular moment of the incident light, per color channel. Uniform
  // backgrounds cancel. A boundary crossing the rim isn't a special case.
  const float scale = 1.0 / (1.0 + 2.0 * 0.70710678);
  vec3 gx = (dx + (da + db) * 0.70710678) * scale;
  vec3 gy = (dy + (da - db) * 0.70710678) * scale;
  vec3 power = gx * gx + gy * gy;
  vec3 facing = max(vec3(0.0), f.n.x * gx + f.n.y * gy);
  // Same cosine-cubed lobe as finish(), only on the side facing the light.
  // |g| * cos^3(theta) = max(0, dot(n, g))^3 / |g|^2.
  vec3 shine = facing * facing * facing / max(power, vec3(1e-6));
  return shine * inversesqrt(0.06 + sqrt(max(power.r, max(power.g, power.b))));
}

vec3 ambientRim(vec3 lit, vec2 p, Field f) {
  float within = max(-f.d, 0.0);
  float rawBevel = rimCoverage(-f.d, 0.85 * BEVEL);
  float bevel = rawBevel / max(coverage(f.d), 1e-4);
  float sheen = 1.0 - within / SHEEN_DEPTH;
  vec3 light = reflectedLight(p - f.d * f.n, f);
  return lit + (1.0 - lit) * light * min(1.0, 0.26 * sheen + 0.88 * bevel);
}
