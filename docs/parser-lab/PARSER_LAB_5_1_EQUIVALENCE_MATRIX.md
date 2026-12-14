# CS2 PRO — Parser Lab 5.1 — Matriz de equivalência (adaptador cs2parser → demoparser2)

**Data:** 2026-12-14. **Branch:** `lab/parser-lab-5-1`. Somente laboratório.

**Como ler:** "EQUAL" significa igualdade **célula a célula, com tipo**: o mesmo JSON que o demoparser2 0.42.2 entrega ao shim do código oficial. A comparação é feita por `lab/parser-lab-5-1/tools/frame_diff.py`, sem tolerância numérica.

## 1. Referência (o que é "oficial")

| Item | Valor |
|---|---|
| Parser de referência | demoparser2 0.42.2, build WASM do navegador (fork P11, fonte em `/tmp/cs2pro-demoparser-0422` commit `dd71c09`) |
| Captura | `host/node-host51.ts` com `TRANSPORT=json GOLDEN_OUT=…`: grava cada chamada do código oficial ao `gpBridge` (método, argumentos, resposta) |
| Prova de que a captura é a referência | a mesma execução comparada ao CPython oficial (`compare.py /tmp/l4/cpy_base_1.json`): **EQUIVALENT**, 9.697.112 folhas, 0 diferenças |
| Adaptador | `lab/parser-lab-5-1/adapter/cs2parserBridge.ts` + `demoScan.ts` + `dp2Names.ts` + `demoparser2Semantics.ts` + `gpf1.ts`, sobre cs2parser 3.1.1 |
| Demos | `test60` (pública: test_demo.dem do repositório demoparser, SHA-256 `84a1a419…`); `cache112` (cópia local autorizada, 112 MB, SHA-256 `985f5b78…`) |

O código oficial (`services/cs2-demo-parser`) faz 58 chamadas em test60 e 54 em cache112.

## 2. Chamadas do contrato (todas as chamadas que o código oficial faz)


**test60**

| # | Chamada | Estado | Linhas (frame) ou itens (lista) |
|---|---|---|---|
| 00 | `parseHeader` | EQUAL | — |
| 01 | `listUpdatedFieldsNormal` | EQUAL | 904 itens |
| 02 | `listGameEventsNormal` | EQUAL_AS_SET | 46 itens |
| 03 | `parseEventFrame begin_new_match` | EQUAL | 1 |
| 04 | `parseEventFrame bomb_begindefuse` | EQUAL | 1 |
| 05 | `parseEventFrame bomb_beginplant` | EQUAL | 9 |
| 06 | `parseEventFrame bomb_defused` | EQUAL | 1 |
| 07 | `parseEventFrame bomb_dropped` | EQUAL | 14 |
| 08 | `parseEventFrame bomb_exploded` | EQUAL | 2 |
| 09 | `parseEventFrame bomb_pickup` | EQUAL | 21 |
| 10 | `parseEventFrame bomb_planted` | EQUAL | 7 |
| 11 | `parseEventFrame buytime_ended` | EQUAL | 10 |
| 12 | `parseEventFrame cs_pre_restart` | EQUAL | 10 |
| 13 | `parseEventFrame cs_round_final_beep` | EQUAL | 9 |
| 14 | `parseEventFrame cs_round_start_beep` | EQUAL | 27 |
| 15 | `parseEventFrame cs_win_panel_match` | EQUAL | 1 |
| 16 | `parseEventFrame cs_win_panel_round` | EQUAL | 10 |
| 17 | `parseEventFrame fire_bullets` | EQUAL | 1242 |
| 18 | `parseEventFrame flashbang_detonate` | EQUAL | 48 |
| 19 | `parseEventFrame hegrenade_detonate` | EQUAL | 34 |
| 20 | `parseEventFrame hltv_versioninfo` | EQUAL | 1 |
| 21 | `parseEventFrame inferno_expire` | EQUAL | 25 |
| 22 | `parseEventFrame inferno_startburn` | EQUAL | 25 |
| 23 | `parseEventFrame item_equip` | EQUAL | 2648 |
| 24 | `parseEventFrame item_pickup` | EQUAL | 512 |
| 25 | `parseEventFrame other_death` | EQUAL | 40 |
| 26 | `parseEventFrame player_blind` | EQUAL | 72 |
| 27 | `parseEventFrame player_death` | EQUAL | 73 |
| 28 | `parseEventFrame player_disconnect` | EQUAL | 10 |
| 29 | `parseEventFrame player_footstep` | EQUAL | 512 |
| 30 | `parseEventFrame player_hurt` | EQUAL | 264 |
| 31 | `parseEventFrame player_jump` | EQUAL | 493 |
| 32 | `parseEventFrame player_spawn` | EQUAL | 99 |
| 33 | `parseEventFrame rank_update` | EQUAL | 10 |
| 34 | `parseEventFrame round_announce_match_start` | EQUAL | 1 |
| 35 | `parseEventFrame round_end` | EQUAL | 10 |
| 36 | `parseEventFrame round_freeze_end` | EQUAL | 9 |
| 37 | `parseEventFrame round_mvp` | EQUAL | 9 |
| 38 | `parseEventFrame round_officially_ended` | EQUAL | 9 |
| 39 | `parseEventFrame round_poststart` | EQUAL | 10 |
| 40 | `parseEventFrame round_prestart` | EQUAL | 10 |
| 41 | `parseEventFrame round_start` | EQUAL | 10 |
| 42 | `parseEventFrame round_time_warning` | EQUAL | 1 |
| 43 | `parseEventFrame server_cvar` | EQUAL | 1177 |
| 44 | `parseEventFrame smokegrenade_detonate` | EQUAL | 40 |
| 45 | `parseEventFrame smokegrenade_expired` | EQUAL | 38 |
| 46 | `parseEventFrame weapon_fire` | EQUAL | 1590 |
| 47 | `parseEventFrame weapon_reload` | EQUAL | 59 |
| 48 | `parseEventFrame weapon_zoom` | EQUAL | 74 |
| 49 | `parseEventFrame round_end` | EQUAL | 10 |
| 50 | `parsePlayerInfoFrame` | EQUAL | 10 |
| 51 | `parseTicksFrame` | EQUAL | 49480 |
| 52 | `parseGrenadesFrame` | EQUAL | 517048 |
| 53 | `parseTicksFrame` | EQUAL | 231880 |
| 54 | `parseTicksFrame` | EQUAL | 100 |
| 55 | `parseTicksFrame` | EQUAL | 100 |
| 56 | `parseTicksFrame` | EQUAL | 100 |
| 57 | `parseTicksFrame` | EQUAL | 25480 |

