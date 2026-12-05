const rectangle = [[0, 0], [100, 0], [100, 100], [0, 100]];
const diamond = [[50, 0], [100, 50], [50, 100], [0, 50]];
const hexagon = [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]];
const crescentCurves = [
  [39, -9, 4, 14, 4, 51], [4, 82, 32, 102, 61, 94], [77, 90, 92, 78, 97, 61],
  [80, 74, 54, 69, 43, 54], [30, 34, 39, 12, 57, 5], [64, 2, 71, 2, 76, 5],
];
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function arc(x, y, rx, ry, from, degrees, segments) {
  return Array.from({ length: segments + 1 }, (_, index) => {
    const angle = (from + degrees * index / segments) * Math.PI / 180;
    return [x + rx * Math.cos(angle), y + ry * Math.sin(angle)];
  });
}

function makeCrescent() {
  const points = [[76, 5]];
  for (const [ax, ay, bx, by, x, y] of crescentCurves) {
    const [sx, sy] = points.at(-1);
    for (let i = 1; i <= 12; i++) {
      const step = i / 12;
      const left = 1 - step;
      points.push([
        left ** 3 * sx + 3 * left ** 2 * step * ax + 3 * left * step ** 2 * bx + step ** 3 * x,
        left ** 3 * sy + 3 * left ** 2 * step * ay + 3 * left * step ** 2 * by + step ** 3 * y,
      ]);
    }
  }
  return points;
}

const contours = {
  rectangle, diamond, hexagon, crescent: makeCrescent(),
  ellipse: arc(50, 50, 50, 50, 0, 360, 72),
  rounded: [
    ...arc(83, 17, 17, 17, -90, 90, 12), ...arc(83, 83, 17, 17, 0, 90, 12),
    ...arc(17, 83, 17, 17, 90, 90, 12), ...arc(17, 17, 17, 17, 180, 90, 12),
  ],
};

export function contourFor(shape, width, height, customPoints) {
  if (shape === "custom") return customPoints ?? rectangle;
  if (shape === "circle") {
    const radius = Math.min(width, height) / 2;
    return arc(50, 50, radius / width * 100, radius / height * 100, 0, 360, 72);
  }
  return contours[shape] ?? rectangle;
}

function intervalsAt(points, y) {
  const hits = [];
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    if ((ay <= y && y < by) || (by <= y && y < ay)) {
      hits.push(ax + (y - ay) * (bx - ax) / (by - ay));
    }
  }
  hits.sort((a, b) => a - b);
  return hits.flatMap((x, i) => (i % 2 === 0 && i + 1 < hits.length) ? [[x, hits[i + 1]]] : []);
}

function bandInterval(points, top, bottom) {
  const epsilon = Math.min(.01, (bottom - top) / 5);
  const probes = [top + epsilon, bottom - epsilon];
  for (const [, y] of points) {
    if (y > top + epsilon && y < bottom - epsilon) probes.push(y - epsilon, y + epsilon);
  }
  let intersections = intervalsAt(points, probes[0]);
  for (const y of probes.slice(1)) {
    const slices = intervalsAt(points, y);
    intersections = intersections.flatMap(([a, b]) => slices.flatMap(([c, d]) => {
      const left = Math.max(a, c);
      const right = Math.min(b, d);
      return right > left ? [[left, right]] : [];
    }));
    if (!intersections.length) return null;
  }
  return intersections.reduce((best, span) => !best || span[1] - span[0] > best[1] - best[0] ? span : best, null);
}

function lineEnd(chars, start, width, measure) {
  let low = start;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(chars.slice(start, mid).join("").trimEnd()) <= width) low = mid;
    else high = mid - 1;
  }
  if (low === start || low === chars.length || /^\s$/u.test(chars[low])) return low;
  for (let end = low - 1; end > start; end--) {
    if (/^\s$/u.test(chars[end])) return end;
  }
  return low;
}

export function flowText(content, contour, width, height, { fontSize, outlineWidth, makeMeasure }) {
  const points = contour.map(([x, y]) => [x / 100 * width, y / 100 * height]);
  const paragraphs = content.replace(/\r\n?/g, "\n").split("\n").map(line =>
    Array.from(graphemes.segment(line), item => item.segment));
  const minY = Math.min(...points.map(point => point[1]));
  const maxY = Math.max(...points.map(point => point[1]));
  function atSize(size) {
    const measure = makeMeasure(size);
    const rows = [];
    const lineHeight = size * 1.36;
    const margin = outlineWidth / 2 + Math.min(8, size * .28);
    let index = 0;
    let start = 0;
    for (let top = minY + margin; top + lineHeight <= maxY - margin && index < paragraphs.length; top += lineHeight) {
      const span = bandInterval(points, top, top + lineHeight);
      if (!span) continue;
      const left = span[0] + margin;
      const room = span[1] - margin - left;
      if (room < size * 1.3) continue;
      const chars = paragraphs[index];
      const end = lineEnd(chars, start, room, measure);
      if (end === start && start < chars.length) continue;
      rows.push({ text: chars.slice(start, end).join("").trimEnd(), x: left, y: top, width: room });
      start = end;
      while (start < chars.length && /^\s$/u.test(chars[start])) start++;
      if (start === chars.length) {
        index++;
        start = 0;
      }
    }
    return { rows, size, lineHeight, complete: index === paragraphs.length };
  }

  const ideal = atSize(fontSize);
  if (ideal.complete) return ideal;
  let lower = Math.min(.16, fontSize);
  let upper = fontSize;
  let best = atSize(lower);
  for (let i = 0; i < 10; i++) {
    const attempt = atSize((lower + upper) / 2);
    if (attempt.complete) {
      best = attempt;
      lower = attempt.size;
    } else {
      upper = attempt.size;
    }
  }
  return best;
}
