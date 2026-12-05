const snapDistance = .055;
const releaseDistance = .115;

function closestTrack(radius, tracks, key = "radius", tolerance = snapDistance) {
  let nearest = null;
  let gap = tolerance;
  for (const track of tracks) {
    const difference = Math.abs(track[key] - radius);
    if (difference <= gap) {
      nearest = track;
      gap = difference;
    }
  }
  return nearest;
}

export function sharedOrbitDistances(members) {
  const tracks = [];
  const distances = new Map();
  const ordered = [...members].sort((a, b) => a.radius - b.radius || a.distance - b.distance);
  for (const member of ordered) {
    let track = closestTrack(member.radius, tracks);
    if (!track) {
      track = member;
      tracks.push(track);
    }
    distances.set(member.id, track.distance);
  }
  return distances;
}

export function configuredOrbitTrack(distance, tracks, snap = true) {
  return closestTrack(distance, tracks, "distance", snap ? snapDistance : 0);
}

export function dragOrbitTrack(radius, tracks, locked) {
  if (locked && Math.abs(radius - locked.radius) <= releaseDistance) return locked;
  return closestTrack(radius, tracks);
}
