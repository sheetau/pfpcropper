import { setupOdometer } from "./odometer.js";
import { stepRange, valueStep, zoomStep } from "./range-steps.js";

const visuals = document.createElement("template");
visuals.innerHTML = `
  <div class="range-axis u-absolute" aria-hidden="true">
    <span class="range-fill"></span>
    <span class="range-marker"></span>
  </div>
  <div class="range-text u-absolute u-flex u-between u-center" aria-hidden="true">
    <span class="range-label"></span>
    <span class="range-value"></span>
  </div>
`;

export function setupRangeControl(input, unit = "", stops) {
  const control = input.parentElement;
  control.prepend(visuals.content.cloneNode(true));
  const axis = control.querySelector(".range-axis");
  const fill = axis.querySelector(".range-fill");
  const marker = axis.querySelector(".range-marker");
  const setReading = setupOdometer(control.querySelector(".range-value"), unit);
  const label = control.querySelector(".range-label");
  if (control.classList.contains("range-vertical")) label.append(control.querySelector("svg"));
  else label.textContent = input.getAttribute("aria-label");

  function progress(value) {
    const min = Number(input.min);
    return (value - min) / (Number(input.max) - min);
  }

  function updateStops(values) {
    for (const tick of axis.querySelectorAll(".range-stop")) tick.remove();
    for (const value of new Set(values)) {
      const position = progress(value);
      if (position <= 0 || position >= 1) continue;
      const tick = document.createElement("span");
      tick.className = "range-stop";
      tick.style.setProperty("--range-position", position);
      marker.before(tick);
    }
  }

  function update(nextStops) {
    if (nextStops) updateStops(nextStops);
    const value = input.valueAsNumber;
    const reading = Number(value.toFixed(1));
    setReading(reading);
    input.setAttribute("aria-valuetext", reading + unit);
    const position = progress(value);
    const origin = Number(input.min) < 0 ? progress(0) : 0;
    marker.style.setProperty("--range-position", position);
    fill.style.left = Math.min(origin, position) * 100 + "%";
    fill.style.width = Math.abs(position - origin) * 100 + "%";
    fill.classList.toggle("is-reversed", position < origin);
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

  update(stops);
  return update;
}
