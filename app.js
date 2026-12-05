import { playWarpIntro } from "./warp-intro.js";
import { ROOT, bound, childrenOf, controls, defaultOrbitRadius, defaults, el, getThemes, icon, initialState, newPage, orbitSpeedRange } from "./model.js";
import { attachEditor, makeSlide } from "./editor.js";
import { makeOrbitLabel, orbitCaption, refreshBlock } from "./appearance.js";
import { createEffects, setCursorColor } from "./effects.js";
import { drawOrbitTracks } from "./orbit-tracks.js";
import { animateOrbitBodies, measureBodies } from "./orbit-motion.js";
import { configuredOrbitTrack, dragOrbitTrack, sharedOrbitDistances } from "./orbit-paths.js";
import { orbitAxes, viewPoint, viewRect, viewSize } from "./view-geometry.js";
import { placeMoon } from "./moon-layout.js";
import { requestAtlas } from "./api.js";
import { addGalaxyStars } from "./galaxy-stars.js";

const byId = id => document.getElementById(id);
const satelliteViewCaption = "Satellite View";
const ui = Object.fromEntries([
  "universe", "orbit-map", "orbit-tracks", "bodies", "detail", "back", "settings", "settings-dialog",
  "admin-tools", "admin-status", "done-editing", "toast", "image-link-dialog",
].map(id => [id, byId(id)]));
ui.back.append(icon("collapse"));
ui.settings.append(icon("settings"));
const websiteConfirm = byId("image-link-confirm");
websiteConfirm.addEventListener("click", () => ui["image-link-dialog"].close());

let state = structuredClone(initialState);
let revision = "seed";
let centerId = ROOT;
let detailId = null;
let previewSettings = null;
let previewOrbitTracks = null;
let signedIn = false;
let editing = false;
let detailEvents;
let orbits = [];
let orbitSize = viewSize();
let geometry = { x: 0, y: 0, centerDiameter: 0, maxSatellite: 0 };
let homeGeometry = geometry;
let sceneTime = 0;
let orbitTime = 0;
let moonTime = 0;
const trackPhases = new WeakMap();
let previousFrame = 0;
let changeVersion = 0;
let savedVersion = 0;
let writeTimer, pendingWrite, toastTimer;
const uploads = new Set();
const currentSettings = () => previewSettings ?? state.settings;
const findPage = id => state.pages.find(page => page.id === id);
const hasChildren = id => state.pages.some(page => page.parent === id);
const mayAdd = id => id === ROOT || findPage(id)?.parent === ROOT;
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
const isMoving = () => !motionPreference.matches;
const effects = createEffects(byId("deep-sky"), byId("sky"), byId("pointer-sky"), currentSettings, isMoving);
const skyLayers = [document.querySelector(".galaxy"), byId("deep-sky"), byId("sky")];
addGalaxyStars(skyLayers[0]);
const cameraDuration = 640;
const cameraEasing = "cubic-bezier(.24,.66,.30,1)";
const neutralCamera = "translate(0px, 0px) scale(1)";
let orbitSky = neutralCamera;
let sceneAnimations = [];
let activeSlider = null;
let orbitDrag = null;
let changingView = false;
let satelliteView = false;
let ownsFullscreen = false;
let viewportRequest = false;

function showToast(message) {
  ui.toast.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ui.toast.textContent = ""; }, 3700);
}

async function api(path, options = {}) {
  let response;
  try {
    response = await requestAtlas(path, options);
  } catch {
    throw new Error("Atlas could not be reached. Please try again.");
  }
  const result = await response.json().catch(() => null);
  if (!result || !response.ok) {
    if (response.status === 401) signedIn = false;
    throw new Error(result?.error ?? "Atlas could not complete this request.");
  }
  return result;
}

function changePending() {
  changeVersion++;
  ui["admin-status"].textContent = "Unsaved changes";
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => persist().catch(() => {}), 1500);
}

function trackUpload(task) {
  uploads.add(task);
  task.then(error => { if (error) showToast(error); }).finally(() => uploads.delete(task));
}

async function persist() {
  clearTimeout(writeTimer);
  if (pendingWrite) {
    await pendingWrite;
    return persist();
  }
  if (savedVersion === changeVersion) return;
  const version = changeVersion;
  const snapshot = structuredClone(state);
  ui["admin-status"].textContent = "Saving…";
  pendingWrite = api("state", { method: "PUT", body: { state: snapshot, revision } }).then(result => {
    revision = result.revision;
    savedVersion = version;
    ui["admin-status"].textContent = "Changes saved";
  }).catch(error => {
    ui["admin-status"].textContent = error.message;
    throw error;
  }).finally(() => { pendingWrite = null; });
  await pendingWrite;
  if (savedVersion !== changeVersion) return persist();
}

function ellipsePoint(angle, radius) {
  return [Math.cos(angle) * geometry.x * radius, Math.sin(angle) * geometry.y * radius];
}

function orbitTrackFor(page, distance) {
  if (!page) return null;
  const preview = previewOrbitTracks?.centerId === page.parent ? previewOrbitTracks : null;
  const tracks = preview ? preview.tracks.values() : findPage(page.parent)?.orbitTracks ?? [];
  const dragging = orbitDrag?.moving && orbitDrag.page === page;
  return preview?.members.get(page.id) ?? configuredOrbitTrack(distance, tracks, !dragging);
}

function orbitPhase(track, moon) {
  return trackPhases.get(track) ?? (moon ? moonTime : orbitTime);
}

function defaultBodySize(page) {
  return page.parent === ROOT ? defaults.satelliteSize : defaults.moonSize;
}

