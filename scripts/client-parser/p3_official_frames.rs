
// ---------------------------------------------------------------------------------------------
// P3 (CS2 PRO browser parser): column frames that mirror the demoparser2 0.42.2 PYTHON binding.
//
// Appended verbatim to src/wasm/src/lib.rs by build_demoparser2_wasm_0422.py
// (apply_p3_wrapper_patches). Nothing in the parser core changes.
//
// Each export below copies, for one Python API, the exact ParserInputs and the parsing
// mode (ParsingMode::Normal, as src/python/src/lib.rs does) and then the same column
// assembly (series_from_event / the prop_infos loop of parse_ticks and parse_grenades /
// parse_player_info). On wasm32, rayon-core 1.12.1 has no threads and falls back to the
// current thread, so the multi-threaded second pass (one SecondPassParser per full packet,
// results combined in offset order) runs sequentially. That gives the same algorithm and
// the same output as the native Python build. The upstream WASM wrapper exports
// (ForceSingleThreaded) are kept unchanged.
//
// Result: { columns: string[], kinds: string[], data: any[][], emptyList: bool }
//   kinds: "bool" | "u32" | "i32" | "f32" | "u64" | "str" | "null"   (Arrow/polars series)
//          "pystrlist" | "pyu64list" | "pyu32list" | "pyxyz" | "pyxy" | "pystickers"
//          | "pyinputhistory" | "pysubtick"                         (Python objects inserted)
//   Missing cells are null. u64 values travel as decimal strings (exact).
//   emptyList: the Python binding returns `[]` (not a DataFrame) for this call.
// The pandas conversion (nulls -> NaN/None, int -> float when a column has nulls) is done
// by the Python shim, exactly as polars.DataFrame.to_pandas() does it under CPython.
// ---------------------------------------------------------------------------------------------
#[derive(serde::Serialize)]
#[serde(untagged)]
enum P3Col {
    Bool(Vec<Option<bool>>),
    U32(Vec<Option<u32>>),
    I32(Vec<Option<i32>>),
    F32(Vec<Option<f32>>),
    Text(Vec<Option<String>>),
    TextList(Vec<Option<Vec<String>>>),
    Xyz(Vec<Option<[f32; 3]>>),
    Xy(Vec<Option<[f32; 2]>>),
    Stickers(Vec<Vec<parser::second_pass::variants::Sticker>>),
    Inputs(Vec<Vec<parser::second_pass::variants::InputHistory>>),
    Subticks(Vec<Vec<parser::second_pass::variants::UserCmdSubtickMove>>),
}

#[derive(serde::Serialize)]
struct P3Frame {
    columns: Vec<String>,
    kinds: Vec<&'static str>,
    data: Vec<P3Col>,
    #[serde(rename = "emptyList")]
    empty_list: bool,
}

impl P3Frame {
    fn new() -> Self {
        P3Frame { columns: vec![], kinds: vec![], data: vec![], empty_list: false }
    }
    fn push(&mut self, name: String, kind: &'static str, col: P3Col) {
        self.columns.push(name);
        self.kinds.push(kind);
        self.data.push(col);
    }
}

fn p3_to_js(frame: &P3Frame) -> Result<JsValue, JsError> {
    let serializer = serde_wasm_bindgen::Serializer::new().serialize_missing_as_null(true);
    match serde::Serialize::serialize(frame, &serializer) {
        Ok(v) => Ok(v),
        Err(e) => Err(JsError::new(&format!("{}", e))),
    }
}

fn p3_strings(values: Option<Vec<JsValue>>) -> Vec<String> {
    match values {
        Some(p) => p.iter().filter_map(|s| s.as_string()).collect::<Vec<_>>(),
        None => vec![],
    }
}

fn p3_u64_text(v: &[Option<u64>]) -> Vec<Option<String>> {
    v.iter().map(|x| x.map(|n| n.to_string())).collect()
}

fn p3_u64_lists(v: &[Vec<u64>]) -> Vec<Option<Vec<String>>> {
    v.iter().map(|x| Some(x.iter().map(|n| n.to_string()).collect())).collect()
}

fn p3_u32_lists(v: &[Vec<u32>]) -> Vec<Option<Vec<String>>> {
    v.iter().map(|x| Some(x.iter().map(|n| n.to_string()).collect())).collect()
}

