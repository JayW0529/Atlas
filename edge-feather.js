import { viewRect } from "./view-geometry.js";

const paintedMasks = new WeakMap();
const coordinate = value => Number(value.toFixed(2));

export function featherMask(width, height, contour, amount, orb) {
  const deviation = coordinate(Math.min(amount / 2.3, Math.min(width, height) / 3));
  const padding = Math.ceil(deviation * 4);
  const points = contour.map(([x, y]) => [coordinate(x * width / 100), coordinate(y * height / 100)]);
  const clipped = orb && points.some(([x, y]) => Math.hypot(x - orb.x, y - orb.y) > orb.radius);
  const clip = clipped
    ? '<clipPath id="orb"><circle cx="' + coordinate(orb.x) + '" cy="' + coordinate(orb.y) + '" r="' + coordinate(orb.radius) + '"/></clipPath>'
    : "";
  const shape = '<polygon fill="white" fill-rule="evenodd" points="' + points.map(point => point.join(",")).join(" ") + '"/>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + coordinate(width) + '" height="' + coordinate(height) +
    '" viewBox="0 0 ' + coordinate(width) + ' ' + coordinate(height) + '">' +
    '<defs>' + clip + '<filter id="soft" filterUnits="userSpaceOnUse" x="' + -padding + '" y="' + -padding +
    '" width="' + coordinate(width + padding * 2) + '" height="' + coordinate(height + padding * 2) + '">' +
    '<feGaussianBlur in="SourceAlpha" stdDeviation="' + deviation + '"/>' +
    '<feComponentTransfer result="fade"><feFuncA type="linear" slope="2" intercept="-1"/></feComponentTransfer>' +
    '<feComposite in="fade" in2="SourceAlpha" operator="in"/></filter></defs>' +
    '<g filter="url(#soft)">' + (clipped ? '<g clip-path="url(#orb)">' + shape + '</g>' : shape) + '</g></svg>';
}

export function paintEdgeFeather(surface, contour, amount) {
  if (!amount) {
    if (paintedMasks.delete(surface)) surface.style.removeProperty("mask-image");
    return;
  }
  const bounds = viewRect(surface);
  const canvas = surface.closest(".detail-content");
  let orb;
  if (canvas) {
    const frame = viewRect(canvas);
    const inset = Number.parseFloat(getComputedStyle(canvas, "::before").left);
    if (Number.isFinite(inset)) {
      orb = {
        x: frame.left + frame.width / 2 - bounds.left,
        y: frame.top + frame.height / 2 - bounds.top,
        radius: Math.max(0, Math.min(frame.width, frame.height) / 2 - inset),
      };
    }
  }
  const mask = featherMask(bounds.width, bounds.height, contour, amount, orb);
  if (paintedMasks.get(surface) === mask) return;
  surface.style.maskImage = 'url("data:image/svg+xml,' + encodeURIComponent(mask) + '")';
  paintedMasks.set(surface, mask);
}

