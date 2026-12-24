import { listen, onLeave } from "./lifecycle.js";

const ready = "ico-ready";
const transferHash = "#from-cropper";
const timeoutMs = 60000;

// Open during the click, then wait for both the PNG and the receiving tab.
export async function openInIco(url, name, createPng) {
  const tab = window.open(url + transferHash, "_blank");
  if (!tab) {
    alert("Allow pop-ups to open ICO Converter in a new tab.");
    return;
  }
  let timeout, onReady;
  try {
    const loaded = new Promise((resolve, reject) => {
      onReady = event => {
        if (event.origin === location.origin && event.source === tab && event.data === ready) resolve();
      };
      window.addEventListener("message", onReady);
      timeout = setTimeout(() => reject(new Error("ICO Converter did not respond")), timeoutMs);
    });
    const [blob] = await Promise.all([createPng(), loaded]);
    tab.postMessage(new File([blob], name, { type: "image/png" }), location.origin);
  } catch (error) {
    if (!tab.closed) {
      console.error("Could not send crop:", error);
      alert("The image could not be opened in ICO Converter.");
    }
  } finally {
    clearTimeout(timeout);
    window.removeEventListener("message", onReady);
  }
}

export function receiveCrop(loadFile) {
  if (location.hash !== transferHash) return;
  history.replaceState(null, "", location.pathname + location.search);
  const cropper = window.opener;
  if (!cropper) return;
  window.opener = null;
  const timeout = setTimeout(() => window.removeEventListener("message", receive), timeoutMs);
  function receive(event) {
    if (event.origin !== location.origin || event.source !== cropper || !(event.data instanceof File)) return;
    clearTimeout(timeout);
    window.removeEventListener("message", receive);
    loadFile(event.data);
  }
  listen(window, "message", receive);
  onLeave(() => clearTimeout(timeout));
  cropper.postMessage(ready, location.origin);
}
