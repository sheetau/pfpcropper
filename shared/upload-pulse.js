import { listen, onLeave, watch } from "./lifecycle.js";

// Pulse Inner / Glow from Libraries.dev's border-beam (MIT). Each row uses
// the source motion region, quadrant and relative sizes of its three layers.
const lights = [
  // x%, y%, region, quadrant, fringe RGB, ring, inner, bloom (radii in px)
  [17, 0, 1, "tl", "255 215 211", [70, 40], [65, 35], [84, 48]],
  [50, 0, 2, "tl", "201 226 255", [60, 35], [55, 30], [72, 42]],
  [0, 74, 3, "bl", "210 245 222", [40, 70], [35, 65], [48, 84]],
  [0, 25, 1, "tl", "204 243 239", [20, 35], [15, 30]],
  [76, 100, 2, "br", "221 213 255", [180, 32], [173, 28], [216, 38]],
  [26, 100, 3, "bl", "205 226 255", [85, 26], [80, 22], [102, 31]],
  [84, 0, 1, "tr", "255 224 198", [74, 32], [69, 28], [89, 38]],
  [100, 26, 2, "tr", "251 212 230", [26, 42], [22, 38]],
  [100, 75, 3, "br", "226 214 254", [52, 48], [47, 44], [62, 58]],
];
const lightsPerEdge = { top: 3, bottom: 2, left: 2, right: 2 };

// Dark preset, duration 2.3s. The regions breathe and drift on independent
// clocks. Only their excursion, travel and ignition are damped at rest.
const size = .28, sizePeriod = 2.6, driftPeriod = 1.9;
const regions = [
  { id: 1, width: [-1, 1.1], height: [.9, -.85], x: [-1, .9], y: [.55, -.7], periods: [.9, 1.26, 1.6] },
  { id: 2, width: [1, -.85], height: [-.8, 1.05], x: [.8, -.9], y: [-1, .65], periods: [1.1, .81, 1.88] },
  { id: 3, width: [-.6, 1.15], height: [.75, -1], x: [-.6, 1], y: [-.85, .45], periods: [.98, 1.4, 1.45] },
];
const quadrants = [["tl", 1, 0], ["tr", 1.32, .28], ["bl", .84, .55], ["br", 1.58, .83]];
const pulseClocks = lights.map((light, index) => {
  const [, py, region] = light;
  const group = lights.filter(other => other[2] === region);
  return {
    index, region: regions[region - 1], horizontal: py === 0 || py === 100,
    phase: group.indexOf(light) / group.length + (region - 1) * .19,
  };
});
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const visible = new Set();
let frame = 0, lastPaint = -Infinity;

function wave(time, period, delay = 0) {
  return (1 - Math.cos(2 * Math.PI * (time - delay) / period)) / 2;
}

function interpolate([from, to], t) {
  return from + (to - from) * t;
}

function paint(host, time) {
  const style = getComputedStyle(host);
  const activity = Number(style.getPropertyValue("--pulse-activity"));
  const strength = Number(style.getPropertyValue("--pulse-strength") || 1);
  const excursion = (.44 + .56 * activity) * strength;
  const set = (key, value, unit = "") =>
    host.style.setProperty("--pulse-" + key, value.toFixed(3) + unit);
  for (const { id, width, height, periods: [wp, hp] } of regions) {
    set("w" + id, 1 + size * excursion * interpolate(width, wave(time, sizePeriod * wp)));
    set("h" + id, 1 + size * excursion * interpolate(height, wave(time, sizePeriod * hp)));
  }
  set("height", Math.max(.01, strength) * (.64 + .36 * activity) * (1 + .34 * excursion * (2 * wave(time, 2.4) - 1)));
  set("hue", (time / 16 % 1) * 360, "deg");
  for (const [q, period, delay] of quadrants) {
    const pulse = wave(time, driftPeriod * period, driftPeriod * delay);
    const idle = .28 + .29 * pulse ** 3;
    set(q, strength * (idle + activity * (.52 + .48 * pulse - idle)));
  }
  for (const { index, region, phase, horizontal } of pulseClocks) {
    // Members of each group share a period and peak a third of a cycle apart.
    // One is always rising or near its peak, even as the groups drift apart.
    const period = driftPeriod * (2.35 + .24 * region.id);
    const swell = wave(time, period, phase * period);
    set("crest" + index, .035 + .965 * swell ** 1.8);

    // The accent lifts a quarter cycle after the light slides along the edge.
    const sweepPeriod = driftPeriod * region.periods[2];
    const slide = wave(time, sweepPeriod, phase * sweepPeriod);
    const rise = wave(time, sweepPeriod, (phase + .25) * sweepPeriod) ** 2;
    set("slide" + index, excursion * interpolate(horizontal ? region.x : region.y, slide));
    set("lift" + index, excursion * rise);
  }
  set("bloom-opacity", strength * (.22 + .44 * activity));
}

