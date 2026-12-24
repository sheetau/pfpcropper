import { BotAvatar } from "bot-avatars";
import { h, render } from "preact";

export function setupAvatar(avatar) {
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
    size: "var(--size-icon-md)",
    theme: "dark",
  }), avatar);
  return () => render(null, avatar);
}
