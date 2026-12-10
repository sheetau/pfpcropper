const READING_DRAG_THRESHOLD = 6;
const READING_DRAG_STEP = 12;
const READING_AXIS_EMA = 0.35;
const READING_AXIS_SWITCH_RATIO = 1.5;
const READING_AXIS_SWITCH_DISTANCE = 8;
const MAX_READING_PAGE_COUNT = 5;

export function setupReadingControls({
  state,
  setReadingMode,
  refreshReadingLayout,
  updateUiVisibility,
  announce,
}) {
  const readingModeBtn = document.getElementById("reading-mode-btn");
  const readingModeValue = readingModeBtn.querySelector(".reading-value");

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
    const labels = ["Read left · drag ←", "Read right · drag →"];
    const keys = ["B", "Shift+B"];
    if (state.readingMode) {
      labels[0] = "Read left";
      labels[1] = "Read right";
      labels[state.readingDirection === "left" ? 0 : 1] = "Exit reading · click";
      labels.push(`First spread: ${state.readingFirstPageCount} · drag ↔`, `Pages per spread: ${state.readingPageCount} · drag ↕`);
      keys.push("O / Shift+O", "P / Shift+P");
    }
    readingModeBtn.dataset.tooltip = labels.join("\n");
    readingModeBtn.dataset.keys = keys.join("\n");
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
    readingModeBtn.dataset.tooltip = adjustingOffset ? `First spread: ${value}` : `Images per spread: ${value}`;
    readingModeBtn.dataset.keys = adjustingOffset ? "O / Shift+O" : "P / Shift+P";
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

  function changeReadingCount(axis, steps, fullFirstPage) {
    if (axis === "horizontal") {
      const nextCount = Math.max(1, Math.min(state.readingPageCount, state.readingFirstPageCount + steps));
      if (nextCount === state.readingFirstPageCount) return false;
      state.readingFirstPageCount = nextCount;
      return true;
    }

    const nextCount = Math.max(1, Math.min(MAX_READING_PAGE_COUNT, state.readingPageCount + steps));
    if (nextCount === state.readingPageCount) return false;
    state.readingPageCount = nextCount;
    state.readingFirstPageCount = fullFirstPage
      ? nextCount
      : Math.min(state.readingFirstPageCount, nextCount);
    return true;
  }

  function adjustReadingCount(axis, step) {
    const fullFirstPage = state.readingFirstPageCount === state.readingPageCount;
    if (!changeReadingCount(axis, step, fullFirstPage)) return false;
    refreshReadingLayout({ preserveZoom: true });
    announceCount(axis);
    return true;
  }

  function announceCount(axis) {
    const first = axis === "horizontal";
    const count = first ? state.readingFirstPageCount : state.readingPageCount;
    const images = `${count} image${count === 1 ? "" : "s"}`;
    announce(first ? `First spread set to ${images}.` : `${images} per spread.`);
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

    control.residual += adjustmentDelta;
    const steps = Math.trunc(control.residual / READING_DRAG_STEP);
    if (steps) {
      if (changeReadingCount(control.axis, steps, control.fullFirstPage)) {
        control.residual -= steps * READING_DRAG_STEP;
        refreshReadingLayout({ preserveZoom: true });
      } else control.residual = 0;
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
      announceCount(control.axis);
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

  return { updateReadingControls, adjustReadingCount };
}
