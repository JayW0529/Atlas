import { bound, el } from "./model.js";
import { appendTextSpans, inlineTextBounds, refreshBlock } from "./appearance.js";
import {
  baseLineHeight, blockLineSpacing, blockTextDefaults, formatTextRange,
  limitText, replaceBlockText, textFonts, textLimit, textRuns, textSegments,
} from "./text-runs.js";

function offsetsOf(editable, range) {
  if (!range || !editable.contains(range.startContainer) || !editable.contains(range.endContainer)) return null;
  const prefix = document.createRange();
  prefix.setStart(editable, 0);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return { start, end: start + range.toString().length };
}

function currentRange() {
  const selection = document.getSelection();
  return selection?.rangeCount ? selection.getRangeAt(0) : null;
}

function boundaryAt(root, offset) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (offset <= node.length) return [node, offset];
    offset -= node.length;
    node = walker.nextNode();
  }
  return [root, root.childNodes.length];
}

function restoreSelection(editable, { start, end }) {
  const selection = document.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(...boundaryAt(editable, start));
  range.setEnd(...boundaryAt(editable, end));
  selection.removeAllRanges();
  selection.addRange(range);
}

export function openInlineText(element, block, { onChange, onClose, signal }) {
  const controller = new AbortController();
  const events = { signal: controller.signal };
  const text = element.querySelector(".slide-text");
  const defaults = blockTextDefaults(block);
  const unit = Number.parseFloat(getComputedStyle(text).fontSize) / defaults.size;
  const editable = el("div", {
    className: "inline-text", contenteditable: "plaintext-only", role: "textbox",
    "aria-label": "Edit text in box", "aria-multiline": "true",
  });
  for (const [name, value] of Object.entries(inlineTextBounds(element))) editable.style[name] = value + "px";
  Object.assign(editable.style, {
    fontFamily: textFonts[defaults.font][1], color: defaults.color,
    fontSize: unit * defaults.size + "px", fontWeight: defaults.bold ? "700" : "400",
    fontStyle: defaults.italic ? "italic" : "normal", textAlign: block.textStyle?.align ?? "left",
    lineHeight: String(baseLineHeight * blockLineSpacing(block)),
  });

  const tools = el("div", {
    className: "inline-text-tools", role: "group", popover: "manual", "aria-label": "Selected text formatting",
  });
  const font = el("select", { "aria-label": "Font family", title: "Font family" }, [
    el("option", { value: "", text: "Mixed fonts", disabled: "" }),
    ...Object.entries(textFonts).map(([key, [label]]) => el("option", { value: key, text: label })),
  ]);
  const sizes = el("select", { "aria-label": "Font size", title: "Font size" });
  const color = el("input", { type: "color", "aria-label": "Text color", title: "Text color" });
  const emphasis = [
    ["bold", "Bold", "B"], ["italic", "Italic", "I"], ["underline", "Underline", "U"],
  ].map(([key, label, letter]) => [key, el("button", {
    type: "button", className: "secondary style-" + key, text: letter, title: label,
    "aria-label": label, "aria-pressed": "false",
  })]);
  tools.append(font, sizes, color, ...emphasis.map(([, button]) => button));

  let selected = null;
  let beforeInput = null;
  let composing = false;

  function paint(offsets) {
    editable.replaceChildren();
    editable.dataset.empty = String(!block.content);
    appendTextSpans(editable, block.content, textRuns(block), { defaults, unit });
    if (!block.content || block.content.endsWith("\n")) editable.append(document.createElement("br"));
    if (offsets) restoreSelection(editable, offsets);
  }

  function hideTools() {
    if (tools.matches(":popover-open")) tools.hidePopover();
  }

  function showTools() {
    if (tools.matches(":focus-within")) return;
    const range = currentRange();
    selected = offsetsOf(editable, range);
    if (composing || !selected || selected.start === selected.end) {
      hideTools();
      return;
    }

    const styles = textSegments(textRuns(block), selected.start, selected.end).map(({ style }) => ({ ...defaults, ...style }));
    const shared = key => styles.every(style => style[key] === styles[0][key]) ? styles[0][key] : null;
    font.value = shared("font") ?? "";
    color.value = shared("color") ?? styles[0].color;
    const chosen = shared("size");
    const options = new Set(Array.from({ length: 47 }, (_, index) => (70 + index * 5) / 100));
    if (chosen !== null) options.add(chosen);
    sizes.replaceChildren(el("option", { value: "", text: "Mixed sizes", disabled: "" }),
      ...[...options].sort((a, b) => a - b).map(value => el("option", { value, text: Math.round(value * 100) + "%" })));
    sizes.value = chosen ?? "";
    for (const [key, button] of emphasis) {
      const sharedValue = shared(key);
      button.setAttribute("aria-pressed", sharedValue === null ? "mixed" : String(sharedValue));
    }

    if (!tools.matches(":popover-open")) tools.showPopover();
    const rect = range.getBoundingClientRect();
    const left = rect.left + (rect.width - tools.offsetWidth) / 2;
    const top = rect.bottom + 7 + tools.offsetHeight <= innerHeight - 8
      ? rect.bottom + 7 : rect.top - tools.offsetHeight - 7;
    tools.style.left = bound(left, 8, Math.max(8, innerWidth - tools.offsetWidth - 8)) + "px";
    tools.style.top = bound(top, 8, Math.max(8, innerHeight - tools.offsetHeight - 8)) + "px";
  }

  function format(key, value) {
    if (!selected || selected.start >= selected.end || selected.end > block.content.length) return;
    const range = selected;
    formatTextRange(block, range.start, range.end, key, value);
    editable.focus({ preventScroll: true });
    paint(range);
    onChange();
    showTools();
  }

  font.addEventListener("change", () => format("font", font.value), events);
  sizes.addEventListener("change", () => format("size", Number(sizes.value)), events);
  color.addEventListener("change", () => format("color", color.value), events);
  for (const [key, button] of emphasis) {
    button.addEventListener("pointerdown", event => event.preventDefault(), events);
    button.addEventListener("click", () => format(key, button.getAttribute("aria-pressed") !== "true"), events);
  }
  tools.addEventListener("click", event => event.stopPropagation(), events);

  function insert(value) {
    const range = offsetsOf(editable, currentRange()) ?? { start: block.content.length, end: block.content.length };
    const clean = value.replace(/\r\n?/g, "\n").replace(/\0/g, "");
    const capacity = Math.max(0, textLimit - block.content.length + range.end - range.start);
    const inserted = clean.slice(0, capacity).replace(/[\uD800-\uDBFF]$/u, "");
    const changed = replaceBlockText(block, block.content.slice(0, range.start) + inserted + block.content.slice(range.end), range);
    const end = range.start + inserted.length;
    paint({ start: end, end });
    if (changed) onChange();
  }

  editable.addEventListener("beforeinput", event => {
    if (composing || event.isComposing) return;
    if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak") {
      event.preventDefault();
      insert("\n");
      return;
    }
    beforeInput = offsetsOf(editable, event.getTargetRanges?.()?.[0] ?? currentRange());
  }, events);
  editable.addEventListener("paste", event => {
    event.preventDefault();
    insert(event.clipboardData?.getData("text/plain") ?? "");
  }, events);
  editable.addEventListener("compositionstart", () => {
    beforeInput = offsetsOf(editable, currentRange());
    composing = true;
    hideTools();
  }, events);
  editable.addEventListener("compositionend", () => {
    composing = false;
    syncText();
  }, events);
  function syncText() {
    const value = limitText(editable.textContent);
    const range = offsetsOf(editable, currentRange());
    const styled = Boolean(block.textRuns?.length) || defaults.underline;
    if (replaceBlockText(block, value, beforeInput)) {
      if (styled || editable.textContent !== value || !value) paint(range);
      else editable.dataset.empty = "false";
      onChange();
    }
    beforeInput = null;
  }
  editable.addEventListener("input", event => {
    if (!composing && !event.isComposing) syncText();
  }, events);
  document.addEventListener("selectionchange", showTools, events);
  document.addEventListener("focusin", event => {
    if (!editable.contains(event.target) && !tools.contains(event.target)) close();
  }, events);

  function finishWithKey(event) {
    if (composing || event.isComposing || (event.key !== "Escape" && !(event.key === "Enter" && (event.ctrlKey || event.metaKey)))) return;
    event.preventDefault();
    event.stopPropagation();
    close();
    element.focus({ preventScroll: true });
  }
  editable.addEventListener("keydown", finishWithKey, events);
  tools.addEventListener("keydown", finishWithKey, events);

  function close() {
    if (controller.signal.aborted) return;
    if (composing) syncText();
    controller.abort();
    hideTools();
    tools.remove();
    editable.remove();
    element.classList.remove("is-editing-text");
    refreshBlock(element);
    onClose();
  }

  signal?.addEventListener("abort", close, { once: true, signal: controller.signal });
  element.closest(".detail").append(tools);
  element.classList.add("is-editing-text");
  element.append(editable);
  editable.focus({ preventScroll: true });
  paint({ start: block.content.length, end: block.content.length });
  return { close, focus: () => editable.focus({ preventScroll: true }) };
}
