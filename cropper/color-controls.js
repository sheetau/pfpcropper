import { setupRangeControl } from "../shared/range-control.js";
import { setupCurveEditor } from "./curve-editor.js";
import { IDENTITY_CURVE } from "./tone-curve.js";

const ZERO_SNAP_DISTANCE = 3;

export function setupColorControls(inputs, onChange) {
  let settings = { curve: IDENTITY_CURVE, saturation: 0, warmth: 0 };
  const setCurve = setupCurveEditor(document.querySelector(".curve-editor"), curve => {
    settings = { ...settings, curve };
    onChange(settings, "curve");
  });
  const updates = inputs.map(input => {
    const update = setupRangeControl(input, "", [0], ZERO_SNAP_DISTANCE);
    input.addEventListener("input", () => {
      if (settings[input.name] === input.valueAsNumber) return;
      settings = { ...settings, [input.name]: input.valueAsNumber };
      update();
      onChange(settings, input.name);
    });
    return update;
  });
  function setColors(values = {}) {
    settings = { curve: values.curve ?? IDENTITY_CURVE };
    setCurve(settings.curve);
    inputs.forEach((input, i) => {
      input.disabled = false;
      input.value = values[input.name] ?? input.defaultValue;
      settings[input.name] = input.valueAsNumber;
      updates[i]();
    });
    onChange(settings);
  }
  return { setColors, snapshot: () => settings };
}
