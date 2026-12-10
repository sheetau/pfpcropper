import { getDirectionAxis, getLayoutOrientation } from "./layout.js";
import { MIN_END_MARGIN, isZoomClose } from "./viewport.js";

const ADD_CONTROL_OFFSET = 32;
const INSERT_HOVER_DISTANCE = 32;

export function setElementRect(element, rect) {
  element.style.left = `${rect.left}px`;
  element.style.top = `${rect.top}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
}

export function setupPlacementControls({ state, initialDrop, viewport, openFilePicker }) {
  const { getDefaultDisplaySize, getDisplayedItemRect, getFitZoom } = viewport;
  const touchInsertionQuery = window.matchMedia("(hover: none), (pointer: coarse)");
  const insertBtn = document.getElementById("insert-btn");
  const touchInsertControls = document.getElementById("touch-insert-controls");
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

  function updateTouchInsertButtons() {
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
    const boundaryCount = state.layout.items.length - 1;
    while (buttons.length > boundaryCount) touchInsertControls.lastElementChild.remove();
    for (let index = 1; index <= boundaryCount; index += 1) {
      let button = buttons[index - 1];
      if (!button) {
        button = insertBtn.cloneNode(true);
        button.removeAttribute("id");
        button.className = "touch-insert-btn";
        button.dataset.index = String(index);
        touchInsertControls.append(button);
      }
      const { boundary, crossCenter } = insertionBoundary(index, horizontal);
      button.style.left = `${horizontal ? boundary : crossCenter}px`;
      button.style.top = `${horizontal ? crossCenter : boundary}px`;
    }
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
        nearest = {
          index,
          distance,
          left: horizontal ? boundary : crossCenter,
          top: horizontal ? crossCenter : boundary,
        };
      }
    }

    if (!nearest) {
      hideInsertButton();
      return;
    }
    state.insertHover = { clientX, clientY, index: nearest.index };
    insertBtn.dataset.index = String(nearest.index);
    insertBtn.style.left = `${nearest.left}px`;
    insertBtn.style.top = `${nearest.top}px`;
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

  function getInitialBaseRect() {
    const size = getDefaultDisplaySize();
    const left = (window.innerWidth - size) / 2;
    const top = (window.innerHeight - size) / 2;
    return { left, top, right: left + size, bottom: top + size, width: size, height: size };
  }

  function positionInitialDrop(direction) {
    const axis = getDirectionAxis(direction);
    if (!axis) {
      initialDrop.removeAttribute("style");
      return;
    }
    const rect = getInitialBaseRect();
    const horizontal = axis === "horizontal";
    const vertical = axis === "vertical";
    initialDrop.style.left = horizontal ? "0" : `${rect.left}px`;
    initialDrop.style.top = vertical ? "0" : `${rect.top}px`;
    initialDrop.style.width = horizontal ? "100vw" : `${rect.width}px`;
    initialDrop.style.height = vertical ? "100vh" : `${rect.height}px`;
    initialDrop.style.aspectRatio = "auto";
    initialDrop.style.transform = "none";
  }

  function getAdditionGeometry(direction) {
    const firstDisplayed = state.images.length ? getDisplayedItemRect(state.layout.items[0]) : getInitialBaseRect();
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
    // Keep the end target visible when zoom or pan puts the image edge offscreen.
    const edgeSpace = state.autoScroll?.mode === "external" && state.dragDirection === direction && !initial
      ? ADD_CONTROL_OFFSET * 2 : 0;
    let rect;
    let addX;
    let addY;

    if (direction === "left") {
      const edge = Math.max(firstDisplayed.left, outerLeft + edgeSpace);
      rect = makeRect(outerLeft, firstDisplayed.top, edge, firstDisplayed.bottom);
      addX = edge - ADD_CONTROL_OFFSET;
      addY = (firstDisplayed.top + firstDisplayed.bottom) / 2;
    } else if (direction === "right") {
      const edge = Math.min(lastDisplayed.right, outerRight - edgeSpace);
      rect = makeRect(edge, lastDisplayed.top, outerRight, lastDisplayed.bottom);
      addX = edge + ADD_CONTROL_OFFSET;
      addY = (lastDisplayed.top + lastDisplayed.bottom) / 2;
    } else if (direction === "top") {
      const edge = Math.max(firstDisplayed.top, outerTop + edgeSpace);
      rect = makeRect(firstDisplayed.left, outerTop, firstDisplayed.right, edge);
      addX = (firstDisplayed.left + firstDisplayed.right) / 2;
      addY = edge - ADD_CONTROL_OFFSET;
    } else {
      const edge = Math.min(lastDisplayed.bottom, outerBottom - edgeSpace);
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
    const expandedAxis = state.images.length ? null : getDirectionAxis(state.dragDirection);
    for (const button of addButtons) {
      const direction = button.dataset.direction;
      button.classList.toggle("is-covered", button.dataset.axis === expandedAxis);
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
      const rect = count ? getDisplayedItemRect(state.layout.items[0]) : getInitialBaseRect();
      if (clientY >= rect.top && clientY <= rect.bottom) {
        if (clientX < rect.left) return { direction: "left" };
        if (clientX > rect.right) return { direction: "right" };
      } else if (clientX >= rect.left && clientX <= rect.right) {
        return { direction: clientY < rect.top ? "top" : "bottom" };
      }
      if (!count) return { direction: "initial" };
    }

    const insertIndex = getInsertionIndex(clientX, clientY);
    const horizontal = state.orientation === "horizontal";
    if (insertIndex === 0) return { direction: horizontal ? "left" : "top" };
    if (insertIndex === count) return { direction: horizontal ? "right" : "bottom" };
    return { direction: "insert", insertIndex };
  }

  function setAddTarget(direction) {
    for (const button of addButtons) {
      button.classList.toggle("is-drag-target", button.dataset.direction === direction);
    }
  }

  function showDropIndicator(direction) {
    if (state.readingMode) return;
    state.dragDirection = direction;
    initialDrop.classList.toggle("is-drag-target", Boolean(direction) && !state.images.length);
    setAddTarget(state.images.length ? direction : null);
    if (!state.images.length) {
      positionInitialDrop(direction);
    }
    updateAddControls();
  }

  function hideDropIndicator() {
    state.dragDirection = null;
    initialDrop.classList.remove("is-drag-target");
    initialDrop.removeAttribute("style");
    setAddTarget(null);
    updateAddControls();
  }

  initialDrop.addEventListener("click", () => openFilePicker("initial"));
  for (const button of addButtons) {
    const direction = button.dataset.direction;
    const showAddPreview = () => {
      if (!state.images.length || state.autoScroll?.mode === "external") return;
      showDropIndicator(direction);
    };
    const hideAddPreview = () => {
      if (state.dragDirection === direction && state.autoScroll?.mode !== "external") hideDropIndicator();
    };
    button.addEventListener("pointerenter", showAddPreview);
    button.addEventListener("pointerleave", hideAddPreview);
    button.addEventListener("focus", showAddPreview);
    button.addEventListener("blur", hideAddPreview);
    button.addEventListener("click", () => {
      hideDropIndicator();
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
    hideDropIndicator,
    hideInsertButton,
    showDropIndicator,
    updateAddControls,
    updateInsertButton,
    updateTouchInsertButtons,
    usesTouchInsertion,
  };
}
