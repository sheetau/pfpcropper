import { setupSizeMotion } from "./size-motion.js";

const storageKey = "icoSizes";

function savedSizes(sizes) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved) && saved.every(size => sizes.includes(size))) return saved;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return sizes.filter(size => size !== 20 && size !== 24);
}

export function setupSizeControls(container, sizes, onChange, onCommit) {
  const warning = document.getElementById("size-warning").content;
  const initialSizes = savedSizes(sizes);
  container.style.setProperty("--size-count", sizes.length);
  const cells = sizes.map((size, index) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = size;
    input.checked = initialSizes.includes(size);
    input.setAttribute("aria-label", `${size} × ${size} pixels`);
    label.append(input, String(size), warning.cloneNode(true));
    container.append(label);
    label.addEventListener("pointerenter", () => {
      if (!drag) highlight(index);
    });
    return { input, label };
  });

  const move = setupSizeMotion(container, cells);
  let drag, highlighted, selection, dragged = false;
  let sourceSize = 0;

  function updateWarnings() {
    cells.forEach(({ input, label }, i) => {
      const enlarged = sourceSize > 0 && sizes[i] > sourceSize && input.checked;
      if (enlarged === label.classList.contains("is-upscaled")) return;
      label.classList.toggle("is-upscaled", enlarged);
      if (enlarged) {
        label.dataset.tooltip = "The image will be enlarged to fit this size.";
        input.setAttribute("aria-description", label.dataset.tooltip);
      } else {
        delete label.dataset.tooltip;
        input.removeAttribute("aria-description");
      }
    });
  }

  function highlight(index) {
    highlighted?.classList.remove("is-hovered");
    highlighted = cells[index]?.label;
    highlighted?.classList.add("is-hovered");
  }

  function render() {
    const next = cells.map(cell => cell.input.checked);
    if (selection && next.every((value, i) => value === selection[i])) return;
    selection = next;
    updateWarnings();
    move(selection);
    onChange(selection);
  }

  function saveSelection() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(sizes.filter((_, i) => selection[i])));
    } catch {
      // Keep the selection usable without storage.
    }
  }

  function commit() {
    saveSelection();
    onCommit();
  }

  function extend(clientX) {
    const { start, initial } = drag;
    const index = cells.findIndex(cell => clientX < cell.label.getBoundingClientRect().right);
    const last = index < 0 ? cells.length - 1 : index;
    if (last === drag.last) return;
    dragged = true;
    drag.last = last;
    highlight(last);

    // The first size sets the mode. Restore sizes that leave the range.
    const select = !initial[start];
    const low = Math.min(start, last), high = Math.max(start, last);
    cells.forEach(({ input }, i) => {
      input.checked = i >= low && i <= high ? select : initial[i];
    });
    render();
  }

  container.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    const start = cells.findIndex(cell => cell.label.contains(event.target));
    if (start < 0) return;
    dragged = false;
    drag = { id: event.pointerId, start, last: start, initial: selection };
    highlight(start);
    event.target.setPointerCapture(event.pointerId);
  });
  container.addEventListener("pointermove", event => {
    if (drag?.id === event.pointerId) extend(event.clientX);
  });
  container.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    extend(event.clientX);
    if (dragged) commit();
    const over = container.contains(document.elementFromPoint(event.clientX, event.clientY));
    highlight(over && event.pointerType !== "touch" ? drag.last : -1);
    drag = null;
  });
  container.addEventListener("pointerleave", () => {
    if (!drag) highlight(-1);
  });
  function cancelDrag(event) {
    if (drag?.id !== event.pointerId) return;
    event.preventDefault();
    dragged = true;
    cells.forEach(({ input }, i) => { input.checked = drag.initial[i]; });
    drag = null;
    highlight(-1);
    render();
  }
  container.addEventListener("lostpointercapture", cancelDrag);
  container.addEventListener("dragcancel", cancelDrag);
  // A click still toggles one native checkbox. Ignore the synthetic click
  // following a drag without swallowing keyboard or assistive activation.
  container.addEventListener("click", event => {
    if (dragged && event.detail) event.preventDefault();
    dragged = false;
  });
  container.addEventListener("change", () => {
    render();
    commit();
  });
  render();
  return {
    setSourceSize(size) {
      sourceSize = size;
      updateWarnings();
    },
    restoreSelection(saved) {
      if (drag) {
        dragged = true;
        drag = null;
        highlight(-1);
      }
      if (saved.every((checked, i) => checked === selection[i])) return;
      cells.forEach(({ input }, i) => { input.checked = saved[i]; });
      render();
      saveSelection();
    },
  };
}