function calculateGeometry() {
  const settings = currentSettings();
  const { width, height } = orbitSize;
  const mobile = width < 581;
  const root = findPage(ROOT);
  const center = findPage(centerId);
  const baseline = mobile ? bound(width * .34, 78, 164) : bound(Math.min(width * .173, height * .33), 100, 247);
  const primary = childrenOf(state, ROOT);
  const primarySizes = primary.map(page => page.size ?? defaultBodySize(page));
  const largestPrimaryScale = Math.max(0, ...primarySizes);
  const heightLimit = Math.max(30, (height - 40) / (1 + 2 * Math.max(.39, largestPrimaryScale)));
  const rootDiameter = Math.min(baseline * settings.starSize, heightLimit);
  const centerDiameter = center === root ? rootDiameter : rootDiameter * primarySizes[primary.indexOf(center)] * 1.32;
  let maxSatellite = 0;
  for (const orbit of orbits) {
    orbit.track = orbitTrackFor(orbit.page, requestedDistance(orbit));
    const scale = orbit.page ? orbit.page.size ?? defaultBodySize(orbit.page) : .39;
    orbit.diameter = centerDiameter * scale;
    orbit.element.style.setProperty("--diameter", orbit.diameter + "px");
    maxSatellite = Math.max(maxSatellite, orbit.diameter);
    orbit.maxMoonDiameter = 0;
    for (const moon of orbit.moons) {
      moon.track = orbitTrackFor(moon.page, requestedDistance(moon));
      const homeScale = moon.page?.homeSize ?? defaults.homeMoonSize;
      moon.diameter = moon.page ? orbit.diameter * homeScale : 34;
      moon.element.style.setProperty("--diameter", moon.diameter + "px");
      moon.element.classList.toggle("tiny-moon", Boolean(moon.page) && homeScale < .30);
      if (moon.page) orbit.maxMoonDiameter = Math.max(orbit.maxMoonDiameter, moon.diameter);
    }
  }
  geometry = {
    ...orbitAxes(orbitSize, settings.spacing, centerDiameter, maxSatellite),
    centerDiameter, maxSatellite,
  };
  const largestPrimary = largestPrimaryScale * rootDiameter;
  homeGeometry = {
    ...orbitAxes(orbitSize, settings.spacing, rootDiameter, largestPrimary),
    centerDiameter: rootDiameter, maxSatellite: largestPrimary,
  };
  const compact = !satelliteView && homeGeometry.x / homeGeometry.y <= 1.6 / 2;
  const compactHome = compact && centerId === ROOT;
  const displayDiameter = compactHome ? Math.min(width, height) * .82 : centerDiameter;
  document.body.classList.toggle("compact-orbit", compactHome);
  if (compact && centerId !== ROOT && !detailId && !changingView) {
    centerId = ROOT;
    orbitSky = neutralCamera;
    document.body.style.setProperty("--sky-camera", orbitSky);
    renderMap();
    return;
  }
  const central = ui.bodies.querySelector(".central");
  if (central) {
    central.style.setProperty("--diameter", displayDiameter + "px");
    if (center === root) central.setAttribute("aria-label", bodyAccessibleName(center, true, compactHome));
  }
  syncBackControl();
  refreshOrbitLayout();
}

function refreshOrbitLayout() {
  const { min, max } = orbitRange();
  resolveOrbitFamily(orbits, min, max);
  for (const orbit of orbits) {
    resolveOrbitFamily(orbit.moons, .25, 1.35);
  }
  drawOrbits();
  drawOrbitTracks(ui["orbit-tracks"], orbitSize, geometry, orbits);
}

function positionBody(element, x, y) {
  if (!element) return;
  element.style.setProperty("--x", x.toFixed(2) + "px");
  element.style.setProperty("--y", y.toFixed(2) + "px");
}

const moonAngleOffsets = [0, -.52, .52, -1.05, 1.05, -1.57, 1.57, -2.1, 2.1, -2.62, 2.62, Math.PI];
const fullTurn = Math.PI * 2;
const normalizeAngle = angle => (angle % fullTurn + fullTurn) % fullTurn;
const requestedDistance = body => body.page?.orbit?.distance ?? body.radius;

function orbitRange({ x, y, centerDiameter, maxSatellite } = geometry) {
  const max = Math.max(.25, Math.min(1.35,
    (orbitSize.width / 2 - maxSatellite / 2 - 12) / x,
    (orbitSize.height / 2 - maxSatellite / 2 - 12) / y,
  ));
  const min = Math.min(max, Math.max(.25,
    (centerDiameter / 2 + maxSatellite / 2 + 8) / Math.min(x, y),
  ));
  return { min, max };
}

function resolveOrbitFamily(bodies, min, max) {
  const members = bodies.filter(body => body.page).map(body => {
    const distance = requestedDistance(body);
    return { id: body.page.id, distance, radius: bound(distance, min, max), track: body.track };
  });
  const draggingFamily = orbitDrag?.moving && members.some(member => member.id === orbitDrag.page.id);
  const shared = draggingFamily ? null : sharedOrbitDistances(members.filter(member => !member.track));
  for (const body of bodies) {
    const id = body.page?.id;
    const frozen = draggingFamily && orbitDrag.companions.get(id);
    body.trackDistance = frozen?.distance ?? body.track?.distance ?? shared?.get(id) ?? requestedDistance(body);
    body.distance = bound(body.trackDistance, min, max);
  }
}

function orbitLines(bodies) {
  const groups = new Map();
  for (const body of bodies) {
    if (!body.page) continue;
    const distance = body.trackDistance;
    if (!groups.has(distance)) groups.set(distance, []);
    groups.get(distance).push(body.page);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([distance, pages], index) => ({
    distance, pages, name: "Line " + (index + 1),
  }));
}

function orbitLinesOf(parent) {
  if (parent === centerId) return orbitLines(orbits);
  if (centerId === ROOT) {
    const orbit = orbits.find(body => body.page?.id === parent);
    return orbitLines(orbit?.moons ?? []);
  }

  const pages = childrenOf(state, parent);
  const bodies = pages.map((page, index) => {
    const radius = defaultOrbitRadius(parent, index, pages.length);
    return { page, radius, track: orbitTrackFor(page, page.orbit?.distance ?? radius) };
  });
  const { min, max } = orbitRange(homeGeometry);
  resolveOrbitFamily(bodies, min, max);
  return orbitLines(bodies);
}

function lineMembers(line) {
  const names = line.pages.slice(0, 3).map(page => page.name).join(", ");
  return names + (line.pages.length > 3 ? " +" + (line.pages.length - 3) : "");
}

function pinLineMembers(line, except) {
  for (const page of line.pages) {
    if (page !== except && page.orbit?.distance !== line.distance) {
      page.orbit = { ...page.orbit, distance: line.distance };
    }
  }
}

function satelliteLineField(page) {
  const select = el("select");
  let lines, current;
  function refresh() {
    lines = orbitLinesOf(page.parent);
    current = lines.find(line => line.pages.includes(page));
    select.replaceChildren(...lines.map(line => el("option", {
      value: line.distance, text: line.name + " · " + lineMembers(line),
    })));
    if (current) select.value = current.distance;
    select.disabled = !current || lines.length < 2;
  }

  select.addEventListener("change", () => {
    const next = lines.find(line => line.distance === Number(select.value));
    if (!current || !next || next === current) return;
    pinLineMembers(current, page);
    pinLineMembers(next);
    const distance = next.distance;
    const path = { ...page.orbit, distance };
    if (path.angle !== undefined) {
      const moon = page.parent !== ROOT;
      const before = orbitPhase(orbitTrackFor(page, current.distance), moon);
      const after = orbitPhase(orbitTrackFor(page, distance), moon);
      path.angle = normalizeAngle(path.angle + before - after);
    }
    page.orbit = path;
    const parent = findPage(page.parent);
    if (current.pages.length === 1 && parent.orbitTracks) {
      parent.orbitTracks = parent.orbitTracks.filter(track => track.distance !== current.distance);
    }
    calculateGeometry();
    refresh();
    changePending();
  });
  refresh();
  return el("label", { className: "field" }, [el("span", { text: "Satellite line" }), select]);
}

