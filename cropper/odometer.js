const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const SPRING_SPEED = 26;
const CARRY_DELAY_MS = 28;

function createWheel(sign, place) {
  const element = document.createElement("span");
  element.className = "odometer-wheel";
  const faces = Array.from({ length: 3 }, () => document.createElement("span"));
  element.append(...faces);
  sign.after(element);
  return { element, faces, place, position: 0, target: 0, velocity: 0, startsAt: 0 };
}

function paint(wheel) {
  const center = Math.round(wheel.position);
  wheel.faces.forEach((face, index) => {
    const number = center + index - 1;
    const offset = number - wheel.position;
    const visible = Math.abs(offset) < 1 && (number > 0 || (number === 0 && wheel.place === 0));
    const digit = visible ? String(number % 10) : "";
    if (face.textContent !== digit) face.textContent = digit;
    if (!visible) return;
    const angle = offset * Math.PI / 2;
    const scale = Math.cos(angle);
    face.style.transform = `translateY(${85 * Math.sin(angle)}%) scaleY(${scale})`;
    face.style.opacity = String(scale * scale);
  });
  const blur = Math.min(Math.abs(wheel.velocity) / 1500, 0.045);
  wheel.element.style.filter = blur > 0.008 ? `blur(${blur.toFixed(3)}em)` : "";
}

export function setupOdometer(host, unit = "") {
  host.classList.add("odometer");
  const sign = document.createElement("span");
  host.append(sign, unit);
  const wheels = [];
  let previous, frame, lastTime;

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

  return function setReading(value) {
    if (value === previous) return;
    const instant = previous === undefined || reducedMotion.matches || !host.getClientRects().length;
    previous = value;
    sign.textContent = value < 0 ? "-" : "";
    const magnitude = Math.abs(value);
    const places = String(magnitude).length;
    while (wheels.length < places) wheels.push(createWheel(sign, wheels.length));
    const now = performance.now();
    for (const wheel of wheels) {
      const target = Math.floor(magnitude / 10 ** wheel.place);
      wheel.element.classList.toggle("is-leading", wheel.place >= places);
      if (instant) {
        wheel.position = wheel.target = target;
        wheel.velocity = 0;
        paint(wheel);
      } else if (wheel.target !== target) {
        if (wheel.position === wheel.target && !wheel.velocity) wheel.startsAt = now + wheel.place * CARRY_DELAY_MS;
        // Skip complete turns on long jumps without changing the visible digit.
        const turns = Math.trunc((target - wheel.position) / 10);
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
