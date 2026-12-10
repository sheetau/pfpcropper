import { setupOdometer } from "./odometer.js";

const HOLD_AFTER_CHANGE_MS = 380;

export function setupEditBackdrop({ surface, guides, controls, hasImage }) {
  const snapLines = guides.querySelectorAll("[data-snap]");
  const dial = guides.querySelector(".rotation-guide");
  const arc = dial.querySelector(".rotation-arc");
  const setReading = setupOdometer(dial.querySelector(".rotation-value"), "°");
  const pointers = new Set();
  let timer;

  function setSnaps(axes) {
    for (const line of snapLines) {
      const position = Number(line.dataset.snap);
      line.classList.toggle("has-x", axes?.x === position);
      line.classList.toggle("has-y", axes?.y === position);
    }
  }

  function setAngle(angle) {
    dial.classList.toggle("is-visible", angle !== 0);
    setReading(angle);
    if (!angle) return;
    const radius = 23;
    const radians = Math.abs(angle) * Math.PI / 180;
    const startY = Math.sign(angle) * radius;
    const endX = -radius * Math.sin(radians);
    const endY = startY * Math.cos(radians);
    const sweep = angle > 0 ? 1 : 0;
    arc.setAttribute("d", `M 0 ${startY} A ${radius} ${radius} 0 0 ${sweep} ${endX} ${endY}`);
  }

  function updateVisibility() {
    if (!pointers.size && !timer) {
      surface.classList.remove("is-visible");
      setSnaps();
    }
  }

  function changed(snaps) {
    setSnaps(snaps);
    surface.classList.add("is-visible");
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      updateVisibility();
    }, HOLD_AFTER_CHANGE_MS);
  }

  function reset() {
    pointers.clear();
    clearTimeout(timer);
    timer = 0;
    updateVisibility();
  }

  for (const control of controls) {
    control.addEventListener("pointerdown", event => {
      if (!hasImage() || event.button !== 0) return;
      pointers.add(event.pointerId);
      setSnaps();
      surface.classList.add("is-visible");
    });
  }
  function release(event) {
    if (pointers.delete(event.pointerId)) setSnaps();
    updateVisibility();
  }
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("blur", reset);

  return { changed, reset, setSnaps, setAngle };
}