**cache112**

| # | Chamada | Estado | Linhas (frame) ou itens (lista) |
|---|---|---|---|
| 00 | `parseHeader` | EQUAL | — |
| 01 | `listUpdatedFieldsNormal` | EQUAL | 980 itens |
| 02 | `listGameEventsNormal` | EQUAL_AS_SET | 45 itens |
| 03 | `parseEventFrame begin_new_match` | EQUAL | 4 |
| 04 | `parseEventFrame bomb_beginplant` | EQUAL | 4 |
| 05 | `parseEventFrame bomb_dropped` | EQUAL | 26 |
| 06 | `parseEventFrame bomb_exploded` | EQUAL | 3 |
| 07 | `parseEventFrame bomb_pickup` | EQUAL | 33 |
| 08 | `parseEventFrame bomb_planted` | EQUAL | 4 |
| 09 | `parseEventFrame buytime_ended` | EQUAL | 12 |
| 10 | `parseEventFrame chat_message` | EQUAL | 28 |
| 11 | `parseEventFrame cs_pre_restart` | EQUAL | 15 |
| 12 | `parseEventFrame cs_round_final_beep` | EQUAL | 12 |
| 13 | `parseEventFrame cs_round_start_beep` | EQUAL | 36 |
| 14 | `parseEventFrame decoy_detonate` | EQUAL | 1 |
| 15 | `parseEventFrame decoy_started` | EQUAL | 1 |
| 16 | `parseEventFrame fire_bullets` | EQUAL | 1398 |
| 17 | `parseEventFrame flashbang_detonate` | EQUAL | 25 |
| 18 | `parseEventFrame hegrenade_detonate` | EQUAL | 18 |
| 19 | `parseEventFrame hltv_chase` | EQUAL | 189 |
| 20 | `parseEventFrame hltv_versioninfo` | EQUAL | 1 |
| 21 | `parseEventFrame inferno_expire` | EQUAL | 22 |
| 22 | `parseEventFrame inferno_startburn` | EQUAL | 22 |
| 23 | `parseEventFrame item_equip` | EQUAL | 2859 |
| 24 | `parseEventFrame item_pickup` | EQUAL | 728 |
| 25 | `parseEventFrame other_death` | EQUAL | 10 |
| 26 | `parseEventFrame player_blind` | EQUAL | 30 |
| 27 | `parseEventFrame player_chat` | EQUAL | 28 |
| 28 | `parseEventFrame player_connect` | EQUAL | 0 |
| 29 | `parseEventFrame player_connect_full` | EQUAL | 9 |
| 30 | `parseEventFrame player_death` | EQUAL | 94 |
| 31 | `parseEventFrame player_disconnect` | EQUAL | 1 |
| 32 | `parseEventFrame player_footstep` | EQUAL | 321 |
| 33 | `parseEventFrame player_hurt` | EQUAL | 285 |
| 34 | `parseEventFrame player_spawn` | EQUAL | 190 |
| 35 | `parseEventFrame player_team` | EQUAL | 22 |
| 36 | `parseEventFrame round_announce_match_start` | EQUAL | 2 |
| 37 | `parseEventFrame round_freeze_end` | EQUAL | 12 |
| 38 | `parseEventFrame round_officially_ended` | EQUAL | 23 |
| 39 | `parseEventFrame round_poststart` | EQUAL | 15 |
| 40 | `parseEventFrame round_prestart` | EQUAL | 15 |
| 41 | `parseEventFrame round_time_warning` | EQUAL | 1 |
| 42 | `parseEventFrame server_cvar` | EQUAL | 1865 |
| 43 | `parseEventFrame smokegrenade_detonate` | EQUAL | 13 |
| 44 | `parseEventFrame smokegrenade_expired` | EQUAL | 13 |
| 45 | `parseEventFrame weapon_fire` | EQUAL | 1758 |
| 46 | `parseEventFrame weapon_reload` | EQUAL | 116 |
| 47 | `parseEventFrame weapon_zoom` | EQUAL | 345 |
| 48 | `parseEventFrame round_end` | EQUAL | 12 |
| 49 | `parsePlayerInfoFrame` | EQUAL | 0 |
| 50 | `parseTicksFrame` | EQUAL | 55748 |
| 51 | `parseGrenadesFrame` | EQUAL | 651012 |
| 52 | `parseTicksFrame` | EQUAL | 110 |
| 53 | `parseTicksFrame` | EQUAL | 110 |