/// The prop_infos loop of the Python parse_ticks (with_extended = true) and parse_grenades
/// (with_extended = false: Stickers, InputHistory and UserCmdSubtickMoves are skipped there).
fn p3_frame_from_df<S: std::hash::BuildHasher>(
    prop_infos: Vec<parser::first_pass::prop_controller::PropInfo>,
    df: &std::collections::HashMap<u32, parser::second_pass::variants::PropColumn, S>,
    with_extended: bool,
) -> P3Frame {
    use parser::second_pass::variants::VarVec;
    let mut frame = P3Frame::new();
    for prop_info in prop_infos {
        let column = match df.get(&prop_info.id) {
            Some(c) => c,
            None => continue,
        };
        let name = prop_info.prop_friendly_name.clone();
        match &column.data {
            Some(VarVec::F32(data)) => frame.push(name, "f32", P3Col::F32(data.clone())),
            Some(VarVec::I32(data)) => frame.push(name, "i32", P3Col::I32(data.clone())),
            Some(VarVec::U64(data)) => frame.push(name, "u64", P3Col::Text(p3_u64_text(data))),
            Some(VarVec::U32(data)) => frame.push(name, "u32", P3Col::U32(data.clone())),
            Some(VarVec::Bool(data)) => frame.push(name, "bool", P3Col::Bool(data.clone())),
            Some(VarVec::String(data)) => frame.push(name, "str", P3Col::Text(data.clone())),
            Some(VarVec::StringVec(data)) => frame.push(
                name,
                "pystrlist",
                P3Col::TextList(data.iter().map(|x| Some(x.clone())).collect()),
            ),
            Some(VarVec::U64Vec(data)) => frame.push(name, "pyu64list", P3Col::TextList(p3_u64_lists(data))),
            Some(VarVec::XYZVec(data)) => frame.push(name, "pyxyz", P3Col::Xyz(data.clone())),
            Some(VarVec::U32Vec(data)) => frame.push(name, "pyu32list", P3Col::TextList(p3_u32_lists(data))),
            Some(VarVec::Stickers(data)) if with_extended => {
                frame.push(name, "pystickers", P3Col::Stickers(data.clone()))
            }
            Some(VarVec::InputHistory(data)) if with_extended => {
                frame.push(name, "pyinputhistory", P3Col::Inputs(data.clone()))
            }
            Some(VarVec::UserCmdSubtickMoves(data)) if with_extended => {
                frame.push(name, "pysubtick", P3Col::Subticks(data.clone()))
            }
            _ => {}
        }
    }
    frame
}

