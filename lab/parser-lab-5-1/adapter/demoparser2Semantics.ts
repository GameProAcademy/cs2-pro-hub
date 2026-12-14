/**
 * Lab 5.1 — demoparser2 0.42.2 semantics reproduced for the cs2parser adapter.
 *
 * Every rule here is taken from the demoparser2 source the browser artifact is built from
 * (src/parser/src/maps.rs, second_pass/game_events.rs, second_pass/collect_data.rs,
 * second_pass/entities.rs). Nothing is tuned to make a comparison pass: when a rule is not
 * reproduced the adapter answers with an explicit error (errorKind "error"), never a guess.
 */

/** FRIENDLY_NAMES_MAPPING (maps.rs) for the properties the official parser requests. */
export const FRIENDLY_PATH: Record<string, string> = {
  active_weapon: "CCSPlayerPawn.CCSPlayer_WeaponServices.m_hActiveWeapon",
  aim_punch_angle: "CCSPlayerPawn.m_aimPunchAngle",
  aim_punch_angle_vel: "CCSPlayerPawn.m_aimPunchAngleVel",
  armor_value: "CCSPlayerPawn.m_ArmorValue",
  balance: "CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iAccount",
  cash_spent_this_round: "CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iCashSpentThisRound",
  current_equip_value: "CCSPlayerPawn.m_unCurrentEquipmentValue",
  death_time: "CCSPlayerController.m_iPawnLifetimeEnd",
  ducked: "CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucked",
  ducking: "CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucking",
  flash_duration: "CCSPlayerPawn.m_flFlashDuration",
  has_defuser: "CCSPlayerPawn.CCSPlayer_ItemServices.m_bHasDefuser",
  has_helmet: "CCSPlayerPawn.CCSPlayer_ItemServices.m_bHasHelmet",
  health: "CCSPlayerPawn.m_iHealth",
  in_bomb_zone: "CCSPlayerPawn.m_bInBombZone",
  in_buy_zone: "CCSPlayerPawn.m_bInBuyZone",
  in_no_defuse_area: "CCSPlayerPawn.m_bInNoDefuseArea",
  is_defusing: "CCSPlayerPawn.m_bIsDefusing",
  is_scoped: "CCSPlayerPawn.m_bIsScoped",
  is_strafing: "CCSPlayerPawn.m_bStrafing",
  is_walking: "CCSPlayerPawn.m_bIsWalking",
  last_place_name: "CCSPlayerPawn.m_szLastPlaceName",
  life_state: "CCSPlayerPawn.m_lifeState",
  move_state: "CCSPlayerPawn.m_iMoveState",
  player_name: "CCSPlayerController.m_iszPlayerName",
  player_steamid: "CCSPlayerController.m_steamID",
  round_start_equip_value: "CCSPlayerPawn.m_unRoundStartEquipmentValue",
  score: "CCSPlayerController.m_iScore",
  shots_fired: "CCSPlayerPawn.m_iShotsFired",
  spawn_time: "CCSPlayerController.m_iPawnLifetimeStart",
  start_balance: "CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iStartAccount",
  team_num: "CCSPlayerPawn.m_iTeamNum",
  total_cash_spent: "CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iTotalCashSpent",
  velo_modifier: "CCSPlayerPawn.m_flVelocityModifier",
  weapon_purchases_this_match: "CCSPlayerPawn.CCSPlayer_ActionTrackingServices.m_iWeaponPurchasesThisMatch",
  weapon_purchases_this_round: "CCSPlayerPawn.CCSPlayer_ActionTrackingServices.m_iWeaponPurchasesThisRound",
  which_bomb_zone: "CCSPlayerPawn.m_nWhichBombZone",
  kills_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iKills",
  deaths_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iDeaths",
  assists_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iAssists",
  alive_time_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iLiveTime",
  headshot_kills_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iHeadShotKills",
  ace_rounds_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemy5Ks",
  "4k_rounds_total": "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemy4Ks",
  "3k_rounds_total": "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemy3Ks",
  damage_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iDamage",
  objective_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iObjective",
  utility_damage_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iUtilityDamage",
  enemies_flashed_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemiesFlashed",
  equipment_value_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEquipmentValue",
  money_saved_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iMoneySaved",
  kill_reward_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iKillReward",
  cash_earned_total: "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iCashEarned",
  team_rounds_total: "CCSTeam.m_iScore",
  team_name: "CCSTeam.m_szTeamname",
  team_score_first_half: "CCSTeam.m_scoreFirstHalf",
  team_score_second_half: "CCSTeam.m_scoreSecondHalf",
  team_score_overtime: "CCSTeam.m_scoreOvertime",
  is_freeze_period: "CCSGameRulesProxy.CCSGameRules.m_bFreezePeriod",
  is_warmup_period: "CCSGameRulesProxy.CCSGameRules.m_bWarmupPeriod",
  match_start_time: "CCSGameRulesProxy.CCSGameRules.m_fMatchStartTime",
  round_start_time: "CCSGameRulesProxy.CCSGameRules.m_fRoundStartTime",
  game_start_time: "CCSGameRulesProxy.CCSGameRules.m_flGameStartTime",
  game_phase: "CCSGameRulesProxy.CCSGameRules.m_gamePhase",
  total_rounds_played: "CCSGameRulesProxy.CCSGameRules.m_totalRoundsPlayed",
  rounds_played_this_phase: "CCSGameRulesProxy.CCSGameRules.m_nRoundsPlayedThisPhase",
  is_match_started: "CCSGameRulesProxy.CCSGameRules.m_bHasMatchStarted",
  is_bomb_dropped: "CCSGameRulesProxy.CCSGameRules.m_bBombDropped",
  is_bomb_planted: "CCSGameRulesProxy.CCSGameRules.m_bBombPlanted",
  round_win_status: "CCSGameRulesProxy.CCSGameRules.m_iRoundWinStatus",
  round_win_reason: "CCSGameRulesProxy.CCSGameRules.m_eRoundWinReason",
  ct_losing_streak: "CCSGameRulesProxy.CCSGameRules.m_iNumConsecutiveCTLoses",
  t_losing_streak: "CCSGameRulesProxy.CCSGameRules.m_iNumConsecutiveTerroristLoses",
  round_in_progress: "CCSGameRulesProxy.CCSGameRules.m_bRoundInProgress",
};

