import { PLAYER_PALETTE } from "../../config.js";
import { KIND } from "../../protocol.js";

// Column order for scripts/art/command-portraits.mjs. Each player color owns one row.
export const COMMAND_PORTRAITS = Object.freeze([
  KIND.WORKER, KIND.RIFLEMAN, KIND.MACHINE_GUNNER, KIND.PANZERFAUST,
  KIND.SCOUT_CAR, KIND.TANK, KIND.COMMAND_CAR, KIND.MORTAR_TEAM,
  KIND.ANTI_TANK_GUN, KIND.ARTILLERY, KIND.ROCKET_LAUNCHER,
  KIND.WARRIOR, KIND.BOW_NOVICE, KIND.WIND_ADEPT, KIND.WAR_ADEPT, KIND.MAGIC_ADEPT, KIND.BINOCULARS,
]);

export function commandPortrait(kind, teamColor) {
  const column = COMMAND_PORTRAITS.indexOf(kind);
  const row = PLAYER_PALETTE.indexOf(teamColor?.toLowerCase?.());
  if (column < 0 || row < 0) return "";
  return `<span class="command-portrait" aria-hidden="true" style="background-size:` +
    `${100 * COMMAND_PORTRAITS.length}% ${100 * PLAYER_PALETTE.length}%;` +
    `background-position:${100 * column / (COMMAND_PORTRAITS.length - 1)}% ` +
    `${100 * row / (PLAYER_PALETTE.length - 1)}%"></span>`;
}
