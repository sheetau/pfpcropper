import { setupOdometer } from "./odometer.js";
import { setupRangeMotion } from "./range-motion.js";
import { stepRange, valueStep, zoomStep } from "../shared/range-steps.js";

export function setupRangeControl(input, unit = "") {
  const control = input.parentElement;
  control.prepend(document.getElementById("range-visuals").content.cloneNode(true));
  const fill = control.querySelector(".range-fill");
  const marker = fill.querySelector(".range-marker");
  const moveSurface = setupRangeMotion(fill);
  const labels = control.querySelectorAll(".range-label");
  const setReading = setupOdometer(labels[1].firstElementChild, unit);
  labels[0].firstElementChild.textContent = input.getAttribute("aria-label");

  function updateLabels() {
    if (!control.getClientRects().length) return;
    const thumb = marker.getBoundingClientRect();
    const atEndpoint = input.valueAsNumber === Number(input.min) || input.valueAsNumber === Number(input.max);
    const remainingTravel = control.getBoundingClientRect().right - fill.getBoundingClientRect().right;
    const endMarkerLeft = thumb.left + remainingTravel;
    const clearance = Math.max(0, endMarkerLeft - labels[1].getBoundingClientRect().right);
    const scale = Number(getComputedStyle(control).getPropertyValue("--range-label-scale"));
    const approach = thumb.width * 4;
    const gap = (left, right) => Math.max(left - thumb.right, thumb.left - right);
    let split = false;
    let room = 1;

    for (const label of labels) {
      const bounds = label.getBoundingClientRect();
      const near = !atEndpoint && gap(bounds.left, bounds.right) < clearance + 2 * approach;
      label.classList.toggle("is-near-marker", near);
      if (!near) continue;

      // Shrink early, but only test the final width, anchored to the text's own edge.
      const inset = bounds.width * (1 - scale);
      const compactGap = label === labels[1]
        ? gap(bounds.left + inset, bounds.right)
        : gap(bounds.left, bounds.right - inset);

      // A fast drag can skip the approach zone. Finish the text transition
      // before deciding whether the marker needs to open at the new position.
      if (gap(bounds.left, bounds.right) < clearance) {
        for (const animation of label.firstElementChild.getAnimations()) {
          if (animation.transitionProperty === "transform") animation.finish();
        }
      }
      if (compactGap >= clearance) continue;
      split = true;
      const beforeContact = Math.min(thumb.width / 2, clearance / 2);
      room = Math.min(room, Math.max(0, (compactGap - beforeContact) / (clearance - beforeContact)));
    }
    control.classList.toggle("is-marker-split", split);
    control.style.setProperty("--marker-room", String(room));
  }

  function update() {
    const text = input.value + unit;
    setReading(input.valueAsNumber);
    input.setAttribute("aria-valuetext", text);
    const progress = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min));
    control.style.setProperty("--range-progress", `${progress * 100}%`);
    moveSurface(progress);
    updateLabels();
  }

  input.addEventListener("keydown", event => {
    if (input.id === "rotation-range" || event.ctrlKey || event.metaKey || event.altKey) return;
    const directions = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    if (!(event.key in directions)) return;
    event.preventDefault();
    const step = input.id === "zoom-range" ? zoomStep(event.shiftKey) : valueStep(event.shiftKey);
    stepRange(input, directions[event.key] * step, "keyboard");
  });
  control.addEventListener("wheel", event => {
    if (input.disabled || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    stepRange(input, event.deltaY < 0 ? 1 : -1, "wheel");
  }, { passive: false });

  const observer = new ResizeObserver(updateLabels);
  observer.observe(control);
  for (const label of labels) {
    observer.observe(label);
  }
  update();
  return update;
}