function tick(now) {
  if (now - lastPaint >= 1000 / 30 - 2) {
    for (const host of visible) paint(host, reduced.matches ? 1.2 : now / 1000);
    lastPaint = now;
  }
  frame = visible.size && !reduced.matches ? requestAnimationFrame(tick) : 0;
}

function gradient([w, h], light, layer = "ring") {
  const { index, x, y, scaleX, scaleY, slideX, slideY, liftX, liftY, horizontal, region, quad, fringe } = light;
  const accent = layer === "accent";
  const frozen = layer === "bloom";
  if (accent) {
    w *= horizontal ? .68 : .28;
    h *= horizontal ? .28 : .68;
  }
  const width = (w * scaleX).toFixed(2) + "px";
  const height = (h * scaleY).toFixed(2) + "px";
  const breathe = " * var(--pulse-height)";
  const rx = frozen ? width : `calc(${width} * var(--pulse-w${region})${horizontal ? "" : breathe})`;
  const ry = frozen ? height : `calc(${height} * var(--pulse-h${region})${horizontal ? breathe : ""})`;
  function center(origin, slide, lift) {
    if (frozen) return origin;
    const offset = accent ? ` + ${lift}px * var(--pulse-lift${index})` : "";
    return `calc(${origin} + ${slide}px * var(--pulse-slide${index})${offset})`;
  }
  const cx = center(x, slideX, liftX);
  const cy = center(y, slideY, liftY);
  const gain = accent ? ` * .38 * var(--pulse-lift${index})` : layer === "ring" ? " * var(--pulse-reveal)" : "";
  const alpha = frozen ? ".38" : `calc(var(--pulse-${quad}) * var(--pulse-crest${index})${gain})`;
  // Keep the source's linear alpha falloff. Dispersion shows only in the
  // tail of each footprint, where the colour channels fall off unevenly.
  return `radial-gradient(ellipse ${rx} ${ry} at ${cx} ${cy},
    rgb(255 255 255 / ${alpha}), rgb(255 255 255 / calc(.6 * ${alpha})) 40%,
    rgb(${fringe} / calc(.30 * ${alpha})) 70%, transparent)`;
}