function moonSpacing(parent) {
  return { minimum: (parent.diameter + parent.maxMoonDiameter) / 2 + 10, span: Math.max(44, parent.diameter * .6) };
}

function positionMoon(moon, parent, index, occupied, animate) {
  const placeholder = !moon.page;
  const half = moon.diameter / 2;
  const maxX = Math.max(0, orbitSize.width / 2 - half - 6);
  const maxY = Math.max(0, orbitSize.height / 2 - half - 6);
  const spacing = moonSpacing(parent);
  const reach = spacing.minimum + spacing.span * (moon.distance - .25);
  const initial = (moon.page ? parent.angle : Math.atan2(parent.y, parent.x)) +
    (index % 2 === 0 ? 1 : -1) * (.62 + .42 * Math.floor(index / 2));
  const frozen = orbitDrag?.moving && orbitDrag.companions.get(moon.page?.id);
  const savedAngle = frozen?.angle ?? moon.page?.orbit?.angle;
  const phase = moon.page ? (savedAngle ?? initial) + orbitPhase(moon.track, true) : initial;
  const pinned = moon.addOffset;
  const offsets = savedAngle !== undefined ? [0] :
    pinned === undefined ? moonAngleOffsets : [pinned, ...moonAngleOffsets.filter(offset => offset !== pinned)];
  let best, previous;
  for (const offset of offsets) {
    const x = parent.x + Math.cos(phase + offset) * reach;
    const y = parent.y + Math.sin(phase + offset) * reach;
    let space = Math.min(maxX - Math.abs(x), maxY - Math.abs(y));
    for (const body of occupied) {
      space = Math.min(space, Math.hypot(body.x - x, body.y - y) - body.diameter / 2 - half);
    }
    const candidate = { x, y, angle: phase + offset, diameter: moon.diameter, space, offset };
    if (!best || space > best.space) best = candidate;
    if (offset === pinned) previous = candidate;
    if (space >= (offset === pinned ? 0 : 4) || (orbitDrag && moon.page === orbitDrag.page)) break;
  }
  if (placeholder) {
    // Hold the current slot through small changes in clearance as its parent moves.
    if (previous && best.space - previous.space < 9) best = previous;
    moon.addOffset = best.offset;
  }
  const movingMoon = savedAngle === undefined && !orbitDrag && isMoving();
  if (movingMoon && moon.displayAngle !== undefined) {
    const turn = best.angle - moon.displayAngle;
    const adjustment = Math.atan2(Math.sin(turn), Math.cos(turn));
    best.angle = moon.displayAngle + bound(adjustment, -.052, .052);
    best.x = parent.x + Math.cos(best.angle) * reach;
    best.y = parent.y + Math.sin(best.angle) * reach;
  }
  if (placeholder) {
    best.x = bound(best.x, -maxX, maxX);
    best.y = bound(best.y, -maxY, maxY);
  } else if (orbitDrag?.page !== moon.page) {
    best = placeMoon(best, parent, occupied, { x: maxX, y: maxY }, animate ? moon.placedPosition : undefined);
  }
  moon.displayAngle = best.angle;
  moon.placedPosition = best;
  occupied.push(best);
  positionBody(moon.element, best.x, best.y);
}

function drawOrbits(animate = false) {
  const occupied = [{ x: 0, y: 0, diameter: geometry.centerDiameter }];
  for (const orbit of orbits) {
    const path = orbit.page?.orbit;
    const phase = orbitPhase(orbit.track, centerId !== ROOT);
    [orbit.x, orbit.y] = ellipsePoint((path?.angle ?? orbit.angle) + phase, orbit.distance);
    positionBody(orbit.element, orbit.x, orbit.y);
    occupied.push(orbit);
  }
  for (const orbit of orbits) {
    orbit.moons.forEach((moon, index) => positionMoon(moon, orbit, index, occupied, animate));
  }
}

function enableOrbitDrag(button, page, moonPreview) {
  button.classList.add("orbit-draggable");
  button.addEventListener("click", event => {
    if (!button.hasAttribute("data-drag-click") || event.detail === 0) return;
    button.removeAttribute("data-drag-click");
    event.stopImmediatePropagation();
  }, true);
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0 || orbitDrag || changingView) return;
    button.removeAttribute("data-drag-click");
    const parent = moonPreview ? orbits.find(orbit => orbit.page?.id === page.parent) : null;
    const orbit = parent ? parent.moons.find(moon => moon.page === page) : orbits.find(body => body.page === page);
    if (!orbit) return;
    const family = parent ? parent.moons : orbits;
    const siblings = family.filter(body => body.page && body !== orbit);
    const tracks = siblings.map(body => ({ radius: body.distance, distance: body.trackDistance }));
    let locked = tracks.find(track => track.radius === orbit.distance) ?? null;
    const companions = new Map(siblings.map(body => [body.page.id, {
      distance: body.trackDistance,
      angle: normalizeAngle(body.page.orbit?.angle ?? (parent ? body.displayAngle - orbitPhase(body.track, true) : body.angle)),
    }]));
    const originalPath = page.orbit;
    const { x: startX, y: startY } = viewPoint(event);
    const rect = viewRect(button);
    const offsetX = startX - rect.left - rect.width / 2;
    const offsetY = startY - rect.top - rect.height / 2;
    const listener = new AbortController();
    orbitDrag = { page, companions, moving: false };
    let didDrag = false;
    function finish(end) {
      if (end.pointerId !== event.pointerId) return;
      listener.abort();
      orbitDrag = null;
      button.classList.remove("is-orbit-dragging");
      if (!didDrag) return;
      if (end.type === "pointercancel") {
        if (originalPath) page.orbit = originalPath;
        else delete page.orbit;
        calculateGeometry();
        return;
      }
      // Keep partners on their original track when its previous anchor is dragged away.
      for (const sibling of siblings) {
        const path = companions.get(sibling.page.id);
        if (path.distance !== requestedDistance(sibling)) sibling.page.orbit = path;
      }
      calculateGeometry();
      const owner = findPage(page.parent);
      if (owner.orbitTracks) {
        const occupied = new Set(family.map(body => body.track));
        owner.orbitTracks = owner.orbitTracks.filter(track => occupied.has(track));
      }
      changePending();
    }
    window.addEventListener("pointerup", finish, { signal: listener.signal });
    window.addEventListener("pointercancel", finish, { signal: listener.signal });
    window.addEventListener("pointermove", move => {
      if (move.pointerId !== event.pointerId) return;
      const point = viewPoint(move);
      if (!didDrag) {
        if (Math.hypot(point.x - startX, point.y - startY) < 6) return;
        didDrag = true;
        orbitDrag.moving = true;
        button.classList.add("is-orbit-dragging");
        button.setAttribute("data-drag-click", "");
        button.setPointerCapture(event.pointerId);
      }
      const map = viewRect(ui["orbit-map"]);
      let x = point.x - offsetX - map.left - map.width / 2;
      let y = point.y - offsetY - map.top - map.height / 2;
      let angle;
      let distance;
      if (parent) {
        const spacing = moonSpacing(parent);
        x = bound(x, -map.width / 2 + orbit.diameter / 2, map.width / 2 - orbit.diameter / 2) - parent.x;
        y = bound(y, -map.height / 2 + orbit.diameter / 2, map.height / 2 - orbit.diameter / 2) - parent.y;
        distance = bound(.25 + (Math.hypot(x, y) - spacing.minimum) / spacing.span, .25, 1.35);
        angle = Math.atan2(y, x);
      } else {
        const { min, max } = orbitRange();
        x /= geometry.x;
        y /= geometry.y;
        distance = bound(Math.hypot(x, y), min, max);
        angle = Math.atan2(y, x);
      }
      locked = dragOrbitTrack(distance, tracks, locked);
      distance = locked?.distance ?? distance;
      const phase = orbitPhase(orbitTrackFor(page, distance), page.parent !== ROOT);
      page.orbit = { distance, angle: normalizeAngle(angle - phase) };
      calculateGeometry();
    }, { signal: listener.signal });
  });
}