- **Resultado:** test60 — 57 EQUAL + 1 EQUAL_AS_SET; cache112 — 53 EQUAL + 1 EQUAL_AS_SET. Nenhuma chamada DIFF.
- **EQUAL_AS_SET** só ocorre em `listGameEventsNormal`:
  - os mesmos nomes, em outra ordem;
  - a ordem do demoparser2 é a de iteração do seu `AHashSet` (`game_events_counter`);
  - o código oficial lê a lista como conjunto: `parser.py` linha 200, `{str(name) for name in method()}`;
  - o contrato final é idêntico (cadeia de ponta a ponta, §5).

## 3. Props de `parse_ticks` (as 90 que o código oficial pede)

- O código oficial pede 90 props na chamada principal.
- Em test60, 82 têm coluna. Em cache112, 84.
- As que não têm coluna faltam **igualmente** no demoparser2 e no adaptador. Há dois motivos:
  - a prop não existe no esquema da demo (`aim_punch_angle`, `is_strafing`, `move_state` em cache112; `weapon_purchases_*` nas duas);
  - a coluna nunca recebeu valor. O frame do demoparser2 omite colunas sem valor algum (`p3_frame_from_df`).

Colunas "linhas / None / zero / iguais":
- **None** é célula ausente (não existe valor no demoparser2);
- **zero** é zero verdadeiro.

O adaptador preserva a distinção nos dois sentidos: nenhum None vira 0 e nenhum 0 vira None.

