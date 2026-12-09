import "./towavue-badge.js";
import { BotAvatar } from "bot-avatars";
import { h, render } from "preact";

const avatar = document.querySelector(".cropper-avatar");
avatar.replaceChildren();
render(h(BotAvatar, {
  type: "square",
  state: "default",
  face: "eyes",
  shading: "plastic",
  shadow: 0,
  highlight: 0,
  rim: 0,
  color: "#ffffff",
  ink: "#202020",
  size: "var(--size-control-height)",
  theme: "dark",
}), avatar);