/** Properties computed by demoparser2 itself (PropType::Custom / GameTime / weapon props). */
export const CUSTOM_PROPS = new Set([
  "X", "Y", "Z", "pitch", "yaw", "is_alive", "is_airborne", "velocity", "velocity_X",
  "velocity_Y", "velocity_Z", "game_time", "active_weapon_name", "active_weapon_ammo",
  "total_ammo_left", "stamina",
]);

/**
 * Column kind of each property in the JSON frame (p3_official_frames.rs). demoparser2 derives it
 * from the field decoder; cs2parser does not expose the decoder, so the kinds are pinned here from
 * the demoparser2 0.42.2 frames (recorded in golden/<demo>.json). A schema change that alters a
 * decoder shows up as a frame difference in the golden comparison, never silently.
 */
export const PROP_KIND: Record<string, string> = {
  active_weapon_ammo: "u32", total_ammo_left: "i32", is_freeze_period: "bool", is_warmup_period: "bool",
  match_start_time: "f32", round_start_time: "f32", game_start_time: "f32", game_phase: "i32",
  total_rounds_played: "i32", rounds_played_this_phase: "i32", is_match_started: "bool",
  is_bomb_dropped: "bool", is_bomb_planted: "bool", round_win_status: "i32", round_win_reason: "i32",
  ct_losing_streak: "i32", t_losing_streak: "i32", round_in_progress: "bool", player_name: "str",
  player_steamid: "u64", balance: "i32", start_balance: "i32", total_cash_spent: "i32",
  cash_spent_this_round: "i32", kills_total: "i32", deaths_total: "i32", assists_total: "i32",
  alive_time_total: "i32", headshot_kills_total: "i32", damage_total: "i32", objective_total: "i32",
  utility_damage_total: "i32", enemies_flashed_total: "i32", ace_rounds_total: "i32",
  "4k_rounds_total": "i32", "3k_rounds_total": "i32", spawn_time: "i32", death_time: "i32",
  score: "i32", health: "i32", life_state: "u32", team_num: "u32", active_weapon: "u32",
  has_defuser: "bool", has_helmet: "bool", is_scoped: "bool", is_walking: "bool", is_defusing: "bool",
  in_no_defuse_area: "bool", move_state: "i32", which_bomb_zone: "i32", shots_fired: "i32",
  armor_value: "i32", velo_modifier: "f32", flash_duration: "f32", is_strafing: "bool",
  current_equip_value: "u32", round_start_equip_value: "u32", last_place_name: "str",
  in_buy_zone: "bool", in_bomb_zone: "bool", aim_punch_angle: "pyxyz", aim_punch_angle_vel: "pyxyz",
  team_rounds_total: "i32", team_name: "str", team_score_first_half: "i32",
  team_score_second_half: "i32", team_score_overtime: "i32", X: "f32", stamina: "f32", pitch: "f32",
  is_alive: "bool", active_weapon_name: "str", velocity_Z: "f32", velocity_X: "f32",
  is_airborne: "bool", velocity: "f32", Y: "f32", Z: "f32", yaw: "f32", velocity_Y: "f32",
  game_time: "f32", ducked: "bool", ducking: "bool",
  weapon_purchases_this_match: "u32", weapon_purchases_this_round: "u32",
  equipment_value_total: "i32", money_saved_total: "i32", kill_reward_total: "i32", cash_earned_total: "i32",
};

