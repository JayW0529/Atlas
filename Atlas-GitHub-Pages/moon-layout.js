const gap = 6;

function clearance(x, y, limit, occupied, radius) {
  let space = Math.min(limit.x - Math.abs(x), limit.y - Math.abs(y));
  for (const body of occupied) {
    space = Math.min(space, Math.hypot(x - body.x, y - body.y) - body.diameter / 2 - radius - gap);
  }
  return space;
}

export function placeMoon(target, parent, occupied, limit, previous) {
  const radius = target.diameter / 2;
  const fixed = clearance(target.x, target.y, limit, occupied, radius) >= 0;
  if (fixed && !previous?.adjusted) return target;

  let { x, y } = target;
  const step = Math.max(3, radius * .24);
  const priorSpace = previous ? clearance(previous.x, previous.y, limit, occupied, radius) : -Infinity;
  if (previous) {
    const dx = x - previous.x;
    const dy = y - previous.y;
    const distance = Math.hypot(dx, dy);
    if (distance > step) {
      x = previous.x + dx * step / distance;
      y = previous.y + dy * step / distance;
    }
  }
  const restrict = (value, max) => Math.max(-max, Math.min(max, value));
  for (let pass = 0; pass < 4; pass++) {
    x = restrict(x, limit.x);
    y = restrict(y, limit.y);
    for (const body of occupied) {
      const stop = body.diameter / 2 + radius + gap;
      const dx = x - body.x;
      const dy = y - body.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= stop) continue;
      const angle = distance ? Math.atan2(dy, dx) : target.angle;
      x = body.x + Math.cos(angle) * (stop + .1);
      y = body.y + Math.sin(angle) * (stop + .1);
    }
    if (clearance(x, y, limit, occupied, radius) >= 0) {
      if (priorSpace < -gap || Math.hypot(x - previous.x, y - previous.y) <= step * 1.5) {
        return { ...target, x, y, adjusted: Math.hypot(x - target.x, y - target.y) > .1 };
      }
      break;
    }
  }

  // When already on a clear side, take a short step along it instead of jumping across an obstacle.
  if (priorSpace >= -gap && Math.abs(previous.x) <= limit.x && Math.abs(previous.y) <= limit.y) {
    let best = { x: previous.x, y: previous.y };
    let remaining = priorSpace >= 0 ? Math.hypot(target.x - best.x, target.y - best.y) : Infinity;
    const bearing = Math.atan2(target.y - previous.y, target.x - previous.x);
    for (let turn = 0; turn < 24; turn++) {
      const angle = bearing + turn * Math.PI / 12;
      const x = previous.x + Math.cos(angle) * step;
      const y = previous.y + Math.sin(angle) * step;
      const distance = Math.hypot(target.x - x, target.y - y);
      if (distance < remaining && clearance(x, y, limit, occupied, radius) >= 0) {
        best = { x, y };
        remaining = distance;
      }
    }
    return { ...target, ...best, adjusted: remaining > .1 };
  }

  // A tight corner can block a direct detour. Find the closest clear position around the parent.
  const reach = Math.hypot(target.x - parent.x, target.y - parent.y);
  const aim = previous ?? target;
  let best;
  for (const distance of [reach, reach + 14, Math.max((parent.diameter + target.diameter) / 2 + gap, reach - 14)]) {
    for (let turn = 0; turn < 36; turn++) {
      const angle = target.angle + turn * Math.PI / 18;
      const x = restrict(parent.x + Math.cos(angle) * distance, limit.x);
      const y = restrict(parent.y + Math.sin(angle) * distance, limit.y);
      const space = clearance(x, y, limit, occupied, radius);
      const travel = Math.hypot(x - aim.x, y - aim.y);
      if (!best || (space >= 0 && (best.space < 0 || travel < best.travel)) ||
          (space < 0 && best.space < 0 && space > best.space)) best = { x, y, space, travel };
    }
  }
  return { ...target, x: best.x, y: best.y, adjusted: true };
}
