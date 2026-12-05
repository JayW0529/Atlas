import { viewRect } from "./view-geometry.js";

export function measureBodies(container) {
  return new Map([...container.querySelectorAll("[data-orbit-key]")].map(body =>
    [body.dataset.orbitKey, { body, rect: viewRect(body) }]));
}

function center(rect) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function transform(x, y, scale) {
  return "translate(" + x + "px, " + y + "px) scale(" + scale + ")";
}

// Matched planets start at their last visible rectangle, including their size.
export function animateOrbitBodies(container, oldBodies, newBodies, fromRect, toRect, timing, entering) {
  const from = center(fromRect);
  const to = center(toRect);
  const ghosts = document.createElement("div");
  ghosts.className = "orbit-ghosts";
  ghosts.setAttribute("aria-hidden", "true");
  ghosts.inert = true;
  const animations = [];
  for (const [key, { body, rect }] of newBodies) {
    const destination = center(rect);
    const previous = oldBodies.get(key)?.rect;
    if (previous) {
      const origin = center(previous);
      animations.push(body.animate([
        { transform: transform(origin.x - destination.x, origin.y - destination.y, previous.width / rect.width) },
        { transform: transform(0, 0, 1) },
      ], timing));
    } else {
      const start = entering ? from : to;
      const travel = entering ? .62 : -.28;
      animations.push(body.animate([
        { transform: transform((start.x - destination.x) * travel, (start.y - destination.y) * travel, entering ? .64 : 1.1), opacity: 0 },
        { transform: transform(0, 0, 1), opacity: 1 },
      ], timing));
    }
  }
  for (const [key, { body, rect }] of oldBodies) {
    if (newBodies.has(key)) continue;
    const ghost = body.cloneNode(true);
    ghost.removeAttribute("data-page");
    ghost.removeAttribute("data-orbit-key");
    Object.assign(ghost.style, {
      left: rect.left + "px", top: rect.top + "px",
      width: rect.width + "px", height: rect.height + "px",
      translate: "none",
    });
    ghosts.append(ghost);
    const origin = center(rect);
    const drift = entering ? .52 : .18;
    animations.push(ghost.animate([
      { transform: transform(0, 0, 1), opacity: 1 },
      { transform: transform((origin.x - from.x) * drift + (to.x - from.x) * .34,
        (origin.y - from.y) * drift + (to.y - from.y) * .34, entering ? 1.15 : .72), opacity: 0 },
    ], timing));
  }
  container.append(ghosts);
  return { ghosts, animations };
}
