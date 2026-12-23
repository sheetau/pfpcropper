// Both editors express keyboard zoom in percentage points of their default view.
export const ZOOM_STEP = 20;
export const VALUE_STEP = 5;

export function zoomStep(fine) {
  return fine ? VALUE_STEP : ZOOM_STEP;
}

export function valueStep(fine) {
  return fine ? 1 : VALUE_STEP;
}

export function stepRange(input, steps, source) {
  const previous = input.value;
  if (input.step === "any") input.valueAsNumber += steps;
  else input.stepUp(steps);
  if (input.value !== previous) {
    input.dispatchEvent(new CustomEvent("input", { bubbles: true, detail: { source } }));
  }
}
