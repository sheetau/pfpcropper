import { listen, onLeave } from "../shared/lifecycle.js";

// The two 24 × 48 pages share a spring at the spine. Solve a few periods
// before sampling so the loop inherits its incoming velocities at the seam.
const period = 6.5;
const foldStart = .54;
const extraFoldTime = .55;
const duration = period + extraFoldTime;
const steps = 720;
const dt = period / steps;
const tau = 2 * Math.PI;

function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

function spring() {
  return { value: 0, velocity: 0 };
}

function follow(state, target, stiffness, damping, force = 0) {
  state.velocity += dt * ((target - state.value) * stiffness - damping * state.velocity + force);
  state.value += dt * state.velocity;
  return state.value;
}

function sampleLoop() {
  const spine = spring(), squash = spring(), hinge = spring(), twist = spring();
  const peel = spring(), lift = spring();
  const frames = [];
  for (let i = 0; i < 4 * steps; i++) {
    const cycle = (i % steps) / steps, phase = tau * cycle;
    const pull = Math.max(0, (Math.cos(phase) + .18) / 1.18) ** 1.65;
    const distance = spine.value;
    const attraction = (1 - pull) * (1 - smooth(distance / 15)) * smooth(distance / 2.5);
    // Attraction accelerates the final approach. Compression of the spine
    // drives both the squash across the pages and the kick into the next fold.
    const compression = Math.max(0, -distance);
    // On the way out the neck holds back the leaves. It releases that load
    // over a short distance; its stretch and the rim keep moving afterwards.
    const tension = smooth(spine.velocity / 12) * smooth(distance / 4) * (1 - smooth((distance - 7) / 6));
    const stretch = follow(peel, tension, 145, 9);
    follow(spine, 20 * pull, 70, 7.5, 245 * compression - 235 * attraction - 225 * tension);
    const gap = Math.max(0, spine.value) * smooth(spine.value / 2);
    const strain = follow(squash, compression * .41 - spine.velocity * .007 - .48 * stretch, 155, 8);
    const turn = smooth((cycle - foldStart) / .16) * (1 - smooth((cycle - .72) / .19));
    const fold = follow(hinge, 1 + 33 * turn + 5 * strain, 64, 9);
    const twistAngle = follow(twist, 5 * Math.sin(phase + .8) + spine.velocity * .13 - 7 * strain, 65, 10);
    // A lateral orbit carries on across maximum separation, when the
    // horizontal velocity reverses. Both leaves return along the other arc.
    const liftY = follow(lift, 13 * Math.sin(phase + .2) - 2 * stretch, 44, 12);
    if (i < 3 * steps || i % 3) continue;
    const book = turn * smooth((fold - 3) / 31);
    frames.push({
      // Give the closing gesture extra time with a smooth change of speed at both ends.
      time: cycle * period + extraFoldTime * smooth((cycle - foldStart) / .24),
      gap, stretch, strain, fold: fold + 10 * book, book, twistAngle,
      eye: smooth((cycle - .29) / .065) * (1 - smooth((cycle - foldStart) / .085)) *
        (1 - smooth((cycle - .435) / .021) * (1 - smooth((cycle - .459) / .03))),
      slip: smooth(gap / 14) * liftY,
      pitch: 9 + 2.4 * Math.sin(phase - 1.25) + .1 * fold + 8 * book,
      yaw: 4 * Math.sin(phase + .39) + .15 * twistAngle,
      roll: 5 * Math.sin(phase - .35) + .55 * twistAngle,
      x: 2.5 * Math.cos(phase + .3) + .1 * twistAngle,
      y: 2.4 * Math.sin(phase + .3) - 1.9 * strain,
    });
  }
  return frames;
}

