import { onLeave } from "./lifecycle.js";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const SPRING_SPEED = 26;
const CARRY_DELAY_MS = 28;

function createWheel(place, labels) {
  const element = document.createElement("span");
  element.className = "odometer-wheel";
  const faces = Array.from({ length: 3 }, () => document.createElement("span"));
  element.append(...faces);
  return { element, faces, place, labels, position: 0, target: 0, velocity: 0, startsAt: 0 };
}

function paint(wheel) {
  const center = Math.round(wheel.position);
  wheel.faces.forEach((face, index) => {
    const number = center + index - 1;
    const offset = number - wheel.position;
    let text = "";
    if (Math.abs(offset) < 1 && (number > 0 || (number === 0 && wheel.place === 0))) {
      text = wheel.labels ? wheel.labels[number] ?? "" : String(number % 10);
    }
    if (face.textContent !== text) face.textContent = text;
    if (!text) return;
    const angle = offset * Math.PI / 2;
    const scale = Math.cos(angle);
    face.style.transform = `translateY(${85 * Math.sin(angle)}%) scaleY(${scale})`;
    face.style.opacity = String(scale * scale);
  });
  const blur = Math.min(Math.abs(wheel.velocity) / 1500, 0.045);
  wheel.element.style.filter = blur > 0.008 ? `blur(${blur.toFixed(3)}em)` : "";
}

function setupWheelMotion(host, wheels) {
  let frame, lastTime;
  onLeave(() => cancelAnimationFrame(frame));

  function tick(now) {
    frame = 0;
    const dt = (now - lastTime) / 1000;
    lastTime = now;
    let moving = false;
    for (const wheel of wheels) {
      const distance = wheel.position - wheel.target;
      if (!distance && !wheel.velocity) continue;
      if (now < wheel.startsAt) {
        moving = true;
        continue;
      }
      // A critically damped spring keeps its current velocity when a drag retargets it.
      const slope = wheel.velocity + SPRING_SPEED * distance;
      const decay = Math.exp(-SPRING_SPEED * dt);
      wheel.position = wheel.target + (distance + slope * dt) * decay;
      wheel.velocity = (wheel.velocity - SPRING_SPEED * slope * dt) * decay;
      if (Math.abs(wheel.position - wheel.target) < 0.002 && Math.abs(wheel.velocity) < 0.05) {
        wheel.position = wheel.target;
        wheel.velocity = 0;
      } else {
        moving = true;
      }
      paint(wheel);
    }
    if (moving) frame = requestAnimationFrame(tick);
  }

  return function move(value, initial) {
    const instant = initial || reducedMotion.matches || !host.getClientRects().length;
    const now = performance.now();
    for (const wheel of wheels) {
      const target = Math.floor(value / 10 ** wheel.place);
      if (instant) {
        wheel.position = wheel.target = target;
        wheel.velocity = 0;
        paint(wheel);
      } else if (wheel.target !== target) {
        if (wheel.position === wheel.target && !wheel.velocity) wheel.startsAt = now + wheel.place * CARRY_DELAY_MS;
        // Skip complete turns on long jumps without changing the visible digit.
        const turns = wheel.labels ? 0 : Math.trunc((target - wheel.position) / 10);
        if (Math.abs(turns) > 1) wheel.position += (turns - Math.sign(turns)) * 10;
        wheel.target = target;
      }
    }
    if (!instant && !frame) {
      lastTime = now;
      frame = requestAnimationFrame(tick);
    }
  };
}

export function setupLabelWheel(host, labels) {
  const wheels = [];
  const move = setupWheelMotion(host, wheels);
  let current = 0;
  host.textContent = labels[current];
  return index => {
    if (index === current) return;
    const from = labels[current], to = labels[index];
    const forward = index > current;
    current = index;
    wheels.length = 0;
    // Keep matching columns still. A change of length shifts the whole label.
    const split = from.length === to.length;
    const parts = split ? [...to] : [to];
    host.replaceChildren(...parts.map((text, i) => {
      const previous = split ? from[i] : from;
      if (previous === text) {
        const fixed = document.createElement("span");
        fixed.textContent = text;
        return fixed;
      }
      const wheel = createWheel(0, forward ? [previous, text] : [text, previous]);
      wheels.push(wheel);
      return wheel.element;
    }));
    move(forward ? 0 : 1, true);
    move(forward ? 1 : 0);
  };
}

export function setupOdometer(host, unit = "") {
  host.classList.add("odometer");
  const sign = document.createElement("span");
  const suffix = document.createTextNode(unit);
  host.append(sign, suffix);
  const wheels = [];
  const move = setupWheelMotion(host, wheels);
  let previous;
  return function setReading(value) {
    if (value === previous) return;
    sign.textContent = value < 0 ? "-" : "";
    const [whole, fraction] = String(Math.abs(value)).split(".");
    const text = fraction ? "." + fraction + unit : unit;
    if (suffix.data !== text) suffix.data = text;
    const places = whole.length;
    while (wheels.length < places) {
      const wheel = createWheel(wheels.length);
      sign.after(wheel.element);
      wheels.push(wheel);
    }
    for (const wheel of wheels) wheel.element.classList.toggle("is-leading", wheel.place >= places);
    move(Number(whole), previous === undefined);
    previous = value;
  };
}
