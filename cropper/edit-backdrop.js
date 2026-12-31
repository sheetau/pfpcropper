import { listen } from "../shared/lifecycle.js";
import { setupOdometer } from "../shared/odometer.js";
import { GUIDE_HOLD_MS, setupSnapGuides } from "../shared/snap-guides.js";

export function setupEditBackdrop({ surface, guides, controls, hasImage }) {
  const setSnaps = setupSnapGuides(guides);
  const dial = guides.querySelector(".rotation-guide");
  const arc = dial.querySelector(".rotation-arc");
  const setReading = setupOdometer(dial.querySelector(".rotation-value"), "°");
  const pointers = new Set();
  let timer, pinned = false;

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
      surface.classList.remove("is-editing");
      surface.classList.toggle("is-visible", pinned);
      setSnaps();
    }
  }

  function changed(snaps) {
    setSnaps(snaps);
    surface.classList.add("is-visible", "is-editing");
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      updateVisibility();
    }, GUIDE_HOLD_MS);
  }

  function reset() {
    pointers.clear();
    clearTimeout(timer);
    timer = 0;
    updateVisibility();
  }

  for (const control of controls) {
    control.addEventListener("dragcancel", reset);
    control.addEventListener("pointerdown", event => {
      if (!hasImage() || event.button !== 0) return;
      pointers.add(event.pointerId);
      setSnaps();
      surface.classList.add("is-visible", "is-editing");
    });
  }
  function release(event) {
    if (pointers.delete(event.pointerId)) setSnaps();
    updateVisibility();
  }
  listen(window, "pointerup", release, true);
  listen(window, "pointercancel", release, true);
  listen(window, "blur", reset);

  function pin(value) {
    pinned = value;
    reset();
  }

  return { changed, reset, setSnaps, setAngle, pin };
}