function maskImage(width, height, d, depth) {
  // Render once per contour. The stroke is centred on the actual crop path
  // and clipped by its outer edge, including at intermediate squircle radii.
  const strokes = [];
  for (let i = depth; i > 0; i--) {
    strokes.push(`<use href="#p" stroke="white" opacity="${1 / i}" stroke-width="${2 * i}"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" fill="none"><defs><path id="p" d="${d}"/></defs>${strokes.join("")}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function prepare(host, contour) {
  const { clientWidth: width, clientHeight: height } = host;
  if (!width || !height) return false;
  const ring = [], inner = [], accents = [], bloom = [];
  const shortEdge = Math.min(width, height);
  const feather = Math.max(1, Math.round(shortEdge * .13));
  host.style.setProperty("--pulse-mask-depth", feather + "px");
  let samples;
  if (contour) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", contour);
    const length = path.getTotalLength();
    const count = Math.ceil(length / 3);
    samples = Array.from({ length: count }, (_, i) => path.getPointAtLength(length * i / count));
    host.style.setProperty("--pulse-outline", maskImage(width, height, contour, 1));
    host.style.setProperty("--pulse-feather", maskImage(width, height, contour, feather));
  }
  for (const [index, [px, py, region, quad, fringe, rimSize, innerSize, bloomSize]] of lights.entries()) {
    let x = width * px / 100, y = height * py / 100;
    const horizontal = py === 0 || py === 100;
    let nx = horizontal ? 0 : (px === 0 ? 1 : -1);
    let ny = horizontal ? (py === 0 ? 1 : -1) : 0;
    if (samples) {
      const distance = p => (p.x - x) ** 2 + (p.y - y) ** 2;
      const i = samples.reduce((best, p, j) => distance(p) < distance(samples[best]) ? j : best, 0);
      const closest = samples[i];
      x = closest.x;
      y = closest.y;
      // The crop path runs clockwise in screen space, so its right-hand
      // normal points inward on square, smoothed and fully round frames.
      const prev = samples[(i + samples.length - 1) % samples.length];
      const next = samples[(i + 1) % samples.length];
      const length = Math.hypot(next.x - prev.x, next.y - prev.y);
      if (length > 0) {
        nx = (prev.y - next.y) / length;
        ny = (next.x - prev.x) / length;
      }
    }
    const edge = horizontal ? (py === 0 ? "top" : "bottom") : (px === 0 ? "left" : "right");
    const spacing = (horizontal ? width : height) / lightsPerEdge[edge];
    // Size each footprint around the gap to its neighbours. Preserve the
    // source's relative variety while giving the narrowest wave enough reach.
    const along = horizontal ? rimSize[0] : rimSize[1];
    const across = horizontal ? rimSize[1] : rimSize[0];
    const span = spacing * (.49 + .21 * Math.sqrt(along / 70));
    const depth = feather * (.64 + .44 * Math.sqrt(across / 35));
    const light = {
      index, x: x.toFixed(2) + "px", y: y.toFixed(2) + "px", horizontal, region, quad, fringe,
      scaleX: (horizontal ? span : depth) / rimSize[0],
      scaleY: (horizontal ? depth : span) / rimSize[1],
      slideX: ny * .34 * spacing, slideY: -nx * .34 * spacing,
      liftX: nx * depth * .42, liftY: ny * depth * .42,
    };
    ring.push(gradient(rimSize, light));
    inner.push(gradient(innerSize, light, "inner"));
    accents.push(gradient(innerSize, light, "accent"));
    if (bloomSize) bloom.push(gradient(bloomSize, light, "bloom"));
  }
  for (const [q, x, y] of [["tl",0,0], ["tr",100,0], ["bl",0,100], ["br",100,100]]) {
    inner.push(`radial-gradient(ellipse 60px 60px at ${x}% ${y}%, rgb(255 255 255 / calc(.18 * var(--pulse-${q}))), transparent 70%)`);
  }
  for (const [name, layers] of [["ring", ring], ["inner", [...accents, ...inner]], ["bloom", bloom]]) {
    host.style.setProperty("--pulse-" + name, layers.join(","));
  }
  return true;
}

export function setupUploadPulse(host, source = host.parentElement) {
  const bloom = document.createElement("span");
  bloom.className = "pulse-bloom";
  host.append(bloom);
  let inView = false, dirty = true, contour;
  function sync() {
    if (inView && !document.hidden &&
        !getComputedStyle(host).getPropertyValue("--pulse-paused").trim()) {
      if (dirty) {
        if (!prepare(host, contour)) return;
        dirty = false;
      }
      visible.add(host);
      paint(host, reduced.matches ? 1.2 : performance.now() / 1000);
      host.toggleAttribute("data-pulse-ready", true);
      if (!frame && !reduced.matches) frame = requestAnimationFrame(tick);
    } else {
      visible.delete(host);
      if (!visible.size && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }
  }
  watch(new ResizeObserver(() => { dirty = true; sync(); })).observe(host);
  watch(new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; sync(); })).observe(host);
  watch(new MutationObserver(sync)).observe(source, { attributes: true, attributeFilter: ["class", "hidden"] });
  listen(document, "visibilitychange", sync);
  listen(reduced, "change", sync);
  for (const type of ["pointerover", "pointerout", "focusin", "focusout"]) {
    listen(document, type, () => { if (reduced.matches) sync(); });
  }
  onLeave(() => {
    inView = false;
    sync();
  });
  return path => {
    if (path === contour) return;
    contour = path;
    host.style.clipPath = path ? `path("${path}")` : "";
    host.toggleAttribute("data-contour", Boolean(path));
    dirty = true;
    sync();
  };
}
