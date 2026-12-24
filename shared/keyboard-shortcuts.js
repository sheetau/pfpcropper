import { listen } from "./lifecycle.js";

export function isTyping(event) {
  return event.isComposing || event.target instanceof Element && (
    event.target.isContentEditable ||
    event.target.closest('dialog[open], textarea, select, [role="textbox"], input:not([type=range], [type=button], [type=checkbox])')
  );
}

export function setupFileShortcuts(openFile, downloadButton) {
  listen(window, "keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key !== "o" && key !== "s") return;
    event.preventDefault();
    if (event.repeat) return;
    if (key === "o") openFile();
    else downloadButton.click();
  });
}
