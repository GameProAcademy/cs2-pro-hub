/** Game icon of each declared role and goal (decorative; the name is always written next to it). */
import type { GameIconName } from "@/components/common/GameIcon";

export const ROLE_ICON: Record<string, GameIconName> = {
  IGL: "map",
  ENTRY: "opening",
  TRADE: "trade",
  RIFLER: "rifle",
  AWPER: "sniper",
  SUPPORT: "flash",
  LURKER: "knife",
  ANCHOR: "shield",
  FLEX: "crosshair",
};

export const GOAL_ICON: Record<string, GameIconName> = {
  CLIMB_RATING: "trend",
  AIM_MECHANICS: "crosshair",
  GAMESENSE_DECISION: "map",
  CONSISTENCY: "target",
  COMPETITIVE_TEAM: "trade",
  PRO_CAREER: "clutch",
};