/// series_from_event of the Python binding: one column per event key, typed by its first
/// non-null value; cells of another type become null; sorted column names. Returns
/// emptyList when the Python binding would answer `[]` (no Arrow rows, or a key whose
/// value type the binding cannot represent).
fn p3_frame_from_events(events: &[parser::second_pass::game_events::GameEvent]) -> Result<P3Frame, JsError> {
    use parser::second_pass::variants::Variant;
    let mut order: Vec<String> = vec![];
    let mut groups: HashMap<String, Vec<Option<Variant>>> = HashMap::default();
    for event in events {
        for field in &event.fields {
            if !groups.contains_key(&field.name) {
                order.push(field.name.clone());
                groups.insert(field.name.clone(), vec![]);
            }
            groups.get_mut(&field.name).unwrap().push(field.data.clone());
        }
    }
    order.sort();
    let mut frame = P3Frame::new();
    let mut rows = 0usize;
    for name in order {
        let vals = &groups[&name];
        let mut kind: Option<&'static str> = None;
        for v in vals {
            let k = match v {
                Some(Variant::Bool(_)) => Some("bool"),
                Some(Variant::I32(_)) => Some("i32"),
                Some(Variant::F32(_)) => Some("f32"),
                Some(Variant::String(_)) => Some("str"),
                Some(Variant::U64(_)) => Some("u64"),
                Some(Variant::U32(_)) => Some("u32"),
                Some(Variant::StringVec(_)) => Some("pystrlist"),
                Some(Variant::U64Vec(_)) => Some("pyu64list"),
                // The binding types a U32Vec key as U64Vec, then keeps only U64Vec cells.
                Some(Variant::U32Vec(_)) => Some("pyu64list"),
                Some(Variant::Stickers(_)) => Some("pystickers"),
                Some(Variant::VecXYZ(_)) => Some("pyxyz"),
                Some(Variant::VecXY(_)) => Some("pyxy"),
                None => None,
                _ => {
                    // UnknownGameEventVariant -> the Python parse_event returns [].
                    let mut empty = P3Frame::new();
                    empty.empty_list = true;
                    return Ok(empty);
                }
            };
            if k.is_some() && kind.is_none() {
                kind = k;
            }
        }
        match kind {
            None => {
                rows = rows.max(vals.len());
                frame.push(name, "null", P3Col::I32(vals.iter().map(|_| None).collect()));
            }
            Some("bool") => {
                rows = rows.max(vals.len());
                let c = vals.iter().map(|v| if let Some(Variant::Bool(x)) = v { Some(*x) } else { None }).collect();
                frame.push(name, "bool", P3Col::Bool(c));
            }
            Some("f32") => {
                rows = rows.max(vals.len());
                let c = vals.iter().map(|v| if let Some(Variant::F32(x)) = v { Some(*x) } else { None }).collect();
                frame.push(name, "f32", P3Col::F32(c));
            }
            Some("u32") => {
                rows = rows.max(vals.len());
                let c = vals.iter().map(|v| if let Some(Variant::U32(x)) = v { Some(*x) } else { None }).collect();
                frame.push(name, "u32", P3Col::U32(c));
            }
            Some("i32") => {
                rows = rows.max(vals.len());
                let c = vals.iter().map(|v| if let Some(Variant::I32(x)) = v { Some(*x) } else { None }).collect();
                frame.push(name, "i32", P3Col::I32(c));
            }
            Some("u64") => {
                rows = rows.max(vals.len());
                let c = vals
                    .iter()
                    .map(|v| if let Some(Variant::U64(x)) = v { Some(x.to_string()) } else { None })
                    .collect();
                frame.push(name, "u64", P3Col::Text(c));
            }
            Some("str") => {
                rows = rows.max(vals.len());
                let c = vals
                    .iter()
                    .map(|v| if let Some(Variant::String(x)) = v { Some(x.clone()) } else { None })
                    .collect();
                frame.push(name, "str", P3Col::Text(c));
            }
            Some("pystrlist") => {
                let c = vals
                    .iter()
                    .map(|v| if let Some(Variant::StringVec(x)) = v { Some(x.clone()) } else { None })
                    .collect();
                frame.push(name, "pystrlist", P3Col::TextList(c));
            }
            Some("pyu64list") => {
                let c = vals
                    .iter()
                    .map(|v| {
                        if let Some(Variant::U64Vec(x)) = v {
                            Some(x.iter().map(|n| n.to_string()).collect())
                        } else {
                            None
                        }
                    })
                    .collect();
                frame.push(name, "pyu64list", P3Col::TextList(c));
            }
            Some("pyxyz") => {
                let c = vals.iter().map(|v| if let Some(Variant::VecXYZ(x)) = v { Some(*x) } else { None }).collect();
                frame.push(name, "pyxyz", P3Col::Xyz(c));
            }
            Some("pyxy") => {
                let c = vals.iter().map(|v| if let Some(Variant::VecXY(x)) = v { Some(*x) } else { None }).collect();
                frame.push(name, "pyxy", P3Col::Xy(c));
            }
            Some("pystickers") => {
                let c = vals
                    .iter()
                    .map(|v| if let Some(Variant::Stickers(x)) = v { x.clone() } else { vec![] })
                    .collect();
                frame.push(name, "pystickers", P3Col::Stickers(c));
            }
            Some(_) => {}
        }
    }
    if rows == 0 {
        let mut empty = P3Frame::new();
        empty.empty_list = true;
        return Ok(empty);
    }
    // The native binding builds one DataFrame from these series and unwraps the result: keys
    // present in only some events (series of different lengths) panic there. Same outcome here.
    for (name, vals) in groups.iter() {
        if vals.len() != rows {
            return Err(JsError::new(&format!("[[panic]]event key series length mismatch: {}", name)));
        }
    }
    Ok(frame)
}

fn p3_inputs<'a>(
    huf: &'a Vec<(u8, u8)>,
    player_props: &[String],
    other_props: &[String],
) -> Result<
    (
        Vec<String>,
        Vec<String>,
        Vec<(String, String)>,
        &'a Vec<(u8, u8)>,
    ),
    JsError,
