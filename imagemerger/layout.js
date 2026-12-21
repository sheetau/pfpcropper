const DIRECTION_AXIS = Object.freeze({
  left: "horizontal",
  right: "horizontal",
  top: "vertical",
  bottom: "vertical",
});

export function getDirectionAxis(direction) {
  return DIRECTION_AXIS[direction] || null;
}

export function getLayoutOrientation(state) {
  return state.readingMode && state.readingPageCount > 1 ? "horizontal" : state.orientation;
}

export function getReadingPages(state) {
  const pages = [];
  if (!state.images.length) return pages;
  if (state.readingDirection === "right") {
    let start = 0;
    let count = Math.min(state.readingFirstPageCount, state.images.length);
    while (start < state.images.length) {
      pages.push({ start, count, focusIndex: start });
      start += count;
      count = Math.min(state.readingPageCount, state.images.length - start);
    }
    return pages;
  }

  let end = state.images.length;
  let count = Math.min(state.readingFirstPageCount, end);
  while (end > 0) {
    const start = end - count;
    pages.push({ start, count, focusIndex: end - 1 });
    end = start;
    count = Math.min(state.readingPageCount, end);
  }
  return pages;
}

export function getReadingPageStarts(state) {
  return getReadingPages(state).map((page) => page.start);
}

export function normalizeReadingPage(state) {
  const pages = getReadingPages(state);
  if (!pages.length) {
    state.readingPage = 0;
    state.readingFocusIndex = 0;
    return;
  }
  state.readingFocusIndex = Math.max(0, Math.min(state.images.length - 1, state.readingFocusIndex));
  const page = pages.find(
    ({ start, count }) => state.readingFocusIndex >= start && state.readingFocusIndex < start + count,
  );
  state.readingPage = page.start;
  return page;
}

export function getReadingPageIndices(state) {
  const page = normalizeReadingPage(state);
  if (!page) return [];
  return Array.from({ length: page.count }, (_, offset) => page.start + offset);
}

function getLayoutEntries(state, { allImages = false } = {}) {
  if (!state.readingMode || allImages) {
    return state.images.map((image, sourceIndex) => ({ image, sourceIndex }));
  }
  return getReadingPageIndices(state).map((sourceIndex) => ({
    image: state.images[sourceIndex],
    sourceIndex,
  }));
}

// Derive adjacent rectangles from the same snapped edge, in device or output pixels.
export function pixelRect(item, scale) {
  const x = Math.round(item.x * scale), y = Math.round(item.y * scale);
  return {
    x, y,
    width: Math.round((item.x + item.width) * scale) - x,
    height: Math.round((item.y + item.height) * scale) - y,
  };
}

export function buildLayout(state, options = {}) {
  if (!state.images.length) return null;
  const entries = getLayoutEntries(state, options);
  const horizontal = (options.allImages ? state.orientation : getLayoutOrientation(state)) === "horizontal";
  const useStableReference = options.allImages || !state.readingMode;
  const referenceImage = useStableReference ? state.referenceImage || entries[0].image : entries[0].image;
  const crossSize = horizontal ? referenceImage.height : referenceImage.width;
  let cursor = 0;
  const items = entries.map(({ image, sourceIndex }) => {
    const crop = state.crops.get(image);
    const frame = crop ?? image;
    const width = horizontal ? (frame.width * crossSize) / frame.height : crossSize;
    const height = horizontal ? crossSize : (frame.height * crossSize) / frame.width;
    const item = { image, crop, sourceIndex, x: horizontal ? cursor : 0, y: horizontal ? 0 : cursor, width, height };
    cursor += horizontal ? width : height;
    return item;
  });
  return {
    items,
    width: horizontal ? cursor : crossSize,
    height: horizontal ? crossSize : cursor,
  };
}
