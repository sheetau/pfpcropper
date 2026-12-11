import "./towavue-badge.js";
import { setupEyeTracker } from "./eye-tracker.js";

if (new URLSearchParams(location.search).get("avatar") === "3d") {
  await import("./avatar-3d.js");
} else {
  setupEyeTracker(document.querySelector(".cropper-avatar"));
}
