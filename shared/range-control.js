import { watch } from "./lifecycle.js";
import { setupOdometer } from "./odometer.js";
import { setupRangeMotion } from "./range-motion.js";
import { stepRange, valueStep, zoomStep } from "./range-steps.js";

const visuals = document.createElement("template");
visuals.innerHTML = `
  <div class="range-fill u-absolute u-radius-sm" aria-hidden="true">
    <span class="range-marker"></span>
  </div>
  <div class="range-text u-absolute u-flex u-between u-center" aria-hidden="true">
    <span class="range-label"><span></span></span>
    <span class="range-label range-value"><span></span></span>
  </div>
`;

export function setupRangeControl(input, unit = "", stops) {
  const control = input.parentElement;
  control.prepend(visuals.content.cloneNode(true));
  const fill = control.querySelector(".range-fill");
  const marker = fill.querySelector(".range-marker");
  const vertical = control.classList.contains("range-vertical");
  if (vertical) {
    const axis = document.createElement("div");
    axis.className = "range-axis";
    fill.before(axis);
    axis.append(fill);
  }
  const moveSurface = setupRangeMotion(fill);
  const labels = control.querySelectorAll(".range-label");
  const setReading = setupOdometer(labels[1].firstElementChild, unit);
  const label = labels[0].firstElementChild;
  if (vertical) label.append(control.querySelector("svg"));
  else label.textContent = input.getAttribute("aria-label");

  // Measure along the direction of increasing values (rightwards or upwards).
  function extent(element) {
    const rect = element.getBoundingClientRect();
    return vertical ? { start: -rect.bottom, end: -rect.top, length: rect.height }
      : { start: rect.left, end: rect.right, length: rect.width };
  }

  function updateLabels() {
    if (!control.getClientRects().length) return;
    const thumb = extent(marker);
    const atEndpoint = input.valueAsNumber === Number(input.min) || input.valueAsNumber === Number(input.max);
    const remainingTravel = extent(control).end - extent(fill).end;
    const clearance = Math.max(0, thumb.start + remainingTravel - extent(labels[1]).end);
    const scale = Number(getComputedStyle(control).getPropertyValue("--range-label-scale"));
    const approach = thumb.length * 4;
    const gap = (start, end) => Math.max(start - thumb.end, thumb.start - end);
    let split = false;
    let room = 1;

    for (const label of labels) {
      const bounds = extent(label);
      const near = !atEndpoint && gap(bounds.start, bounds.end) < clearance + 2 * approach;
      label.classList.toggle("is-near-marker", near);
      if (!near) continue;

      // Shrink early, but only test the final width, anchored to the text's own edge.
      const inset = bounds.length * (1 - scale);
      const compactGap = label === labels[1]
        ? gap(bounds.start + inset, bounds.end)
        : gap(bounds.start, bounds.end - inset);

      // A fast drag can skip the approach zone. Finish the text transition
      // before deciding whether the marker needs to open at the new position.
      if (gap(bounds.start, bounds.end) < clearance) {
        for (const animation of label.firstElementChild.getAnimations()) {
          if (animation.transitionProperty === "transform") animation.finish();
        }
      }
      if (compactGap >= clearance) continue;
      split = true;
      const beforeContact = Math.min(thumb.length / 2, clearance / 2);
      room = Math.min(room, clearance ? Math.max(0, (compactGap - beforeContact) / (clearance - beforeContact)) : 0);
    }
    control.classList.toggle("is-marker-split", split);
    control.style.setProperty("--marker-room", String(room));
  }

  function progress(value) {
    return (value - Number(input.min)) / (Number(input.max) - Number(input.min));
  }

  function updateStops(values) {
    const axis = fill.parentElement;
    for (const tick of axis.querySelectorAll(".range-stop")) tick.remove();
    for (const value of new Set(values)) {
      const position = progress(value);
      if (position <= 0 || position >= 1) continue;
      const tick = document.createElement("span");
      tick.className = "range-stop";
      tick.setAttribute("aria-hidden", "true");
      tick.style.setProperty("--stop-position", position * 100 + "%");
      fill.before(tick);
    }
  }

  function update(nextStops) {
    if (nextStops) updateStops(nextStops);
    const reading = Number(input.valueAsNumber.toFixed(1));
    setReading(reading);
    input.setAttribute("aria-valuetext", reading + unit);
    const position = progress(input.valueAsNumber);
    control.style.setProperty("--range-progress", `${position * 100}%`);
    moveSurface(position);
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

  const observer = watch(new ResizeObserver(updateLabels));
  observer.observe(control);
  for (const label of labels) {
    observer.observe(label);
  }
  update(stops);
  return update;
}
