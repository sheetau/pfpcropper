import { setupRangeControl } from "./range-control.js";

const ZERO_SNAP_DISTANCE = 3;

export function setupColorControls(onChange, onTabChange) {
  const tabs = [...document.querySelectorAll(".edit-tabs [role=tab]")];
  function select(tab) {
    for (const item of tabs) {
      const active = item === tab;
      item.tabIndex = active ? 0 : -1;
      item.setAttribute("aria-selected", String(active));
      document.getElementById(item.getAttribute("aria-controls")).hidden = !active;
    }
    onTabChange(tab.id);
  }
  for (const tab of tabs) {
    tab.addEventListener("click", () => select(tab));
    tab.addEventListener("keydown", (event) => {
      let next;
      if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs.at(-1);
      else if (event.key === "ArrowLeft") next = tabs[(tabs.indexOf(tab) + tabs.length - 1) % tabs.length];
      else if (event.key === "ArrowRight") next = tabs[(tabs.indexOf(tab) + 1) % tabs.length];
      else return;
      event.preventDefault();
      select(next);
      next.focus();
    });
  }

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
