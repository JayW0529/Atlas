import { baseLineHeight } from "./text-runs.js";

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

export function circleBand(circle, top, bottom) {
  const farthest = Math.max(Math.abs(top - circle.y), Math.abs(bottom - circle.y));
  if (farthest >= circle.radius) return null;
  const span = Math.sqrt(circle.radius ** 2 - farthest ** 2);
  return [circle.x - span, circle.x + span];
}

function bandInterval(points, top, bottom, circle) {
  const clip = circle && circleBand(circle, top, bottom);
  if (circle && !clip) return null;
  const epsilon = Math.min(.01, (bottom - top) / 5);
  const probes = [top + epsilon, bottom - epsilon];
  for (const [, y] of points) {
    if (y > top + epsilon && y < bottom - epsilon) probes.push(y - epsilon, y + epsilon);
  }
  let intersections = intervalsAt(points, probes[0]);
  if (clip) intersections = intersections.map(([a, b]) => [Math.max(a, clip[0]), Math.min(b, clip[1])]).filter(([a, b]) => a < b);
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

function lineRange(paragraph, start, end) {
  const from = paragraph.offset + paragraph.indices[start];
  const length = paragraph.text.slice(paragraph.indices[start], paragraph.indices[end]).trimEnd().length;
  return { start: from, end: from + length };
}

function lineEnd(paragraph, start, width, measure) {
  let low = start;
  let high = paragraph.chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const range = lineRange(paragraph, start, mid);
    if (measure(range.start, range.end) <= width) low = mid;
    else high = mid - 1;
  }
  if (low === start || low === paragraph.chars.length || /^\s$/u.test(paragraph.chars[low])) return low;
  for (let end = low - 1; end > start; end--) {
    if (/^\s$/u.test(paragraph.chars[end])) return end;
  }
  return low;
}

function paragraphsOf(content) {
  const parts = content.split(/(\r\n?|\n)/);
  const paragraphs = [];
  let offset = 0;
  for (let index = 0; index < parts.length; index += 2) {
    const text = parts[index];
    const segments = Array.from(graphemes.segment(text));
    paragraphs.push({
      text, offset, chars: segments.map(item => item.segment),
      indices: [...segments.map(item => item.index), text.length],
    });
    offset += text.length + (parts[index + 1]?.length ?? 0);
  }
  return paragraphs;
}

export function flowText(content, contour, width, height, {
  fontSize, minimumScale, outlineWidth, lineSpacing = 1, circle, makeMeasure, lineScale,
}) {
  const points = contour.map(([x, y]) => [x / 100 * width, y / 100 * height]);
  const paragraphs = paragraphsOf(content);
  const minY = Math.max(0, circle ? circle.y - circle.radius : 0, Math.min(...points.map(point => point[1])));
  const maxY = Math.min(height, circle ? circle.y + circle.radius : height, Math.max(...points.map(point => point[1])));

  if (circle) {
    const dx = Math.max(0, -circle.x, circle.x - width);
    const dy = Math.max(0, -circle.y, circle.y - height);
    if (Math.hypot(dx, dy) >= circle.radius) return { rows: [], size: fontSize, complete: false };
  }

  function atSize(size) {
    const measure = makeMeasure(size);
    const rows = [];
    const nominalHeight = size * baseLineHeight * minimumScale;
    const margin = outlineWidth / 2 + Math.min(8, size * .28);
    let index = 0;
    let start = 0;
    let top = minY + margin;
    while (top + nominalHeight <= maxY - margin && index < paragraphs.length) {
      const paragraph = paragraphs[index];
      let rowHeight = nominalHeight;
      let row;
      while (top + rowHeight <= maxY - margin) {
        const span = bandInterval(points, top, top + rowHeight, circle);
        if (!span) break;
        const left = span[0] + margin;
        const room = span[1] - margin - left;
        if (room < size * .8) break;
        const end = lineEnd(paragraph, start, room, measure);
        if (end === start && start < paragraph.chars.length) break;
        const range = lineRange(paragraph, start, end);
        const needed = size * baseLineHeight * lineScale(range.start, range.end);
        if (needed > rowHeight) {
          rowHeight = needed;
          continue;
        }
        row = { ...range, x: left, y: top, width: room, height: rowHeight, next: end };
        break;
      }
      if (!row) {
        top += nominalHeight * .5;
        continue;
      }
      rows.push(row);
      top += rowHeight * lineSpacing;
      start = row.next;
      while (start < paragraph.chars.length && /^\s$/u.test(paragraph.chars[start])) start++;
      if (start === paragraph.chars.length) {
        index++;
        start = 0;
      }
    }
    return { rows, size, complete: index === paragraphs.length };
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
