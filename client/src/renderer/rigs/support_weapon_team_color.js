import { KIND } from "../../protocol.js";
import { hexToInt } from "../shared.js";

// Separate support-weapon roles by paint value while keeping the owner's hue.
// Fixed metal, tires, alpha and the authored paint shading are not modified.
export function supportWeaponTeamColor(color, kind) {
  const value = hexToInt(color);
  if (kind !== KIND.ANTI_TANK_GUN && kind !== KIND.MORTAR_TEAM) return value;
  const channel = shift => {
    const source = (value >> shift) & 255;
    return Math.round(kind === KIND.ANTI_TANK_GUN
      ? source * 0.65
      : source + (255 - source) * 0.4);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
