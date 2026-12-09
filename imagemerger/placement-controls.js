import { getDirectionAxis, getLayoutOrientation } from "./layout.js";
import { DROP_REFERENCE_SIZE, MIN_END_MARGIN, isZoomClose } from "./viewport.js";

const ADD_CONTROL_OFFSET = 32;
const INSERT_HOVER_DISTANCE = 32;

export function setElementRect(element, rect) {
  element.style.left = `${rect.left}px`;
  element.style.top = `${rect.top}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
}

export function setupPlacementControls({ state, workspace, initialDrop, viewport, openFilePicker }) {
  const { getDefaultDisplaySize, getDisplayedItemRect, getFitZoom } = viewport;
  const dropIndicator = document.getElementById("drop-indicator");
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

  function getReferenceRect(item) {
    const rect = getDisplayedItemRect(item);
    const centerX = (rect.left + rect.right) / 2;
    const centerY = (rect.top + rect.bottom) / 2;
    const halfWidth = Math.min((rect.right - rect.left) / 2, DROP_REFERENCE_SIZE / 2);
    const halfHeight = Math.min((rect.bottom - rect.top) / 2, DROP_REFERENCE_SIZE / 2);
    return {
      left: centerX - halfWidth,
      right: centerX + halfWidth,
      top: centerY - halfHeight,
      bottom: centerY + halfHeight,
    };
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
    let rect;
    let addX;
    let addY;

    if (direction === "left") {
      rect = makeRect(outerLeft, firstDisplayed.top, firstDisplayed.left, firstDisplayed.bottom);
      addX = firstDisplayed.left - ADD_CONTROL_OFFSET;
      addY = (firstDisplayed.top + firstDisplayed.bottom) / 2;
    } else if (direction === "right") {
      rect = makeRect(lastDisplayed.right, lastDisplayed.top, outerRight, lastDisplayed.bottom);
      addX = lastDisplayed.right + ADD_CONTROL_OFFSET;
      addY = (lastDisplayed.top + lastDisplayed.bottom) / 2;
    } else if (direction === "top") {
      rect = makeRect(firstDisplayed.left, outerTop, firstDisplayed.right, firstDisplayed.top);
      addX = (firstDisplayed.left + firstDisplayed.right) / 2;
      addY = firstDisplayed.top - ADD_CONTROL_OFFSET;
    } else {
      rect = makeRect(lastDisplayed.left, lastDisplayed.bottom, lastDisplayed.right, outerBottom);
      addX = (lastDisplayed.left + lastDisplayed.right) / 2;
      addY = lastDisplayed.bottom + ADD_CONTROL_OFFSET;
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

  function getDropDirection(clientX, clientY) {
    if (state.readingMode) return null;
    if (!state.images.length) {
      const rect = getInitialBaseRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return "initial";
      }
      if (clientY >= rect.top && clientY <= rect.bottom && clientX < rect.left) return "left";
      if (clientY >= rect.top && clientY <= rect.bottom && clientX > rect.right) return "right";
      if (clientX >= rect.left && clientX <= rect.right && clientY < rect.top) return "top";
      if (clientX >= rect.left && clientX <= rect.right && clientY > rect.bottom) return "bottom";
      return null;
    }

    const first = getReferenceRect(state.layout.items[0]);
    const last = getReferenceRect(state.layout.items[state.layout.items.length - 1]);
    const firstDisplayed = getDisplayedItemRect(state.layout.items[0]);
    const lastDisplayed = getDisplayedItemRect(state.layout.items[state.layout.items.length - 1]);
    const allowHorizontal = state.images.length === 1 || state.orientation === "horizontal";
    const allowVertical = state.images.length === 1 || state.orientation === "vertical";

    if (allowHorizontal && clientY >= first.top && clientY <= first.bottom && clientX < firstDisplayed.left)
      return "left";
    if (allowHorizontal && clientY >= last.top && clientY <= last.bottom && clientX > lastDisplayed.right)
      return "right";
    if (allowVertical && clientX >= first.left && clientX <= first.right && clientY < firstDisplayed.top)
      return "top";
    if (allowVertical && clientX >= last.left && clientX <= last.right && clientY > lastDisplayed.bottom)
      return "bottom";
    return null;
  }

  function positionDropIndicator(direction) {
    if (!direction || !state.layout || !state.images.length) {
      dropIndicator.hidden = true;
      return;
    }
    const rect = getAdditionGeometry(direction);
    setAddGeometry(dropIndicator, rect);
    dropIndicator.hidden = rect.width < 1 || rect.height < 1;
  }

  function showDropIndicator(direction) {
    if (state.readingMode) return;
    state.dragDirection = direction;
    initialDrop.classList.toggle("is-drag-target", Boolean(direction) && !state.images.length);
    workspace.dataset.dragDirection = direction || "";
    if (!state.images.length) {
      positionInitialDrop(direction);
      dropIndicator.hidden = true;
      updateAddControls();
      return;
    }
    if (!direction || direction === "initial" || !state.layout) {
      dropIndicator.hidden = true;
      return;
    }
    positionDropIndicator(direction);
  }

  function hideDropIndicator() {
    const initial = !state.images.length;
    state.dragDirection = null;
    initialDrop.classList.remove("is-drag-target");
    initialDrop.removeAttribute("style");
    workspace.dataset.dragDirection = "";
    dropIndicator.hidden = true;
    if (initial) updateAddControls();
  }

  initialDrop.addEventListener("click", () => openFilePicker("initial"));
  for (const button of addButtons) {
    const direction = button.dataset.direction;
    const showAddPreview = () => {
      if (!state.images.length) return;
      showDropIndicator(direction);
    };
    const hideAddPreview = () => {
      if (state.dragDirection === direction) hideDropIndicator();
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
    getDropDirection,
    hideDropIndicator,
    hideInsertButton,
    positionDropIndicator,
    showDropIndicator,
    updateAddControls,
    updateInsertButton,
    updateTouchInsertButtons,
    usesTouchInsertion,
  };
}