function bodyAccessibleName(page, central, compact = false) {
  const caption = compact ? satelliteViewCaption :
    !central && hasChildren(page.id) ? "Open orbit" : orbitCaption(page);
  return (editing && !compact ? "Edit " : "") + page.name + (caption ? " — " + caption : "");
}

function bodyButton(page, central, moon = false) {
  const theme = getThemes(page);
  const label = makeOrbitLabel(page);
  if (page.id === ROOT) label.append(el("small", { className: "satellite-view-caption", text: satelliteViewCaption }));
  const button = el("button", {
    type: "button",
    className: "body" + (central ? " central" : "") + (moon ? " moon-body" : ""),
    "aria-label": bodyAccessibleName(page, central),
    "data-page": page.id,
    "data-orbit-key": "page:" + page.id,
  }, [el("span", { className: "body-rim", "aria-hidden": "true" }), label]);
  button.style.setProperty("--rgb", theme.color);
  if (editing && !central) enableOrbitDrag(button, page, moon);
  button.addEventListener("click", () => {
    if (page.id === ROOT && document.body.classList.contains("compact-orbit")) openSatelliteView();
    else openPage(page, button, central, moon);
  });
  return button;
}

function addButton(parent, mini) {
  const label = parent.id === ROOT ? "Add satellite" : "Add satellite to " + parent.name;
  const button = el("button", {
    type: "button", className: "body " + (mini ? "add-moon" : "add-body"),
    "aria-label": label, title: label, "data-orbit-key": "add:" + parent.id,
  }, [el("span", { className: "body-label" }, mini ? [icon("plus")] : [icon("plus"), el("strong", { text: "Add" })])]);
  button.addEventListener("click", () => {
    if (!mayAdd(parent.id)) return;
    if (state.pages.length >= 80) {
      showToast("This map can hold up to 80 pages.");
      return;
    }
    const siblings = childrenOf(state, parent.id);
    const page = newPage(parent.id, siblings.length % 5);
    state.pages.push(page);
    changePending();
    openPage(page, button);
    ui.detail.querySelector(".orbit-editor input[maxlength='55']")?.select();
  });
  return button;
}

function renderMap() {
  const center = findPage(centerId);
  const children = childrenOf(state, centerId);
  const home = centerId === ROOT;
  const featuredAngles = [-2.52, -.7, .31, 2.2];
  const add = editing && mayAdd(centerId);
  const featured = home && children.length === 4;
  const total = children.length + Number(add);
  orbits = children.map((page, index) => {
    const moons = home ? childrenOf(state, page.id).map((child, moonIndex) => ({
      page: child, radius: defaultOrbitRadius(page.id, moonIndex), element: bodyButton(child, false, true),
    })) : [];
    if (editing && home) moons.push({ element: addButton(page, true), radius: .25 });
    return {
      page, element: bodyButton(page, false),
      angle: featured ? featuredAngles[index] : -.62 + index * 2 * Math.PI / total,
      radius: defaultOrbitRadius(centerId, index, children.length),
      moons,
    };
  });
  if (add) orbits.push({ element: addButton(center, false), moons: [],
    angle: featured ? -1.62 : -.62 + children.length * 2 * Math.PI / total, radius: 1 });
  ui.bodies.replaceChildren(...orbits.flatMap(item => [item.element, ...item.moons.map(moon => moon.element)]), bodyButton(center, true));
  if (detailId) ui.bodies.querySelector('[data-page="' + detailId + '"]')?.setAttribute("data-zoomed", "");
  calculateGeometry();
}

function zoomFrom(element, start, duration) {
  if (!start || !isMoving()) return;
  const end = viewRect(element);
  const x = start.x + start.width / 2 - (end.x + end.width / 2);
  const y = start.y + start.height / 2 - (end.y + end.height / 2);
  element.animate([
    { transform: "translate(" + x + "px," + y + "px) scale(" + start.width / end.width + ")" },
    { transform: "translate(0,0) scale(1)" },
  ], { duration, easing: cameraEasing, fill: "backwards" });
}

function cancelSceneAnimations() {
  sceneAnimations.forEach(animation => animation.cancel());
  sceneAnimations = [];
}

function clearCamera() {
  cancelSceneAnimations();
  document.body.style.removeProperty("--orbit-camera");
  document.body.style.setProperty("--sky-camera", orbitSky);
}

function cameraPoses(start, end) {
  const scale = end.width / start.width;
  const fromX = start.x + start.width / 2;
  const fromY = start.y + start.height / 2;
  const toX = end.x + end.width / 2;
  const toY = end.y + end.height / 2;
  const skyScale = 1 + bound((scale - 1) * .19, 0, .86);
  const { width, height } = viewSize();
  const skyX = bound((toX - fromX) * .33 + fromX * (1 - skyScale), width * (1 - skyScale), 0);
  const skyY = bound((toY - fromY) * .33 + fromY * (1 - skyScale), height * (1 - skyScale), 0);
  return {
    orbit: "translate(" + (toX - fromX * scale) + "px, " + (toY - fromY * scale) + "px) scale(" + scale + ")",
    sky: "translate(" + skyX + "px, " + skyY + "px) scale(" + skyScale + ")",
  };
}

