// A stream belongs to a batch, not a unit. Compare the live prefix in draw
// order so slot reuse, team changes, and visibility changes need no invalidation.
export function changed(owner, data, length) {
  const copy = owner.residentCopy;
  if (!copy || copy.length < length) {
    owner.residentCopy = data.slice();
    owner.dirtyEnd = 0;
    return true;
  }
  let first = 0;
  while (first < length && data[first] === copy[first]) first++;
  if (first === length) return false;
  let end = length;
  while (data[end-1] === copy[end-1]) end--;
  copy.set(data.subarray(first, end), first);
  owner.dirtyStart = first;
  owner.dirtyEnd = end;
  return true;
}

// Pixi buffers upload their entire live prefix, so a change in length
// must publish even if every overlapping instance is identical.
export function publish(buffer, data, count) {
  if (changed(buffer, data, count) || count !== buffer.residentCount || data !== buffer.data) {
    buffer.setDataWithSize(data, count, true);
    buffer.residentCount = count;
  }
}

// Vehicle poses are rows in an RGBA32F palette. Allocate only up to the
// high water mark of this rig, retaining stable texture identity for
// already compiled color, depth, sunlight and flash shaders.
export function heightFor(count, capacity) {
  let rows = 1;
  while (rows < count) rows *= 2;
  return Math.min(rows, capacity);
}

// Three's instance colors are tightly packed, linear RGB floats.
// The first setColorAt allocates the attribute; keep later writes on its array.
export function writeColor(colors, row, color) {
  const i = row * 3;
  colors[i] = color.r;
  colors[i+1] = color.g;
  colors[i+2] = color.b;
}

export function sync(attribute, count) {
  if (!changed(attribute, attribute.array, count * attribute.itemSize)) return;
  if (attribute.dirtyEnd) {
    attribute.addUpdateRange(attribute.dirtyStart, attribute.dirtyEnd - attribute.dirtyStart);
  }
  attribute.needsUpdate = true;
}
