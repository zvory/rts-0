import { createWorkerSafeCanvas } from "./raster_primitives.js";

const ramps = {
  oak: "202818 30391b 414e20 566429 718336 94a54b b6bd67",
  alder: "18291c 253923 364e27 4b642c 658238 839d4c abba68",
  birch: "28321c 384922 4d6326 6b802e 86973a a6b052 cad27c",
  spruce: "13221b 1c3225 28452d 355934 4a703c 68884c 8fa665",
  pine: "18271c 233821 324d24 465f29 607938 7e9444 a4ac62",
};

// Approved eight-plane tree. The crown is built in ascending strata.
export function createTreeModel(pixi, key) {
  const [species, v = "1"] = key.split("-");
  let seed = 97 * Number(v) + species.charCodeAt(0);
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const conifer = species === "spruce" || species === "pine";
  const colors = ramps[species].split(" ").map((s) => "#" + s);
  const atlas = createWorkerSafeCanvas(1024, 512),
    out = atlas.getContext("2d");
  out.imageSmoothingEnabled = false;
  const tile = createWorkerSafeCanvas(64, 64),
    ctx = tile.getContext("2d");
  const H = { oak: 126, birch: 151, pine: 170, alder: 138, spruce: 164 }[species] * (0.94 + random() * 0.12);
  const W = { oak: 122, birch: 109, pine: 115, alder: 116, spruce: 102 }[species] * (0.93 + random() * 0.14);
  const cards = [];
  for (let index = 0; index < 8; index++) {
    ctx.clearRect(0, 0, 64, 64);
    if (index === 0) {
      cards.push({ index, width: W, height: H, center: [0, H / 2, 0] });
      for (let y = 6; y < 64; y++) {
        const w = Math.round(1 + y / 45 + Math.max(0, y - 59) * 0.6);
        const x = 32 + Math.round((Math.sin(y * 0.15) * (64 - y)) / 35);
        ctx.fillStyle = "#332719";
        ctx.fillRect(x - w, y, 2 * w + 1, 1);
        ctx.fillStyle = species === "birch" ? "#b2ad88" : "#765136";
        ctx.fillRect(x - w + 1, y, w + 1, 1);
        if (random() < 0.35) {
          ctx.fillStyle = "#453221";
          ctx.fillRect(x - w, y, 2, 1);
        }
      }
    } else {
      const k = index - 1;
      const radius = (conifer ? [26, 25, 22, 19, 15, 11, 6] : [17, 24, 26, 25, 21, 16, 10])[k];
      const h = H * (conifer ? 0.23 + 0.124 * k : 0.34 + 0.103 * k);
      cards.push({
        index,
        horizontal: true,
        leaves: new Uint8Array(64 * 64),
        width: W,
        height: W,
        center: [(random() - 0.5) * 6, h, (random() - 0.5) * 6],
      });
      const phase = random() * Math.PI * 2;
      const layers = conifer ? 9 : 11;
      const clusters = [];
      for (let i = 0; i < layers; i++) {
        const a = (i * 2 * Math.PI) / layers + phase;
        const d = radius * (0.48 + random() * 0.25);
        const r = radius * (0.27 + random() * 0.16);
        clusters.push([Math.cos(a) * d, Math.sin(a) * d, r, a]);
      }
      clusters.push([0, 0, radius * 0.63, 0]);
      clusters.sort((a, b) => b[0] - a[0]);
      for (const [cx, cy, r, a] of clusters) {
        const bias = (random() - 0.5) * 1.1;
        for (let y = -31; y <= 31; y++)
          for (let x = -31; x <= 31; x++) {
            const dx = x - cx,
              dy = y - cy;
            const p = dx * Math.cos(a) + dy * Math.sin(a),
              q = dy * Math.cos(a) - dx * Math.sin(a);
            const d = conifer ? Math.hypot(p / 1.34, q * (1.15 + (0.5 * p) / r)) / r : Math.hypot(dx, dy) / r;
            if (d > 1.23) continue;
            const noise =
              0.12 * Math.sin(x * 1.35 + y * 0.7) + 0.08 * Math.cos(y * 1.75 - x * 0.56) + random() * 0.19;
            if (d > 0.89 + noise) continue;
            const light =
              1.65 + k * 0.43 - (0.95 * x) / radius - (1.12 * dx) / r - (0.45 * dy) / r - 1.3 * d * d + bias;
            const shade = Math.max(
              0,
              Math.min(6, Math.round(light + (noise - 0.09) * 3 + (random() - 0.5) * 0.72)),
            );
            ctx.fillStyle = colors[shade];
            ctx.fillRect(x + 32, y + 32, 1, 1);
            cards[index].leaves[(y + 32) * 64 + x + 32] = 1;
          }
      }
    }
    out.drawImage(tile, (index % 4) * 256, Math.floor(index / 4) * 256, 256, 256);
  }
  const texture = pixi.Texture.from(atlas);
  texture.source.scaleMode = "nearest";
  return { texture, model: { cards, modelScale: 1 } };
}