function launchCamera(start, end, animate = false) {
  if (!start?.width || !end.width) return;
  const pose = cameraPoses(start, end);
  document.body.style.setProperty("--orbit-camera", pose.orbit);
  document.body.style.setProperty("--sky-camera", pose.sky);
  if (!animate || !isMoving()) return;
  const timing = { duration: cameraDuration, easing: cameraEasing, fill: "backwards" };
  sceneAnimations = [
    ui.universe.animate([
      { transform: neutralCamera, opacity: 1 },
      { opacity: .96, offset: .42 },
      { transform: pose.orbit, opacity: .26 },
    ], timing),
    ...skyLayers.map(layer => layer.animate([{ transform: orbitSky }, { transform: pose.sky }], timing)),
  ];
}

function updateDetailCamera() {
  const sphere = ui.detail.querySelector(".detail-sphere");
  if (!sphere || activeSlider) return;
  clearCamera();
  const source = ui.bodies.querySelector('[data-page="' + detailId + '"]');
  launchCamera(source && viewRect(source), viewRect(sphere));
}

function openImageLink(destination, trigger) {
  byId("image-link-destination").textContent = destination;
  websiteConfirm.href = destination;
  trigger.focus({ preventScroll: true });
  ui["image-link-dialog"].showModal();
}

function deleteSatellite(page, children) {
  const lines = orbitLinesOf(page.parent);
  for (const line of lines) pinLineMembers(line, page);
  const parent = findPage(page.parent);
  if (parent.orbitTracks) {
    const occupied = new Set(lines.filter(line => line.pages.some(member => member !== page)).map(line => line.distance));
    parent.orbitTracks = parent.orbitTracks.filter(track => occupied.has(track.distance));
  }
  const removed = new Set([page.id, ...children.map(child => child.id)]);
  state.pages = state.pages.filter(item => !removed.has(item.id));
  if (removed.has(centerId)) {
    centerId = page.parent;
    orbitSky = neutralCamera;
  }
  detailId = null;
  hideDetail();
  renderMap();
  ui.bodies.querySelector(".central")?.focus({ preventScroll: true });
  changePending();
  persist().then(() => showToast("Satellite deleted."), error => showToast(error.message));
}

function confirmSatelliteDeletion(page) {
  if (page.id === ROOT || page.id !== detailId || !editing) return;
  const children = childrenOf(state, page.id);
  const name = "“" + page.name + "”";
  const consequence = children.length
    ? "Delete " + name + ", its page, and its " + children.length + (children.length === 1 ? " moon?" : " moons?")
    : "Delete " + name + " and its page?";
  const dialog = el("dialog", {
    className: "delete-dialog", "aria-labelledby": "delete-satellite-title", "aria-describedby": "delete-satellite-description",
  });
  const cancel = el("button", { type: "button", className: "secondary", text: "Cancel" });
  const submit = el("button", { type: "submit", className: "secondary delete-satellite", text: "Continue" });
  const actions = el("div", { className: "form-actions" }, [cancel, submit]);
  const form = el("form", {}, [
    el("div", { className: "dialog-heading" }, [el("div", {}, [
      el("h2", { id: "delete-satellite-title", text: "Delete satellite?" }),
      el("p", { id: "delete-satellite-description", text: consequence }),
    ])]),
    actions,
  ]);
  let input;
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!input) {
      input = el("input", {
        type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", required: "",
      });
      form.insertBefore(el("label", { className: "field" }, [
        el("span", { text: "Type delete to confirm" }), input,
      ]), actions);
      submit.textContent = "Delete Satellite";
      submit.disabled = true;
      input.addEventListener("input", () => { submit.disabled = input.value !== "delete"; });
      input.focus();
    } else if (input.value === "delete") {
      dialog.close();
      deleteSatellite(page, children);
    }
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.append(el("div", { className: "dialog-inner" }, [form]));
  document.body.append(dialog);
  dialog.showModal();
  cancel.focus();
}

function renderDetail(start = null) {
  detailEvents?.abort();
  clearCamera();
  detailEvents = new AbortController();
  const page = findPage(detailId);
  const theme = getThemes(page);
  const label = makeOrbitLabel(page, "planet-name");
  label.setAttribute("aria-hidden", "true");
  const sphere = el("div", {
    className: "detail-sphere" + (page.id === centerId ? " central-sphere" : ""), "aria-hidden": "true",
  }, [label]);
  sphere.style.setProperty("--rgb", theme.color);
  const content = el("article", { className: "detail-content", tabindex: "-1", "aria-label": page.name });
  ui.detail.classList.toggle("is-editing", editing);
  ui.detail.replaceChildren(sphere, content);
  if (editing) {
    const inspector = el("aside", { className: "orbit-editor", "aria-label": "Page editor" });
    ui.detail.append(inspector);
    const satellite = page.id !== ROOT;
    attachEditor(page, content, inspector, {
      signal: detailEvents.signal,
      defaultSize: defaultBodySize(page),
      defaultHomeSize: defaults.homeMoonSize,
      lineField: satellite ? satelliteLineField(page) : null,
      onDelete: satellite ? () => confirmSatelliteDeletion(page) : null,
      trackUpload,
      loadDiscordProfile: invite => api("discord", { method: "POST", body: { invite } }),
      connectDiscord: body => api("discord-connect", { method: "POST", body }),
      storeImage: async src => (await api("images", { method: "POST", body: { src } })).src,
      onChange: (sizeChanged, colorChanged) => {
        content.setAttribute("aria-label", page.name);
        if (sizeChanged) calculateGeometry();
        if (colorChanged) {
          const color = getThemes(page).color;
          sphere.style.setProperty("--rgb", color);
          ui.bodies.querySelector('[data-page="' + page.id + '"]')?.style.setProperty("--rgb", color);
        }
        changePending();
      },
    });
  } else {
    content.append(makeSlide(page, { openImageLink, signal: detailEvents.signal }));
  }
  ui.detail.hidden = false;
  ui.universe.inert = true;
  ui.universe.classList.add("detail-open");
  const source = ui.bodies.querySelector('[data-page="' + page.id + '"]');
  source?.setAttribute("data-zoomed", "");
  syncBackControl();
  launchCamera(start ?? (source && viewRect(source)), viewRect(sphere), Boolean(start));
  if (start && isMoving()) {
    zoomFrom(sphere, start, cameraDuration);
    const opacity = page.orbitLabel?.opacity ?? 1;
    label.animate([
      { opacity }, { opacity, offset: .31 }, { opacity: 0, offset: .61 }, { opacity: 0 },
    ], { duration: cameraDuration });
    for (const element of ui.detail.children) {
      if (element === sphere) continue;
      element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 235, delay: 350, fill: "backwards" });
    }
  }
  content.focus({ preventScroll: true });
}

