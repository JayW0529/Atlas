import { bound, el } from "./model.js";
import { editTextFlow, refreshBlock } from "./appearance.js";
import {
  blockTextDefaults, formatTextRange,
  limitText, replaceBlockText, textFonts, textLimit, textRuns, textSegments,
} from "./text-runs.js";

function offsetsOf(editable, range) {
  if (!range || !editable.contains(range.startContainer) || !editable.contains(range.endContainer)) return null;
  const prefix = document.createRange();
  prefix.setStart(editable, 0);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  prefix.setEnd(range.endContainer, range.endOffset);
  return { start, end: prefix.toString().length };
}

function currentRange() {
  const selection = document.getSelection();
  return selection?.rangeCount ? selection.getRangeAt(0) : null;
}

function boundaryAt(root, offset) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const gap = node.parentElement.classList.contains("inline-text-gap");
    if (offset < node.length || (offset === node.length && !gap)) return [node, offset];
    offset -= node.length;
    node = walker.nextNode();
  }
  const line = root.lastElementChild;
  if (!line?.classList.contains("shape-line")) return [root, root.childNodes.length];
  const end = line.childNodes.length - (line.lastChild?.nodeName === "BR" ? 1 : 0);
  return [line, end];
}

function selectionOffsets(editable) {
  const range = currentRange();
  const offsets = offsetsOf(editable, range);
  if (!offsets) return null;
  const selection = document.getSelection();
  return { ...offsets, backwards: !range.collapsed &&
    selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset };
}

function restoreSelection(editable, { start, end, backwards }) {
  const selection = document.getSelection();
  const first = boundaryAt(editable, start);
  const last = boundaryAt(editable, end);
  selection.setBaseAndExtent(...(backwards ? last : first), ...(backwards ? first : last));
}

