import { el } from "./model.js";
import { imageSource, readInstagramPreview } from "./api.js?v=20261205.10";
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

function socialAvatar(source, name) {
  const placeholder = () => el("span", {
    className: "social-avatar", text: Array.from(name)[0]?.toUpperCase() ?? "", "aria-hidden": "true",
  });
  if (!source) return placeholder();
  const avatar = el("img", { className: "social-avatar", src: imageSource(source), alt: "",
    decoding: "async", draggable: "false", referrerpolicy: "no-referrer" });
  avatar.addEventListener("error", () => avatar.replaceWith(placeholder()), { once: true });
  return avatar;
}

function socialIdentity(block, name, handle = block.handle) {
  const avatar = socialAvatar(block.avatar, name);
  const identity = [el("strong", { className: "social-name", text: name })];
  if (handle && handle !== name) identity.push(el("span", { className: "social-handle", text: handle }));
  return el("span", { className: "social-identity" }, [avatar, el("span", {}, identity)]);
}

function instagramPostTile(url, imageUrl, openWebsite, index) {
  const label = () => el("span", { className: "instagram-post-link", text: "Open post" });
  const image = imageUrl ? el("img", { src: imageUrl, alt: "", loading: "lazy", decoding: "async",
    referrerpolicy: "no-referrer", draggable: "false" }) : null;
  image?.addEventListener("error", () => image.replaceWith(label()), { once: true });
  return socialWebsiteTrigger({ className: "instagram-post-tile", "aria-label": "Open post " + (index + 1) + " on Instagram" },
    url, openWebsite, [image ?? label()]);
}

function instagramPreview(block, profile, openWebsite) {
  const username = new URL(profile).pathname.split("/")[1];
  const name = block.name?.trim() || username;
  const handle = block.handle?.trim() || "@" + username;
  const identity = socialIdentity(block, name, handle);
  const metrics = el("div", { className: "instagram-metrics", hidden: "" });
  const feed = el("div", { className: "instagram-posts" });
  feed.hidden = !block.instagramEmbed;
  const summary = el("div", { className: "instagram-summary" }, [
    el("div", { className: "instagram-heading" }, [
      identity,
      socialWebsiteTrigger({ className: "instagram-label", text: "Instagram", "aria-label": "Open Instagram profile" },
        profile, openWebsite),
    ]),
    metrics,
    ...(block.bio ? [el("span", { className: "social-bio", text: block.bio })] : []),
    ...(block.signature ? [el("span", { className: "social-signature", text: block.signature })] : []),
  ]);

  function showMetrics(details = {}) {
    const fields = [["Posts", details.postCount], ["Followers", block.followers || details.followers],
      ["Following", block.following || details.following]];
    const items = fields.filter(([, count]) => typeof count === "string" && count.trim()).map(([label, count]) =>
      el("span", {}, [el("strong", { text: formatCount(count) }), document.createTextNode(" " + label)]),
    );
    metrics.replaceChildren(...items);
    metrics.hidden = items.length === 0;
  }
  showMetrics();

  const featured = block.instagramEmbed && Array.isArray(block.instagramPosts)
    ? [...new Set(block.instagramPosts.map(instagramPostUrl).filter(Boolean))].slice(0, instagramPostLimit) : [];
  readInstagramPreview(username, block.instagramEmbed, featured).then(details => {
    if (!summary.isConnected) return;
    const displayName = block.name?.trim() || details.name || name;
    if (displayName !== name || (!block.avatar && details.avatar)) {
      identity.replaceWith(socialIdentity({ ...block, avatar: block.avatar || details.avatar }, displayName, handle));
    }
    showMetrics(details);
    if (!block.instagramEmbed) return;

    const resolved = (Array.isArray(details.posts) ? details.posts : []).map(({ path, image }) => ({
      url: instagramPostUrl("https://www.instagram.com/" + path + "/"), image,
    })).filter(post => post.url);
    const previews = new Map(resolved.map(post => [post.url, post.image]));
    const visiblePosts = featured.length ? featured.map(url => ({ url, image: previews.get(url) })) : resolved;
    feed.replaceChildren(...visiblePosts.map((post, index) => instagramPostTile(post.url, post.image, openWebsite, index)));
    feed.hidden = !visiblePosts.length;
  });

  return el("div", { className: "instagram-preview", "data-platform": "instagram" }, [
    el("div", { className: "instagram-content", role: "region", "aria-label": name + " on Instagram", tabindex: "0" },
      [summary, feed]),
  ]);
}

export function socialCard(block, editable, openWebsite) {
  const instagram = block.platform === "instagram" && instagramProfileUrl(block.linkUrl);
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