function drawPose({ gap, stretch, strain, fold, book, twistAngle, eye, slip, pitch, yaw, roll, x, y }, includeEyes) {
  const rad = Math.PI / 180;
  const cos = a => Math.cos(a * rad), sin = a => Math.sin(a * rad);
  const cx = cos(pitch), sx = sin(pitch), cy = cos(yaw), sy = sin(yaw);
  const cz = cos(roll), sz = sin(roll);
  function project(px, py, pz) {
    const horizontal = px * cy + pz * sy;
    const depth = pz * cy - px * sy;
    const vertical = py * cx - depth * sx;
    const scale = .94 * 155 / (155 - py * sx - depth * cx);
    const screenX = x + (horizontal * cz - vertical * sz) * scale;
    const screenY = y + (horizontal * sz + vertical * cz) * scale;
    return `${Math.round(screenX * 100) / 100} ${Math.round(screenY * 100) / 100}`;
  }

  // Both subpaths wind in the same direction and are rasterized in ONE fill.
  // Their common edge disappears on contact, even at fractional pixel sizes.
  const eyes = [];
  const body = [-1, 1].map(side => {
    const angle = fold + side * (gap * .55 + twistAngle * .35);
    const c = cos(angle), s = sin(angle);
    const rimAngle = angle - 22 * book;
    const rimX = cos(rimAngle) - c, rimZ = sin(rimAngle) - s;
    const inset = gap / 2, offset = side * slip / 2;
    const scaleX = 1 - .28 * strain, scaleY = 1 / Math.sqrt(scaleX);
    function page(u, h) {
      const across = Math.sin(Math.PI * u / 24);
      const bow = (4 * s + 2.2 * strain) * across;
      // The tangent opens gradually from the spine to the flatter free edge.
      // Integrating it across the page keeps the spread wide without stretching it.
      const rim = u * u / 48;
      const arch = book * (5.8 * smooth(across) + 1.2 * smooth(u / 24));
      return project(side * (inset + (u * c + rim * rimX) * scaleX),
        side * h * scaleY + offset - arch, u * s + rim * rimZ + bow);
    }
    const neckGap = gap / (1 + .36 * stretch);
    const release = smooth((neckGap - 9) / 6);
    // Only the two facing corners flatten as the neck fills the shared edge.
    const apart = smooth(neckGap / 9);
    const cornerX = 10.5, cornerY = 14;
    const innerX = cornerX * apart, innerY = cornerY * apart;
    const outerX = 24 - cornerX, outerY = 24 - cornerY;
    const middle = (innerX + outerX) / 2;
    const waist = 24 * (1 - apart);
    const root = (24 - innerY) * (1 - .5 * release);
    const tip = inset * release;
    const center = side * offset * release;
    const seam = (u, h) => project(side * u, side * (center + h * scaleY), 0);
    const tangent = (inset - tip) * .58 * (1 - release);
    const tipRadius = Math.min(1.6, inset - tip) * Math.sin(Math.PI * release);
    const belly = 24 + 4 * strain + book;
    const handle = .552285; // Quarter-ellipse Bézier handle, shared with the eye caps.

    // Draw each pill on its own leaf. Its caps stay circular as the lid
    // opens; at zero height the closed contour has no painted area.
    if (includeEyes) {
      const h = 5.6 * eye, r = Math.min(2.8, h), k = handle * r;
      const l = 4.2, right = 9.8;
      eyes.push([
        `M ${page(l + r, -h)} L ${page(right - r, -h)}`,
        `C ${page(right - r + k, -h)} ${page(right, -h + r - k)} ${page(right, -h + r)} L ${page(right, h - r)}`,
        `C ${page(right, h - r + k)} ${page(right - r + k, h)} ${page(right - r, h)} L ${page(l + r, h)}`,
        `C ${page(l + r - k, h)} ${page(l, h - r + k)} ${page(l, h - r)} L ${page(l, -h + r)}`,
        `C ${page(l, -h + r - k)} ${page(l + r - k, -h)} ${page(l + r, -h)} Z`,
      ].join(" "));
    }

    return [
      `M ${page(innerX, -24)} Q ${page(middle, -24)} ${page(outerX, -24)}`,
      `C ${page(outerX + cornerX * handle, -24)} ${page(24, -outerY - cornerY * handle)} ${page(24, -outerY)}`,
      `C ${page(belly, -outerY / 2)} ${page(belly, outerY / 2)} ${page(24, outerY)}`,
      `C ${page(24, outerY + cornerY * handle)} ${page(outerX + cornerX * handle, 24)} ${page(outerX, 24)}`,
      `Q ${page(middle, 24)} ${page(innerX, 24)}`,
      `C ${page(innerX * (1 - handle), 24)} ${page(0, 24 - innerY * (1 - handle))} ${page(0, 24 - innerY)} L ${page(0, root)}`,
      `C ${page(0, root * .48 + waist * .52)} ${seam(tip + tangent, waist + tipRadius)} ${seam(tip, waist)}`,
      `L ${seam(tip, -waist)}`,
      `C ${seam(tip + tangent, -waist - tipRadius)} ${page(0, -root * .48 - waist * .52)} ${page(0, -root)}`,
      `L ${page(0, -24 + innerY)} C ${page(0, -24 + innerY * (1 - handle))} ${page(innerX * (1 - handle), -24)} ${page(innerX, -24)} Z`,
    ].join(" ");
  }).join(" ");
  return { body, eyes: eyes.join(" "), eyeOpacity: smooth(eye / .12) };
}

function createKeyframes() {
  const loop = sampleLoop();
  // Start as the approaching pages share a narrow neck.
  const start = loop.findIndex((p, i) => i && p.gap < 6.5 && loop[i - 1].gap >= 6.5);
  const body = [], eyes = [];
  for (let i = 0; i < loop.length; i++) {
    const index = (start + i) % loop.length;
    const pose = loop[index];
    const previous = loop[(index + loop.length - 1) % loop.length];
    const next = loop[(index + 1) % loop.length];
    // Keep both ends of each blink. Hold the invisible path between them.
    const includeEyes = i === 0 || previous.eye > 0 || pose.eye > 0 || next.eye > 0;
    const frame = drawPose(pose, includeEyes);
    const offset = (pose.time - loop[start].time + duration) % duration / duration;
    body.push({ offset, d: `path("${frame.body}")` });
    if (includeEyes) {
      eyes.push({
        offset, d: `path("${frame.eyes}")`, opacity: frame.eyeOpacity,
        easing: pose.eye === 0 && next.eye === 0 ? "step-end" : "linear",
      });
    }
  }
  for (const frames of [body, eyes]) frames.push({ ...frames[0], offset: 1 });
  return { body, eyes };
}

export function setupMark(mark) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const poster = mark.firstElementChild;
  let paths, animations;

  function updateMotion() {
    if (reducedMotion.matches) {
      animations?.forEach(animation => animation.cancel());
      paths?.remove();
      poster.style.display = "";
      return;
    }
    if (!paths) {
      const { body, eyes } = createKeyframes();
      paths = document.createElementNS(mark.namespaceURI, "g");
      animations = [[body, "white"], [eyes, "#202020"]].map(([frames, color]) => {
        const path = document.createElementNS(mark.namespaceURI, "path");
        path.setAttribute("fill", color);
        paths.append(path);
        return path.animate(frames, { duration: duration * 1000, iterations: Infinity });
      });
    } else {
      animations.forEach(animation => animation.play());
    }
    mark.append(paths);
    poster.style.display = "none";
  }

  if (CSS.supports("d", 'path("M0 0L1 1")')) {
    updateMotion();
    listen(reducedMotion, "change", updateMotion);
  }
  onLeave(() => animations?.forEach(animation => animation.cancel()));
}
