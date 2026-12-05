import { ROOT, bound, el, getThemes, icon } from "./model.js";
import { contourFor, flowText } from "./shape-flow.js";
import { paintEdgeFeather } from "./edge-feather.js";
import { viewPoint, viewRect } from "./view-geometry.js";

const fonts = {
  segoe: ['Segoe UI', '"Segoe UI", system-ui, sans-serif'],
  arial: ['Arial', 'Arial, sans-serif'],
  verdana: ['Verdana', 'Verdana, sans-serif'],
  trebuchet: ['Trebuchet MS', '"Trebuchet MS", sans-serif'],
  georgia: ['Georgia', 'Georgia, serif'],
  times: ['Times New Roman', '"Times New Roman", serif'],
  palatino: ['Palatino Linotype', '"Palatino Linotype", Palatino, serif'],
  courier: ['Courier New', '"Courier New", monospace'],
};

const shapes = {
  rectangle: "Rectangle", rounded: "Rounded rectangle", ellipse: "Ellipse", circle: "Circle",
  crescent: "Crescent", diamond: "Diamond", hexagon: "Hexagon", custom: "Custom outline",
};
const orbitIcons = {
  none: "No icon", sparkle: "Sparkle", star: "Star", moon: "Crescent moon", planet: "Ringed planet",
  sun: "Sun", heart: "Heart", work: "Briefcase", notes: "Notebook", camera: "Camera", contact: "Envelope",
};

const newOutline = () => [[0, 0], [100, 0], [100, 100], [0, 100]];
const svgNamespace = "http://www.w3.org/2000/svg";
const blockDesigns = new WeakMap();
const pendingBlocks = new Set();
let blockFrame = 0;
let measurementCanvas;

function showOutline(block) {
  return block.appearance?.outline ?? (block.appearance?.shape !== undefined && block.appearance.shape !== "rectangle");
}

function paintOutline(element, block, contour) {
  let outline = element.querySelector(".block-outline");
  if (!showOutline(block)) {
    outline?.remove();
    return 0;
  }
  if (!outline) {
    outline = document.createElementNS(svgNamespace, "svg");
    outline.setAttribute("class", "block-outline");
    outline.setAttribute("aria-hidden", "true");
    outline.setAttribute("viewBox", "0 0 100 100");
    outline.setAttribute("preserveAspectRatio", "none");
    const stroke = document.createElementNS(svgNamespace, "polygon");
    stroke.setAttribute("fill", "none");
    stroke.setAttribute("vector-effect", "non-scaling-stroke");
    stroke.setAttribute("stroke-linejoin", "round");
    outline.append(stroke);
    element.append(outline);
  }
  const appearance = block.appearance ?? {};
  const width = appearance.outlineWidth ?? 2;
  outline.style.opacity = appearance.opacity ?? 1;
  outline.firstElementChild.setAttribute("stroke", appearance.outlineColor ?? "#bda3fa");
  outline.firstElementChild.setAttribute("stroke-width", width);
  outline.firstElementChild.setAttribute("points", contour.map(point => point.join(",")).join(" "));
  return width;
}

function paintBlock(element) {
  if (!element.isConnected) return;
  const block = blockDesigns.get(element);
  if (!block) return;
  const surface = element.querySelector(".block-surface");
  const width = surface.clientWidth;
  const height = surface.clientHeight;
  if (!width || !height) return;
  const shape = block.appearance?.shape ?? "rectangle";
  const contour = contourFor(shape, width, height, block.appearance?.points);
  paintEdgeFeather(surface, contour, block.appearance?.feather);
  if (block.type === "image") {
    surface.style.clipPath = shape === "rectangle" ? "" :
      "polygon(evenodd, " + contour.map(([x, y]) => x.toFixed(3) + "% " + y.toFixed(3) + "%").join(", ") + ")";
    return;
  }
  const outlineWidth = paintOutline(element, block, contour);
  const text = surface.querySelector(".slide-text");
  const source = text.querySelector(".shape-source");
  const lines = text.querySelector(".shape-lines");
  const value = block.content || (element.dataset.block ? "Type in the editor to add text." : "");
  source.textContent = value;
  const style = getComputedStyle(text);
  measurementCanvas ??= document.createElement("canvas").getContext("2d");
  const layout = flowText(value, contour, width, height, {
    fontSize: Number.parseFloat(style.fontSize), outlineWidth,
    makeMeasure: size => {
      measurementCanvas.font = style.fontStyle + " " + style.fontWeight + " " + size + "px " + style.fontFamily;
      return value => measurementCanvas.measureText(value).width;
    },
  });
  lines.style.fontSize = layout.size + "px";
  lines.style.lineHeight = layout.lineHeight + "px";
  lines.replaceChildren(...layout.rows.map(row => {
    const line = el("span", { className: "shape-line", text: row.text });
    line.style.left = row.x + "px";
    line.style.top = row.y + "px";
    line.style.width = row.width + "px";
    return line;
  }));
}