function hideDetail() {
  detailEvents?.abort();
  clearCamera();
  ui.detail.hidden = true;
  ui.detail.replaceChildren();
  ui.detail.classList.remove("is-closing");
  ui.universe.inert = false;
  ui.universe.classList.remove("detail-open");
}

function zoomOutOfDetail(source, finish) {
  const sphere = ui.detail.querySelector(".detail-sphere");
  const content = ui.detail.querySelector(".detail-content");
  if (!isMoving() || !source || !sphere || !content) {
    finish();
    return;
  }
  changingView = true;
  ui.detail.classList.add("is-closing");
  const base = viewRect(content);
  const width = source.offsetWidth;
  const x = orbitSize.width / 2 + (Number.parseFloat(source.style.getPropertyValue("--x")) || 0) - (base.x + base.width / 2);
  const y = orbitSize.height / 2 + (Number.parseFloat(source.style.getPropertyValue("--y")) || 0) - (base.y + base.height / 2);
  const current = getComputedStyle(ui.universe);
  const timing = { duration: 550, easing: "cubic-bezier(.38,.10,.30,1)", fill: "forwards" };
  sceneAnimations.push(
    ui.universe.animate([{ transform: current.transform, opacity: current.opacity }, { transform: neutralCamera, opacity: 1 }], timing),
    ...skyLayers.map(layer => layer.animate([{ transform: getComputedStyle(layer).transform }, { transform: orbitSky }], timing)),
  );
  const visual = sphere.animate([
    { transform: getComputedStyle(sphere).transform, opacity: 1 },
    { opacity: .97, offset: .84 },
    { transform: "translate(" + x + "px," + y + "px) scale(" + width / base.width + ")", opacity: 1 },
  ], timing);
  const label = sphere.querySelector(".planet-name");
  label.animate([{ opacity: 0 }, { opacity: .86 }], { duration: 220, delay: 275, fill: "both" });
  for (const element of ui.detail.querySelectorAll(".detail-content, .orbit-editor")) {
    element.animate([{ opacity: getComputedStyle(element).opacity }, { opacity: 0 }], { duration: 175, fill: "forwards" });
  }
  visual.finished.then(finish, finish);
}

function changeOrbit(nextCenter, anchorId) {
  if (!isMoving()) {
    centerId = nextCenter;
    orbitSky = neutralCamera;
    clearCamera();
    renderMap();
    ui.bodies.querySelector('[data-page="' + anchorId + '"]')?.focus({ preventScroll: true });
    return;
  }
  const map = ui["orbit-map"];
  const tracks = ui["orbit-tracks"];
  const entering = nextCenter !== ROOT;
  const oldBodies = measureBodies(ui.bodies);
  const oldTracks = tracks.cloneNode(true);
  oldTracks.removeAttribute("id");
  const previousSky = orbitSky;
  changingView = true;
  map.classList.add("is-reframing");
  ui.universe.inert = true;
  centerId = nextCenter;
  renderMap();
  const newBodies = measureBodies(ui.bodies);
  const key = "page:" + anchorId;
  const before = oldBodies.get(key)?.rect;
  const after = newBodies.get(key);
  const finish = () => {
    changingView = false;
    ui.universe.inert = false;
    map.classList.remove("is-reframing");
    oldTracks.remove();
    calculateGeometry();
    after?.body.focus({ preventScroll: true });
  };
  if (!before || !after) {
    finish();
    return;
  }
  const destination = after.rect;
  const skyFocus = {
    x: destination.x - destination.width * .2, y: destination.y - destination.height * .2,
    width: destination.width * 1.4, height: destination.height * 1.4,
  };
  orbitSky = entering ? cameraPoses(before, skyFocus).sky : neutralCamera;
  document.body.style.setProperty("--sky-camera", orbitSky);
  tracks.before(oldTracks);
  const timing = { duration: 660, easing: cameraEasing, fill: "both" };
  const { ghosts, animations } = animateOrbitBodies(map, oldBodies, newBodies, before, destination, timing, entering);
  animations.push(
    oldTracks.animate([{ opacity: 1 }, { opacity: 0 }], timing),
    tracks.animate([{ opacity: 0 }, { opacity: 1 }], timing),
    ...skyLayers.map(layer => layer.animate([{ transform: previousSky }, { transform: orbitSky }], timing)),
  );
  Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
    animations.forEach(animation => animation.cancel());
    ghosts.remove();
    finish();
  });
}

function openPage(page, button, isCenter = false, moonPreview = false) {
  if (changingView) return;
  if (!isCenter && hasChildren(page.id)) {
    changeOrbit(page.id, page.id);
    return;
  }
  const start = button && viewRect(button);
  const recenter = !isCenter && !moonPreview && (page.parent ?? ROOT) !== centerId;
  if (recenter) {
    centerId = page.parent ?? ROOT;
    orbitTime = 0;
  }
  detailId = page.id;
  if (recenter || !ui.bodies.querySelector('[data-page="' + page.id + '"]')) renderMap();
  renderDetail(start);
}

function goBack() {
  if (changingView) return false;
  if (detailId) {
    const id = detailId;
    const source = ui.bodies.querySelector('[data-page="' + id + '"]');
    zoomOutOfDetail(source, () => {
      detailId = null;
      hideDetail();
      renderMap();
      changingView = false;
      if (editing) persist().catch(() => {});
      ui.bodies.querySelector('[data-page="' + id + '"]')?.focus({ preventScroll: true });
    });
    return true;
  }
  if (centerId === ROOT) return false;
  changeOrbit(findPage(centerId).parent, centerId);
  return true;
}

function syncBackControl() {
  const overview = centerId === ROOT && !detailId;
  const label = overview && satelliteView ? "Exit Satellite View" : "Back one level";
  ui.back.hidden = overview && !satelliteView;
  ui.back.setAttribute("aria-label", label);
  ui.back.title = label + " (Esc)";
}

function navigateBack() {
  if (goBack()) return true;
  if (!satelliteView || changingView || viewportRequest) return false;
  closeSatelliteView();
  return true;
}

function startEditing() {
  editing = true;
  ui["admin-status"].textContent = "Edit Mode";
  ui["admin-tools"].hidden = false;
  renderMap();
  if (detailId) renderDetail();
}

ui["done-editing"].addEventListener("click", async () => {
  ui["done-editing"].disabled = true;
  try {
    if (uploads.size) await Promise.all(uploads);
    await persist();
    editing = false;
    ui["admin-tools"].hidden = true;
    renderMap();
    if (detailId) renderDetail();
  } catch {
    // The saving status remains visible so the editor can retry.
  } finally {
    ui["done-editing"].disabled = false;
  }
});