/**
 * prop_controller.rs: custom player props are pushed after the schema props, in the iteration
 * order of the phf map CUSTOM_PLAYER_PROP_IDS, and game_time last. That order is not the source
 * order; it is taken from the demoparser2 0.42.2 frames (identical in test60 and cache112).
 */
export const CUSTOM_ORDER = ["X", "stamina", "pitch", "is_alive", "active_weapon_name", "velocity_Z", "velocity_X", "is_airborne", "velocity", "Y", "Z", "yaw", "velocity_Y"];

/** Real (schema) name of every supported non-custom friendly prop. */
export function realName(p: string): string | undefined {
  if (p === "active_weapon_ammo") return "m_iClip1";
  if (p === "total_ammo_left") return "m_pReserveAmmo";
  return FRIENDLY_PATH[p];
}

/**
 * Order demoparser2 writes the property columns in (prop_controller order). Taken from the
 * demoparser2 frame of the official 90-property call; a property outside this list is refused.
 */
export const PROP_ORDER = [
  "active_weapon_ammo", "total_ammo_left", "is_freeze_period", "is_warmup_period", "match_start_time",
  "round_start_time", "game_start_time", "game_phase", "total_rounds_played", "rounds_played_this_phase",
  "is_match_started", "is_bomb_dropped", "is_bomb_planted", "round_win_status", "round_win_reason",
  "ct_losing_streak", "t_losing_streak", "round_in_progress", "player_name", "player_steamid", "balance",
  "start_balance", "total_cash_spent", "cash_spent_this_round", "kills_total", "deaths_total",
  "assists_total", "alive_time_total", "headshot_kills_total", "damage_total", "objective_total",
  "utility_damage_total", "enemies_flashed_total", "ace_rounds_total", "4k_rounds_total",
  "3k_rounds_total", "spawn_time", "death_time", "score", "health", "life_state", "team_num",
  "active_weapon", "has_defuser", "has_helmet", "is_scoped", "is_walking", "is_defusing",
  "in_no_defuse_area", "move_state", "which_bomb_zone", "shots_fired", "armor_value", "velo_modifier",
  "flash_duration", "is_strafing", "current_equip_value", "round_start_equip_value", "last_place_name",
  "in_buy_zone", "in_bomb_zone", "aim_punch_angle", "aim_punch_angle_vel", "team_rounds_total",
  "team_name", "team_score_first_half", "team_score_second_half", "team_score_overtime", "X", "stamina",
  "pitch", "is_alive", "active_weapon_name", "velocity_Z", "velocity_X", "is_airborne", "velocity", "Y",
  "Z", "yaw", "velocity_Y", "game_time",
];

/** HIT_GROUP (maps.rs). */
export const HIT_GROUP: Record<number, string> = {
  0: "generic", 1: "head", 2: "chest", 3: "stomach", 4: "left_arm", 5: "right_arm", 6: "left_leg",
  7: "right_leg", 8: "neck", 10: "gear",
};