| Prop | Fonte oficial (demoparser2 0.42.2) | Campo cs2parser 3.1.1 | Transformação no adaptador | test60: linhas / None / zero / iguais | cache112: linhas / None / zero / iguais | Equivalência |
|---|---|---|---|---|---|---|
| `X` | custom: coord_from_cell(m_cellX, m_vecX) em f32 | `CCSPlayerPawn.CBodyComponentBaseAnimGraph.m_skeletonInstance.m_vecOrigin.m_cellX` + `.m_vecX` | (cell·512 − 16384) + offset, em f32 (collect_data.rs) | 49480 / 34 / 0 / 49480 | 55748 / 0 / 222 / 55748 | **EQUAL** |
| `Y` | custom: coord_from_cell Y | idem `m_cellY`/`m_vecY` | idem | 49480 / 34 / 0 / 49480 | 55748 / 0 / 222 / 55748 | **EQUAL** |
| `Z` | custom: coord_from_cell Z | idem `m_cellZ`/`m_vecZ` | idem | 49480 / 34 / 0 / 49480 | 55748 / 0 / 222 / 55748 | **EQUAL** |
| `active_weapon` | `CCSPlayerPawn.CCSPlayer_WeaponServices.m_hActiveWeapon` | `CCSPlayerPawn.CCSPlayer_WeaponServices.m_hActiveWeapon` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `active_weapon_name` | custom: WEAPINDICIES[item def index da arma ativa] | `<arma>.m_AttributeManager.m_Item.m_iItemDefinitionIndex` | tabela WEAPINDICIES copiada de csgoproto/maps.rs | 49480 / 8027 / 0 / 49480 | 55748 / 10254 / 0 / 55748 | **EQUAL** |
| `active_weapon_ammo` | weapon prop `m_iClip1` | `<arma>.m_iClip1` | direto pela arma ativa (m_hActiveWeapon) | 49480 / 8027 / 18011 / 49480 | 55748 / 10254 / 17510 / 55748 | **EQUAL** |
| `aim_punch_angle` | `CCSPlayerPawn.m_aimPunchAngle` | `CCSPlayerPawn.m_aimPunchAngle` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | sem coluna nos dois (ausente do esquema ou sem valor) | **EQUAL** |
| `aim_punch_angle_vel` | `CCSPlayerPawn.m_aimPunchAngleVel` | `CCSPlayerPawn.m_aimPunchAngleVel` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | sem coluna nos dois (ausente do esquema ou sem valor) | **EQUAL** |
| `armor_value` | `CCSPlayerPawn.m_ArmorValue` | `CCSPlayerPawn.m_ArmorValue` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 20551 / 49480 | 55748 / 0 / 23198 / 55748 | **EQUAL** |
| `balance` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iAccount` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iAccount` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 4618 / 49480 | 55748 / 0 / 4276 / 55748 | **EQUAL** |
| `cash_spent_this_round` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iCashSpentThisRound` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iCashSpentThisRound` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 8335 / 49480 | 55748 / 0 / 15774 / 55748 | **EQUAL** |
| `current_equip_value` | `CCSPlayerPawn.m_unCurrentEquipmentValue` | `CCSPlayerPawn.m_unCurrentEquipmentValue` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 222 / 55748 | **EQUAL** |
| `death_time` | `CCSPlayerController.m_iPawnLifetimeEnd` | `CCSPlayerController.m_iPawnLifetimeEnd` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 98 / 49480 | 55748 / 0 / 121 / 55748 | **EQUAL** |
| `ducked` | `CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucked` | `CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucked` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64; prop em NON_MULTITHREADABLE_PROPS (modo de passe único) | sem coluna nos dois (ausente do esquema ou sem valor) | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `ducking` | `CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucking` | `CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucking` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64; prop em NON_MULTITHREADABLE_PROPS (modo de passe único) | sem coluna nos dois (ausente do esquema ou sem valor) | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `flash_duration` | `CCSPlayerPawn.m_flFlashDuration` | `CCSPlayerPawn.m_flFlashDuration` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 48091 / 49480 | 55748 / 0 / 55040 / 55748 | **EQUAL** |
| `game_time` | custom: net_tick/64 (f32) | net_Tick lido pelo scan na ordem do fio | net_tick em vigor após o PacketEntities do pacote | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `has_defuser` | `CCSPlayerPawn.CCSPlayer_ItemServices.m_bHasDefuser` | `CCSPlayerPawn.CCSPlayer_ItemServices.m_bHasDefuser` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `has_helmet` | `CCSPlayerPawn.CCSPlayer_ItemServices.m_bHasHelmet` | `CCSPlayerPawn.CCSPlayer_ItemServices.m_bHasHelmet` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `health` | `CCSPlayerPawn.m_iHealth` | `CCSPlayerPawn.m_iHealth` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 7993 / 49480 | 55748 / 0 / 10032 / 55748 | **EQUAL** |
| `in_bomb_zone` | `CCSPlayerPawn.m_bInBombZone` | `CCSPlayerPawn.m_bInBombZone` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `in_buy_zone` | `CCSPlayerPawn.m_bInBuyZone` | `CCSPlayerPawn.m_bInBuyZone` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `in_no_defuse_area` | `CCSPlayerPawn.m_bInNoDefuseArea` | `CCSPlayerPawn.m_bInNoDefuseArea` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_airborne` | custom: m_hGroundEntity == 0xFFFFFF | `CCSPlayerPawn.m_hGroundEntity` | boolean; ausência → false | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_alive` | custom: m_lifeState == 0 | `CCSPlayerPawn.m_lifeState` | boolean; ausência → false | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_defusing` | `CCSPlayerPawn.m_bIsDefusing` | `CCSPlayerPawn.m_bIsDefusing` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_scoped` | `CCSPlayerPawn.m_bIsScoped` | `CCSPlayerPawn.m_bIsScoped` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_strafing` | `CCSPlayerPawn.m_bStrafing` | `CCSPlayerPawn.m_bStrafing` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | sem coluna nos dois (ausente do esquema ou sem valor) | **EQUAL** |
| `is_walking` | `CCSPlayerPawn.m_bIsWalking` | `CCSPlayerPawn.m_bIsWalking` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `last_place_name` | `CCSPlayerPawn.m_szLastPlaceName` | `CCSPlayerPawn.m_szLastPlaceName` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `life_state` | `CCSPlayerPawn.m_lifeState` | `CCSPlayerPawn.m_lifeState` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 41453 / 49480 | 55748 / 0 / 45494 / 55748 | **EQUAL** |
| `move_state` | `CCSPlayerPawn.m_iMoveState` | `CCSPlayerPawn.m_iMoveState` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 22592 / 49480 | sem coluna nos dois (ausente do esquema ou sem valor) | **EQUAL** |
| `pitch` | custom: `CCSPlayerPawn.m_angEyeAngles`[0] | `CCSPlayerPawn.m_angEyeAngles`[0] | qangle_precise: k = (v+180)·2²⁰/360 exato; f32(f32(f32(k)·360)/2²⁰) − 180 (decoder.rs read_bit_coord_pres) | 49480 / 34 / 1675 / 49480 | 55748 / 0 / 3638 / 55748 | **EQUAL** |
| `player_name` | `CCSPlayerController.m_iszPlayerName` | `CCSPlayerController.m_iszPlayerName` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `player_steamid` | `CCSPlayerController.m_steamID` | `CCSPlayerController.m_steamID` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `round_start_equip_value` | `CCSPlayerPawn.m_unRoundStartEquipmentValue` | `CCSPlayerPawn.m_unRoundStartEquipmentValue` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 222 / 55748 | **EQUAL** |
| `score` | `CCSPlayerController.m_iScore` | `CCSPlayerController.m_iScore` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 4983 / 49480 | 55748 / 0 / 9525 / 55748 | **EQUAL** |
| `shots_fired` | `CCSPlayerPawn.m_iShotsFired` | `CCSPlayerPawn.m_iShotsFired` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 43918 / 49480 | 55748 / 0 / 50211 / 55748 | **EQUAL** |
| `spawn_time` | `CCSPlayerController.m_iPawnLifetimeStart` | `CCSPlayerController.m_iPawnLifetimeStart` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 6902 / 49480 | 55748 / 0 / 8874 / 55748 | **EQUAL** |
| `start_balance` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iStartAccount` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iStartAccount` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 0 / 49480 | 55748 / 0 / 1276 / 55748 | **EQUAL** |
| `team_num` | `CCSPlayerPawn.m_iTeamNum` | `CCSPlayerPawn.m_iTeamNum` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 222 / 55748 | **EQUAL** |
| `total_cash_spent` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iTotalCashSpent` | `CCSPlayerController.CCSPlayerController_InGameMoneyServices.m_iTotalCashSpent` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 0 / 1191 / 49480 | 55748 / 0 / 7490 / 55748 | **EQUAL** |
| `velocity` | custom: √(vx²+vy²) das duas posições anteriores coletadas | derivado de X/Y | histórico por jogador atualizado após cada linha coletada; zerado a cada chunk no modo multi-thread | 49480 / 53 / 23442 / 49480 | 55748 / 20 / 28207 / 55748 | **EQUAL** |
| `velocity_X` | custom: (x_último − x_anterior)·64 | derivado de X | idem, f32 | 49480 / 53 / 23473 / 49480 | 55748 / 20 / 28282 / 55748 | **EQUAL** |
| `velocity_Y` | custom | derivado de Y | idem | 49480 / 53 / 23490 / 49480 | 55748 / 20 / 28341 / 55748 | **EQUAL** |
| `velocity_Z` | custom | derivado de Z | idem | 49480 / 53 / 35186 / 49480 | 55748 / 20 / 45815 / 55748 | **EQUAL** |
| `velo_modifier` | `CCSPlayerPawn.m_flVelocityModifier` | `CCSPlayerPawn.m_flVelocityModifier` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `weapon_purchases_this_match` | `CCSPlayerPawn.CCSPlayer_ActionTrackingServices.m_iWeaponPurchasesThisMatch` | ausente do esquema das demos testadas | sem coluna (prop fora do esquema) | sem coluna nos dois (ausente do esquema ou sem valor) | sem coluna nos dois (ausente do esquema ou sem valor) | **EQUAL** |
| `weapon_purchases_this_round` | `…m_iWeaponPurchasesThisRound` | ausente do esquema | sem coluna | sem coluna nos dois (ausente do esquema ou sem valor) | sem coluna nos dois (ausente do esquema ou sem valor) | **EQUAL** |
| `which_bomb_zone` | `CCSPlayerPawn.m_nWhichBombZone` | `CCSPlayerPawn.m_nWhichBombZone` | direto: valor da chave (nome do demoparser2 = nome do cs2parser sem os segmentos de struct embutida); bigint → texto u64 | 49480 / 34 / 48692 / 49480 | 55748 / 0 / 54599 / 55748 | **EQUAL** |
| `yaw` | custom: `m_angEyeAngles`[1] | `CCSPlayerPawn.m_angEyeAngles`[1] | idem pitch | 49480 / 34 / 362 / 49480 | 55748 / 0 / 273 / 55748 | **EQUAL** |
| `kills_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iKills` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iKills` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 5473 / 49480 | 55748 / 0 / 11813 / 55748 | **EQUAL** |
| `deaths_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iDeaths` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iDeaths` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 4079 / 49480 | 55748 / 0 / 6324 / 55748 | **EQUAL** |
| `assists_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iAssists` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iAssists` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 21306 / 49480 | 55748 / 0 / 26639 / 55748 | **EQUAL** |
| `alive_time_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iLiveTime` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iLiveTime` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 4104 / 49480 | 55748 / 0 / 7343 / 55748 | **EQUAL** |
| `headshot_kills_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iHeadShotKills` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iHeadShotKills` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 13407 / 49480 | 55748 / 0 / 19588 / 55748 | **EQUAL** |
| `ace_rounds_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemy5Ks` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iEnemy5Ks` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 49480 / 49480 | 55748 / 0 / 55748 / 55748 | **EQUAL** |
| `4k_rounds_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemy4Ks` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iEnemy4Ks` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 49480 / 49480 | 55748 / 0 / 52352 / 55748 | **EQUAL** |
| `3k_rounds_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemy3Ks` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iEnemy3Ks` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 0 / 48290 / 49480 | 55748 / 0 / 40300 / 55748 | **EQUAL** |
| `damage_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iDamage` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iDamage` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 50 / 5781 / 49480 | 55748 / 3338 / 6515 / 55748 | **EQUAL** |
| `objective_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iObjective` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iObjective` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 50 / 45412 / 49480 | 55748 / 3338 / 39688 / 55748 | **EQUAL** |
| `utility_damage_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iUtilityDamage` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iUtilityDamage` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 50 / 30264 / 49480 | 55748 / 3338 / 36368 / 55748 | **EQUAL** |
| `enemies_flashed_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemiesFlashed` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iEnemiesFlashed` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | 49480 / 50 / 28661 / 49480 | 55748 / 3338 / 37623 / 55748 | **EQUAL** |
| `equipment_value_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEquipmentValue` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iEquipmentValue` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | sem coluna nos dois (ausente do esquema ou sem valor) | 55748 / 0 / 3596 / 55748 | **EQUAL** |
| `money_saved_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iMoneySaved` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iMoneySaved` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | sem coluna nos dois (ausente do esquema ou sem valor) | 55748 / 0 / 55748 / 55748 | **EQUAL** |
| `kill_reward_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iKillReward` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iKillReward` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | sem coluna nos dois (ausente do esquema ou sem valor) | 55748 / 0 / 12827 / 55748 | **EQUAL** |
| `cash_earned_total` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iCashEarned` | `CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_matchStats.m_iCashEarned` | direto de `m_matchStats.*`; os campos de `m_perRoundStats[]` ficam fora (no demoparser2 eles recebem o id de `CSPerRoundStats_t.*`, traverse_fields) | sem coluna nos dois (ausente do esquema ou sem valor) | 55748 / 0 / 7551 / 55748 | **EQUAL** |
| `team_rounds_total` | `CCSTeam.m_iScore` | `CCSTeam.m_iScore` | direto, da entidade CCSTeam cujo m_iTeamNum = team do pawn (find_team_prop); None fora de 1..3 | 49480 / 34 / 6505 / 49480 | 55748 / 222 / 14676 / 55748 | **EQUAL** |
| `team_name` | `CCSTeam.m_szTeamname` | `CCSTeam.m_szTeamname` | direto, da entidade CCSTeam cujo m_iTeamNum = team do pawn (find_team_prop); None fora de 1..3 | 49480 / 34 / 0 / 49480 | 55748 / 222 / 0 / 55748 | **EQUAL** |
| `team_score_first_half` | `CCSTeam.m_scoreFirstHalf` | `CCSTeam.m_scoreFirstHalf` | direto, da entidade CCSTeam cujo m_iTeamNum = team do pawn (find_team_prop); None fora de 1..3 | 49480 / 34 / 6505 / 49480 | 55748 / 222 / 14676 / 55748 | **EQUAL** |
| `team_score_second_half` | `CCSTeam.m_scoreSecondHalf` | `CCSTeam.m_scoreSecondHalf` | direto, da entidade CCSTeam cujo m_iTeamNum = team do pawn (find_team_prop); None fora de 1..3 | 49480 / 34 / 49446 / 49480 | 55748 / 222 / 55526 / 55748 | **EQUAL** |
| `team_score_overtime` | `CCSTeam.m_scoreOvertime` | `CCSTeam.m_scoreOvertime` | direto, da entidade CCSTeam cujo m_iTeamNum = team do pawn (find_team_prop); None fora de 1..3 | 49480 / 34 / 49446 / 49480 | 55748 / 222 / 55526 / 55748 | **EQUAL** |
| `is_freeze_period` | `CCSGameRulesProxy.CCSGameRules.m_bFreezePeriod` | `CCSGameRulesProxy.CCSGameRules.m_bFreezePeriod` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_warmup_period` | `CCSGameRulesProxy.CCSGameRules.m_bWarmupPeriod` | `CCSGameRulesProxy.CCSGameRules.m_bWarmupPeriod` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `match_start_time` | `CCSGameRulesProxy.CCSGameRules.m_fMatchStartTime` | `CCSGameRulesProxy.CCSGameRules.m_fMatchStartTime` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `round_start_time` | `CCSGameRulesProxy.CCSGameRules.m_fRoundStartTime` | `CCSGameRulesProxy.CCSGameRules.m_fRoundStartTime` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `game_start_time` | `CCSGameRulesProxy.CCSGameRules.m_flGameStartTime` | `CCSGameRulesProxy.CCSGameRules.m_flGameStartTime` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `game_phase` | `CCSGameRulesProxy.CCSGameRules.m_gamePhase` | `CCSGameRulesProxy.CCSGameRules.m_gamePhase` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `total_rounds_played` | `CCSGameRulesProxy.CCSGameRules.m_totalRoundsPlayed` | `CCSGameRulesProxy.CCSGameRules.m_totalRoundsPlayed` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 4080 / 49480 | 55748 / 0 / 8008 / 55748 | **EQUAL** |
| `rounds_played_this_phase` | `CCSGameRulesProxy.CCSGameRules.m_nRoundsPlayedThisPhase` | `CCSGameRulesProxy.CCSGameRules.m_nRoundsPlayedThisPhase` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 4170 / 49480 | 55748 / 0 / 4458 / 55748 | **EQUAL** |
| `is_match_started` | `CCSGameRulesProxy.CCSGameRules.m_bHasMatchStarted` | `CCSGameRulesProxy.CCSGameRules.m_bHasMatchStarted` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_bomb_dropped` | `CCSGameRulesProxy.CCSGameRules.m_bBombDropped` | `CCSGameRulesProxy.CCSGameRules.m_bBombDropped` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `is_bomb_planted` | `CCSGameRulesProxy.CCSGameRules.m_bBombPlanted` | `CCSGameRulesProxy.CCSGameRules.m_bBombPlanted` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `round_win_status` | `CCSGameRulesProxy.CCSGameRules.m_iRoundWinStatus` | `CCSGameRulesProxy.CCSGameRules.m_iRoundWinStatus` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 46770 / 49480 | 55748 / 0 / 53718 / 55748 | **EQUAL** |
| `round_win_reason` | `CCSGameRulesProxy.CCSGameRules.m_eRoundWinReason` | `CCSGameRulesProxy.CCSGameRules.m_eRoundWinReason` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 46770 / 49480 | 55748 / 0 / 53718 / 55748 | **EQUAL** |
| `ct_losing_streak` | `CCSGameRulesProxy.CCSGameRules.m_iNumConsecutiveCTLoses` | `CCSGameRulesProxy.CCSGameRules.m_iNumConsecutiveCTLoses` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 11900 / 49480 | 55748 / 0 / 380 / 55748 | **EQUAL** |
| `t_losing_streak` | `CCSGameRulesProxy.CCSGameRules.m_iNumConsecutiveTerroristLoses` | `CCSGameRulesProxy.CCSGameRules.m_iNumConsecutiveTerroristLoses` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 33500 / 49480 | 55748 / 0 / 32540 / 55748 | **EQUAL** |
| `round_in_progress` | `CCSGameRulesProxy.CCSGameRules.m_bRoundInProgress` | `CCSGameRulesProxy.CCSGameRules.m_bRoundInProgress` | direto, lido da entidade de regras (PropType::Rules), uma vez por coleta | 49480 / 0 / 0 / 49480 | 55748 / 0 / 0 / 55748 | **EQUAL** |
| `total_ammo_left` | weapon prop `m_pReserveAmmo` (array fixo, um id para os 2 elementos) | `<arma>.m_pReserveAmmo`[0..1] | elemento escrito por último (inferido das mudanças entre fronteiras de pacote — HIPÓTESE registrada) | 49480 / 8027 / 17271 / 49480 | 55748 / 10254 / 23895 / 55748 | **EQUAL** |
| `stamina` | custom: `CCSPlayer_MovementServices.m_flStamina` | idem | f32 | 49480 / 34 / 46442 / 49480 | 55748 / 0 / 55474 / 55748 | **EQUAL** |


