import { el } from "./model.js";
import { imageSource, readInstagramPreview } from "./api.js?v=20261205.9";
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

function instagramPage(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        ["www.instagram.com", "instagram.com"].includes(url.hostname)) return url;
  } catch {
    return null;
  }
  return null;
}

export function instagramProfileUrl(value) {
  const path = instagramPage(value)?.pathname ?? "";
  const username = /^\/([a-z0-9_.]{1,30})\/?$/i.exec(path)?.[1];
  if (!username || ["accounts", "direct", "explore", "p", "reel", "reels", "stories", "tv"].includes(username.toLowerCase())) return null;
  return "https://www.instagram.com/" + username + "/";
}

export const instagramPostLimit = 6;

export function instagramPostUrl(value) {
  const path = instagramPage(value)?.pathname ?? "";
  const match = /^\/(p|reel)\/([A-Za-z0-9_-]{4,40})\/?$/.exec(path);
  return match ? "https://www.instagram.com/" + match[1] + "/" + match[2] + "/" : null;
}

const socialNumber = new Intl.NumberFormat("en");
const formatCount = value => /^\d{1,15}$/.test(value) ? socialNumber.format(Number(value)) : value;

function socialIdentity(block, name, handle = block.handle) {
  const avatar = block.avatar
    ? el("img", { className: "social-avatar", src: imageSource(block.avatar), alt: "", decoding: "async", draggable: "false" })
    : el("span", { className: "social-avatar", text: Array.from(name)[0]?.toUpperCase() ?? "", "aria-hidden": "true" });
  const identity = [el("strong", { className: "social-name", text: name })];
  if (handle && handle !== name) identity.push(el("span", { className: "social-handle", text: handle }));
  return el("span", { className: "social-identity" }, [avatar, el("span", {}, identity)]);
}

function instagramFrame(url, title, className) {
  return el("iframe", {
    className, src: url + "embed/", title, loading: "lazy", tabindex: "-1",
    referrerpolicy: "no-referrer", sandbox: "allow-scripts allow-same-origin",
  });
}

function instagramProfileFeed(profile, username) {
  const notice = el("p", { className: "instagram-preview-status", role: "status", text: "Checking Instagram preview…" });
  const feed = el("div", {}, [notice]);
  readInstagramPreview(username).then(status => {
    if (!feed.isConnected) return;
    if (status === "available") {
      feed.replaceChildren(instagramFrame(profile, "Instagram profile preview", "instagram-profile-frame"));
    } else {
      notice.textContent = status === "unavailable"
        ? "Instagram hasn’t made this profile preview available."
        : "Instagram preview is temporarily unavailable.";
    }
  });
  return feed;
}

function instagramPreview(block, profile, openWebsite) {
  const username = new URL(profile).pathname.split("/")[1];
  const name = block.name?.trim() || username;
  const handle = block.handle?.trim() || "@" + username;
  const metrics = [];
  for (const [label, value] of [["Followers", block.followers], ["Following", block.following]]) {
    if (!value) continue;
    metrics.push(el("span", {}, [el("strong", { text: formatCount(value) }), document.createTextNode(" " + label)]));
  }
  const summary = el("div", { className: "instagram-summary" }, [
    socialIdentity(block, name, handle),
    ...(metrics.length ? [el("div", { className: "instagram-metrics" }, metrics)] : []),
    ...(block.bio ? [el("span", { className: "social-bio", text: block.bio })] : []),
    ...(block.signature ? [el("span", { className: "social-signature", text: block.signature })] : []),
    socialWebsiteTrigger({ className: "instagram-open", text: "Open Instagram profile" }, profile, openWebsite),
  ]);

  const posts = Array.isArray(block.instagramPosts)
    ? [...new Set(block.instagramPosts.map(instagramPostUrl).filter(Boolean))].slice(0, instagramPostLimit) : [];
  const feed = posts.length
    ? posts.map((url, index) => el("div", { className: "instagram-post" }, [
      instagramFrame(url, "Instagram post " + (index + 1), url.includes("/reel/") ? "instagram-reel-frame" : "instagram-post-frame"),
      socialWebsiteTrigger({ className: "instagram-open", text: "Open post on Instagram", "aria-label": "Open post " + (index + 1) + " on Instagram" },
        url, openWebsite),
    ]))
    : [instagramProfileFeed(profile, username)];

  return el("div", { className: "instagram-preview", "data-platform": "instagram" }, [
    el("div", { className: "instagram-content", role: "region", "aria-label": name + " on Instagram", tabindex: "0" },
      [summary, ...feed]),
  ]);
}

export function socialCard(block, editable, openWebsite) {
  const instagram = block.platform === "instagram" && block.instagramEmbed && instagramProfileUrl(block.linkUrl);
  if (instagram && !editable) return instagramPreview(block, instagram, openWebsite);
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

  const heading = [el("span", { className: "social-platform", text: platform })];
  if (destination || qrAvailable) heading.push(el("span", { "aria-hidden": "true", text: "↗" }));

  const parts = [
    el("span", { className: "social-heading" }, heading),
    socialIdentity(block, name),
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
  if (!personal && block.followers) stats.push(formatCount(block.followers) + (discord ? " members" : " followers"));
  if (block.platform === "instagram" && block.following) stats.push(formatCount(block.following) + " following");
  if (discord && !personal && block.online) stats.push(formatCount(block.online) + " online");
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