export function openInlineText(element, block, { onChange, onClose, signal, point }) {
  const controller = new AbortController();
  const events = { signal: controller.signal };
  const editable = element.querySelector(".shape-lines");
  const source = element.querySelector(".shape-source");
  const defaults = blockTextDefaults(block);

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
  let compositionText = "";
  let pointerSelecting = false;

  let nextSelection;
  const undo = [];
  const redo = [];

  const reflow = editTextFlow(element, draw => {
    if (composing) return;
    const offsets = nextSelection ?? selectionOffsets(editable);
    draw();
    if (offsets) restoreSelection(editable, offsets);
  }, controller.signal);

  function paint(offsets) {
    nextSelection = offsets;
    reflow();
    nextSelection = null;
  }

  function snapshot(offsets = selectionOffsets(editable)) {
    return { content: block.content, runs: block.textRuns, offsets };
  }

  function remember(previous) {
    undo.push(previous);
    if (undo.length > 60) undo.shift();
    redo.length = 0;
  }

  function restoreHistory(older) {
    const from = older ? undo : redo;
    if (!from.length) return;
    const previous = from.pop();
    (older ? redo : undo).push(snapshot());
    block.content = previous.content;
    if (previous.runs) block.textRuns = previous.runs;
    else delete block.textRuns;
    paint(previous.offsets);
    onChange();
    showTools();
  }

  function hideTools() {
    if (tools.matches(":popover-open")) tools.hidePopover();
  }

  function showTools() {
    if (pointerSelecting || tools.matches(":focus-within")) return;
    const range = currentRange();
    selected = selectionOffsets(editable);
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
    remember(snapshot(range));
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

  function insert(value, range = selectionOffsets(editable) ?? { start: block.content.length, end: block.content.length }, previousSelection) {
    const clean = value.replace(/\r\n?/g, "\n").replace(/\0/g, "");
    const capacity = Math.max(0, textLimit - block.content.length + range.end - range.start);
    const inserted = clean.slice(0, capacity).replace(/[\uD800-\uDBFF]$/u, "");
    const previous = snapshot(previousSelection);
    const changed = replaceBlockText(block, block.content.slice(0, range.start) + inserted + block.content.slice(range.end), range);
    const end = range.start + inserted.length;
    if (changed) remember(previous);
    paint({ start: end, end });
    if (changed) onChange();
  }

  editable.addEventListener("beforeinput", event => {
    if (composing || event.isComposing) return;
    const type = event.inputType;
    const range = offsetsOf(editable, event.getTargetRanges?.()[0]) ?? selectionOffsets(editable);
    beforeInput = range;
    if (!event.cancelable) return;

    if (type === "historyUndo" || type === "historyRedo") {
      event.preventDefault();
      restoreHistory(type === "historyUndo");
      beforeInput = null;
      return;
    }
    if (type === "insertParagraph" || type === "insertLineBreak") {
      event.preventDefault();
      insert("\n", range ?? undefined);
    } else if ((type === "insertText" || type === "insertReplacementText") && event.data !== null) {
      event.preventDefault();
      insert(event.data, range ?? undefined);
    } else if (type.startsWith("delete") && range && range.start !== range.end) {
      event.preventDefault();
      insert("", range);
    }
    if (event.defaultPrevented) beforeInput = null;
  }, events);
  editable.addEventListener("paste", event => {
    event.preventDefault();
    insert(event.clipboardData?.getData("text/plain") ?? "");
  }, events);
  for (const type of ["copy", "cut"]) {
    editable.addEventListener(type, event => {
      const range = selectionOffsets(editable);
      if (!range || range.start === range.end || !event.clipboardData) return;
      event.preventDefault();
      event.clipboardData.setData("text/plain", block.content.slice(range.start, range.end));
      if (type === "cut") insert("", range);
    }, events);
  }
  editable.addEventListener("compositionstart", () => {
    beforeInput = selectionOffsets(editable);
    composing = true;
    compositionText = "";
    hideTools();
  }, events);
  editable.addEventListener("compositionupdate", event => {
    compositionText = event.data;
  }, events);
  function finishComposition(value) {
    const range = beforeInput;
    beforeInput = null;
    composing = false;
    // Native composition can move DOM nodes across the positioned rows. Commit to the original text range.
    if (value) insert(value, range ?? undefined, range);
    else paint(range);
  }
  editable.addEventListener("compositionend", event => finishComposition(event.data), events);
  function syncText() {
    const value = limitText(editable.textContent);
    const previous = snapshot(beforeInput);
    const range = selectionOffsets(editable);
    const changed = replaceBlockText(block, value, beforeInput);
    if (changed) remember(previous);
    paint(range);
    if (changed) onChange();
    beforeInput = null;
  }
  editable.addEventListener("input", event => {
    if (!composing && !event.isComposing) syncText();
  }, events);
  editable.addEventListener("keydown", event => {
    if (composing || event.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    restoreHistory(key === "z" && !event.shiftKey);
  }, events);
  editable.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    pointerSelecting = true;
    hideTools();
  }, events);
  function finishSelection() {
    if (!pointerSelecting) return;
    pointerSelecting = false;
    requestAnimationFrame(() => {
      if (!controller.signal.aborted) showTools();
    });
  }
  document.addEventListener("pointerup", finishSelection, events);
  document.addEventListener("pointercancel", finishSelection, events);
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
    if (composing) finishComposition(compositionText);
    controller.abort();
    hideTools();
    tools.remove();
    editable.classList.remove("inline-text");
    for (const attribute of ["contenteditable", "role", "aria-label", "aria-multiline"]) editable.removeAttribute(attribute);
    editable.setAttribute("aria-hidden", "true");
    source.removeAttribute("aria-hidden");
    element.classList.remove("is-editing-text");
    refreshBlock(element);
    onClose();
  }

  signal?.addEventListener("abort", close, { once: true, signal: controller.signal });
  element.closest(".detail").append(tools);
  element.classList.add("is-editing-text");
  editable.classList.add("inline-text");
  editable.setAttribute("contenteditable", "plaintext-only");
  editable.setAttribute("role", "textbox");
  editable.setAttribute("aria-label", "Edit text in box");
  editable.setAttribute("aria-multiline", "true");
  editable.removeAttribute("aria-hidden");
  source.setAttribute("aria-hidden", "true");
  paint();
  editable.focus({ preventScroll: true });
  const caret = point && document.caretPositionFromPoint?.(point.x, point.y);
  if (caret && editable.contains(caret.offsetNode)) {
    document.getSelection().collapse(caret.offsetNode, caret.offset);
  } else {
    restoreSelection(editable, { start: block.content.length, end: block.content.length });
  }
  return { close, focus: () => editable.focus({ preventScroll: true }) };
}
