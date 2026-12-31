import { setupOdometer } from "./odometer.js";
import { listen } from "./lifecycle.js";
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

// Own the pointer gesture so Escape stops the thumb immediately, including
// while the button remains down. Keyboard and assistive input stay native.
function setupPointerDrag(input, snap, update) {
  let drag;

  function move(event) {
    if (drag?.id !== event.pointerId) return;
    const rect = input.getBoundingClientRect();
    const fraction = drag.vertical ? (rect.bottom - event.clientY) / rect.height :
      (event.clientX - rect.left) / rect.width;
    const min = Number(input.min);
    drag.raw = min + Math.max(0, Math.min(1, fraction)) * (Number(input.max) - min);
    apply(event.shiftKey);
  }

  function apply(bypass) {
    const previous = input.value;
    input.value = drag.raw;
    if (snap && !bypass) input.value = snap(input.valueAsNumber);
    if (input.value !== previous) input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  input.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag || input.disabled) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    input.setPointerCapture(event.pointerId);
    drag = {
      id: event.pointerId, initial: input.value,
      vertical: input.parentElement.classList.contains("range-vertical"),
    };
    move(event);
  });
  input.addEventListener("pointermove", move);
  input.addEventListener("dragcancel", event => {
    if (drag?.id !== event.pointerId) return;
    event.preventDefault();
    input.value = drag.initial;
    update();
    drag = null;
  });
  function release(event) {
    if (event.type === "blur" || event.pointerId === drag?.id) drag = null;
  }
  input.addEventListener("lostpointercapture", release);
  input.addEventListener("pointerup", release);
  input.addEventListener("pointercancel", release);
  listen(window, "blur", release);
  if (snap) {
    function modifier(event) {
      if (drag && event.key === "Shift" && !event.repeat) apply(event.shiftKey);
    }
    listen(window, "keydown", modifier);
    listen(window, "keyup", modifier);
  }
}

export function setupRangeControl(input, unit = "", stops, snap) {
  const control = input.parentElement;
  control.prepend(visuals.content.cloneNode(true));
  const axis = control.querySelector(".range-axis");
  const fill = axis.querySelector(".range-fill");
  const marker = axis.querySelector(".range-marker");
  const setReading = setupOdometer(control.querySelector(".range-value"), unit);
  const label = control.querySelector(".range-label");
  const icon = control.querySelector("svg");
  if (icon) {
    const name = document.createElement("span");
    name.textContent = input.getAttribute("aria-label");
    label.append(name, icon);
  } else label.textContent = input.getAttribute("aria-label");

  function progress(value) {
    const min = Number(input.min);
    const span = Number(input.max) - min;
    return span > 0 ? (value - min) / span : 1;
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

  setupPointerDrag(input, typeof snap === "number" ?
    value => stops.find(stop => Math.abs(stop - value) <= snap) ?? value : snap, update);

  input.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const directions = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    if (!(event.key in directions)) return;
    event.preventDefault();
    const step = input.id === "rotation-range" ? 1 :
      input.id.endsWith("zoom-range") ? zoomStep(event.shiftKey) : valueStep(event.shiftKey);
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
