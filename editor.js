import { ROOT, bound, defaultBox, el, getThemes, moonSizeRange, satelliteSizeRange, useBox } from "./model.js";
import { appearanceInspector, applyAppearance, clearCropGuide, keepTextBoxInPage, orbitLabelInspector, refreshBlock } from "./appearance.js";
import { viewPoint, viewRect } from "./view-geometry.js";

import { clearSyncedDiscordProfile, imageSource, readSyncedDiscordProfile, uploadMedia } from "./api.js?v=20261205.2";
import { authorizeDiscord } from "./discord-connect.js";
import { mediaCard, mediaName, updateMediaCard } from "./media-player.js?v=20261205.2";
import { openInlineText } from "./inline-text.js";
import { replaceBlockText } from "./text-runs.js";
import { instagramPostLimit, instagramPostUrl, instagramProfileUrl, socialCard, socialProfileName } from "./social-profile.js?v=20261205.7";
import { animatedImageBytes, discordCardMode, discordInviteCode, mediaTitleLength, socialFieldLimits, socialPlatforms } from "./netlify/state-validation.js";

const imageTypes = "image/jpeg,image/png,image/webp,image/gif,image/avif";

const isMedia = block => block.type === "audio" || block.type === "video";

const layerActions = [
  { id: "front", label: "Bring to front", index: (_index, last) => last },
  { id: "forward", label: "Bring forward", index: (index, last) => Math.min(index + 1, last) },
  { id: "backward", label: "Send backward", index: index => Math.max(index - 1, 0) },
  { id: "back", label: "Send to back", index: () => 0 },
];

function websiteAddress(value) {
  if (typeof value !== "string") return null;
  const address = value.trim();
  if (!address) return "";
  const candidate = /^[^/:?#\s]+\.[^/:?#\s]+(?=[:/?#]|$)/u.test(address) ? "https://" + address : address;
  if (!/^https?:\/\/[^/\\\s]/i.test(candidate)) return null;
  try {
    const url = new URL(candidate);
    return url.username || url.password || url.href.length > 2048 ? null : url.href;
  } catch {
    return null;
  }
}

export function makeSlide(page, { makeBlock, openImageLink, signal } = {}) {
  const slide = el("div", { className: "slide" });
  for (const block of page.blocks) {
    if (!makeBlock && block.type === "text" && !block.content.trim()) continue;
    const element = el("div", { className: "slide-block", "data-type": block.type });
    useBox(element, block.box);
    if (block.type === "social" || isMedia(block)) {
      if (block.type === "social") element.style.setProperty("--social-background-opacity", block.backgroundOpacity ?? 1);
      const card = isMedia(block) ? mediaCard(block) : socialCard(block, Boolean(makeBlock), openImageLink);
      element.append(card);
      if (!makeBlock && block.platform === "discord" && block.discordConnection) {
        let previous;
        async function refreshProfile() {
          if (document.hidden) return;
          const profile = await readSyncedDiscordProfile(block.discordConnection);
          if (!profile || signal?.aborted || !element.isConnected) return;
          const signature = JSON.stringify(profile);
          if (signature === previous) return;
          previous = signature;
          element.replaceChildren(socialCard({
            ...block, name: profile.name, handle: profile.handle, linkUrl: profile.linkUrl,
            avatar: block.avatarOverride ? block.avatar : profile.avatarUrl,
            banner: block.bannerOverride ? block.banner : profile.bannerUrl ?? undefined,
          }, false, openImageLink));
        }
        refreshProfile();
        if (signal) {
          const timer = setInterval(refreshProfile, 15 * 60_000);
          signal.addEventListener("abort", () => clearInterval(timer), { once: true });
          document.addEventListener("visibilitychange", refreshProfile, { signal });
        }
      }
      makeBlock?.(element, block);
      slide.append(element);
      continue;
    }
    const destination = block.type === "image" && openImageLink && websiteAddress(block.linkUrl ?? "");
    const surface = destination
      ? el("button", { type: "button", className: "block-surface image-link",
        "aria-label": block.alt ? "Open website for " + block.alt : "Open linked website", "aria-haspopup": "dialog" })
      : el("div", { className: "block-surface" });
    if (destination) surface.addEventListener("click", () => openImageLink(destination, surface));
    if (block.type === "image") {
      surface.append(el("img", { src: imageSource(block.src), alt: block.alt, draggable: "false", decoding: "async" }));
    } else {
      const text = el("p", { className: "slide-text" }, [
        el("span", { className: "shape-source" }), el("span", { className: "shape-lines", "aria-hidden": "true" }),
      ]);
      surface.append(text);
    }
    element.append(surface);
    applyAppearance(element, block);
    makeBlock?.(element, block);
    slide.append(element);
  }
  return slide;
}

function inputField(name, value, onChange, options = {}) {
  const { multiline, ...attributes } = options;
  const control = el(multiline ? "textarea" : "input", attributes);
  control.value = value;
  control.addEventListener("input", () => onChange(control.value));
  return el("label", { className: "field" }, [el("span", { text: name }), control]);
}

function backgroundOpacityField(value, onChange) {
  const opacity = el("input", {
    type: "range", min: 0, max: 100, step: 1, value: Math.round(value * 100),
  });
  const output = el("output");
  function syncOpacity() {
    output.textContent = opacity.value + "%";
    opacity.setAttribute("aria-valuetext", output.textContent);
  }
  opacity.addEventListener("input", () => {
    syncOpacity();
    onChange(Number(opacity.value) / 100);
  });
  syncOpacity();
  return el("label", { className: "field" }, [
    el("span", { text: "Background opacity" }), el("span", { className: "media-opacity" }, [opacity, output]),
  ]);
}

async function imageData(file, { sharp = false, preserveMotion = false } = {}) {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") throw new Error("Choose a JPG, PNG, or WebP image.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose an image smaller than 20 MB.");
  if (preserveMotion && ["image/gif", "image/webp"].includes(file.type)) {
    if (file.size > animatedImageBytes) throw new Error("Choose an animated GIF or WebP under 2 MB.");
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(reader.result), { once: true });
      reader.addEventListener("error", () => reject(new Error("This image could not be read.")), { once: true });
      reader.readAsDataURL(file);
    });
  }
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error("This image could not be opened. Try a JPG, PNG, or WebP.");
  }
  try {
    const canvas = document.createElement("canvas");
    // Keep the edges of uploaded QR codes sharp at their display size.
    const maxDimension = sharp ? 800 : 1280;
    const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    let data = sharp ? canvas.toDataURL("image/png") : canvas.toDataURL("image/webp", .83);
    if (sharp && data.length > 560000) data = canvas.toDataURL("image/webp", .94);
    if (data.length > 560000) data = canvas.toDataURL("image/webp", .57);
    if (data.length > 620000) throw new Error("This image is too detailed to upload. Try a smaller copy.");
    return data;
  } finally {
    image.close();
  }
}