## 4. Regras do demoparser2 reproduzidas (com a origem no código-fonte)

| Regra | Origem no demoparser2 | Como o adaptador reproduz | Evidência |
|---|---|---|---|
| Ordem das mensagens no pacote: evento antes do PacketEntities vê o estado anterior; coleta logo após cada PacketEntities | `second_pass/parser.rs` `parse_packet_from_bitreader` | `demoScan.ts` lê a ordem no arquivo; o gancho `_listenerEpoch` marca o início de cada pacote; snapshots por fronteira | posições de `player_death` (antes: 7 células com o estado do tick seguinte) → EQUAL |
| Full packets não alteram as entidades no passe único | `parse_full_packet_and_break_if_needed` (`parse_all_packets`) | `beginFull`/`endFull`: as propriedades são copiadas e restauradas | `damage_total` (antes: 16.334 células None onde o oficial tem o valor) → EQUAL |
| Passe "multi-thread": um parser novo por full packet; `players`, `projectiles` e histórico de velocidade recomeçam | `parse_demo.rs` `second_pass_multi_threaded` + `NON_MULTITHREADABLE_PROPS` | modo por chamada (single se alguma prop está na lista); estruturas por chunk | granadas: 9.211 linhas extras (CC4/armas) → EQUAL |
| `projectiles` só ganha ids na criação e só perde na exclusão (recriação por cima mantém) | `entities.rs` `create_new_entity`, `check_entity_type` | Proxy sobre `reader.entities` (criação e exclusão síncronas) | `parseGrenadesFrame` 517.048 / 651.012 linhas EQUAL |
| Ângulo de olho `qangle_precise`: inteiro de 20 bits, conta em f32 | `decoder.rs` `read_bit_coord_pres` | recupera o inteiro exato do valor do cs2parser (conta em f64) e refaz em f32; valor fora da grade → erro | `pitch`/`yaw` 49.480 e 55.748 linhas EQUAL (o 5.0 tinha 1.261/4.096) |
| Float quantizado: `low + (high − low)·bits·dec_mul` em f32 | `decoder.rs` `QuantalizedFloat::decode` | recupera `bits` (e confere de volta) e refaz em f32 | coordenadas das granadas EQUAL |
| Array fixo com um id só: vale o elemento escrito por último | `prop_controller.rs` `handle_prop` / `set_id` | elemento alterado por último entre fronteiras (HIPÓTESE, §6) | `total_ammo_left` EQUAL nas 2 demos |
| Nomes: elementos de vetor de struct recebem o id de `<Elem>.<campo>` | `prop_controller.rs` `traverse_fields` (Field::Vector) | o índice de nomes ignora os subcampos de contêiner; `m_matchStats.*` alimenta `*_total` | `kills_total` … `cash_earned_total` EQUAL |
| Ordem das colunas = ordem da travessia dos serializers (por demo) | `insert_propinfo` na 1ª ocorrência do nome | ordem dos ids do cs2parser + subcampos de vetor na posição da 1ª ocorrência | ordens diferentes entre test60 e cache112 reproduzidas |
| Props custom: ordem fixa do `phf_map` `CUSTOM_PLAYER_PROP_IDS` | `prop_controller.rs` | lista fixa (igual nas 2 demos) | EQUAL |
| Eventos custom de entidade (`round_end`, `round_start`, `round_officially_ended`, `cs_win_panel_match`) a partir de **escritas** de campo | `game_events.rs` `listen_for_events`/`emit_events` | Proxy de escrita nas propriedades da entidade de regras (vê escrita de valor igual) | `round_end` de cache112 (12 linhas, incluindo a de criação no tick 1) EQUAL |
| Eventos de mensagem: `fire_bullets`, `rank_update`, `server_cvar` (o vetor de campos não é zerado entre cvars), `chat_message`, `server_message` | `game_events.rs` | handlers por mensagem, com snapshot na posição da mensagem | EQUAL |
| `list_updated_fields`: `full_name` de cada campo decodificado, com travessia só de serializers cujo nome contém certas palavras | `sendtables.rs` + `prop_controller.rs` + `entities.rs` | `dp2Names.ts` refaz a árvore a partir de `CSVCMsg_FlattenedSerializer`; classes extras armazenadas | 904/904 e 980/980 nomes, ordenados |
| `parse_player_info` = mensagem `CS_UM_EndOfMatchAllPlayersData` | `other_netmessages.rs` | handler da mensagem | test60 10 linhas; cache112 0 linhas (sem a mensagem) EQUAL |