export function refreshBlock(element) {
  pendingBlocks.add(element);
  if (blockFrame) return;
  blockFrame = requestAnimationFrame(() => {
    blockFrame = 0;
    pendingBlocks.forEach(paintBlock);
    pendingBlocks.clear();
  });
}

function applyTextStyle(text, style, defaultBold = false) {
  text.style.fontFamily = fonts[style.font ?? "segoe"][1];
  text.style.color = style.color ?? "";
  text.style.fontWeight = (style.bold ?? defaultBold) ? "700" : "400";
  text.style.fontStyle = style.italic ? "italic" : "normal";
  text.style.textDecoration = style.underline ? "underline" : "none";
  text.style.textAlign = style.align ?? "";
}

export function orbitCaption(page) {
  return page.orbitLabel?.caption ?? (page.id === ROOT ? "About me" : "");
}

export function makeOrbitLabel(page, className = "body-label") {
  const design = page.orbitLabel ?? {};
  const name = el("strong", { text: page.name });
  const label = el("span", { className });
  const symbol = design.icon ?? getThemes(page).icon;
  const caption = orbitCaption(page);
  label.style.setProperty("--label-scale", design.size ?? 1);
  label.style.setProperty("--label-opacity", design.opacity ?? 1);
  if (design.textStyle?.color) label.style.setProperty("--label-ink", design.textStyle.color);
  applyTextStyle(name, design.textStyle ?? {}, true);
  if (symbol !== "none") label.append(icon(symbol));
  label.append(name);
  if (caption) label.append(el("small", { text: caption }));
  return label;
}

export function applyAppearance(element, block) {
  blockDesigns.set(element, block);
  const surface = element.querySelector(".block-surface");
  const appearance = block.appearance ?? {};
  surface.dataset.shape = appearance.shape ?? "rectangle";
  surface.style.opacity = appearance.opacity ?? 1;
  if (block.type === "image") {
    const crop = block.crop ?? {};
    const image = surface.querySelector("img");
    const position = (crop.x ?? 50) + "% " + (crop.y ?? 50) + "%";
    image.style.objectFit = block.fit;
    image.style.objectPosition = position;
    image.style.transformOrigin = position;
    image.style.transform = "scale(" + (crop.zoom ?? 1) + ")";
  } else {
    const text = surface.querySelector("p");
    text.style.setProperty("--text-scale", block.size ?? 1);
    applyTextStyle(text, block.textStyle ?? {});
  }
  refreshBlock(element);
}

function field(label, control) {
  return el("label", { className: "field" }, [el("span", { text: label }), control]);
}

function selectField(label, options, value, update) {
  const select = el("select", {}, Object.entries(options).map(([key, text]) => el("option", { value: key, text })));
  select.value = value;
  select.addEventListener("change", () => update(select.value));
  return field(label, select);
}

function rangeField(id, title, { min, max, step, value }, format, update) {
  const input = el("input", { type: "range", id, min, max, step, value });
  const output = el("output", { for: id, text: format(value) });
  input.addEventListener("input", () => {
    const current = Number(input.value);
    output.textContent = format(current);
    update(current);
  });
  return el("div", { className: "field" }, [
    el("div", { className: "form-row" }, [el("label", { for: id, text: title }), output]), input,
  ]);
}

const asPercent = number => Math.round(number * 100) + "%";