window.addEventListener("beforeunload", event => {
  if (!editing || (savedVersion === changeVersion && uploads.size === 0)) return;
  event.preventDefault();
  event.returnValue = "";
});
function dialogShell(title, description) {
  const close = el("button", { type: "button", className: "icon-button", "aria-label": "Close settings" }, [icon("close")]);
  close.addEventListener("click", () => ui["settings-dialog"].close());
  return el("div", { className: "dialog-inner" }, [
    el("div", { className: "dialog-heading" }, [
      el("div", {}, [el("h2", { id: "settings-title", text: title }), el("p", { text: description })]),
      close,
    ]),
  ]);
}

function showUnlock() {
  const body = dialogShell("Unlock settings", "Enter your Atlas editor password.");
  const field = el("input", { type: "password", required: "", autocomplete: "current-password", maxlength: 255 });
  const status = el("p", { className: "form-status", role: "status" });
  const button = el("button", { type: "submit", className: "primary", text: "Unlock" });
  const form = el("form", {}, [
    el("label", { className: "field" }, [el("span", { text: "Editor password" }), field]),
    status, el("div", { className: "form-actions" }, [button]),
  ]);

  form.addEventListener("submit", async event => {
    event.preventDefault();
    button.disabled = true;
    status.textContent = "";
    try {
      const session = await api("unlock", { method: "POST", body: { password: field.value } });
      field.value = "";
      if (savedVersion === changeVersion) {
        revision = session.revision;
        state = session.state ?? structuredClone(initialState);
        setCursorColor(state.settings.color);
        if (!findPage(centerId)) centerId = ROOT;
        if (detailId && !findPage(detailId)) {
          detailId = null;
          hideDetail();
        }
        renderMap();
        if (detailId) renderDetail();
      }
      signedIn = true;
      if (ui["settings-dialog"].open) showSettings();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  body.append(form);
  ui["settings-dialog"].replaceChildren(body);
  queueMicrotask(() => field.focus());
}

function startSettingsPreview(event) {
  if (event.button !== 0 || activeSlider) return;
  activeSlider = { slider: event.currentTarget, pointerId: event.pointerId };
  activeSlider.slider.classList.add("is-preview-slider");
  ui["settings-dialog"].classList.add("is-previewing");
  document.body.classList.add("settings-preview");
  cancelSceneAnimations();
}

function endSettingsPreview(event) {
  if (!activeSlider || (event?.pointerId !== undefined && event.pointerId !== activeSlider.pointerId)) return;
  activeSlider.slider.classList.remove("is-preview-slider");
  activeSlider = null;
  ui["settings-dialog"].classList.remove("is-previewing");
  document.body.classList.remove("settings-preview");
  if (detailId) updateDetailCamera();
}

function showSettings() {
  const body = dialogShell("Orbit settings", "Adjust the star and the speed of each satellite line.");
  previewSettings = { ...state.settings };
  const center = findPage(centerId);
  const originalTracks = new Map((center.orbitTracks ?? []).map(track => [track.distance, track]));
  const draft = { centerId, tracks: new Map(originalTracks), members: new Map(), edited: new Set() };
  previewOrbitTracks = draft;

  const lines = orbitLines(orbits);
  const speedDefault = centerId === ROOT ? state.settings.speed : state.settings.moonSpeed;
  const settingKeys = ["color", ...controls.map(([key]) => key)];
  const fields = el("div");
  const save = el("button", { type: "submit", className: "primary", text: "Save settings" });
  const editMode = el("button", { type: "button", className: "secondary", text: "Edit Mode" });
  const reset = el("button", { type: "button", className: "secondary", text: "Reset" });
  const status = el("p", { className: "form-status", role: "status" });

  function setLineSpeed(line, speed) {
    const { distance, pages } = line;
    const original = originalTracks.get(distance);
    if (speed === original?.speed) {
      if (original) draft.tracks.set(distance, original);
      else draft.tracks.delete(distance);
      draft.edited.delete(distance);
      for (const page of pages) draft.members.delete(page.id);
      return;
    }
    if (!draft.edited.has(distance)) {
      const track = { ...original, distance };
      const phase = trackPhases.get(original);
      if (phase !== undefined) trackPhases.set(track, phase);
      draft.tracks.set(distance, track);
      draft.edited.add(distance);
      for (const page of pages) draft.members.set(page.id, track);
    }
    const track = draft.tracks.get(distance);
    if (speed === undefined) delete track.speed;
    else track.speed = speed;
  }

  function sliderField({ id, label, range, value, formatted, update, members }) {
    const input = el("input", { type: "range", ...range, value, id });
    const output = el("output", { for: id, text: formatted(input.value) });
    input.addEventListener("pointerdown", startSettingsPreview);
    input.addEventListener("lostpointercapture", endSettingsPreview);
    input.addEventListener("input", () => {
      update(Number(input.value));
      output.textContent = formatted(input.value);
      calculateGeometry();
    });
    return el("div", { className: "field" }, [
      el("div", { className: "form-row" }, [el("label", { for: id, text: label }), output]),
      ...(members ? [el("p", { className: "line-members", text: members })] : []),
      input,
    ]);
  }

  function renderFields() {
    const color = el("input", { type: "color", value: previewSettings.color });
    color.addEventListener("input", () => {
      previewSettings.color = color.value;
      setCursorColor(color.value);
    });
    const colorField = el("label", { className: "field form-row" }, [el("span", { text: "Cursor color" }), color]);
    const general = controls.map(([key, label, min, max, step]) => sliderField({
      id: "setting-" + key, label, range: { min, max, step }, value: previewSettings[key],
      formatted: value => Math.round(value * 100) + "%",
      update: value => { previewSettings[key] = value; },
    }));
    const lineFields = lines.map((line, index) => sliderField({
      id: "setting-line-speed-" + (index + 1), label: line.name + " speed",
      range: orbitSpeedRange, value: draft.tracks.get(line.distance)?.speed ?? speedDefault,
      formatted: value => Number(value).toFixed(1) + "×", update: value => setLineSpeed(line, value),
      members: lineMembers(line),
    }));
    fields.replaceChildren(colorField, ...general);
    if (lineFields.length) {
      fields.append(el("fieldset", { className: "line-settings" }, [
        el("legend", { text: "Satellite lines" }), ...lineFields,
      ]));
    }
  }

  reset.addEventListener("click", () => {
    for (const key of settingKeys) previewSettings[key] = defaults[key];
    for (const line of lines) setLineSpeed(line, undefined);
    setCursorColor(previewSettings.color);
    renderFields();
    calculateGeometry();
  });

  async function commitSettings() {
    const settingsChanged = settingKeys.some(key => previewSettings[key] !== state.settings[key]);
    if (settingsChanged || draft.edited.size) {
      state.settings = { ...previewSettings };
      if (draft.edited.size) {
        center.orbitTracks = [...draft.tracks.values()];
        for (const line of lines) {
          if (draft.edited.has(line.distance)) pinLineMembers(line);
        }
      }
      changePending();
      await persist();
      showToast("Orbit settings saved.");
    } else if (savedVersion !== changeVersion) {
      await persist();
    }
  }

  async function complete(openEditor) {
    save.disabled = true;
    editMode.disabled = true;
    reset.disabled = true;
    fields.inert = true;
    status.textContent = "";
    try {
      await commitSettings();
      ui["settings-dialog"].close();
      if (openEditor) startEditing();
      else if (editing && detailId) renderDetail();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      save.disabled = false;
      editMode.disabled = false;
      reset.disabled = false;
      fields.inert = false;
    }
  }
  const form = el("form", {}, [
    fields, status, el("div", { className: "form-actions" }, [reset, editMode, save]),
  ]);
  form.addEventListener("submit", event => {
    event.preventDefault();
    complete(false);
  });
  editMode.addEventListener("click", () => complete(true));
  renderFields();
  body.append(form);
  ui["settings-dialog"].replaceChildren(body);
  editMode.focus();
}

function layoutSatelliteView() {
  const fallback = satelliteView && innerHeight > innerWidth;
  document.body.classList.toggle("is-landscape-fallback", fallback);
  const { style } = document.body;
  if (fallback) {
    style.setProperty("--view-width", innerHeight + "px");
    style.setProperty("--view-height", innerWidth + "px");
  } else {
    style.removeProperty("--view-width");
    style.removeProperty("--view-height");
  }
  orbitSize = viewSize();
  calculateGeometry();
  window.dispatchEvent(new Event("atlas-view-change"));
}

function setSatelliteView(open) {
  satelliteView = open;
  layoutSatelliteView();
}

async function closeSatelliteView() {
  if (viewportRequest) return;
  setSatelliteView(false);
  if (ownsFullscreen && document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
  }
  ownsFullscreen = false;
  if (document.body.classList.contains("compact-orbit")) {
    ui.bodies.querySelector(".central")?.focus({ preventScroll: true });
  }
}

async function openSatelliteView() {
  if (viewportRequest || satelliteView || changingView) return;
  viewportRequest = true;
  try {
    setSatelliteView(true);
    if (document.fullscreenElement || !document.fullscreenEnabled) return;
    await document.documentElement.requestFullscreen();
    ownsFullscreen = Boolean(document.fullscreenElement);
    if (navigator.maxTouchPoints && ownsFullscreen) {
      await screen.orientation?.lock?.("landscape");
    }
  } catch {
    // An embedded preview can still show the landscape layout within its available viewport.
  } finally {
    viewportRequest = false;
  }
}
document.addEventListener("fullscreenchange", () => {
  if (document.fullscreenElement || !ownsFullscreen) return;
  ownsFullscreen = false;
  setSatelliteView(false);
});
window.addEventListener("resize", layoutSatelliteView);

ui.back.addEventListener("click", navigateBack);
ui.settings.addEventListener("click", async () => {
  await loaded;
  if (ui["settings-dialog"].open || changingView) return;
  ui["settings-dialog"].showModal();
  if (signedIn) showSettings();
  else showUnlock();
});
ui["settings-dialog"].addEventListener("close", () => {
  if (ui["settings-dialog"].open) return;
  previewSettings = null;
  previewOrbitTracks = null;
  calculateGeometry();
  setCursorColor(state.settings.color);
  endSettingsPreview();
  if (detailId) updateDetailCamera();
});
window.addEventListener("pointerup", endSettingsPreview, { capture: true });
window.addEventListener("pointercancel", endSettingsPreview, { capture: true });
window.addEventListener("blur", endSettingsPreview);

document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
  if (navigateBack()) event.preventDefault();
});

let wheelTime = 0;
let wheelDistance = 0;
let wheelNavigated = false;
window.addEventListener("wheel", event => {
  if (detailId || ui["settings-dialog"].open || event.ctrlKey || event.deltaY >= 0) return;
  const now = performance.now();
  if (now - wheelTime > 235) {
    wheelDistance = 0;
    wheelNavigated = false;
  }
  wheelTime = now;
  wheelDistance += -event.deltaY * (event.deltaMode === 0 ? 1 : event.deltaMode === 1 ? 16 : 80);
  if (!wheelNavigated && wheelDistance >= 28 && goBack()) {
    event.preventDefault();
    wheelNavigated = true;
  }
}, { passive: false });

new ResizeObserver(entries => {
  orbitSize = entries[0].contentRect;
  calculateGeometry();
  if (detailId && !changingView) {
    updateDetailCamera();
    ui.detail.querySelectorAll(".slide-block").forEach(refreshBlock);
  }
}).observe(ui["orbit-map"]);

function frame(now) {
  const dt = previousFrame ? Math.min(48, now - previousFrame) : 0;
  previousFrame = now;
  if (isMoving()) {
    sceneTime += dt;
    const interaction = orbitDrag || changingView || ui["orbit-map"].querySelector(".body:hover") || detailId || ui["settings-dialog"].open;
    if (activeSlider || !interaction) {
      const settings = currentSettings();
      for (const page of state.pages) {
        const draft = previewOrbitTracks?.centerId === page.id ? previewOrbitTracks : null;
        const tracks = draft ? new Set([...(page.orbitTracks ?? []), ...draft.tracks.values()]) : page.orbitTracks;
        const moon = page.id !== ROOT;
        const defaultSpeed = moon ? settings.moonSpeed : settings.speed;
        const baseRate = moon ? .000135 : .000093;
        for (const track of tracks ?? []) {
          if (track.speed === undefined && !trackPhases.has(track)) continue;
          const next = orbitPhase(track, moon) + dt * baseRate * (track.speed ?? defaultSpeed);
          trackPhases.set(track, next % fullTurn);
        }
      }
      orbitTime = (orbitTime + dt * .000093 * settings.speed) % fullTurn;
      moonTime = (moonTime + dt * .000135 * settings.moonSpeed) % fullTurn;
      drawOrbits(true);
    }
  }
  effects(now, sceneTime);
  requestAnimationFrame(frame);
}

const loaded = api("state").then(result => {
  revision = result.revision;
  signedIn = result.signedIn;
  if (result.state) state = result.state;
  setCursorColor(state.settings.color);
  if (!findPage(centerId)) centerId = ROOT;
  if (detailId && !findPage(detailId)) {
    detailId = null;
    hideDetail();
  }
  renderMap();
  if (detailId) renderDetail();
}).catch(error => showToast(error.message));

setCursorColor(state.settings.color);
renderMap();
playWarpIntro();
requestAnimationFrame(frame);


