import { getLayoutOrientation } from "./layout.js";

export const MAX_ZOOM = 8;
const MIN_ZOOM = 0.05;
const DROP_REFERENCE_SIZE = 500;
export const MIN_END_MARGIN = 100;
const ZOOM_EPSILON = 0.0001;

export function isZoomClose(left, right) {
  return Math.abs(left - right) <= Math.max(1, left, right) * ZOOM_EPSILON;
}

export function createViewport(state) {
  const appHeader = document.querySelector(".app-header");
  const compactViewportQuery = window.matchMedia("(max-width: 900px)");

  function updatePreservedZoomModes(wasFitted, wasDefaultZoom) {
    state.fitted = wasFitted && isZoomClose(state.zoom, getFitZoom());
    state.defaultZoom = wasDefaultZoom && isZoomClose(state.zoom, getDefaultZoom());
  }

  function getViewportBounds() {
    const fullscreen = Boolean(document.fullscreenElement);
    const headerBottom = fullscreen ? 0 : appHeader.getBoundingClientRect().bottom;
    const gutter = fullscreen ? 0 : 32;
    return {
      left: gutter,
      top: fullscreen ? 0 : Math.min(window.innerHeight, headerBottom + 16),
      right: window.innerWidth - gutter,
      bottom: window.innerHeight - gutter,
    };
  }

  function getDefaultDisplaySize() {
    const compact = compactViewportQuery.matches;
    const widthGutter = compact ? 40 : 64;
    const heightGutter = compact ? 160 : 128;
    return Math.max(
      1,
      Math.min(DROP_REFERENCE_SIZE, window.innerWidth - widthGutter, window.innerHeight - heightGutter),
    );
  }

  function getReadingFitZoom() {
    if (!state.layout) return 1;
    return Math.max(
      Number.EPSILON,
      Math.min(window.innerWidth / state.layout.width, window.innerHeight / state.layout.height),
    );
  }

  function getSingleImageMarginZoom() {
    if (!state.layout || state.images.length !== 1) return Infinity;
    const bounds = getActiveBounds();
    const horizontal = getLayoutOrientation(state) === "horizontal";
    const mainAxisSize = horizontal ? state.layout.width : state.layout.height;
    const availableMainAxis = horizontal
      ? bounds.right - bounds.left - MIN_END_MARGIN * 2
      : bounds.bottom - bounds.top - MIN_END_MARGIN * 2;
    return Math.max(Number.EPSILON, availableMainAxis / mainAxisSize);
  }

  function getMinimumZoom() {
    if (state.readingMode) return getReadingFitZoom();
    return Math.min(MIN_ZOOM, getSingleImageMarginZoom());
  }

  function clampZoom(zoom, fitZoom = getFitZoom()) {
    const maximum = Math.max(getDefaultZoom() * MAX_ZOOM, fitZoom);
    return Math.max(getMinimumZoom(), Math.min(maximum, zoom));
  }

  function getDefaultZoom() {
    if (!state.layout) return 1;
    if (state.readingMode) return getReadingFitZoom();
    const crossSize = getLayoutOrientation(state) === "horizontal" ? state.layout.height : state.layout.width;
    const crossAxisZoom = getDefaultDisplaySize() / crossSize;
    const marginZoom = getSingleImageMarginZoom();
    return Math.max(getMinimumZoom(), Math.min(crossAxisZoom, marginZoom));
  }

  function getZoomPercentage() {
    if (!state.layout) return 100;
    return Math.max(1, Math.min(MAX_ZOOM * 100, Math.round((state.zoom / getDefaultZoom()) * 100)));
  }

  function getActiveBounds() {
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  }

  function getScrollMetrics(zoom = state.zoom) {
    if (!state.layout) return null;
    const bounds = getActiveBounds();
    const horizontal = getLayoutOrientation(state) === "horizontal";
    const viewportStart = horizontal ? bounds.left : bounds.top;
    const viewportEnd = horizontal ? bounds.right : bounds.bottom;
    const contentSize = (horizontal ? state.layout.width : state.layout.height) * zoom;
    const availableSize = viewportEnd - viewportStart - MIN_END_MARGIN * 2;
    if (contentSize <= availableSize) {
      const centered = (viewportStart + viewportEnd - contentSize) / 2;
      return { axis: horizontal ? "x" : "y", start: centered, end: centered, distance: 0 };
    }
    const start = viewportStart + MIN_END_MARGIN;
    const end = viewportEnd - MIN_END_MARGIN - contentSize;
    return { axis: horizontal ? "x" : "y", start, end, distance: start - end };
  }

  // While the strip fits, both ends move equally. Split the drag at the point
  // where it starts or stops scrolling so the grabbed edge follows the pointer.
  function getResizeDistance(delta) {
    const { start, distance } = getScrollMetrics();
    const centeredDelta = distance ? Math.min(0, delta + distance) : Math.min(delta, start - MIN_END_MARGIN);
    return delta + centeredDelta;
  }

  function getScrollProgress() {
    const metrics = getScrollMetrics();
    if (!metrics || metrics.distance === 0) return 0.5;
    const current = metrics.axis === "x" ? state.translateX : state.translateY;
    return Math.max(0, Math.min(1, (metrics.start - current) / metrics.distance));
  }

  function setScrollProgress(progress, { centerCrossAxis = true } = {}) {
    if (!state.layout) return;
    const metrics = getScrollMetrics();
    const safeProgress = Math.max(0, Math.min(1, progress));
    const bounds = getActiveBounds();
    const centerX = (bounds.left + bounds.right) / 2;
    const centerY = (bounds.top + bounds.bottom) / 2;

    const translation = metrics.start - safeProgress * metrics.distance;
    if (metrics.axis === "x") {
      state.translateX = translation;
      if (centerCrossAxis) state.translateY = centerY - (state.layout.height * state.zoom) / 2;
    } else {
      state.translateY = translation;
      if (centerCrossAxis) state.translateX = centerX - (state.layout.width * state.zoom) / 2;
    }
  }

  function clampTranslation({ centerCrossAxis = true } = {}) {
    if (!state.layout) return;
    const bounds = getActiveBounds();
    const centerX = (bounds.left + bounds.right) / 2;
    const centerY = (bounds.top + bounds.bottom) / 2;
    if (state.readingMode) {
      const width = state.layout.width * state.zoom;
      const height = state.layout.height * state.zoom;
      state.translateX =
        width <= bounds.right - bounds.left
          ? centerX - width / 2
          : Math.max(bounds.right - width, Math.min(bounds.left, state.translateX));
      state.translateY =
        height <= bounds.bottom - bounds.top
          ? centerY - height / 2
          : Math.max(bounds.bottom - height, Math.min(bounds.top, state.translateY));
      return;
    }
    const metrics = getScrollMetrics();

    if (metrics.axis === "x") {
      state.translateX = Math.max(metrics.end, Math.min(metrics.start, state.translateX));
      if (centerCrossAxis) state.translateY = centerY - (state.layout.height * state.zoom) / 2;
    } else {
      state.translateY = Math.max(metrics.end, Math.min(metrics.start, state.translateY));
      if (centerCrossAxis) state.translateX = centerX - (state.layout.width * state.zoom) / 2;
    }
  }

  function centerContent({ fullViewport = false } = {}) {
    if (!state.layout) return;
    const bounds =
      fullViewport || state.images.length === 1 || state.readingMode
        ? getActiveBounds()
        : getViewportBounds();
    state.translateX = (bounds.left + bounds.right - state.layout.width * state.zoom) / 2;
    state.translateY = (bounds.top + bounds.bottom - state.layout.height * state.zoom) / 2;
    if (!fullViewport) clampTranslation();
  }

  function getFitZoom() {
    if (!state.layout) return 1;
    if (state.readingMode) return getReadingFitZoom();
    const horizontal = getLayoutOrientation(state) === "horizontal";
    return Math.max(
      MIN_ZOOM,
      horizontal ? window.innerHeight / state.layout.height : window.innerWidth / state.layout.width,
    );
  }

  function getDisplayedItemRect(item) {
    return {
      left: state.translateX + item.x * state.zoom,
      top: state.translateY + item.y * state.zoom,
      right: state.translateX + (item.x + item.width) * state.zoom,
      bottom: state.translateY + (item.y + item.height) * state.zoom,
    };
  }

  return {
    centerContent,
    clampTranslation,
    clampZoom,
    getDefaultDisplaySize,
    getDefaultZoom,
    getDisplayedItemRect,
    getFitZoom,
    getReadingFitZoom,
    getResizeDistance,
    getScrollMetrics,
    getScrollProgress,
    getZoomPercentage,
    setScrollProgress,
    updatePreservedZoomModes,
  };
}
