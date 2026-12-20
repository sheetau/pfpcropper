import "./towavue-badge.js";
import { setupEyeTracker } from "./eye-tracker.js";

const avatar = document.querySelector(".page-title-link .cropper-avatar");
if (avatar && new URLSearchParams(location.search).get("avatar") === "3d") {
  await import("./avatar-3d.js");
} else if (avatar) {
  setupEyeTracker(avatar);
}