## 5. Cadeia completa (motor E = cs2parser + adaptador + Python oficial)

| Demo | Comparação | Folhas | Diferenças semânticas | Diferenças de ambiente | Veredito |
|---|---|---|---|---|---|
| test60 | `compare.py` CPython oficial × motor E (JSON) | 9.697.112 | 0 | 0 | **EQUIVALENT** |
| cache112 | idem | 11.846.974 | 0 | 0 | **EQUIVALENT** |

As repetições (rodadas 1 e 2, transporte JSON e binário) estão no relatório de benchmark. O `compare.py` cobre `parsed`, `prepared_evidence` e `hot`.

## 6. O que não está provado

| Item | Estado | Detalhe |
|---|---|---|
| Ordem de `listGameEventsNormal` | **não reproduzida** | ordem de hash do Rust; o consumidor usa conjunto |
| Elemento escrito por último de `m_pReserveAmmo` | **HIPÓTESE** confirmada em 2 demos | o cs2parser não mostra escritas de valor igual |
| Escrita única de um campo de regras na criação da entidade | contada (`rulesCreationAmbiguousWrites` = 2 por demo), tratada como baseline | para `round_end`, as duas leituras dão o mesmo resultado; para `round_start` não |
| Nomes de chaves que surgem e somem em menos de 32 coletas dentro de contêineres | HIPÓTESE | os contêineres são relidos a cada 32 coletas, em cada full packet e no fim |
| Mudança de PVS (tipo de update 1) | não observada nas 2 demos | o demoparser2 trata como exclusão; o cs2parser ignora sem expor |
| Mais de um PacketEntities por pacote | 0 nas 2 demos; o adaptador marca `packet-with-several-PacketEntities` | não testado |
| Demo pública grande (`ancient329`, 329 MB) | ver relatório final | acima do teto do navegador |
| Equivalência universal | **não afirmada** | 2 demos com cadeia completa |
