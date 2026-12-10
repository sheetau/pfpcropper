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
      if (event.detail?.source !== "wheel" && !usingKeyboard && Math.abs(input.valueAsNumber) <= ZERO_SNAP_DISTANCE) input.value = "0";
      if (settings[input.name] === input.valueAsNumber) return;
      settings[input.name] = input.valueAsNumber;
      update();
      onChange(settings);
    });
    return update;
  });
  return function resetColors() {
    inputs.forEach((input, i) => {
      input.disabled = false;
      input.value = input.defaultValue;
      settings[input.name] = input.valueAsNumber;
      updates[i]();
    });
    onChange(settings);
  };
}
