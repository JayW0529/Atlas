import { ROOT, bound, defaultBox, el, getThemes, moonSizeRange, satelliteSizeRange, useBox } from "./model.js";
import { appearanceInspector, applyAppearance, clearCropGuide, keepTextBoxInPage, orbitLabelInspector, refreshBlock } from "./appearance.js";
import { viewPoint, viewRect } from "./view-geometry.js";

import { imageSource } from "./api.js";
import { openInlineText } from "./inline-text.js";
import { replaceBlockText } from "./text-runs.js";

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

export function makeSlide(page, { makeBlock, openImageLink } = {}) {
  const slide = el("div", { className: "slide" });
  for (const block of page.blocks) {
    if (!makeBlock && block.type === "text" && !block.content.trim()) continue;
    const element = el("div", { className: "slide-block", "data-type": block.type });
    const destination = block.type === "image" && openImageLink && websiteAddress(block.linkUrl ?? "");
    const surface = destination
      ? el("button", { type: "button", className: "block-surface image-link",
        "aria-label": block.alt ? "Open website for " + block.alt : "Open linked website", "aria-haspopup": "dialog" })
      : el("div", { className: "block-surface" });
    if (destination) surface.addEventListener("click", () => openImageLink(destination, surface));
    useBox(element, block.box);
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

async function imageData(file) {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") throw new Error("Choose a JPG, PNG, or WebP image.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose an image smaller than 20 MB.");
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error("This image could not be opened. Try a JPG, PNG, or WebP.");
  }
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    let data = canvas.toDataURL("image/webp", .83);
    if (data.length > 560000) data = canvas.toDataURL("image/webp", .57);
    if (data.length > 620000) throw new Error("This image is too detailed to upload. Try a smaller copy.");
    return data;
  } finally {
    image.close();
  }
}

export function attachEditor(page, preview, panel, {
  onChange, trackUpload, defaultSize, defaultHomeSize, lineField, onDelete, signal, storeImage = src => src,
}) {
  let selectedId;
  let inlineEditor;
  let inlineBlock;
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

  function drawInspector() {
    clearCropGuide(preview);
    const block = selected();
    inspector.replaceChildren();
    if (!block) return;
    inspector.append(el("h3", { text: block.type === "image" ? "Selected image" : "Selected text" }));
    const selectedElement = blockElement(block);
    if (block.type === "image") {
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
    inspector.append(appearanceInspector(block, selectedElement, markDirty));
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
    element.setAttribute("aria-label", block.type === "image" ? (block.alt ? "Image: " + block.alt : "Image") : "Text block");
    element.setAttribute("aria-selected", String(selectedId === block.id));
    const handle = el("span", { className: "resize-handle", "aria-hidden": "true" });
    element.append(handle);
    element.addEventListener("focus", () => selectBlock(element, block));
    element.addEventListener("contextmenu", event => {
      if (!event.target.closest(".inline-text")) openBlockMenu(event, element, block);
    });
    element.addEventListener("dblclick", event => {
      if (block.type === "text" && !event.target.closest(".inline-text, .resize-handle")) {
        editInBox(element, block, { x: event.clientX, y: event.clientY });
      }
    });
    element.addEventListener("pointerdown", event => {
      if (event.button !== 0 || event.target.closest(".inline-text")) return;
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
          if (block.type === "text") keepTextBoxInPage(block.box, preview);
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
        if (block.type === "text") keepTextBoxInPage(block.box, preview);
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
  const addText = el("button", { type: "button", className: "secondary", text: "Add text" });
  addText.addEventListener("click", () => addBlock("text", { content: "", size: 1 }));
  const upload = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/gif,image/avif", hidden: "" });
  const uploadButton = el("button", { type: "button", className: "secondary", text: "Upload image" });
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
      if (!panel.isConnected) return error.message;
    }).finally(() => {
      upload.value = "";
      uploadButton.disabled = false;
    });
    trackUpload(task);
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
    el("div", { className: "toolbar" }, [addText, uploadButton, upload]),
    blockControls,
    inspector,
    el("p", { className: "editor-help", text: "Double-click a text box to type in it. Press Space with no selection to toggle editing borders." }),
    status,
    ...(deleteButton ? [deleteButton] : []),
  );
  drawPreview();
  drawInspector();
}