> {
    // The native binding raises ValueError for an unknown property name in parse_event and
    // parse_grenades (Exception in parse_ticks): tagged so the shim raises the same class.
    let real_player = match rm_user_friendly_names(&player_props.to_vec()) {
        Ok(n) => n,
        Err(e) => return Err(JsError::new(&format!("[[value]]{}", e))),
    };
    let real_other = match rm_user_friendly_names(&other_props.to_vec()) {
        Ok(n) => n,
        Err(e) => return Err(JsError::new(&format!("[[value]]{}", e))),
    };
    let mut names: Vec<(String, String)> = vec![];
    for (real, friendly) in real_player.iter().zip(player_props) {
        names.push((real.clone(), friendly.clone()));
    }
    for (real, friendly) in real_other.iter().zip(other_props) {
        names.push((real.clone(), friendly.clone()));
    }
    Ok((real_player, real_other, names, huf))
}

/// Mirror of the Python `DemoParser.parse_event(event_name, *, player, other)`.
#[wasm_bindgen]
pub fn parseEventFrame(
    file: Vec<u8>,
    event_name: String,
    wanted_player_props: Option<Vec<JsValue>>,
    wanted_other_props: Option<Vec<JsValue>>,
) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let player_props = p3_strings(wanted_player_props);
    let other_props = p3_strings(wanted_other_props);
    let (real_player, real_other, names, huf_ref) = p3_inputs(&huf, &player_props, &other_props)?;
    let mut names_map = HashMap::default();
    for (real, friendly) in names {
        names_map.insert(real, friendly);
    }
    let settings = ParserInputs {
        real_name_to_og_name: names_map.into(),
        wanted_players: vec![],
        wanted_player_props: real_player,
        wanted_other_props: real_other,
        wanted_events: vec![event_name],
        wanted_prop_states: HashMap::default().into(),
        parse_ents: true,
        wanted_ticks: vec![],
        parse_projectiles: false,
        parse_grenades: false,
        parse_weapons: false,
        only_header: true,
        list_props: false,
        only_convars: false,
        huffman_lookup_table: huf_ref,
        order_by_steamid: false,
        fallback_bytes: None,
    };
    let mut parser = Parser::new(settings, parser::parse_demo::ParsingMode::Normal);
    let output = match parser.parse_demo(&file) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    drop(file);
    p3_to_js(&p3_frame_from_events(&output.game_events)?)
}

/// Mirror of the Python `DemoParser.parse_ticks(wanted_props, *, players, ticks)`
/// (prop_states is not supported here; the official parser never passes it).
#[wasm_bindgen]
pub fn parseTicksFrame(
    file: Vec<u8>,
    wanted_props: Option<Vec<JsValue>>,
    wanted_ticks: Option<Vec<i32>>,
    wanted_players: Option<Vec<JsValue>>,
) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let props = p3_strings(wanted_props);
    let mut players: Vec<u64> = vec![];
    for p in p3_strings(wanted_players) {
        match p.parse::<u64>() {
            Ok(n) => players.push(n),
            Err(_) => return Err(JsError::new("invalid steamid in players")),
        }
    }
    let (real_props, _, names, huf_ref) = p3_inputs(&huf, &props, &[])?;
    let mut names_map = HashMap::default();
    for (real, friendly) in names {
        names_map.insert(real, friendly);
    }
    let settings = ParserInputs {
        real_name_to_og_name: names_map.into(),
        wanted_players: players,
        wanted_player_props: real_props,
        wanted_other_props: vec![],
        wanted_events: vec![],
        wanted_prop_states: HashMap::default().into(),
        parse_ents: true,
        wanted_ticks: wanted_ticks.unwrap_or_default(),
        parse_projectiles: false,
        parse_grenades: false,
        parse_weapons: false,
        only_header: true,
        list_props: false,
        only_convars: false,
        huffman_lookup_table: huf_ref,
        order_by_steamid: false,
        fallback_bytes: None,
    };
    let mut parser = Parser::new(settings, parser::parse_demo::ParsingMode::Normal);
    let output = match parser.parse_demo(&file) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    drop(file);
    let prop_infos = output.prop_controller.prop_infos.clone();
    p3_to_js(&p3_frame_from_df(prop_infos, &*output.df, true))
}

