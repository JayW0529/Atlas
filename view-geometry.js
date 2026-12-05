const rotated = () => document.body.classList.contains("is-landscape-fallback");

export function viewSize() {
  return rotated() ? { width: innerHeight, height: innerWidth } : { width: innerWidth, height: innerHeight };
}

export function viewPoint({ clientX, clientY }) {
  return rotated() ? { x: clientY, y: innerWidth - clientX } : { x: clientX, y: clientY };
}

export function viewRect(element) {
  const rect = element.getBoundingClientRect();
  if (!rotated()) return rect;
  return new DOMRect(rect.top, innerWidth - rect.right, rect.height, rect.width);
}

export function orbitAxes({ width, height }, spacing, center, satellite) {
  const clearance = (center + satellite) / 2 + 12;
  const y = Math.max(25, Math.min(Math.max(clearance, height * .40 * spacing), (height - satellite - 34) / 2));
  const spread = Math.min(y * .60, Math.max(0, width - height * 1.35) * .25);
  const x = Math.max(25, Math.min(y + spread, (width - satellite - 28) / 2));
  return { x, y };
}
