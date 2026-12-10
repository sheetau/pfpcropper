import { setupRangeControl } from "./range-control.js";

const ZERO_SNAP_DISTANCE = 3;

export function setupColorControls(onChange) {
  const settings = {};
  const inputs = [...document.querySelectorAll("#color-panel input")];
  const updates = inputs.map(input => {
    const update = setupRangeControl(input);
    let usingKeyboard = false;
    input.addEventListener("keydown", () => { usingKeyboard = true; });
    input.addEventListener("pointerdown", () => { usingKeyboard = false; });
    input.addEventListener("input", event => {
      if (!event.detail?.source && !usingKeyboard && Math.abs(input.valueAsNumber) <= ZERO_SNAP_DISTANCE) input.value = "0";
      if (settings[input.name] === input.valueAsNumber) return;
      settings[input.name] = input.valueAsNumber;
      update();
      onChange(settings, input.name);
    });
    return update;
  });
  return function setColors(values = {}) {
    inputs.forEach((input, i) => {
      input.disabled = false;
      input.value = values[input.name] ?? input.defaultValue;
      settings[input.name] = input.valueAsNumber;
      updates[i]();
    });
    onChange(settings);
  };
}