/// Mirror of the Python `DemoParser.parse_grenades(*, extra, grenades)`.
#[wasm_bindgen]
pub fn parseGrenadesFrame(
    file: Vec<u8>,
    extra: Option<Vec<JsValue>>,
    grenades: Option<bool>,
) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let extra = p3_strings(extra);
    let (_, real_other, names, huf_ref) = p3_inputs(&huf, &[], &extra)?;
    let mut names_map = HashMap::default();
    for (real, friendly) in names {
        names_map.insert(real, friendly);
    }
    let settings = ParserInputs {
        real_name_to_og_name: names_map.into(),
        wanted_players: vec![],
        wanted_player_props: vec![],
        wanted_other_props: real_other,
        wanted_events: vec![],
        wanted_prop_states: HashMap::default().into(),
        parse_ents: true,
        wanted_ticks: vec![],
        parse_projectiles: true,
        parse_grenades: grenades.unwrap_or_default(),
        parse_weapons: false,
        only_header: false,
        list_props: false,
        only_convars: false,
        huffman_lookup_table: huf_ref,
        order_by_steamid: false,
        fallback_bytes: None,
    };
    let mut parser = Parser::new(settings, parser::parse_demo::ParsingMode::Normal);
    let output = match parser.parse_demo(&file) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    drop(file);
    let prop_infos = output.prop_controller.prop_infos.clone();
    p3_to_js(&p3_frame_from_df(prop_infos, &*output.df, false))
}

/// Mirror of the Python `DemoParser.parse_player_info()` (columns steamid, name, team_number).
#[wasm_bindgen]
pub fn parsePlayerInfoFrame(file: Vec<u8>) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let settings = ParserInputs {
        real_name_to_og_name: HashMap::default().into(),
        wanted_players: vec![],
        wanted_player_props: vec![],
        wanted_other_props: vec![],
        wanted_events: vec![],
        wanted_prop_states: HashMap::default().into(),
        parse_ents: false,
        wanted_ticks: vec![],
        parse_projectiles: false,
        parse_grenades: false,
        parse_weapons: false,
        only_header: true,
        list_props: false,
        only_convars: false,
        huffman_lookup_table: &huf,
        order_by_steamid: false,
        fallback_bytes: None,
    };
    let mut parser = Parser::new(settings, parser::parse_demo::ParsingMode::Normal);
    let output = match parser.parse_demo(&file) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    drop(file);
    let mut frame = P3Frame::new();
    frame.push(
        "steamid".to_string(),
        "u64",
        P3Col::Text(output.player_md.iter().map(|p| p.steamid.map(|n| n.to_string())).collect()),
    );
    frame.push(
        "name".to_string(),
        "str",
        P3Col::Text(output.player_md.iter().map(|p| p.name.clone()).collect()),
    );
    frame.push(
        "team_number".to_string(),
        "i32",
        P3Col::I32(output.player_md.iter().map(|p| p.team_number).collect()),
    );
    p3_to_js(&frame)
}

fn p3_list_inputs<'a>(huf: &'a Vec<(u8, u8)>, events: &str, parse_ents: bool, list_props: bool) -> ParserInputs<'a> {
    ParserInputs {
        real_name_to_og_name: HashMap::default().into(),
        wanted_players: vec![],
        wanted_player_props: vec![],
        wanted_other_props: vec![],
        wanted_events: vec![events.to_string()],
        wanted_prop_states: HashMap::default().into(),
        parse_ents,
        wanted_ticks: vec![],
        parse_projectiles: false,
        parse_grenades: false,
        parse_weapons: false,
        only_header: false,
        list_props,
        only_convars: false,
        huffman_lookup_table: huf,
        order_by_steamid: false,
        fallback_bytes: None,
    }
}

/// Mirror of the Python `DemoParser.list_updated_fields()` (ParsingMode::Normal: the union
/// of the property names updated in every full-packet segment, as the native build lists them).
#[wasm_bindgen]
pub fn listUpdatedFieldsNormal(file: Vec<u8>) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let mut parser = Parser::new(p3_list_inputs(&huf, "none", true, true), parser::parse_demo::ParsingMode::Normal);
    let output = match parser.parse_demo(&file) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    drop(file);
    let names: Vec<String> = output.uniq_prop_names.clone();
    match serde_wasm_bindgen::to_value(&names) {
        Ok(v) => Ok(v),
        Err(e) => Err(JsError::new(&format!("{}", e))),
    }
}

/// Mirror of the Python `DemoParser.list_game_events()` (ParsingMode::Normal).
#[wasm_bindgen]
pub fn listGameEventsNormal(file: Vec<u8>) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let mut parser = Parser::new(p3_list_inputs(&huf, "all", false, false), parser::parse_demo::ParsingMode::Normal);
    let output = match parser.parse_demo(&file) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    drop(file);
    let names: Vec<String> = output.game_events_counter.iter().cloned().collect();
    match serde_wasm_bindgen::to_value(&names) {
        Ok(v) => Ok(v),
        Err(e) => Err(JsError::new(&format!("{}", e))),
    }
}
