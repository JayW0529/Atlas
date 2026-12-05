export const textFonts = {
  segoe: ["Segoe UI", '"Segoe UI", system-ui, sans-serif'],
  arial: ["Arial", "Arial, sans-serif"],
  verdana: ["Verdana", "Verdana, sans-serif"],
  trebuchet: ["Trebuchet MS", '"Trebuchet MS", sans-serif'],
  georgia: ["Georgia", "Georgia, serif"],
  times: ["Times New Roman", '"Times New Roman", serif'],
  palatino: ["Palatino Linotype", '"Palatino Linotype", Palatino, serif'],
  courier: ["Courier New", '"Courier New", monospace'],
};

export const lineSpacings = { 1: "Single", 1.5: "1.5 lines", 2: "Double" };
export const baseLineHeight = 1.36;
export const textLimit = 3600;

const keys = ["font", "color", "bold", "italic", "underline", "size"];
const defaultStyle = { font: "segoe", color: "#f1eafa", bold: false, italic: false, underline: false, size: 1 };

function checkedStyle(style) {
  const clean = {};
  if (Object.hasOwn(textFonts, style.font)) clean.font = style.font;
  if (typeof style.color === "string" && /^#[a-f0-9]{6}$/i.test(style.color)) clean.color = style.color.toLowerCase();
  for (const key of ["bold", "italic", "underline"]) {
    if (typeof style[key] === "boolean") clean[key] = style[key];
  }
  if (Number.isFinite(style.size) && style.size >= .7 && style.size <= 3) clean.size = style.size;
  return clean;
}

export function blockTextDefaults(block) {
  return { ...defaultStyle, ...checkedStyle({ ...block.textStyle, size: block.size }) };
}

export function blockLineSpacing(block) {
  return Object.hasOwn(lineSpacings, block.lineSpacing) ? Number(block.lineSpacing) : 1;
}

function appendRun(runs, start, end, style) {
  if (start >= end || !keys.some(key => style[key] !== undefined)) return;
  const last = runs.at(-1);
  if (last?.end === start && keys.every(key => last.style[key] === style[key])) last.end = end;
  else runs.push({ start, end, style });
}

export function textRuns(block) {
  const normalized = [];
  if (!Array.isArray(block.textRuns)) return normalized;
  const length = block.content.length;
  let previousEnd = 0;
  for (const run of block.textRuns.slice(0, textLimit)) {
    if (!run || !Number.isInteger(run.start) || !Number.isInteger(run.end) ||
        run.start < previousEnd || run.end <= run.start || run.end > length || !run.style) continue;
    appendRun(normalized, run.start, run.end, checkedStyle(run.style));
    previousEnd = run.end;
  }
  return normalized;
}

export function textSegments(runs, start, end) {
  let low = 0;
  let high = runs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (runs[mid].end <= start) low = mid + 1;
    else high = mid;
  }
  const pieces = [];
  let cursor = start;
  for (let index = low; index < runs.length && runs[index].start < end; index++) {
    const run = runs[index];
    if (cursor < run.start) pieces.push({ start: cursor, end: run.start, style: {} });
    cursor = Math.min(run.end, end);
    pieces.push({ start: Math.max(run.start, start), end: cursor, style: run.style });
  }
  if (cursor < end) pieces.push({ start: cursor, end, style: {} });
  return pieces;
}

function saveRuns(block, runs) {
  if (runs.length) block.textRuns = runs;
  else delete block.textRuns;
}

export function formatTextRange(block, start, end, key, value) {
  const existing = textRuns(block);
  const next = [];
  for (const part of textSegments(existing, 0, block.content.length)) {
    appendRun(next, part.start, Math.min(part.end, start), part.style);
    appendRun(next, Math.max(start, part.start), Math.min(end, part.end), { ...part.style, [key]: value });
    appendRun(next, Math.max(end, part.start), part.end, part.style);
  }
  saveRuns(block, next);
}

export function changeTextDefault(block, key, value) {
  const previous = blockTextDefaults(block)[key];
  if (previous === value) return;
  const next = [];
  for (const part of textSegments(textRuns(block), 0, block.content.length)) {
    // Existing text keeps its prior appearance when the typing default changes.
    const style = { ...part.style, [key]: part.style[key] ?? previous };
    if (style[key] === value) delete style[key];
    appendRun(next, part.start, part.end, style);
  }
  saveRuns(block, next);
  if (key === "size") block.size = value;
  else (block.textStyle ??= {})[key] = value;
}

export function limitText(content) {
  if (content.length <= textLimit) return content;
  return content.slice(0, textLimit).replace(/[\uD800-\uDBFF]$/u, "");
}

export function replaceBlockText(block, content, hint) {
  const before = block.content;
  if (before === content) return false;
  const existing = textRuns(block);
  let start = 0;
  let end = before.length;
  const shift = content.length - before.length;
  if (hint && hint.end + shift >= hint.start &&
      before.slice(0, hint.start) === content.slice(0, hint.start) &&
      before.slice(hint.end) === content.slice(hint.end + shift)) {
    ({ start, end } = hint);
  } else {
    const shared = Math.min(before.length, content.length);
    while (start < shared && before[start] === content[start]) start++;
    while (end > start && end + shift > start && before[end - 1] === content[end + shift - 1]) end--;
  }
  const next = [];
  for (const run of existing) {
    appendRun(next, run.start, Math.min(run.end, start), run.style);
    appendRun(next, Math.max(run.start, end) + shift, run.end + shift, run.style);
  }
  block.content = content;
  saveRuns(block, next);
  return true;
}
