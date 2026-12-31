import { listen, onLeave } from "./lifecycle.js";
import { isTyping } from "./keyboard-shortcuts.js";

const MAX_STEPS = 80;
const MAX_INACTIVE_BYTES = 128 * 1024 * 1024;
const REPEAT_INTERVAL = 700;

// Snapshots contain edit settings and references to immutable image assets.
// Keep one reference count per asset, irrespective of how many edits use it.
export function createEditHistory({ capture, restore, bytes, release, onChange }) {
  const entries = [];
  const references = new Map();
  const pointers = new Map();
  let cursor = -1, retainedBytes = 0, pending = null, restoring = false;
  let lastKey, lastTime = 0;

  function retain(entry) {
    for (const asset of entry.assets) {
      const count = references.get(asset) || 0;
      if (!count) retainedBytes += bytes(asset);
      references.set(asset, count + 1);
    }
  }

  function remove(at, count) {
    for (const entry of entries.splice(at, count)) {
      for (const asset of entry.assets) {
        const remaining = references.get(asset) - 1;
        if (remaining) references.set(asset, remaining);
        else {
          references.delete(asset);
          retainedBytes -= bytes(asset);
          release(asset);
        }
      }
    }
  }

  function trim() {
    const activeBytes = entries[cursor].assets.reduce((sum, asset) => sum + bytes(asset), 0);
    while (entries.length > MAX_STEPS + 1 || retainedBytes - activeBytes > MAX_INACTIVE_BYTES) {
      if (cursor > 0) { remove(0, 1); cursor--; }
      else remove(entries.length - 1, 1);
    }
  }

  function sameState(a, b) {
    const sameImages = a.assets === b.assets ||
      a.assets.length === b.assets.length && a.assets.every((asset, index) => asset === b.assets[index]);
    return sameImages && JSON.stringify(a.settings) === JSON.stringify(b.settings);
  }

  function save(key, merge) {
    const next = capture();
    if (cursor >= 0 && sameState(entries[cursor], next)) return;
    const now = performance.now();
    remove(cursor + 1, entries.length - cursor - 1);
    const combine = merge && cursor > 0 && key === lastKey && now - lastTime < REPEAT_INTERVAL;
    if (combine && sameState(entries[cursor - 1], next)) {
      remove(cursor, 1);
      cursor--;
      lastKey = null;
      onChange?.(cursor > 0, false);
      return;
    }
    next.operation = key;
    if (combine && entries[cursor].assets === next.assets) {
      entries[cursor] = next;
      lastTime = now;
      return;
    }
    retain(next);
    if (combine) {
      remove(cursor, 1);
      cursor--;
    }
    entries.push(next);
    cursor++;
    lastKey = merge ? key : null;
    lastTime = now;
    trim();
    onChange?.(cursor > 0, false);
  }

  function flush() {
    if (pending !== null) save(pending, false);
    pending = null;
  }

  function record(key, merge = false) {
    if (restoring) return;
    if (pointers.size && merge) pending = key;
    else {
      pending = null;
      save(key, merge);
    }
  }

  function restoreEntry(entry) {
    restoring = true;
    try {
      restore(entry);
    } finally {
      restoring = false;
    }
  }

  function travel(delta) {
    flush();
    const next = cursor + delta;
    if (next < 0 || next >= entries.length) return;
    restoreEntry(entries[next]);
    cursor = next;
    lastKey = null;
    trim();
    onChange?.(cursor > 0, cursor < entries.length - 1);
  }

  listen(window, "pointerdown", e => pointers.set(e.pointerId, e.target), true);
  listen(window, "gotpointercapture", e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e.target);
  }, true);
  // A control can stop tracking without waiting for pointerup. Roll back the
  // entire pending edit, including derived state such as a rotation pivot.
  listen(window, "keydown", event => {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || !pointers.size) return;
    let handled = false;
    for (const [pointerId, target] of pointers) {
      const cancel = new PointerEvent("dragcancel", { bubbles: true, cancelable: true, pointerId });
      if (!target.dispatchEvent(cancel)) handled = true;
    }
    if (!handled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (pending === null) return;
    pending = null;
    const original = entries[cursor];
    if (!sameState(original, capture())) restoreEntry(original);
  }, true);
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (!pointers.size) flush();
  }
  listen(window, "pointerup", endPointer);
  listen(window, "pointercancel", endPointer);
  listen(window, "blur", () => { pointers.clear(); flush(); });
  listen(window, "keydown", event => {
    if (isTyping(event) || event.defaultPrevented || event.altKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
    event.preventDefault();
    travel(event.shiftKey ? 1 : -1);
  });
  onLeave(() => remove(0, entries.length));
  save(null, false);
  function amend(key) {
    if (!restoring && cursor === entries.length - 1 && entries[cursor].operation === key) {
      entries[cursor].settings = capture().settings;
    }
  }
  return { record, amend, discardPending() { pending = null; }, undo: () => travel(-1), redo: () => travel(1) };
}