function textControls(block, update, { id = "block", maxSize = 3, defaultBold = false, defaultAlign = "left", open = true } = {}) {
  const style = block.textStyle ?? {};
  const editStyle = (key, value) => {
    (block.textStyle ??= {})[key] = value;
    update();
  };
  const font = selectField("Font family", Object.fromEntries(Object.entries(fonts).map(([key, [name]]) => [key, name])),
    style.font ?? "segoe", value => editStyle("font", value));
  const size = rangeField(id + "-font-size", "Font size", { min: .7, max: maxSize, step: .05, value: block.size ?? 1 }, asPercent, value => {
    block.size = value;
    update();
  });
  const toggles = el("div", { className: "style-buttons", role: "group", "aria-label": "Text emphasis" });
  for (const [key, label] of [["bold", "Bold"], ["italic", "Italic"], ["underline", "Underline"]]) {
    const button = el("button", {
      type: "button", className: "secondary style-" + key, "aria-pressed": String(style[key] ?? (key === "bold" && defaultBold)), text: label,
    });
    button.addEventListener("click", () => {
      const enabled = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(enabled));
      editStyle(key, enabled);
    });
    toggles.append(button);
  }
  const align = selectField("Text alignment", { left: "Left", center: "Center", right: "Right" },
    style.align ?? defaultAlign, value => editStyle("align", value));
  const color = el("input", { type: "color", value: style.color ?? "#f1eafa" });
  color.addEventListener("input", () => editStyle("color", color.value));
  return el("details", open ? { className: "style-panel", open: "" } : { className: "style-panel" }, [
    el("summary", { text: "Text style" }), font, size, toggles, align,
    el("label", { className: "field form-row color-row" }, [el("span", { text: "Text color" }), color]),
  ]);
}

export function orbitLabelInspector(page, onChange) {
  const design = page.orbitLabel ?? {};
  const sample = el("div", { className: "label-preview", "aria-hidden": "true" });
  const refresh = () => {
    sample.style.setProperty("--rgb", getThemes(page).color);
    sample.replaceChildren(makeOrbitLabel(page, "label-sample"));
  };
  const update = () => {
    page.orbitLabel = design;
    refresh();
    onChange();
  };
  refresh();
  const symbol = selectField("Planet icon", orbitIcons, design.icon ?? getThemes(page).icon, value => {
    design.icon = value;
    update();
  });
  const caption = el("input", { type: "text", maxlength: 36, value: orbitCaption(page) });
  caption.addEventListener("input", () => {
    design.caption = caption.value;
    update();
  });
  const opacity = rangeField("orbit-label-opacity", "Label opacity", { min: 0, max: 1, step: .01, value: design.opacity ?? 1 }, asPercent, value => {
    design.opacity = value;
    update();
  });
  const panel = el("details", { className: "style-panel orbit-label-panel" }, [
    el("summary", { text: "Orbit label" }), sample, symbol, field("Subtitle", caption), opacity,
    textControls(design, update, { id: "orbit-label", maxSize: 1.8, defaultBold: true, defaultAlign: "center", open: false }),
  ]);
  return { panel, refresh };
}

function imageControls(block, update) {
  const crop = block.crop ?? {};
  const editCrop = (key, value) => {
    (block.crop ??= {})[key] = value;
    update();
  };
  const fit = selectField("Image fit", { cover: "Fill frame", contain: "Fit inside frame" }, block.fit, value => {
    block.fit = value;
    update();
  });
  return el("details", { className: "style-panel" }, [
    el("summary", { text: "Image framing" }), fit,
    rangeField("block-crop-zoom", "Image zoom", { min: 1, max: 3, step: .05, value: crop.zoom ?? 1 }, asPercent, value => editCrop("zoom", value)),
    rangeField("block-crop-x", "Horizontal position", { min: 0, max: 100, step: 1, value: crop.x ?? 50 }, value => value + "%", value => editCrop("x", value)),
    rangeField("block-crop-y", "Vertical position", { min: 0, max: 100, step: 1, value: crop.y ?? 50 }, value => value + "%", value => editCrop("y", value)),
  ]);
}

export function clearCropGuide(element) {
  const guide = element.querySelector(".crop-editor");
  if (!guide) return;
  guide.parentElement.classList.remove("cropping");
  guide.remove();
}

