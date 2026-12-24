// Finish order determines the seeded weathering and the random stream for later details.
// Each entry supplies the finish name, tint, and optional spacing and brick pattern.
export const depotPaint = {
  seed: 942,
  finishes: [
    ["roof", 0x74776f, 64],
    ["wall", 0xbcb59e, 32],
    ["steel", 0x9c9e99],
    ["dark", 0x414344],
    ["blue", 0x2885c9],
    ["wood", 0xaf9071, 128],
    ["door", 0x494944, 32],
    ["glass", 0x97adb1, 128],
    ["hazard", 0xb8a26e],
    ["gold", 0xc0a364],
    ["trim", 0xd2cfbd],
    ["rust", 0x855847],
  ],
};

export const barracksPaint = {
  seed: 942,
  finishes: [
    ["roof", 0x979891],
    ["wall", 0xbcb59e, 32],
    ["steel", 0x9c9e99],
    ["dark", 0x414344],
    ["blue", 0x2885c9],
    ["wood", 0xaf9071, 128],
    ["door", 0x494944, 32],
    ["glass", 0x97adb1, 128],
    ["gold", 0xc0a364],
    ["trim", 0xd2cfbd],
  ],
};

export const trainingPaint = {
  seed: 737,
  finishes: [
    ["roof", 0x74776f, 64],
    ["wall", 0xbcb59e, 32],
    ["steel", 0x9c9e99],
    ["dark", 0x414344],
    ["blue", 0x2885c9, 0, true],
    ["wood", 0xaf9071, 128],
    ["board", 0x3c5146],
    ["glass", 0x97adb1, 128],
    ["sand", 0xb9a482],
    ["ink", 0x232523],
    ["trim", 0xd2cfbd],
    ["brick", 0xad7960, 0, true],
  ],
};

const industrialWalls = [
  ["wall", 0xbcb59e, 32],
  ["steel", 0x9c9e99],
  ["dark", 0x414344],
  ["blue", 0x2885c9],
  ["wood", 0xaf9071, 128],
  ["door", 0x363737],
  ["glass", 0x87a6aa],
  ["gold", 0xc0a364],
  ["trim", 0xd2cfbd],
  ["brick", 0xa67155],
  ["olive", 0x787963],
];

export const industrialPaint = {
  seed: 942,
  finishes: [["roof", 0x81827b, 64], ...industrialWalls],
};

export const worksPaint = {
  seed: 942,
  finishes: [
    ["roof", 0x798382, 64],
    ["soot", 0x49443f, 64],
    ["firebrick", 0x9d6548],
    ["pane", 0x94bfcc],
    ["reflection", 0xb1cdd2],
    ["floor", 0xb2a68e, 128],
    ...industrialWalls,
    ["hazard", 0xc7aa64],
  ],
};
