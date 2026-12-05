import { el } from "./model.js";
import { imageSource } from "./api.js";
import { socialPlatforms } from "./netlify/state-validation.js";

export function socialProfileName(block) {
  return block.name?.trim() || block.handle?.trim() || socialPlatforms[block.platform];
}

function showWeChatCode(block) {
  const name = socialProfileName(block);
  const close = el("button", { type: "button", className: "secondary", text: "Close" });
  const actions = [close];
  if (block.linkUrl) {
    actions.unshift(el("a", {
      className: "secondary social-dialog-link", href: block.linkUrl, target: "_blank",
      rel: "noopener noreferrer", text: "Open WeChat page",
    }));
  }
  const dialog = el("dialog", { className: "social-qr-dialog", "aria-labelledby": "wechat-profile-title" }, [
    el("div", { className: "dialog-inner" }, [
      el("h2", { id: "wechat-profile-title", text: name }),
      el("p", { text: "Scan this QR code with WeChat." }),
      el("img", { src: imageSource(block.qrCode), alt: "WeChat QR code for " + name }),
      el("div", { className: "form-actions" }, actions),
    ]),
  ]);
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
}

export function socialCard(block, editable) {
  const platform = socialPlatforms[block.platform];
  const name = socialProfileName(block);
  const qrAvailable = !editable && block.platform === "wechat" && Boolean(block.qrCode);
  const destination = !editable && !qrAvailable && block.linkUrl;
  const attributes = { className: "social-card", "data-platform": block.platform };

  const avatar = block.avatar
    ? el("img", { className: "social-avatar", src: imageSource(block.avatar), alt: "", decoding: "async", draggable: "false" })
    : el("span", { className: "social-avatar", text: Array.from(name)[0]?.toUpperCase() ?? "", "aria-hidden": "true" });
  const profile = [el("strong", { className: "social-name", text: name })];
  if (block.handle && block.handle !== name) profile.push(el("span", { className: "social-handle", text: block.handle }));

  const heading = [el("span", { className: "social-platform", text: platform })];
  if (destination || qrAvailable) heading.push(el("span", { "aria-hidden": "true", text: "↗" }));

  const parts = [
    el("span", { className: "social-heading" }, heading),
    el("span", { className: "social-identity" }, [avatar, el("span", {}, profile)]),
  ];
  const stats = [];
  const number = new Intl.NumberFormat("en");
  const format = value => /^\d{1,15}$/.test(value) ? number.format(Number(value)) : value;
  if (block.followers) stats.push(format(block.followers) + (block.platform === "discord" ? " members" : " followers"));
  if (block.platform === "discord" && block.online) stats.push(format(block.online) + " online");
  if (stats.length) parts.push(el("span", { className: "social-followers", text: stats.join(" · ") }));
  if (block.bio) parts.push(el("span", { className: "social-bio", text: block.bio }));
  if (block.signature) parts.push(el("span", { className: "social-signature", text: block.signature }));

  if (qrAvailable) {
    const button = el("button", {
      ...attributes, type: "button", "aria-haspopup": "dialog", "aria-label": "WeChat QR code for " + name,
    }, parts);
    button.addEventListener("click", () => showWeChatCode(block));
    return button;
  }
  if (destination) {
    return el("a", { ...attributes, href: destination, target: "_blank", rel: "noopener noreferrer" }, parts);
  }
  return el("div", attributes, parts);
}