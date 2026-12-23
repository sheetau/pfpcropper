import { getDirectionAxis, getLayoutOrientation } from "./layout.js";
import { MIN_END_MARGIN, isZoomClose } from "./viewport.js";

const ADD_CONTROL_OFFSET = 32;
const INSERT_HOVER_DISTANCE = 32;
const CONTROL_MARGIN = 24;

function controlPosition(value, extent) {
  return Math.max(CONTROL_MARGIN, Math.min(extent - CONTROL_MARGIN, value));
}

export function setElementRect(element, rect) {
  element.style.left = `${rect.left}px`;
  element.style.top = `${rect.top}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
}

export function setupPlacementControls({ state, initialDrop, viewport, openFilePicker }) {
  const { getDisplayedItemRect, getFitZoom } = viewport;
  const touchInsertionQuery = window.matchMedia("(hover: none), (pointer: coarse)");
  const insertBtn = document.getElementById("insert-btn");
  const insertTemplate = insertBtn.cloneNode(true);
  insertTemplate.removeAttribute("id");
  const touchInsertControls = document.getElementById("touch-insert-controls");
  const dropControls = document.getElementById("drop-insert-controls");
  const dropButtons = new Map();
  let activeDrop = null;
  const addButtons = Array.from(document.querySelectorAll(".add-btn"));

  function hideInsertButton() {
    state.insertHover = null;
    if (document.activeElement === insertBtn) insertBtn.blur();
    insertBtn.classList.remove("is-visible");
    delete insertBtn.dataset.index;
  }

  function usesTouchInsertion() {
    return touchInsertionQuery.matches;
  }

  function insertionBoundary(index, horizontal) {
    const previous = getDisplayedItemRect(state.layout.items[index - 1]);
    const next = getDisplayedItemRect(state.layout.items[index]);
    const boundary = horizontal ? (previous.right + next.left) / 2 : (previous.bottom + next.top) / 2;
    const crossStart = horizontal ? Math.max(previous.top, next.top) : Math.max(previous.left, next.left);
    const crossEnd = horizontal ? Math.min(previous.bottom, next.bottom) : Math.min(previous.right, next.right);
    const crossCenter = (crossStart + crossEnd) / 2;
    return { boundary, crossCenter, crossRadius: (crossEnd - crossStart) / 4 };
  }

  function positionInsertButton(button, horizontal, boundary, crossCenter) {
    button.style.left = controlPosition(horizontal ? boundary : crossCenter, innerWidth) + "px";
    button.style.top = controlPosition(horizontal ? crossCenter : boundary, innerHeight) + "px";
  }

  function updateTouchInsertButtons() {
    if (state.dragDirection) return;
    const fitZoom = state.layout ? getFitZoom() : 1;
    if (
      !usesTouchInsertion() ||
      !state.layout ||
      state.images.length < 2 ||
      state.readingMode ||
      state.zoom > fitZoom ||
      isZoomClose(state.zoom, fitZoom)
    ) {
      hideInsertButton();
      touchInsertControls.replaceChildren();
      return;
    }
    const horizontal = getLayoutOrientation(state) === "horizontal";
    const buttons = touchInsertControls.children;
    // Reuse only the visible glass buttons, even in a long strip.
    let visible = 0;
    for (let index = 1; index < state.layout.items.length; index += 1) {
      const { boundary, crossCenter } = insertionBoundary(index, horizontal);
      if (boundary < 0 || boundary > (horizontal ? innerWidth : innerHeight)) continue;
      let button = buttons[visible++];
      if (!button) {
        button = insertTemplate.cloneNode(true);
        button.className = "touch-insert-btn";
        touchInsertControls.append(button);
      }
      button.dataset.index = String(index);
      positionInsertButton(button, horizontal, boundary, crossCenter);
    }
    while (buttons.length > visible) touchInsertControls.lastElementChild.remove();
    state.insertHover = null;
    insertBtn.classList.remove("is-visible");
  }

  function updateInsertButton(clientX, clientY) {
    if (usesTouchInsertion()) {
      updateTouchInsertButtons();
      return;
    }
    if (
      !state.layout ||
      state.images.length < 2 ||
      document.fullscreenElement ||
      state.pan ||
      state.reorder?.active ||
      state.autoScroll?.mode === "external"
    ) {
      hideInsertButton();
      return;
    }

    const horizontal = state.orientation === "horizontal";
    let nearest = null;
    for (let index = 1; index < state.layout.items.length; index += 1) {
      const { boundary, crossCenter, crossRadius } = insertionBoundary(index, horizontal);
      const coordinate = horizontal ? clientX : clientY;
      const crossCoordinate = horizontal ? clientY : clientX;
      const distance = Math.abs(coordinate - boundary);
      if (
        crossCoordinate >= crossCenter - crossRadius &&
        crossCoordinate <= crossCenter + crossRadius &&
        distance <= INSERT_HOVER_DISTANCE &&
        (!nearest || distance < nearest.distance)
      ) {
        nearest = { index, distance, boundary, crossCenter };
      }
    }

    if (!nearest) {
      hideInsertButton();
      return;
    }
    state.insertHover = { clientX, clientY };
    insertBtn.dataset.index = String(nearest.index);
    positionInsertButton(insertBtn, horizontal, nearest.boundary, nearest.crossCenter);
    insertBtn.classList.add("is-visible");
  }

  function makeRect(left, top, right, bottom) {
    return {
      left,
      top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    };
  }

  function setAddGeometry(element, rect) {
    setElementRect(element, rect);
    element.style.setProperty("--add-left", `${rect.addLeft}px`);
    element.style.setProperty("--add-top", `${rect.addTop}px`);
  }

  function getAdditionGeometry(direction) {
    const firstDisplayed = state.images.length ? getDisplayedItemRect(state.layout.items[0]) : initialDrop.getBoundingClientRect();
    const lastDisplayed = state.images.length
      ? getDisplayedItemRect(state.layout.items[state.layout.items.length - 1])
      : firstDisplayed;
    const initial = !state.images.length;
    const outerLeft = initial ? Math.max(0, firstDisplayed.left - MIN_END_MARGIN) : 0;
    const outerRight = initial
      ? Math.min(window.innerWidth, lastDisplayed.right + MIN_END_MARGIN)
      : window.innerWidth;
    const outerTop = initial ? Math.max(0, firstDisplayed.top - MIN_END_MARGIN) : 0;
    const outerBottom = initial
      ? Math.min(window.innerHeight, lastDisplayed.bottom + MIN_END_MARGIN)
      : window.innerHeight;
    let rect;
    let addX;
    let addY;

    if (direction === "left") {
      const edge = firstDisplayed.left;
      rect = makeRect(outerLeft, firstDisplayed.top, edge, firstDisplayed.bottom);
      addX = edge - ADD_CONTROL_OFFSET;
      addY = (firstDisplayed.top + firstDisplayed.bottom) / 2;
    } else if (direction === "right") {
      const edge = lastDisplayed.right;
      rect = makeRect(edge, lastDisplayed.top, outerRight, lastDisplayed.bottom);
      addX = edge + ADD_CONTROL_OFFSET;
      addY = (lastDisplayed.top + lastDisplayed.bottom) / 2;
    } else if (direction === "top") {
      const edge = firstDisplayed.top;
      rect = makeRect(firstDisplayed.left, outerTop, firstDisplayed.right, edge);
      addX = (firstDisplayed.left + firstDisplayed.right) / 2;
      addY = edge - ADD_CONTROL_OFFSET;
    } else {
      const edge = lastDisplayed.bottom;
      rect = makeRect(lastDisplayed.left, edge, lastDisplayed.right, outerBottom);
      addX = (lastDisplayed.left + lastDisplayed.right) / 2;
      addY = edge + ADD_CONTROL_OFFSET;
    }

    return {
      ...rect,
      addLeft: addX - rect.left,
      addTop: addY - rect.top,
    };
  }

  function canAddInDirection(direction) {
    if (state.images.length < 2) return true;
    return getDirectionAxis(direction) === state.orientation;
  }

  function updateAddControls() {
    if (state.readingMode) {
      for (const button of addButtons) button.hidden = true;
      return;
    }
    for (const button of addButtons) {
      const direction = button.dataset.direction;
      if (!canAddInDirection(direction)) {
        button.hidden = true;
        continue;
      }
      const rect = getAdditionGeometry(direction);
      button.hidden = rect.width < 1 || rect.height < 1;
      if (button.hidden) continue;
      setAddGeometry(button, rect);
    }
  }

  function getInsertionIndex(clientX, clientY) {
    const horizontal = state.orientation === "horizontal";
    const coordinate = horizontal ? clientX : clientY;
    const items = state.layout.items;
    let start = 0;
    let end = items.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      const rect = getDisplayedItemRect(items[mid]);
      const center = horizontal ? (rect.left + rect.right) / 2 : (rect.top + rect.bottom) / 2;
      if (coordinate < center) end = mid;
      else start = mid + 1;
    }
    return start;
  }

  function getDropTarget(clientX, clientY) {
    const count = state.images.length;
    // Before a strip exists, dropping beside the frame can establish either axis.
    if (count < 2) {
      const rect = count ? getDisplayedItemRect(state.layout.items[0]) : initialDrop.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) {
        if (clientX < rect.left) return { direction: "left" };
        if (clientX > rect.right) return { direction: "right" };
      } else if (clientX >= rect.left && clientX <= rect.right) {
        return { direction: clientY < rect.top ? "top" : "bottom" };
      }
      if (!count) return { direction: "initial" };
    }

    return getStripTarget(getInsertionIndex(clientX, clientY));
  }

  function getStripTarget(insertIndex) {
    const horizontal = state.orientation === "horizontal";
    if (insertIndex === 0) return { direction: horizontal ? "left" : "top" };
    if (insertIndex === state.images.length) return { direction: horizontal ? "right" : "bottom" };
    return { direction: "insert", insertIndex };
  }

  // Keep the previous glass surface at its boundary until its fade finishes.
  // Reversing a drag can then pick up that same button mid-transition.
  function releaseDropButton() {
    const button = activeDrop;
    if (!button) return;
    activeDrop = null;
    button.classList.remove("is-drag-target");
    const remove = () => {
      if (button === activeDrop) return;
      dropButtons.delete(Number(button.dataset.index));
      button.remove();
    };
    const fade = button.getAnimations().find(t => t.transitionProperty === "opacity");
    if (fade) fade.finished.then(remove, remove);
    else remove();
  }

  function showDropButton(index) {
    let button = dropButtons.get(index);
    if (button !== activeDrop) {
      releaseDropButton();
      if (!button) {
        button = insertTemplate.cloneNode(true);
        button.className = "drop-insert-btn";
        button.dataset.index = String(index);
        dropButtons.set(index, button);
        dropControls.append(button);
      }
      activeDrop = button;
      button.classList.add("is-drag-target");
    }
    const horizontal = state.orientation === "horizontal";
    const { boundary, crossCenter } = insertionBoundary(index, horizontal);
    positionInsertButton(button, horizontal, boundary, crossCenter);
  }

  function showDropTarget({ direction, insertIndex }) {
    if (direction && state.readingMode) return;
    if (state.dragDirection !== direction) {
      state.dragDirection = direction;
      initialDrop.classList.toggle("is-drag-target", direction === "initial");
      for (const button of addButtons) {
        button.classList.toggle("is-drag-target", button.dataset.direction === direction);
      }
      hideInsertButton();
      if (direction !== "insert") releaseDropButton();
    }
    if (direction === "insert") showDropButton(insertIndex);
  }

  function clearDropTarget() {
    if (!state.dragDirection) return;
    showDropTarget({ direction: null });
    if (usesTouchInsertion()) updateTouchInsertButtons();
  }

  initialDrop.addEventListener("click", () => openFilePicker("initial"));
  for (const button of addButtons) {
    const direction = button.dataset.direction;
    button.addEventListener("click", () => {
      clearDropTarget();
      openFilePicker(direction);
    });
  }
  insertBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    const insertIndex = Number(insertBtn.dataset.index);
    if (!Number.isInteger(insertIndex)) return;
    hideInsertButton();
    openFilePicker("insert", null, insertIndex);
  });
  touchInsertControls.addEventListener("click", (event) => {
    const button = event.target.closest(".touch-insert-btn");
    if (!button) return;
    event.stopPropagation();
    const insertIndex = Number(button.dataset.index);
    if (!Number.isInteger(insertIndex)) return;
    openFilePicker("insert", null, insertIndex);
  });

  return {
    getDropTarget,
    getInsertionIndex,
    getStripTarget,
    clearDropTarget,
    hideInsertButton,
    showDropTarget,
    updateAddControls,
    updateInsertButton,
    updateTouchInsertButtons,
    usesTouchInsertion,
  };
}
