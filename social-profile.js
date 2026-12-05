import { el } from "./model.js";
import { imageSource } from "./api.js?v=20261205.2";
import { addGalaxyStars } from "./galaxy-stars.js?v=20261205.4";
import { discordCardMode, socialPlatforms } from "./netlify/state-validation.js";

export function socialProfileName(block) {
  return block.name?.trim() || block.handle?.trim() || socialPlatforms[block.platform];
}

function socialWebsiteTrigger(attributes, destination, openWebsite, children) {
  if (!openWebsite) {
    return el("span", attributes, children);
  }
  const trigger = el("button", { ...attributes, type: "button", "aria-haspopup": "dialog" }, children);
  trigger.addEventListener("click", () => openWebsite(destination, trigger));
  return trigger;
}

function showWeChatCode(block, openWebsite) {
  const name = socialProfileName(block);
  const close = el("button", { type: "button", className: "secondary", text: "Close" });
  const actions = [close];
  if (block.linkUrl) {
    actions.unshift(socialWebsiteTrigger({
      className: "secondary social-dialog-link", text: "Open WeChat page",
    }, block.linkUrl, openWebsite));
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

export function instagramProfileUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !["www.instagram.com", "instagram.com"].includes(host)) return null;
    const username = /^\/([a-z0-9_.]{1,30})\/?$/i.exec(url.pathname)?.[1];
    if (!username || ["accounts", "direct", "explore", "p", "reel", "reels", "stories", "tv"].includes(username.toLowerCase())) return null;
    return "https://www.instagram.com/" + username + "/";
  } catch {
    return null;
  }
}

function instagramPreview(profile, openWebsite) {
  return el("div", { className: "instagram-preview" }, [
    el("iframe", {
      src: profile + "embed/", title: "Instagram profile preview", loading: "lazy",
      referrerpolicy: "no-referrer", sandbox: "allow-scripts allow-same-origin",
    }),
    socialWebsiteTrigger({ className: "instagram-open", text: "Open Instagram profile" }, profile, openWebsite),
  ]);
}

export function socialCard(block, editable, openWebsite) {
  const instagram = block.platform === "instagram" && block.instagramEmbed && instagramProfileUrl(block.linkUrl);
  if (instagram && !editable) return instagramPreview(instagram, openWebsite);
  const platform = socialPlatforms[block.platform];
  const name = socialProfileName(block);
  const qrAvailable = !editable && block.platform === "wechat" && Boolean(block.qrCode);
  const destination = !editable && !qrAvailable && block.linkUrl;
  const discord = block.platform === "discord";
  const personal = discord && discordCardMode(block) === "personal";
  const animation = personal && block.profileAnimation !== false && !editable;
  const classes = ["social-card", ...(personal ? ["discord-personal"] : []),
    ...(animation ? ["atlas-profile-motion"] : [])];
  const attributes = { className: classes.join(" "), "data-platform": block.platform };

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
  if (personal) {
    const banner = block.banner
      ? el("span", { className: "discord-profile-banner", "aria-hidden": "true" }, [
        el("img", { src: imageSource(block.banner), alt: "", decoding: "async", draggable: "false" }),
      ])
      : el("span", { className: "discord-profile-banner atlas-discord-banner", "aria-hidden": "true" });
    if (block.profileAnimation !== false) {
      addGalaxyStars(banner, { count: 12, fieldClass: "discord-banner-starfield" });
    }
    parts.unshift(banner);
  }
  const stats = [];
  const number = new Intl.NumberFormat("en");
  const format = value => /^\d{1,15}$/.test(value) ? number.format(Number(value)) : value;
  if (!personal && block.followers) stats.push(format(block.followers) + (block.platform === "discord" ? " members" : " followers"));
  if (discord && !personal && block.online) stats.push(format(block.online) + " online");
  if (stats.length) parts.push(el("span", { className: "social-followers", text: stats.join(" · ") }));
  if (block.bio) parts.push(el("span", { className: "social-bio", text: block.bio }));
  if (block.signature) parts.push(el("span", { className: "social-signature", text: block.signature }));

  if (qrAvailable) {
    const button = el("button", {
      ...attributes, type: "button", "aria-haspopup": "dialog", "aria-label": "WeChat QR code for " + name,
    }, parts);
    button.addEventListener("click", () => showWeChatCode(block, openWebsite));
    return button;
  }
  if (destination) {
    return socialWebsiteTrigger(attributes, destination, openWebsite, parts);
  }
  return el("div", attributes, parts);
}