export function attachEditor(page, preview, panel, {
  onChange, trackUpload, defaultSize, defaultHomeSize, lineField, onDelete, signal, loadDiscordProfile, connectDiscord, storeImage = src => src,
}) {
  let selectedId;
  let inlineEditor;
  let inlineBlock;
  let activeDiscordConnection;
  const selected = () => page.blocks.find(block => block.id === selectedId);
  const status = el("p", { className: "form-status", role: "status" });
  const inspector = el("div");
  const orbitLabel = orbitLabelInspector(page, markDirty);
  const themeColor = "#" + getThemes(page).color.split(" ").map(part => Number(part).toString(16).padStart(2, "0")).join("");
  const starColor = el("input", { type: "color", value: page.color ?? themeColor });
  starColor.addEventListener("input", () => {
    page.color = starColor.value;
    orbitLabel.refresh();
    markDirty(false, true);
  });
  const pageDetails = el("details", { className: "style-panel page-details", open: "" }, [
    el("summary", { text: "Page details" }),
    el("label", { className: "field form-row color-row" }, [el("span", { text: "Star color" }), starColor]),
    inputField("Page name", page.name, value => {
      if (!value.trim()) return;
      page.name = value.trim();
      orbitLabel.refresh();
      markDirty();
    }, { maxlength: 55 }),
    orbitLabel.panel,
  ]);
  const blockSelect = el("select");
  const layerButtons = layerActions.map((action, index) => {
    const button = el("button", { type: "button", className: "secondary", title: action.label, "aria-label": action.label }, [
      el("span", { "aria-hidden": "true", text: ["⇈", "↑", "↓", "⇊"][index] }),
    ]);
    button.addEventListener("click", () => {
      const block = selected();
      if (block) moveLayer(block, action);
    });
    return button;
  });
  const blockControls = el("div", { className: "block-controls" }, [
    el("label", { className: "field" }, [el("span", { text: "Content block" }), blockSelect]),
    el("fieldset", { className: "field layer-order" }, [
      el("legend", { text: "Layer Order" }), el("div", { className: "layer-buttons" }, layerButtons),
    ]),
  ]);
  const menu = el("div", { className: "block-menu", popover: "auto", role: "menu", "aria-label": "Block actions" });
  preview.parentElement.append(menu);
  let menuAnchor;
  const isMoon = page.id !== ROOT && page.parent !== ROOT;
  const sizeRange = isMoon ? moonSizeRange : satelliteSizeRange;
  function sizeField(property, label, fallback, resetLabel) {
    const id = property === "size" ? "page-ball-size" : "page-home-moon-size";
    const slider = el("input", { type: "range", id, ...sizeRange, value: page[property] ?? fallback });
    const output = el("output", { for: id });
    const reset = el("button", { type: "button", className: "size-reset", text: resetLabel });
    function refresh() {
      output.textContent = Math.round(Number(slider.value) * 100) + "%";
      reset.hidden = page[property] === undefined;
    }
    slider.addEventListener("input", () => {
      page[property] = Number(slider.value);
      refresh();
      markDirty(true);
    });
    reset.addEventListener("click", () => {
      delete page[property];
      slider.value = fallback;
      refresh();
      markDirty(true);
      slider.focus();
    });
    refresh();
    return el("div", { className: "field edit-size" }, [
      el("div", { className: "form-row" }, [el("label", { for: id, text: label }), output]), slider, reset,
    ]);
  }

  function markDirty(sizeChanged = false, colorChanged = false) {
    status.textContent = "";
    onChange(sizeChanged, colorChanged);
  }

  function blockName(block, index) {
    if (block.type === "social") return socialProfileName(block);
    if (isMedia(block)) return mediaName(block);
    return block.type === "image" ? (block.alt || "Image " + (index + 1)) :
      "Text " + (index + 1);
  }

  function blockElement(block) {
    return preview.querySelector('[data-block="' + block.id + '"]');
  }

  function syncLayerButtons() {
    const index = page.blocks.indexOf(selected());
    const last = page.blocks.length - 1;
    layerActions.forEach((action, buttonIndex) => {
      layerButtons[buttonIndex].disabled = index < 0 || action.index(index, last) === index;
    });
  }

  function syncBlockSelect() {
    blockSelect.disabled = page.blocks.length === 0;
    blockSelect.replaceChildren(
      el("option", { value: "", text: page.blocks.length ? "No block selected" : "No blocks" }),
      ...page.blocks.map((item, index) => el("option", { value: item.id, text: blockName(item, index) })),
    );
    blockSelect.value = selectedId ?? "";
    syncLayerButtons();
  }

  function moveLayer(block, action) {
    const index = page.blocks.indexOf(block);
    const target = action.index(index, page.blocks.length - 1);
    if (target === index) return;
    page.blocks.splice(index, 1);
    page.blocks.splice(target, 0, block);
    const next = page.blocks[target + 1];
    const element = blockElement(block);
    element.parentElement.insertBefore(element, next ? blockElement(next) : null);
    syncBlockSelect();
    markDirty();
  }

  function removeBlock(block) {
    page.blocks = page.blocks.filter(item => item !== block);
    selectedId = page.blocks[0]?.id;
    markDirty();
    drawPreview();
    drawInspector();
  }

  function socialControls(block) {
    const personalProfile = () => block.platform === "discord" && discordCardMode(block) === "personal";
    function update(values) {
      if (!page.blocks.includes(block)) return;
      const changes = Object.entries(values).filter(([key, value]) => value !== (block[key] ?? ""));
      if (!changes.length) return;
      for (const [key, value] of changes) {
        if (value !== "" && value !== undefined) block[key] = value;
        else delete block[key];
      }
      const element = blockElement(block);
      element?.querySelector(".social-card")?.replaceWith(socialCard(block, true));
      element?.setAttribute("aria-label", socialProfileName(block));
      if (changes.some(([key]) => key === "name" || key === "handle" || key === "platform")) syncBlockSelect();
      markDirty();
    }

    function profileImage(key, label, { removeLabel, actionInLabel = false } = {}) {
      const upload = el("input", { type: "file", accept: imageTypes, hidden: "" });
      const add = el("button", { type: "button", className: "secondary", text: label });
      const remove = removeLabel ? el("button", { type: "button", className: "secondary", text: removeLabel }) : null;
      const override = key === "qrCode" ? null : key + "Override";
      const sync = () => {
        if (remove) remove.hidden = !block[key];
        if (actionInLabel) add.textContent = (block[key] ? "Replace " : "Upload ") + label;
      };
      sync();
      add.addEventListener("click", () => upload.click());
      remove?.addEventListener("click", () => {
        update(override ? { [key]: undefined, [override]: undefined } : { [key]: undefined });
        sync();
      });
      upload.addEventListener("change", () => {
        const file = upload.files[0];
        if (!file) return;
        add.disabled = true;
        if (remove) remove.disabled = true;
        status.textContent = "";
        const preserveMotion = personalProfile() && override !== null;
        const task = imageData(file, { sharp: key === "qrCode", preserveMotion }).then(storeImage).then(src => {
          update(override ? { [key]: src, [override]: true } : { [key]: src });
          sync();
        }).catch(error => {
          status.textContent = error.message;
          return error.message;
        }).finally(() => {
          add.disabled = false;
          if (remove) remove.disabled = false;
          upload.value = "";
        });
        trackUpload(task);
      });
      return { element: el("div", { className: "toolbar social-image-actions" }, remove ? [add, remove, upload] : [add, upload]), sync };
    }

    const platforms = el("select", { "data-social-platform": "" }, Object.entries(socialPlatforms).map(([key, name]) =>
      el("option", { value: key, text: name })));
    platforms.value = block.platform;
    const modes = el("select", { "data-discord-mode": "" }, [
      el("option", { value: "personal", text: "Personal profile" }),
      el("option", { value: "server", text: "Server invite" }),
    ]);
    const modeRow = el("label", { className: "field" }, [el("span", { text: "Discord card" }), modes]);
    const avatar = profileImage("avatar", "Avatar");
    const banner = profileImage("banner", "Banner", { removeLabel: "Reset Banner" });
    const effect = el("input", { type: "checkbox" });
    const previewEffect = el("button", { type: "button", className: "secondary", text: "Preview animation" });
    const effectPanel = el("div", { className: "discord-effect-options" }, [
      el("label", { className: "field outline-toggle" }, [effect, el("span", { text: "Atlas animation" })]),
      previewEffect,
    ]);
    effect.addEventListener("change", () => {
      update({ profileAnimation: effect.checked });
      previewEffect.disabled = !effect.checked;
    });
    previewEffect.addEventListener("click", () => {
      const card = blockElement(block)?.querySelector(".discord-personal");
      if (!card) return;
      card.classList.remove("atlas-profile-motion");
      void card.offsetWidth;
      card.classList.add("atlas-profile-motion");
    });
    const qr = profileImage("qrCode", "WeChat QR code", { removeLabel: "Remove WeChat QR code", actionInLabel: true }).element;
    const instagramEmbed = el("input", { type: "checkbox" });
    instagramEmbed.checked = block.instagramEmbed === true;
    const instagramOption = el("label", { className: "field outline-toggle" }, [
      instagramEmbed, el("span", { text: "Show public Instagram content" }),
    ]);
    const postLinks = el("textarea", {
      rows: 3, maxlength: 2048, autocapitalize: "off", spellcheck: "false",
      placeholder: "One public post or Reel link per line",
      "aria-describedby": "instagram-posts-help instagram-posts-status",
    });
    postLinks.value = (block.instagramPosts ?? []).join("\n");
    const postsHelp = el("p", { id: "instagram-posts-help", className: "editor-help",
      text: "Optional. Add up to six links. Leave empty to use Instagram’s profile preview." });
    const postsStatus = el("p", { id: "instagram-posts-status", className: "form-status", role: "status" });
    const postControls = el("div", {}, [
      el("label", { className: "field" }, [el("span", { text: "Featured Instagram posts" }), postLinks]),
      postsHelp, postsStatus,
    ]);
    const instagramControls = el("div", {}, [instagramOption, postControls]);
    instagramEmbed.addEventListener("change", () => {
      update({ instagramEmbed: instagramEmbed.checked });
      postControls.hidden = !instagramEmbed.checked;
    });
    postLinks.addEventListener("input", () => {
      const lines = postLinks.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const parsed = lines.map(line => instagramPostUrl(websiteAddress(line)));
      const unique = [...new Set(parsed.filter(Boolean))];
      const posts = unique.slice(0, instagramPostLimit);
      postsStatus.textContent = parsed.includes(null) ? "Use links to Instagram posts or Reels. Valid links are kept." :
        unique.length > instagramPostLimit ? "Only the first six links will be shown." : "";
      if (posts.join("\n") !== (block.instagramPosts ?? []).join("\n")) {
        update({ instagramPosts: posts });
      }
    });

    const url = el("input", {
      type: "text", inputmode: "url", maxlength: 2048, autocapitalize: "off",
      spellcheck: "false", "aria-describedby": "social-profile-url-error",
    });
    const urlTitle = el("span");
    const error = el("p", { id: "social-profile-url-error", className: "form-status", role: "status" });
    url.value = block.linkUrl ?? "";
    function checkUrl() {
      const input = url.value.trim();
      const discord = block.platform === "discord";
      const invite = discord && !personalProfile() && discordInviteCode(input);
      const userId = personalProfile() && /^\d{15,22}$/.test(input);
      let destination = invite ? "https://discord.gg/" + invite :
        userId ? "https://discord.com/users/" + input : websiteAddress(input);
      if (block.platform === "instagram" && destination) {
        destination = instagramProfileUrl(destination) ?? destination;
      }
      if (destination === null) {
        url.setAttribute("aria-invalid", "true");
        error.textContent = "Enter a valid profile address or leave the field blank.";
        return;
      }
      url.removeAttribute("aria-invalid");
      error.textContent = "";
      url.value = destination;
      update(destination === (block.linkUrl ?? "") ? { linkUrl: destination } :
        { linkUrl: destination, discordConnection: undefined });
      syncConnection();
    }
    url.addEventListener("blur", checkUrl);
    url.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing) checkUrl();
    });

    const inputFields = new Map();
    for (const [key, label] of [
      ["name", "Display name"], ["handle", "Username or ID"], ["bio", "Bio"],
      ["signature", "Personal signature"], ["followers", "Followers"], ["following", "Following"], ["online", "Online members"],
    ]) {
      const row = inputField(label, block[key] ?? "", value => update({ [key]: value }), {
        maxlength: socialFieldLimits[key] ?? 22, ...(key === "bio" ? { multiline: true, rows: 3 } : {}),
      });
      inputFields.set(key, row);
    }

    const importButton = el("button", { type: "button", className: "secondary", text: "Import from Discord" });
    const importStatus = el("p", { className: "form-status", role: "status" });
    const importBox = el("div", { className: "social-import" }, [importButton, importStatus]);

    const connectButton = el("button", { type: "button", className: "secondary", text: "Connect Discord" });
    const cancelConnect = el("button", { type: "button", className: "secondary", text: "Cancel", hidden: "" });
    const stopSync = el("button", { type: "button", className: "secondary", text: "Stop daily sync" });
    const connectStatus = el("p", { className: "form-status", role: "status" });
    const connectBox = el("div", { className: "social-connect" }, [
      el("div", { className: "toolbar" }, [connectButton, stopSync, cancelConnect]), connectStatus,
    ]);

    function syncConnection() {
      const id = block.discordConnection;
      stopSync.hidden = !id;
      connectButton.textContent = id ? "Reconnect Discord" : "Connect Discord";
    }
    syncConnection();
    if (block.discordConnection) {
      const id = block.discordConnection;
      connectStatus.textContent = "Discord profile checks run daily.";
      readSyncedDiscordProfile(id).then(profile => {
        if (profile?.needsAuthorization && block.discordConnection === id) {
          connectStatus.textContent = "Discord authorization expired. Reconnect to resume daily updates.";
        }
      });
    }
    stopSync.addEventListener("click", () => {
      const id = block.discordConnection;
      if (!id) return;
      stopSync.disabled = true;
      const task = connectDiscord({ action: "disconnect", id }).then(() => {
        clearSyncedDiscordProfile(id);
        if (block.discordConnection === id) update({ discordConnection: undefined });
        syncConnection();
        connectStatus.textContent = "Daily Discord updates stopped.";
      }).catch(error => {
        connectStatus.textContent = error.message;
      }).finally(() => {
        stopSync.disabled = false;
      });
      trackUpload(task);
    });

    function syncPlatform() {
      const discord = block.platform === "discord";
      const personal = personalProfile();
      const server = discord && !personal;
      modes.value = discordCardMode(block);
      modeRow.hidden = !discord;
      importBox.hidden = !server;
      connectBox.hidden = banner.element.hidden = effectPanel.hidden = !personal;
      syncConnection();
      qr.hidden = block.platform !== "wechat";
      instagramControls.hidden = block.platform !== "instagram";
      postControls.hidden = !instagramEmbed.checked;
      inputFields.get("following").hidden = block.platform !== "instagram";
      effect.checked = block.profileAnimation !== false;
      previewEffect.disabled = !effect.checked;
      urlTitle.textContent = server ? "Profile URL or server invite" :
        personal ? "Discord profile URL or user ID" : "Profile URL";
      url.placeholder = server ? "discord.gg/invite-code" : personal ? "https://discord.com/users/…" : "https://";
      const audience = inputFields.get("followers");
      audience.firstElementChild.textContent = server ? "Server members" : "Followers";
      audience.hidden = personal;
      inputFields.get("online").hidden = !server;
    }
    syncPlatform();
    platforms.addEventListener("change", () => {
      const platform = platforms.value;
      update(platform === "discord" ? { platform, discordMode: discordCardMode(block) } : { platform, discordConnection: undefined });
      if (!personalProfile()) activeDiscordConnection?.abort();
      importStatus.textContent = connectStatus.textContent = "";
      syncPlatform();
    });
    modes.addEventListener("change", () => {
      update(modes.value === "personal" ? { discordMode: "personal" } : { discordMode: "server", discordConnection: undefined });
      if (!personalProfile()) activeDiscordConnection?.abort();
      importStatus.textContent = connectStatus.textContent = "";
      syncPlatform();
    });

    connectButton.addEventListener("click", () => {
      if (!personalProfile()) return;
      activeDiscordConnection?.abort();
      const controller = new AbortController();
      activeDiscordConnection = controller;
      const connectionSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      const beforeImport = { ...block };
      const sameCard = () => !connectionSignal.aborted && page.blocks.includes(block) && personalProfile() &&
        block.linkUrl === beforeImport.linkUrl && block.discordConnection === beforeImport.discordConnection;
      connectStatus.textContent = "Authorize your account in the Discord window.";
      connectButton.disabled = stopSync.disabled = true;
      url.readOnly = true;
      cancelConnect.hidden = false;

      const finish = () => {
        if (activeDiscordConnection === controller) activeDiscordConnection = null;
        connectButton.disabled = stopSync.disabled = false;
        url.readOnly = false;
        cancelConnect.hidden = true;
      };
      authorizeDiscord(connectDiscord, connectionSignal).then(profile => {
        if (!sameCard()) {
          finish();
          return;
        }
        cancelConnect.hidden = true;
        connectStatus.textContent = "Importing your Discord profile…";
        const task = (async () => {
          const values = { name: profile.name, handle: profile.handle, linkUrl: profile.linkUrl, discordConnection: profile.connection };
          let imageFailed = false;
          for (const key of ["avatar", "banner"]) {
            if (!sameCard()) return;
            const data = profile[key + "Data"];
            if (!data || block[key + "Override"] || block[key] !== beforeImport[key]) continue;
            try {
              values[key] = await storeImage(data);
            } catch {
              imageFailed = true;
            }
          }
          if (!sameCard()) return;
          for (const key of Object.keys(values)) {
            if (block[key] !== beforeImport[key]) delete values[key];
          }
          if (block.avatarOverride) delete values.avatar;
          if (block.bannerOverride) delete values.banner;
          update(values);
          if (!connectBox.isConnected && selected() === block) drawInspector();
          url.value = block.linkUrl ?? "";
          for (const [key, row] of inputFields) row.querySelector("input, textarea").value = block[key] ?? "";
          avatar.sync();
          banner.sync();
          syncConnection();
          const message = profile.connection ? "Discord profile imported. Daily updates are on." :
            "Discord profile imported. Reconnect to enable daily updates." +
              (imageFailed ? " You can upload any missing images below." : "");
          connectStatus.textContent = message;
          if (!connectBox.isConnected) return message;
        })().finally(finish);
        trackUpload(task);
      }).catch(error => {
        connectStatus.textContent = connectionSignal.aborted ? "Discord connection cancelled." : error.message;
        finish();
      });

      cancelConnect.onclick = () => controller.abort();
    });

    importButton.addEventListener("click", () => {
      if (personalProfile()) return;
      const invite = discordInviteCode(url.value);
      if (!invite) {
        importStatus.textContent = "Use a Discord server invite to import. You can fill a personal profile in the fields below.";
        return;
      }
      const beforeImport = { ...block };
      importStatus.textContent = "Importing server profile…";
      importButton.disabled = platforms.disabled = true;
      url.readOnly = true;
      const task = loadDiscordProfile(invite).then(async profile => {
        const sameCard = () => page.blocks.includes(block) && block.platform === "discord" && discordCardMode(block) === "server" && block.linkUrl === beforeImport.linkUrl;
        if (!sameCard()) return;
        const values = { name: profile.name, linkUrl: profile.linkUrl };
        for (const key of ["bio", "followers", "online"]) {
          if (typeof profile[key] === "string") values[key] = profile[key];
        }
        let avatarFailed = false;
        if (profile.avatarData) {
          try {
            values.avatar = await storeImage(profile.avatarData);
          } catch {
            avatarFailed = true;
          }
        }
        if (!sameCard()) return;
        for (const key of Object.keys(values)) {
          if (block[key] !== beforeImport[key]) delete values[key];
        }
        update(values);
        if (!importBox.isConnected && selected() === block) drawInspector();
        url.value = block.linkUrl;
        for (const [key, row] of inputFields) row.querySelector("input, textarea").value = block[key] ?? "";
        avatar.sync();
        importStatus.textContent = avatarFailed ? "Server details imported. You can upload the icon separately." : "Server profile imported.";
      }).catch(error => {
        importStatus.textContent = error.message;
      }).finally(() => {
        importButton.disabled = platforms.disabled = false;
        url.readOnly = false;
      });
      trackUpload(task);
    });

    const opacity = backgroundOpacityField(block.backgroundOpacity ?? 1, value => {
      block.backgroundOpacity = value;
      blockElement(block)?.style.setProperty("--social-background-opacity", value);
      markDirty();
    });
    return el("div", { className: "social-controls" }, [
      el("label", { className: "field" }, [el("span", { text: "Platform" }), platforms]), modeRow, opacity,
      el("label", { className: "field" }, [urlTitle, url]), error,
      instagramControls, connectBox, importBox, avatar.element, banner.element, effectPanel, ...inputFields.values(), qr,
    ]);
  }

  function mediaControls(block, element) {
    const card = element.querySelector(".media-card");
    const title = inputField("Card name", block.title, value => {
      block.title = value;
      element.setAttribute("aria-label", mediaName(block));
      updateMediaCard(card, block);
      syncBlockSelect();
      markDirty();
    }, { maxlength: mediaTitleLength });
    const opacity = backgroundOpacityField(block.backgroundOpacity ?? .88, value => {
      block.backgroundOpacity = value;
      updateMediaCard(card, block);
      markDirty();
    });
    return el("div", {}, [title, opacity]);
  }

  function drawInspector() {
    clearCropGuide(preview);
    const block = selected();
    inspector.replaceChildren();
    if (!block) return;
    const headings = { image: "Selected image", text: "Selected text", social: "Social media", audio: "Audio", video: "Video" };
    inspector.append(el("h3", { text: headings[block.type] }));
    const selectedElement = blockElement(block);
    if (block.type === "social") {
      inspector.append(socialControls(block));
    } else if (isMedia(block)) {
      inspector.append(mediaControls(block, selectedElement));
    } else if (block.type === "image") {
      inspector.append(inputField("Alt text", block.alt, value => {
        block.alt = value;
        selectedElement.querySelector("img").alt = value;
        selectedElement.setAttribute("aria-label", value ? "Image: " + value : "Image");
        syncBlockSelect();
        markDirty();
      }, { maxlength: 220 }));
      const website = el("input", { type: "text", maxlength: 2048, inputmode: "url", spellcheck: "false",
        autocapitalize: "off", placeholder: "https://example.com", "aria-describedby": "website-link-error" });
      const error = el("p", { id: "website-link-error", className: "form-status", role: "status" });
      website.value = block.linkUrl ?? "";
      function saveWebsite() {
        const address = websiteAddress(website.value);
        if (address === null) {
          website.setAttribute("aria-invalid", "true");
          error.textContent = "Enter a valid website address or leave this field blank.";
          return;
        }
        website.removeAttribute("aria-invalid");
        error.textContent = "";
        website.value = address;
        if (address === (block.linkUrl ?? "")) return;
        if (address) block.linkUrl = address;
        else delete block.linkUrl;
        markDirty();
      }
      website.addEventListener("blur", saveWebsite);
      website.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing) saveWebsite();
      });
      inspector.append(el("label", { className: "field" }, [el("span", { text: "Website link" }), website]), error);
    } else {
      inspector.append(inputField("Text", block.content, value => {
        if (!replaceBlockText(block, value)) return;
        refreshBlock(selectedElement);
        markDirty();
      }, { multiline: true, maxlength: 3600, rows: 4, "data-editor-text": "" }));
    }
    if (block.type === "image" || block.type === "text") inspector.append(appearanceInspector(block, selectedElement, markDirty));
    const remove = el("button", { type: "button", className: "secondary", text: "Remove block" });
    remove.addEventListener("click", () => removeBlock(block));
    inspector.append(remove);
  }

  function selectBlock(element, block) {
    if (selectedId === block?.id) return;
    selectedId = block?.id;
    preview.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
    if (element) {
      element.setAttribute("aria-selected", "true");
      preview.classList.remove("hide-edit-borders");
    }
    blockSelect.value = selectedId ?? "";
    syncLayerButtons();
    drawInspector();
  }

  function openBlockMenu(event, element, block) {
    event.preventDefault();
    selectBlock(element, block);
    menuAnchor = element;
    const index = page.blocks.indexOf(block);
    const last = page.blocks.length - 1;
    const items = layerActions.map(action => {
      const button = el("button", { type: "button", role: "menuitem", text: action.label });
      button.disabled = action.index(index, last) === index;
      button.addEventListener("click", () => {
        menu.hidePopover();
        moveLayer(block, action);
        element.focus({ preventScroll: true });
      });
      return button;
    });
    const remove = el("button", { type: "button", role: "menuitem", className: "delete-block", text: "Delete block" });
    remove.addEventListener("click", () => {
      menu.hidePopover();
      removeBlock(block);
      (page.blocks.length ? blockSelect : addText).focus();
    });
    items.push(remove);
    menu.replaceChildren(...items);
    menu.showPopover();
    const rect = element.getBoundingClientRect();
    const x = event.clientX || rect.left + 8;
    const y = event.clientY || rect.top + 8;
    menu.style.left = bound(x, 8, Math.max(8, innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.top = bound(y, 8, Math.max(8, innerHeight - menu.offsetHeight - 8)) + "px";
    menu.querySelector("button:enabled")?.focus({ preventScroll: true });
  }

  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      menu.hidePopover();
      menuAnchor?.focus({ preventScroll: true });
      return;
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const enabled = [...menu.querySelectorAll("button:enabled")];
    const index = enabled.indexOf(document.activeElement);
    const direction = event.key === "ArrowDown" ? 1 : -1;
    enabled[(index + direction + enabled.length) % enabled.length]?.focus();
  });

  function editInBox(element, block, point) {
    if (block.type !== "text") return;
    if (inlineBlock === block && inlineEditor) {
      inlineEditor.focus();
      return;
    }
    inlineEditor?.close();
    selectBlock(element, block);
    inlineBlock = block;
    inlineEditor = openInlineText(element, block, {
      signal, point,
      onChange: () => {
        const field = inspector.querySelector("[data-editor-text]");
        if (field) field.value = block.content;
        markDirty();
      },
      onClose: () => {
        inlineEditor = null;
        inlineBlock = null;
      },
    });
  }

  function interactiveBlock(element, block) {
    element.dataset.block = block.id;
    element.tabIndex = 0;
    element.setAttribute("role", "option");
    const label = isMedia(block) ? mediaName(block) : block.type === "social" ? socialProfileName(block) :
      block.type === "image" ? (block.alt ? "Image: " + block.alt : "Image") : "Text block";
    element.setAttribute("aria-label", label);
    element.setAttribute("aria-selected", String(selectedId === block.id));
    const handle = el("span", { className: "resize-handle", "aria-hidden": "true" });
    element.append(handle);
    element.addEventListener("focus", () => selectBlock(element, block));
    element.addEventListener("contextmenu", event => {
      if (!event.target.closest(".inline-text, .media-controls")) openBlockMenu(event, element, block);
    });
    element.addEventListener("dblclick", event => {
      if (block.type === "text" && !event.target.closest(".inline-text, .resize-handle")) {
        editInBox(element, block, { x: event.clientX, y: event.clientY });
      }
    });
    element.addEventListener("pointerdown", event => {
      if (event.button !== 0 || event.target.closest(".inline-text, .media-controls :is(button, input, label)")) return;
      event.preventDefault();
      element.focus({ preventScroll: true });
      selectBlock(element, block);
      const resizing = event.target === handle;
      const start = { ...block.box };
      const rect = viewRect(element.parentElement);
      const initial = viewPoint(event);
      const controller = new AbortController();
      element.setPointerCapture(event.pointerId);
      element.addEventListener("pointermove", move => {
        if (move.pointerId !== event.pointerId) return;
        const point = viewPoint(move);
        const x = (point.x - initial.x) / rect.width * 100;
        const y = (point.y - initial.y) / rect.height * 100;
        if (resizing) {
          block.box.w = bound(start.w + x, 4, 100);
          block.box.h = bound(start.h + y, 4, 100);
        } else {
          block.box.x = bound(start.x + x, -100, 100);
          block.box.y = bound(start.y + y, -100, 100);
          if (block.type !== "image") keepTextBoxInPage(block.box, preview);
        }
        useBox(element, block.box);
        if (block.type === "text" || resizing || block.appearance?.feather) refreshBlock(element);
        markDirty();
      }, { signal: controller.signal });
      element.addEventListener("lostpointercapture", () => controller.abort(), { once: true, signal: controller.signal });
    });
    element.addEventListener("keydown", event => {
      if (event.target !== element) return;
      if (event.key === "Enter" && block.type === "text") {
        event.preventDefault();
        editInBox(element, block);
        return;
      }
      const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!directions[event.key]) return;
      event.preventDefault();
      const [dx, dy] = directions[event.key];
      if (event.shiftKey) {
        block.box.w = bound(block.box.w + dx, 4, 100);
        block.box.h = bound(block.box.h + dy, 4, 100);
      } else {
        block.box.x = bound(block.box.x + dx, -100, 100);
        block.box.y = bound(block.box.y + dy, -100, 100);
        if (block.type !== "image") keepTextBoxInPage(block.box, preview);
      }
      useBox(element, block.box);
      if (block.type === "text" || event.shiftKey || block.appearance?.feather) refreshBlock(element);
      markDirty();
    });
  }

  function drawPreview() {
    inlineEditor?.close();
    preview.classList.remove("hide-edit-borders");
    const slide = makeSlide(page, { makeBlock: interactiveBlock });
    slide.classList.add("editable-slide");
    slide.setAttribute("role", "listbox");
    slide.setAttribute("aria-label", "Page layout blocks");
    preview.replaceChildren(slide);
    syncBlockSelect();
  }

  function addBlock(type, properties) {
    if (page.blocks.length >= 18) {
      status.textContent = "This page can hold up to 18 blocks.";
      return;
    }
    const block = { id: crypto.randomUUID(), type, box: defaultBox(type, page.blocks.length), ...properties };
    page.blocks.push(block);
    markDirty();
    if (!panel.isConnected) return;
    selectedId = block.id;
    drawPreview();
    drawInspector();
    if (type === "text") editInBox(blockElement(block), block);
    else if (type === "social") inspector.querySelector("[data-social-platform]")?.focus();
    else inspector.querySelector('input[maxlength="220"]')?.focus();
  }

  const detail = preview.parentElement;
  detail.addEventListener("click", event => {
    const target = event.target;
    if (!(target instanceof Element) || panel.contains(target) || menu.contains(target) || target.closest("[data-block]")) return;
    selectBlock(null);
    preview.focus({ preventScroll: true });
  }, { signal });
  document.addEventListener("keydown", event => {
    if (event.key !== " " || event.defaultPrevented || event.repeat || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (selectedId || !page.blocks.length || detail.classList.contains("is-closing") || document.querySelector("dialog[open]")) return;
    if (event.target instanceof Element && event.target.closest("button, a, input, textarea, select, summary, [contenteditable]")) return;
    event.preventDefault();
    preview.classList.toggle("hide-edit-borders");
  }, { signal });

  blockSelect.addEventListener("change", () => {
    const block = page.blocks.find(item => item.id === blockSelect.value);
    selectBlock(block ? blockElement(block) : null, block);
  });
  const addText = el("button", { type: "button", className: "secondary", text: "Text", title: "Add text" });
  addText.addEventListener("click", () => addBlock("text", { content: "", size: 1 }));
  const upload = el("input", { type: "file", accept: imageTypes, hidden: "" });
  const uploadButton = el("button", { type: "button", className: "secondary", text: "Image", title: "Upload image" });
  uploadButton.addEventListener("click", () => upload.click());
  upload.addEventListener("change", () => {
    const file = upload.files[0];
    if (!file) return;
    uploadButton.disabled = true;
    status.textContent = "";
    const task = imageData(file).then(storeImage).then(src => {
      addBlock("image", { src, alt: "", fit: "cover" });
    }).catch(error => {
      status.textContent = error.message;
      return error.message;
    }).finally(() => {
      upload.value = "";
      uploadButton.disabled = false;
    });
    trackUpload(task);
  });

  function mediaUpload(kind) {
    const accept = kind === "audio" ? ".mp3,.mp4,audio/mpeg,audio/mp4,video/mp4" : ".mp4,video/mp4";
    const input = el("input", { type: "file", accept, hidden: "" });
    const button = el("button", { type: "button", className: "secondary", text: kind === "audio" ? "Audio" : "Video", title: "Upload " + kind });
    button.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      if (page.blocks.length >= 18) {
        status.textContent = "This page can hold up to 18 blocks.";
        return;
      }
      button.disabled = true;
      status.textContent = "Uploading " + kind + "…";
      const title = file.name.replace(/\.[^\.]+$/, "").slice(0, mediaTitleLength);
      const task = uploadMedia(file, kind, progress => {
        status.textContent = progress === 100 ? "Preparing " + kind + "…" : "Uploading " + kind + "… " + progress + "%";
      }).then(src => {
        status.textContent = "";
        const offset = page.blocks.filter(block => block.type === kind).length % 4;
        const box = kind === "audio"
          ? { x: 22 + offset * 2, y: offset % 2 ? 15 + offset * 3 : 72 - offset * 2, w: 56, h: 12 }
          : { x: 20 + offset * 3, y: 27 + offset * 3, w: 60, h: 42 };
        addBlock(kind, { title, src, box });
      }).catch(error => {
        status.textContent = error.message;
        return error.message;
      }).finally(() => {
        button.disabled = false;
      });
      trackUpload(task);
    });
    return [button, input];
  }

  const addSocial = el("button", { type: "button", className: "secondary", text: "Social Media", title: "Add social media" });
  addSocial.addEventListener("click", () => {
    const offset = page.blocks.filter(block => block.type === "social").length % 4 * 5;
    addBlock("social", { platform: "instagram", instagramEmbed: true, box: { x: 20 + offset, y: 29 + offset, w: 60, h: 36 } });
  });

  const deleteButton = onDelete && el("button", {
    type: "button", className: "secondary delete-satellite", text: "Delete Satellite",
  });
  deleteButton?.addEventListener("click", onDelete);

  panel.append(
    el("h2", { text: "Edit page" }),
    ...(lineField ? [lineField] : []),
    ...(page.id === ROOT ? [] : [sizeField("size", isMoon ? "Moon size inside parent orbit" : "Satellite size", defaultSize, "Use default size")]),
    ...(isMoon ? [sizeField("homeSize", "Moon size on home map", defaultHomeSize, "Use default home size")] : []),
    pageDetails,
    el("div", { className: "toolbar" }, [addText, uploadButton, ...mediaUpload("audio"), ...mediaUpload("video"), addSocial, upload]),
    blockControls,
    inspector,
    el("p", { className: "editor-help", text: "Double-click a text box to type in it. Press Space with no selection to toggle editing borders." }),
    status,
    ...(deleteButton ? [deleteButton] : []),
  );
  drawPreview();
  drawInspector();
}
