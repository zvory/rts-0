import { PLAYER_PALETTE } from "../../config.js";
import { KIND } from "../../protocol.js";

// Column order for scripts/art/command-portraits.mjs. Each player color owns one row.
export const COMMAND_PORTRAITS = Object.freeze([
  KIND.WORKER, KIND.RIFLEMAN, KIND.MACHINE_GUNNER, KIND.PANZERFAUST,
  KIND.SCOUT_CAR, KIND.TANK, KIND.COMMAND_CAR, KIND.MORTAR_TEAM,
  KIND.ANTI_TANK_GUN, KIND.ARTILLERY, KIND.ROCKET_LAUNCHER,
  KIND.WARRIOR, KIND.BOW_NOVICE, KIND.WIND_ADEPT, KIND.WAR_ADEPT, KIND.MAGIC_ADEPT,
]);

export function commandPortrait(kind, teamColor) {
  const column = COMMAND_PORTRAITS.indexOf(kind);
  const row = PLAYER_PALETTE.indexOf(teamColor?.toLowerCase?.());
  // The observer uses a vector rig and has no baked model in the portrait atlas.
  if (kind === KIND.BINOCULARS && row >= 0) {
    return `<svg class="command-portrait" style="background-image:none" aria-hidden="true" viewBox="0 0 40 34">
      <path fill="${PLAYER_PALETTE[row]}" d="M2 34Q2 23 20 23T38 34"/>
      <ellipse cx="20" cy="16" rx="11" ry="13" fill="#dc9963"/>
      <path fill="#f1c55b" d="M8 15V8Q9 -1 23 2Q33 3 32 14L27 9L25 12L22 8L14 12L15 9Z"/>
      <path fill="#242b31" d="M3 22L9 12H31L37 22Z"/>
      ${[11,29].map(x => `<circle cx="${x}" cy="21" r="8" fill="#4b879b" stroke="#171e23" stroke-width="4"/>
        <circle cx="${x-2}" cy="19" r="2" fill="#ccf4ff"/>`).join("")}
    </svg>`;
  }
  if (column < 0 || row < 0) return "";
  return `<span class="command-portrait" aria-hidden="true" style="background-size:` +
    `${100 * COMMAND_PORTRAITS.length}% ${100 * PLAYER_PALETTE.length}%;` +
    `background-position:${100 * column / (COMMAND_PORTRAITS.length - 1)}% ` +
    `${100 * row / (PLAYER_PALETTE.length - 1)}%"></span>`;
}
