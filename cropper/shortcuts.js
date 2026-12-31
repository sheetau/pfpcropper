import { listen } from "../shared/lifecycle.js";
import { isTyping, setupFileShortcuts } from "../shared/keyboard-shortcuts.js";
import { stepRange, VALUE_STEP, valueStep, zoomStep } from "../shared/range-steps.js";

export function setupCropShortcuts({ hasImage, move, rotate, zoom, cycleFilter, cycleFrame, remove, toggleCrop, turn }) {
  const byId = id => document.getElementById(id);
  const tabs = [...document.querySelectorAll(".edit-tabs [role=tab]")];
  const aspect = byId("aspect");
  const directions = { w: [0, 1], a: [1, 0], s: [0, -1], d: [-1, 0] };
  const buttons = { h: "flip-h-btn", v: "flip-v-btn", c: "center-btn", "0": "reset-btn" };
  const colors = { u: "saturation-range", t: "warmth-range" };

  setupFileShortcuts(() => byId("file-input").click(), byId("download-btn"));
  listen(window, "keydown", event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (!hasImage() || isTyping(event)) return;
    const direction = event.shiftKey ? -1 : 1;
    if (key === "delete") remove();
    else if (key in directions) {
      const [dx, dy] = directions[key];
      const step = event.shiftKey ? 1 : 10;
      move(dx * step, dy * step);
    } else if (key === "r") rotate(direction);
    else if (key === "z" || key === "x") zoom((key === "z" ? 1 : -1) * zoomStep(event.shiftKey));
    else if (key === "q" || key === "e") {
      if (turn) turn(key === "q" ? -90 : 90);
      else stepRange(byId("prev-radius"), (key === "q" ? 1 : -1) * valueStep(event.shiftKey), "keyboard");
    } else if (key === "k" && aspect) {
      if (event.repeat) return;
      aspect.click();
    } else if (key in colors) stepRange(byId(colors[key]), direction * VALUE_STEP, "keyboard");
    else if (key === "g") cycleFilter(direction);
    else if (key === "f" && cycleFrame) cycleFrame(direction);
    else if (key === "f" && toggleCrop) {
      if (!event.repeat) toggleCrop();
    } else if (key in buttons) {
      if (!event.repeat) byId(buttons[key]).click();
    } else if (tabs.length && ["1", "2", "3"].includes(key)) {
      if (tabs.includes(document.activeElement)) document.activeElement.blur();
      tabs[Number(key) - 1].click();
    } else return;
    event.preventDefault();
  });
}