function shapeControls(block, element, update) {
  let currentPoint = 0;
  const edit = el("button", { type: "button", className: "secondary", "aria-pressed": "false", text: "Edit crop points" });
  const add = el("button", { type: "button", className: "secondary", text: "Add point" });
  const remove = el("button", { type: "button", className: "secondary", text: "Remove point" });
  const actions = el("div", { className: "shape-actions", hidden: "" }, [add, remove]);
  function drawGuide() {
    clearCropGuide(element);
    const points = block.appearance.points;
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    const outline = document.createElementNS(namespace, "polygon");
    svg.append(outline);
    const guide = el("div", { className: "crop-editor" }, [svg]);
    const handles = points.map((point, index) => {
      const handle = el("button", { type: "button", className: "crop-point", "aria-label": "Crop point " + (index + 1) });
      handle.addEventListener("focus", () => {
        currentPoint = index;
        drawPositions();
      });
      handle.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        handle.focus({ preventScroll: true });
        const bounds = viewRect(guide);
        const controller = new AbortController();
        handle.setPointerCapture(event.pointerId);
        handle.addEventListener("pointermove", move => {
          if (move.pointerId !== event.pointerId) return;
          const cursor = viewPoint(move);
          point[0] = bound((cursor.x - bounds.left) / bounds.width * 100, 0, 100);
          point[1] = bound((cursor.y - bounds.top) / bounds.height * 100, 0, 100);
          drawPositions();
          update();
        }, { signal: controller.signal });
        handle.addEventListener("lostpointercapture", () => controller.abort(), { once: true, signal: controller.signal });
      });
      handle.addEventListener("keydown", event => {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction) return;
        event.preventDefault();
        event.stopPropagation();
        point[0] = bound(point[0] + direction[0], 0, 100);
        point[1] = bound(point[1] + direction[1], 0, 100);
        drawPositions();
        update();
      });
      return handle;
    });
    function drawPositions() {
      outline.setAttribute("points", points.map(point => point.join(",")).join(" "));
      handles.forEach((handle, index) => {
        handle.style.left = points[index][0] + "%";
        handle.style.top = points[index][1] + "%";
        handle.setAttribute("aria-pressed", String(index === currentPoint));
      });
    }
    drawPositions();
    element.classList.add("cropping");
    guide.append(...handles);
    element.append(guide);
    add.disabled = points.length >= 12;
    remove.disabled = points.length <= 3;
  }
  function showGuide(show) {
    edit.setAttribute("aria-pressed", String(show));
    edit.textContent = show ? "Done adjusting shape" : "Edit crop points";
    actions.hidden = !show;
    if (show) drawGuide();
    else clearCropGuide(element);
  }
  edit.hidden = block.appearance?.shape !== "custom";
  const shape = selectField(block.type === "text" ? "Text shape" : "Crop shape", shapes, block.appearance?.shape ?? "rectangle", value => {
    const appearance = (block.appearance ??= {});
    appearance.shape = value;
    if (value === "custom") appearance.points ??= newOutline();
    edit.hidden = value !== "custom";
    showGuide(value === "custom");
    update();
  });
  edit.addEventListener("click", () => showGuide(actions.hidden));
  add.addEventListener("click", () => {
    const points = block.appearance.points;
    const start = points[currentPoint];
    const end = points[(currentPoint + 1) % points.length];
    points.splice(++currentPoint, 0, [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]);
    drawGuide();
    update();
  });
  remove.addEventListener("click", () => {
    const points = block.appearance.points;
    points.splice(currentPoint, 1);
    currentPoint %= points.length;
    drawGuide();
    update();
  });
  return el("div", { className: "shape-controls" }, [shape, edit, actions]);
}

export function appearanceInspector(block, element, onChange) {
  const update = () => {
    applyAppearance(element, block);
    outline?.sync();
    onChange();
  };
  const opacity = rangeField("block-opacity", "Opacity", { min: 0, max: 1, step: .01, value: block.appearance?.opacity ?? 1 }, asPercent, value => {
    (block.appearance ??= {}).opacity = value;
    update();
  });
  const feather = rangeField("edge-feather", "Edge feather", {
    min: 0, max: 48, step: 1, value: block.appearance?.feather ?? 0,
  }, value => value + " px", value => {
    (block.appearance ??= {}).feather = value;
    update();
  });
  const outline = block.type === "text" ? outlineControls(block, update) : null;
  return el("div", {}, [
    shapeControls(block, element, update), ...(outline ? [outline.panel] : []), opacity, feather,
    block.type === "image" ? imageControls(block, update) : textControls(block, update),
  ]);
}

function outlineControls(block, update) {
  const enabled = el("input", { type: "checkbox" });
  const color = el("input", { type: "color", value: block.appearance?.outlineColor ?? "#bda3fa" });
  const width = rangeField("text-outline-width", "Outline width", {
    min: 1, max: 8, step: 1, value: block.appearance?.outlineWidth ?? 2,
  }, value => value + " px", value => {
    (block.appearance ??= {}).outlineWidth = value;
    update();
  });
  const fields = el("div", {}, [
    el("label", { className: "field form-row color-row" }, [el("span", { text: "Outline color" }), color]), width,
  ]);
  const sync = () => {
    enabled.checked = showOutline(block);
    fields.hidden = !enabled.checked;
  };
  enabled.addEventListener("change", () => {
    (block.appearance ??= {}).outline = enabled.checked;
    update();
  });
  color.addEventListener("input", () => {
    (block.appearance ??= {}).outlineColor = color.value;
    update();
  });
  sync();
  return {
    sync,
    panel: el("div", {}, [el("label", { className: "field outline-toggle" }, [enabled, el("span", { text: "Show outline" })]), fields]),
  };
}