/** game_events.rs */
export const INTERNAL_EVENT_FIELDS = new Set([
  "userid", "attacker", "assister", "userid_pawn", "attacker_pawn", "assister_pawn", "victim", "victim_pawn",
]);
export const ENTITIES_FIRST_EVENTS = new Set(["inferno_startburn", "decoy_started", "inferno_expire"]);
export const REMOVED_EVENTS = new Set(["server_cvar", "player_connect"]);

/** entity_handle.rs */
export function entityHandleIndex(handle: number): number {
  const h = handle >>> 0;
  if (h === 0x00ffffff || h === 0xffffffff) return -1;
  return h & 0x3fff;
}

/** collect_data.rs coord_from_cell, in f32 arithmetic as the Rust code does. */
export function coordFromCell(cell: unknown, offset: unknown): number | null {
  if (typeof cell !== "number" || typeof offset !== "number") return null;
  const f = Math.fround;
  const cellCoord = f(f(f(cell) * 512) - 16384);
  return f(cellCoord + f(offset));
}

/** demoparser2 property naming (entities.rs + flattened struct names): see names rule tests. */
export function isWeaponProp(fullName: string): boolean {
  const a = fullName.split(".")[0] ?? "";
  return ((a.includes("Weapon") || a.includes("AK")) && !a.includes("Player")) || a.includes("CDEagle");
}
export function isGrenadeProp(fullName: string): boolean {
  if (fullName.includes("CCSPlayer")) return false;
  return ["Molo", "Inc", "Infer", "Projectile", "Grenade", "Flash"].some((p) => fullName.includes(p));
}
export function shouldEmitPropToListen(name: string): boolean {
  const first = name.split(".")[0];
  if (first === "CCSGameRulesProxy" || first === "CCSTeam" || first === "CCSPlayerPawn" || first === "CCSPlayerController")
    return true;
  return isWeaponProp(name) || isGrenadeProp(name);
}
/** prop_controller.rs is_grenade_or_weapon (first segment only). */
export function isGrenadeOrWeaponName(fullName: string): boolean {
  const a = fullName.split(".")[0] ?? "";
  const weapon =
    ((a.includes("Weapon") || a.includes("AK")) && !a.includes("Player")) || a.includes("Knife") || a.includes("CDEagle") ||
    a.includes("C4") || a.includes("Molo") || a.includes("Inc") || a.includes("Infer");
  const proj = (a.includes("Projectile") || a.includes("Grenade") || a.includes("Flash")) && !a.includes("Player");
  return weapon || proj;
}
/** entities.rs convert_weapon_prefix_to_general */
export function convertWeaponPrefix(fullName: string): string {
  const s = fullName.split(".");
  if (isGrenadeProp(fullName)) return "Grenade." + s.slice(1).join(".");
  if (isGrenadeOrWeaponName(fullName)) return "Weapon." + s.slice(1).join(".");
  return fullName;
}

/** maps.rs ROUND_WIN_REASON */
export const ROUND_WIN_REASON: Record<number, string> = {"0": "still_in_progress", "1": "bomb_exploded", "2": "vip_escaped", "3": "vip_killed", "4": "t_saved", "5": "ct_stopped_escape", "6": "RoundEndReasonTerroristsStopped", "7": "bomb_defused", "8": "t_killed", "9": "ct_killed", "10": "draw", "11": "hostage_rescued", "12": "time_ran_out", "13": "RoundEndReasonHostagesNotRescued", "14": "terrorists_not_escaped", "15": "vip_not_escaped", "16": "game_start", "17": "t_surrender", "18": "ct_surrender", "19": "t_planted", "20": "ct_reached_hostage"};
/** maps.rs ROUND_WIN_REASON_TO_WINNER */
export const ROUND_WIN_REASON_TO_WINNER: Record<number, string> = {"1": "T", "4": "CT", "5": "CT", "6": "CT", "7": "CT", "8": "CT", "9": "T", "11": "CT", "12": "CT", "13": "T", "14": "CT", "17": "CT", "18": "T", "19": "CT", "20": "CT"};
