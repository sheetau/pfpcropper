import { listen, watch } from "../shared/lifecycle.js";

const duration = 8200;
const framesPerLoop = 192;
const stepsPerFrame = 8;
const dt = duration / (1000 * framesPerLoop * stepsPerFrame);

function smooth(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function follow(spring, target, stiffness, damping, force = 0) {
  spring.speed += ((target - spring.value) * stiffness - damping * spring.speed + force) * dt;
  spring.value += spring.speed * dt;
}

// The same rounded leaves and Bézier neck as the book mark, in the plane.
// At contact the two subpaths share an edge in a single SVG fill.
function outline(gap, strain, ties, returned, perforation, phase) {
  const tearing = Math.sin(phase) < 0;
  const apart = tearing ? returned : smooth(gap / 9);
  const release = tearing ? ties[0].value : smooth((gap - 5) / 5);
  const inset = gap / 2;
  const slip = apart * (3.6 * Math.sin(phase) + 1.1 * Math.cos(phase));
  const lean = apart * (.06 * Math.sin(phase + .4) + .025);
  const roll = .05 * Math.sin(phase - .45);
  const driftX = .85 * Math.cos(phase + .3);
  const driftY = 1.35 * Math.sin(phase + .3);
  const scaleX = 1 - strain, scaleY = 1 / Math.sqrt(scaleX);
  const outer = 11, inner = outer * apart;
  const waist = tearing ? 24 - inner : 24 * (1 - apart);
  const root = (24 - inner) * (tearing ? 1 : 1 - .5 * release);
  const tip = inset * release;
  const tangent = (inset - tip) * .58 * (1 - release);
  const cap = Math.min(1.6, inset - tip) * Math.sin(Math.PI * release);

  const cosRoll = Math.cos(roll), sinRoll = Math.sin(roll);
  function point(x, y) {
    const px = driftX + x * cosRoll - y * sinRoll;
    const py = driftY + x * sinRoll + y * cosRoll;
    return px.toFixed(2) + " " + py.toFixed(2);
  }
  const k = .552285;
  // Each facing edge carries half of each favicon pill. As the leaves pull
  // apart the open sides become the gap; only the material between slots holds.
  const unit = 48 / 86;
  const open = tearing ? 1 : perforation;
  const radius = 5 * unit * open;
  const depth = radius * (tearing ? 1 - returned : 1) * scaleX;
  const stem = radius * open;
  const lengthen = tearing ? 1.8 * smooth(gap / 6) : 0;
  return [-1, 1].map(side => {
    const angle = side * lean;
    const c = Math.cos(angle), s = Math.sin(angle);
    function leaf(x, y) {
      const dx = (x - 12) * scaleX, dy = y * scaleY;
      return point(side * (inset + 12 * scaleX + c * dx - s * dy),
        side * (slip + s * dx + c * dy));
    }
    // In the connected pose both halves use the same neck coordinates.
    // As the bridge releases, its tip travels with the edge of its own leaf.
    function neck(x, y, free = release) {
      const dx = -12 * scaleX, dy = y * scaleY;
      return point(side * (x + free * ((c - 1) * dx - s * dy)),
        side * (dy + free * (slip + s * dx + (c - 1) * dy)));
    }
    // End ties let go first. The two inside ties briefly carry the load
    // before their tips follow their own leaf and relax into its straight edge.
    function tie(level) {
      if (!tearing || Math.abs(level) === 3) return release;
      return ties[side * level > 0 ? 1 : 2].value;
    }
    function slotPoint(free, h, recess = 0) {
      return neck(inset * free + recess, h * waist / 24, free);
    }
    const slots = [1, 0, -1].map(index => {
      const cy = 27 * unit * index;
      const upper = tie(2 * index + 1), lower = tie(2 * index - 1);
      const wall = tearing ? 1 : release;
      const end = radius + lengthen;
      return [
        `L ${slotPoint(upper, cy + stem + end)}`,
        `C ${slotPoint(upper + k * (wall - upper), cy + stem + end, k * depth)} ${slotPoint(wall, cy + stem + k * end, depth)} ${slotPoint(wall, cy + stem, depth)}`,
        `L ${slotPoint(wall, cy - stem, depth)}`,
        `C ${slotPoint(wall, cy - stem - k * end, depth)} ${slotPoint(lower + k * (wall - lower), cy - stem - end, k * depth)} ${slotPoint(lower, cy - stem - end)}`,
      ].join(" ");
    });
    return [
      `M ${leaf(inner, -24)} L ${leaf(24 - outer, -24)}`,
      `C ${leaf(24 - outer + outer * k, -24)} ${leaf(24, -24 + outer * (1 - k))} ${leaf(24, -24 + outer)}`,
      `L ${leaf(24, 24 - outer)} C ${leaf(24, 24 - outer * (1 - k))} ${leaf(24 - outer + outer * k, 24)} ${leaf(24 - outer, 24)}`,
      `L ${leaf(inner, 24)} C ${leaf(inner * (1 - k), 24)} ${leaf(0, 24 - inner * (1 - k))} ${leaf(0, 24 - inner)}`,
      `L ${leaf(0, root)} C ${leaf(0, root * .48 + waist * .52)} ${neck(tip + tangent, waist + cap)} ${neck(tip, waist)}`,
      ...slots,
      `L ${neck(tip, -waist)} C ${neck(tip + tangent, -waist - cap)} ${leaf(0, -root * .48 - waist * .52)} ${leaf(0, -root)}`,
      `L ${leaf(0, -24 + inner)} C ${leaf(0, -24 + inner * (1 - k))} ${leaf(inner * (1 - k), -24)} ${leaf(inner, -24)} Z`,
    ].join(" ");
  }).join(" ");
}

function outlines() {
  const spine = { value: 0, speed: 0 }, squash = { value: 0, speed: 0 };
  // The two outer ties release together; the two inner ties follow in order.
  const ties = [5, 7, 8].map((threshold, index) => ({
    threshold, weight: index === 0 ? .4 : .3, value: 0, speed: 0,
  }));
  const steps = framesPerLoop * stepsPerFrame;
  const frames = [];
  // Warm the springs for a full cycle so the first and last velocities match.
  for (let i = 0; i < steps * 2; i++) {
    const phase = 2 * Math.PI * ((i % steps) / steps + .2);
    const drive = (1 + Math.cos(phase)) / 2;
    const target = 15 * smooth((drive - .23) / .77) - 1.6 * (1 - smooth((drive - .2) / .3));
    const before = spine.value;
    const attraction = smooth(before / 2) * (1 - smooth(before / 10));
    follow(spine, target, 58, 8, -140 * attraction + 115 * Math.max(0, -before));
    const gap = Math.max(0, spine.value);
    const peel = smooth(gap / 3) * smooth(spine.speed / 4);
    const tearing = Math.sin(phase) < 0;
    let returned = 0, impulse = 0;
    for (const tie of ties) {
      const previous = tie.value;
      follow(tie, gap >= tie.threshold ? 1 : 0, 420, 24);
      returned += tie.weight * tie.value;
      // Transfer momentum as each tip arrives at its leaf, over the last
      // half of its return. The tip can overshoot and spring back locally.
      if (tearing && tie.value > previous) {
        impulse += tie.weight * (smooth(2 * tie.value - 1) - smooth(2 * previous - 1));
      }
    }
    if (before > 0 && spine.value <= 0) squash.speed += 2.1;
    squash.speed += 2.8 * impulse;
    spine.speed += 4 * impulse;
    const tension = peel * (1 - returned);
    follow(squash, -spine.speed * .0025 - .09 * tension, 120, 8);
    if (i >= steps && i % stepsPerFrame === 0) {
      const perforation = smooth((.30 - drive) / .17);
      frames.push(outline(gap * smooth(gap / 2), squash.value, ties, returned, perforation, phase));
    }
  }
  return [...frames, frames[0]];
}

export function setupMark(mark) {
  const poster = mark.firstElementChild;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = false, path;
  function update() {
    if (reduced.matches || !visible || document.hidden) {
      if (path) mark.pauseAnimations();
      if (reduced.matches) {
        poster.style.display = "";
        if (path) path.style.display = "none";
      }
      return;
    }
    if (!path) {
      const frames = outlines();
      path = document.createElementNS(mark.namespaceURI, "path");
      path.setAttribute("fill", "white");
      path.setAttribute("fill-rule", "evenodd");
      path.setAttribute("d", frames[0]);
      const morph = document.createElementNS(mark.namespaceURI, "animate");
      morph.setAttribute("attributeName", "d");
      morph.setAttribute("values", frames.join(";"));
      morph.setAttribute("dur", `${duration}ms`);
      morph.setAttribute("repeatCount", "indefinite");
      path.append(morph);
      mark.append(path);
      // Enter on the closed, perforated pose used by the other titles.
      const phase = document.activeViewTransition ? .3 : 0;
      mark.setCurrentTime(duration * phase / 1000);
    }
    path.style.display = "";
    poster.style.display = "none";
    mark.unpauseAnimations();
  }
  watch(new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); })).observe(mark);
  listen(reduced, "change", update);
  listen(document, "visibilitychange", update);
}
