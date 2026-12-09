import { getReadingPageStarts } from "./layout.js";

const READING_DRAG_THRESHOLD = 6;
const READING_DRAG_STEP = 12;
const READING_AXIS_EMA = 0.35;
const READING_AXIS_SWITCH_RATIO = 1.5;
const READING_AXIS_SWITCH_DISTANCE = 8;
const MAX_READING_PAGE_COUNT = 5;

export function setupReadingControls({
  state,
  setReadingMode,
  moveReadingPage,
  refreshReadingLayout,
  updateUiVisibility,
  announce,
}) {
  const readingModeBtn = document.getElementById("reading-mode-btn");
  const readingModeValue = readingModeBtn.querySelector(".reading-value");
  const readingTools = document.getElementById("reading-tools");
  const readingNextBtn = document.getElementById("reading-next-btn");
  const readingPreviousBtn = document.getElementById("reading-previous-btn");
  const readingPageModeBtn = document.getElementById("reading-page-mode-btn");
  const readingOffsetBtn = document.getElementById("reading-offset-btn");

  function updateReadingControls() {
    document.body.classList.toggle("is-reading", state.readingMode);
    readingModeBtn.classList.toggle("is-active", state.readingMode);
    readingModeBtn.dataset.readingDirection = state.readingDirection;
    readingModeBtn.setAttribute("aria-pressed", String(state.readingMode));
    readingModeBtn.setAttribute(
      "aria-label",
      state.readingMode
        ? `Disable ${state.readingDirection}ward reading mode`
        : "Enable reading mode; drag left or right to choose direction",
    );
    readingModeBtn.title = state.readingMode
      ? `${state.readingDirection === "left" ? "Left" : "Right"} reading · Click to exit · Drag ↔ first spread · Drag ↕ pages`
      : "Reading mode · Drag ←/→ to choose direction";
    readingPageModeBtn.dataset.spread = String(state.readingSpread);
    readingPageModeBtn.setAttribute(
      "aria-label",
      state.readingSpread ? "Show a single page" : "Show a full spread",
    );
    readingPageModeBtn.title = state.readingSpread ? "Single page" : "Full spread";
    readingOffsetBtn.disabled = !state.readingSpread;
    const offsetActive = state.readingOffset && state.readingSpread;
    readingOffsetBtn.classList.toggle("is-active", offsetActive);
    readingOffsetBtn.setAttribute("aria-pressed", String(offsetActive));
    readingOffsetBtn.setAttribute(
      "aria-label",
      state.readingOffset ? "Start with a two-page first spread" : "Start with a single first page",
    );
    readingOffsetBtn.title = state.readingOffset ? "Remove spread offset" : "Offset full spread";

    const starts = getReadingPageStarts(state);
    const position = starts.indexOf(state.readingPage);
    readingPreviousBtn.disabled = position <= 0;
    readingNextBtn.disabled = position < 0 || position >= starts.length - 1;
    readingTools.setAttribute("aria-hidden", "true");
  }

  function showReadingAdjustment(axis) {
    const adjustingOffset = axis === "horizontal";
    const value = adjustingOffset ? state.readingFirstPageCount : state.readingPageCount;
    readingModeValue.textContent = `${adjustingOffset ? "OF" : "PG"}${value}`;
    readingModeBtn.classList.add("is-adjusting");
    document.body.classList.toggle("is-adjusting-reading-horizontal", adjustingOffset);
    document.body.classList.toggle("is-adjusting-reading-vertical", !adjustingOffset);
    readingModeBtn.setAttribute(
      "aria-label",
      adjustingOffset ? `First spread image count ${value}` : `Images per spread ${value}`,
    );
    readingModeBtn.title = adjustingOffset ? `First spread: ${value}` : `Images per spread: ${value}`;
  }

  function updateReadingAdjustmentAxis(control, deltaX, deltaY) {
    const switchingToVertical = control.axis === "horizontal";
    const currentDelta = Math.abs(switchingToVertical ? deltaX : deltaY);
    const switchDelta = switchingToVertical ? deltaY : deltaX;
    if (Math.abs(switchDelta) <= currentDelta * READING_AXIS_SWITCH_RATIO) {
      control.switchDistance = 0;
      control.switchSign = 0;
      return false;
    }

    const switchSign = Math.sign(switchDelta);
    if (!switchSign) return false;
    if (switchSign !== control.switchSign) {
      control.switchSign = switchSign;
      control.switchDistance = Math.abs(switchDelta);
    } else {
      control.switchDistance += Math.abs(switchDelta);
    }

    const currentMotion = Math.abs(switchingToVertical ? control.motionX : control.motionY);
    const switchMotion = Math.abs(switchingToVertical ? control.motionY : control.motionX);
    if (
      control.switchDistance < READING_AXIS_SWITCH_DISTANCE ||
      switchMotion <= currentMotion * READING_AXIS_SWITCH_RATIO
    ) {
      return false;
    }

    control.axis = switchingToVertical ? "vertical" : "horizontal";
    control.motionX = deltaX;
    control.motionY = deltaY;
    control.switchDistance = 0;
    control.switchSign = 0;
    control.residual = 0;
    if (control.axis === "vertical") {
      control.fullFirstPage = state.readingFirstPageCount === state.readingPageCount;
    }
    return true;
  }

  function applyReadingAdjustment(control, delta) {
    control.residual += delta;
    const steps =
      control.residual > 0
        ? Math.floor(control.residual / READING_DRAG_STEP)
        : Math.ceil(control.residual / READING_DRAG_STEP);
    if (!steps) return false;
    control.residual -= steps * READING_DRAG_STEP;

    if (control.axis === "horizontal") {
      const nextCount = Math.max(1, Math.min(state.readingPageCount, state.readingFirstPageCount + steps));
      if (nextCount === state.readingFirstPageCount) {
        control.residual = 0;
        return false;
      }
      state.readingFirstPageCount = nextCount;
      return true;
    }

    const nextCount = Math.max(1, Math.min(MAX_READING_PAGE_COUNT, state.readingPageCount + steps));
    if (nextCount === state.readingPageCount) {
      control.residual = 0;
      return false;
    }
    state.readingPageCount = nextCount;
    state.readingFirstPageCount = control.fullFirstPage
      ? nextCount
      : Math.min(state.readingFirstPageCount, nextCount);
    return true;
  }

  readingModeBtn.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    readingModeBtn.classList.remove("is-direction-preview");
    state.readingControl = {
      pointerId: event.pointerId,
      entering: !state.readingMode,
      startX: event.clientX,
      startY: event.clientY,
      fullFirstPage: state.readingFirstPageCount === state.readingPageCount,
      lastX: event.clientX,
      lastY: event.clientY,
      motionX: 0,
      motionY: 0,
      switchDistance: 0,
      switchSign: 0,
      residual: 0,
      axis: null,
      moved: false,
    };
    readingModeBtn.setPointerCapture(event.pointerId);
    updateUiVisibility();
  });

  readingModeBtn.addEventListener("pointermove", (event) => {
    const control = state.readingControl;
    if (!control || control.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - control.startX;
    const deltaY = event.clientY - control.startY;
    if (control.entering) {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < READING_DRAG_THRESHOLD) return;
      event.preventDefault();
      control.moved = true;
      control.direction = Math.abs(deltaX) >= Math.abs(deltaY) ? (deltaX < 0 ? "left" : "right") : null;
      readingModeBtn.classList.toggle("is-direction-preview", Boolean(control.direction));
      if (control.direction) readingModeBtn.dataset.readingDirection = control.direction;
      document.body.classList.toggle("is-adjusting-reading-horizontal", Boolean(control.direction));
      return;
    }

    const movementX = event.clientX - control.lastX;
    const movementY = event.clientY - control.lastY;
    control.lastX = event.clientX;
    control.lastY = event.clientY;
    control.motionX = control.motionX * (1 - READING_AXIS_EMA) + movementX * READING_AXIS_EMA;
    control.motionY = control.motionY * (1 - READING_AXIS_EMA) + movementY * READING_AXIS_EMA;
    let adjustmentDelta = 0;
    if (!control.axis) {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < READING_DRAG_THRESHOLD) return;
      control.axis = Math.abs(deltaX) >= Math.abs(deltaY) ? "horizontal" : "vertical";
      control.moved = true;
      adjustmentDelta = control.axis === "horizontal" ? deltaX : -deltaY;
    } else if (updateReadingAdjustmentAxis(control, movementX, movementY)) {
      event.preventDefault();
      showReadingAdjustment(control.axis);
      return;
    } else {
      adjustmentDelta = control.axis === "horizontal" ? movementX : -movementY;
    }
    event.preventDefault();

    const changed = applyReadingAdjustment(control, adjustmentDelta);
    if (changed) {
      refreshReadingLayout({ preserveZoom: true });
    }
    showReadingAdjustment(control.axis);
  });

  const endReadingAdjustment = (event) => {
    const control = state.readingControl;
    if (!control || control.pointerId !== event.pointerId) return;
    state.readingControl = null;
    if (readingModeBtn.hasPointerCapture(event.pointerId)) readingModeBtn.releasePointerCapture(event.pointerId);
    readingModeBtn.classList.remove("is-adjusting");
    readingModeBtn.classList.remove("is-direction-preview");
    document.body.classList.remove("is-adjusting-reading-horizontal", "is-adjusting-reading-vertical");
    updateUiVisibility();
    if (control.entering) {
      if (control.moved && event.type === "pointerup") {
        state.suppressReadingModeClick = true;
        setTimeout(() => {
          state.suppressReadingModeClick = false;
        }, 0);
        if (control.direction) setReadingMode(true, control.direction);
      }
      updateReadingControls();
      return;
    }
    if (control.moved && event.type === "pointerup") {
      state.suppressReadingModeClick = true;
      setTimeout(() => {
        state.suppressReadingModeClick = false;
      }, 0);
      if (control.axis === "horizontal") {
        announce(
          `First spread set to ${state.readingFirstPageCount} image${state.readingFirstPageCount === 1 ? "" : "s"}.`,
        );
      } else {
        announce(`${state.readingPageCount} image${state.readingPageCount === 1 ? "" : "s"} per spread.`);
      }
    }
    updateReadingControls();
  };
  readingModeBtn.addEventListener("pointerup", endReadingAdjustment);
  readingModeBtn.addEventListener("pointercancel", endReadingAdjustment);
  readingModeBtn.addEventListener("lostpointercapture", endReadingAdjustment);
  readingModeBtn.addEventListener("click", (event) => {
    if (state.suppressReadingModeClick) {
      state.suppressReadingModeClick = false;
      event.preventDefault();
      return;
    }
    if (state.readingMode) setReadingMode(false);
    else setReadingMode(true, "left");
  });
  readingNextBtn.addEventListener("click", () => moveReadingPage(1));
  readingPreviousBtn.addEventListener("click", () => moveReadingPage(-1));
  readingPageModeBtn.addEventListener("click", () => {
    state.readingPageCount = state.readingPageCount === 1 ? 2 : 1;
    state.readingFirstPageCount = state.readingPageCount;
    state.readingOffsetOriginPage = null;
    refreshReadingLayout();
  });
  readingOffsetBtn.addEventListener("click", () => {
    if (!state.readingSpread) return;
    if (state.readingOffset) {
      state.readingFirstPageCount = state.readingPageCount;
      if (state.readingOffsetOriginPage !== null) {
        state.readingPage = state.readingOffsetOriginPage;
        state.readingFocusIndex = state.readingOffsetOriginPage;
      }
      state.readingOffsetOriginPage = null;
    } else {
      state.readingOffsetOriginPage = state.readingFocusIndex;
      state.readingFirstPageCount = 1;
    }
    refreshReadingLayout();
  });

  return updateReadingControls;
}
