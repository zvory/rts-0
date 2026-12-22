const SVG_IMAGE_HREF_RE = /(<image\b[^>]*\bhref=")([^"]+)(")/g;

export function createInlineSvgImage(markup, canvas, onReady, { signal = null } = {}) {
  if (typeof markup !== "string" || !markup) return null;
  const doc = canvas?.ownerDocument || globalThis.document || null;
  const image = doc?.createElement
    ? doc.createElement("img")
    : typeof globalThis.Image === "function"
      ? new globalThis.Image()
      : null;
  if (!image) return null;
  image.onload = () => {
    if (!signal?.aborted) onReady?.();
  };
  image.onerror = () => {};
  inlineSvgImageSources(markup, fetchImageDataUrl, { signal })
    .then((selfContainedMarkup) => {
      if (!signal?.aborted) {
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(selfContainedMarkup)}`;
      }
    })
    .catch(() => {
      // Leave the image unready so the minimap retains its procedural fallback.
    });
  return image;
}

export async function inlineSvgImageSources(markup, loadDataUrl = fetchImageDataUrl, { signal = null } = {}) {
  return (await inlineSvgImageSourceParts(markup, loadDataUrl, { signal })).join("");
}

// The same self-contained markup as inlineSvgImageSources, left as pieces so multi-megabyte
// embedded sheets need not be concatenated or URI-encoded before becoming an image.
export async function inlineSvgImageSourceParts(markup, loadDataUrl = fetchImageDataUrl, { signal = null } = {}) {
  if (typeof markup !== "string" || !markup) return [""];
  const hrefs = [...new Set([...markup.matchAll(SVG_IMAGE_HREF_RE)].map((match) => match[2]))];
  if (hrefs.length === 0) return [markup];
  const dataUrls = new Map(await Promise.all(hrefs.map(async (href) => (
    [href, await loadDataUrl(href, { signal })]
  ))));
  const parts = [];
  let last = 0;
  for (const match of markup.matchAll(SVG_IMAGE_HREF_RE)) {
    const href = match[2];
    const dataUrl = dataUrls.get(href);
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) {
      throw new TypeError(`SVG image source ${href} did not resolve to an image data URL.`);
    }
    const hrefStart = match.index + match[1].length;
    parts.push(markup.slice(last, hrefStart), dataUrl);
    last = hrefStart + href.length;
  }
  parts.push(markup.slice(last));
  return parts;
}

async function fetchImageDataUrl(href, { signal = null } = {}) {
  const response = await fetch(href, { credentials: "same-origin", signal });
  if (!response.ok) throw new Error(`Could not load SVG image source ${href}: HTTP ${response.status}`);
  const mimeType = response.headers.get("content-type")?.split(";", 1)[0] || "image/png";
  if (!mimeType.startsWith("image/")) {
    throw new TypeError(`SVG image source ${href} returned ${mimeType}.`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

export async function loadMinimapModelSheet(path, signal) {
  const response = await fetch(path, { credentials: "same-origin", signal });
  if (!response.ok) throw Error(`Could not load ${path}: HTTP ${response.status}`);
  return createImageBitmap(await response.blob());
}

// Share source bytes across team-colored portraits, but keep their tinted images independent.
// The SVG document is handed to the image as a Blob URL: the bytes are identical to the former
// data URL, without percent-encoding each embedded sheet on the main thread.
export function createMinimapUnitIconLoader(markupFor, canvas, {
  createObjectURL = globalThis.URL?.createObjectURL?.bind(globalThis.URL),
  revokeObjectURL = globalThis.URL?.revokeObjectURL?.bind(globalThis.URL),
} = {}) {
  const sources = new Map();
  return async (kind, color, { signal, minimapPart = null }) => {
    let markup = markupFor(kind, { teamColor: color, minimapPart });
    if (!/\bxmlns=/.test(markup)) markup = markup.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    const parts = await inlineSvgImageSourceParts(markup, href => {
      if (!sources.has(href)) sources.set(href, fetchImageDataUrl(href, { signal }));
      return sources.get(href);
    });
    if (signal.aborted) throw new Error("Minimap image load aborted");
    const objectUrl = typeof createObjectURL === "function" && typeof Blob === "function"
      ? createObjectURL(new Blob(parts, { type: "image/svg+xml" }))
      : null;
    return new Promise((resolve, reject) => {
      const image = canvas.ownerDocument.createElement("img");
      const finish = (error) => {
        image.onload = null; image.onerror = null;
        signal.removeEventListener("abort", abort);
        if (objectUrl) revokeObjectURL?.(objectUrl);
        if (error) { image.src = ""; reject(error); } else resolve(image);
      };
      const abort = () => finish(new Error("Minimap image load aborted"));
      signal.addEventListener("abort", abort, { once: true });
      image.onload = () => finish();
      image.onerror = () => finish(new Error(`Could not decode minimap portrait: ${kind}`));
      image.src = objectUrl || `data:image/svg+xml;charset=utf-8,${encodeURIComponent(parts.join(""))}`;
    });
  };
}
