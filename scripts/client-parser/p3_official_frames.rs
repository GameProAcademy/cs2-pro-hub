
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
    p3_frame_from_events_text(events).map_err(|text| JsError::new(&text))
}

fn p3_frame_from_events_text(events: &[parser::second_pass::game_events::GameEvent]) -> Result<P3Frame, String> {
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
            return Err(format!("[[panic]]event key series length mismatch: {}", name));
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
fn parseEventFrame_inner(input: P3Input,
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
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    p3_to_js(&p3_frame_from_events(&output.game_events)?)
}

/// Mirror of the Python `DemoParser.parse_ticks(wanted_props, *, players, ticks)`
/// (prop_states is not supported here; the official parser never passes it).
fn parseTicksFrame_inner(input: P3Input,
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
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    let prop_infos = output.prop_controller.prop_infos.clone();
    p3_to_js(&p3_frame_from_df(prop_infos, &*output.df, true))
}

/// Mirror of the Python `DemoParser.parse_grenades(*, extra, grenades)`.
fn parseGrenadesFrame_inner(input: P3Input,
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
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    let prop_infos = output.prop_controller.prop_infos.clone();
    p3_to_js(&p3_frame_from_df(prop_infos, &*output.df, false))
}

/// Mirror of the Python `DemoParser.parse_player_info()` (columns steamid, name, team_number).
fn parsePlayerInfoFrame_inner(input: P3Input,) -> Result<JsValue, JsError> {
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
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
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
fn listUpdatedFieldsNormal_inner(input: P3Input,) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let mut parser = Parser::new(p3_list_inputs(&huf, "none", true, true), parser::parse_demo::ParsingMode::Normal);
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    let names: Vec<String> = output.uniq_prop_names.clone();
    match serde_wasm_bindgen::to_value(&names) {
        Ok(v) => Ok(v),
        Err(e) => Err(JsError::new(&format!("{}", e))),
    }
}

/// Mirror of the Python `DemoParser.list_game_events()` (ParsingMode::Normal).
fn listGameEventsNormal_inner(input: P3Input,) -> Result<JsValue, JsError> {
    let huf = create_huffman_lookup_table();
    let mut parser = Parser::new(p3_list_inputs(&huf, "all", false, false), parser::parse_demo::ParsingMode::Normal);
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    let names: Vec<String> = output.game_events_counter.iter().cloned().collect();
    match serde_wasm_bindgen::to_value(&names) {
        Ok(v) => Ok(v),
        Err(e) => Err(JsError::new(&format!("{}", e))),
    }
}

// ---------------------------------------------------------------------------------------------
// Binary frame transport GPF1 (CS2 PRO performance hardening, contract version 1).
//
// The JSON frame above crosses the boundary as a JS object graph, then JSON text, then Python
// lists (several full copies of every cell). GPF1 writes the same columns once, as packed
// little-endian arrays, into one Vec<u8> that wasm-bindgen copies out as a Uint8Array. The
// Python shim maps the arrays with numpy without per-cell objects. Same columns, same order,
// same kinds and the same missing cells as the JSON frame (byte-level contract below; the shim
// is the only reader and validates every length and offset).
//
//   header (24 bytes): "GPF1" | u32 version=1 | u32 flags (bit0 = emptyList) | u32 columns
//                      | u32 rows (max column length) | u32 reserved=0
//   column, repeated, every section starting at an 8-byte boundary of the blob:
//     u32 name_len | name (UTF-8) | u8 kind | u8 has_missing | u16 subkind_len | subkind (UTF-8)
//     | u32 length | pad8
//     [has_missing] valid: `length` bytes (1 = present, 0 = missing) | pad8
//     data by kind:
//       1 bool : `length` bytes 0/1                    2 u32 : u32 x length
//       3 i32  : i32 x length                          4 f32 : f32 x length (bit-exact)
//       5 u64  : u64 x length                          6 str : u32 offsets x (length+1) | pad8 | UTF-8 bytes
//       7 null : nothing                               8 json: u32 byte_len | JSON text of the cells
//     missing cells are 0 / empty in the data section; `valid` is authoritative.
//   kind 8 (subkind = the JSON frame kind: pystrlist, pyu64list, pyxyz, ...) keeps the JSON
//   frame encoding for Python-object columns (u64 as decimal strings, non-finite floats as
//   {"$f": ...}), so the shim converts them exactly as before.
// ---------------------------------------------------------------------------------------------
const P3B_VERSION: u32 = 1;

struct P3Bin {
    buf: Vec<u8>,
    columns: u32,
    rows: u32,
}

impl P3Bin {
    fn new() -> Self {
        let mut buf = Vec::with_capacity(1 << 16);
        buf.extend_from_slice(b"GPF1");
        buf.extend_from_slice(&P3B_VERSION.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        P3Bin { buf, columns: 0, rows: 0 }
    }
    fn empty_list() -> Vec<u8> {
        let mut b = P3Bin::new();
        b.buf[8..12].copy_from_slice(&1u32.to_le_bytes());
        b.finish()
    }
    fn pad8(&mut self) {
        while self.buf.len() % 8 != 0 {
            self.buf.push(0);
        }
    }
    fn u32(&mut self, v: u32) {
        self.buf.extend_from_slice(&v.to_le_bytes());
    }
    fn begin(&mut self, name: &str, kind: u8, sub: &str, length: usize, missing: Option<Vec<u8>>) {
        self.u32(name.len() as u32);
        self.buf.extend_from_slice(name.as_bytes());
        self.buf.push(kind);
        self.buf.push(if missing.is_some() { 1 } else { 0 });
        self.buf.extend_from_slice(&(sub.len() as u16).to_le_bytes());
        self.buf.extend_from_slice(sub.as_bytes());
        self.u32(length as u32);
        self.pad8();
        if let Some(valid) = missing {
            self.buf.extend_from_slice(&valid);
            self.pad8();
        }
        self.columns += 1;
        self.rows = self.rows.max(length as u32);
    }
    fn finish(mut self) -> Vec<u8> {
        let c = self.columns.to_le_bytes();
        let r = self.rows.to_le_bytes();
        self.buf[12..16].copy_from_slice(&c);
        self.buf[16..20].copy_from_slice(&r);
        self.buf
    }
    fn valid<T>(v: &[Option<T>]) -> Option<Vec<u8>> {
        if v.iter().any(|x| x.is_none()) {
            Some(v.iter().map(|x| if x.is_some() { 1u8 } else { 0u8 }).collect())
        } else {
            None
        }
    }
    fn bools(&mut self, name: &str, v: &[Option<bool>]) {
        self.begin(name, 1, "", v.len(), P3Bin::valid(v));
        self.buf.extend(v.iter().map(|x| if *x == Some(true) { 1u8 } else { 0u8 }));
        self.pad8();
    }
    fn u32s(&mut self, name: &str, v: &[Option<u32>]) {
        self.begin(name, 2, "", v.len(), P3Bin::valid(v));
        for x in v {
            self.buf.extend_from_slice(&x.unwrap_or(0).to_le_bytes());
        }
        self.pad8();
    }
    fn i32s(&mut self, name: &str, v: &[Option<i32>]) {
        self.begin(name, 3, "", v.len(), P3Bin::valid(v));
        for x in v {
            self.buf.extend_from_slice(&x.unwrap_or(0).to_le_bytes());
        }
        self.pad8();
    }
    fn f32s(&mut self, name: &str, v: &[Option<f32>]) {
        self.begin(name, 4, "", v.len(), P3Bin::valid(v));
        for x in v {
            self.buf.extend_from_slice(&x.unwrap_or(0.0).to_le_bytes());
        }
        self.pad8();
    }
    fn u64s(&mut self, name: &str, v: &[Option<u64>]) {
        self.begin(name, 5, "", v.len(), P3Bin::valid(v));
        for x in v {
            self.buf.extend_from_slice(&x.unwrap_or(0).to_le_bytes());
        }
        self.pad8();
    }
    fn strs<S: AsRef<str>>(&mut self, name: &str, v: &[Option<S>]) {
        self.begin(name, 6, "", v.len(), P3Bin::valid(v));
        let mut offset = 0u32;
        self.u32(0);
        for x in v {
            if let Some(s) = x {
                offset += s.as_ref().len() as u32;
            }
            self.u32(offset);
        }
        self.pad8();
        for x in v {
            if let Some(s) = x {
                self.buf.extend_from_slice(s.as_ref().as_bytes());
            }
        }
        self.pad8();
    }
    fn nulls(&mut self, name: &str, length: usize) {
        let valid = if length > 0 { Some(vec![0u8; length]) } else { None };
        self.begin(name, 7, "", length, valid);
    }
    fn json(&mut self, name: &str, sub: &str, length: usize, text: &str) {
        self.begin(name, 8, sub, length, None);
        self.u32(text.len() as u32);
        self.buf.extend_from_slice(text.as_bytes());
        self.pad8();
    }
}

// Minimal JSON writer for the Python-object columns (no serde_json in this crate). Matches the
// JSON frame: strings escaped, u64 as decimal strings, floats as the exact f64 value of the
// f32 (shortest round-trip text), non-finite floats as {"$f": ...}, missing cells null.
fn p3j_str(out: &mut String, s: &str) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}
fn p3j_f32(out: &mut String, v: f32) {
    if v.is_nan() {
        out.push_str("{\"$f\":\"nan\"}");
    } else if v.is_infinite() {
        out.push_str(if v > 0.0 { "{\"$f\":\"inf\"}" } else { "{\"$f\":\"-inf\"}" });
    } else {
        // f64 Debug: shortest text that round-trips the f64, always with a '.' or exponent.
        out.push_str(&format!("{:?}", v as f64));
    }
}
fn p3j_list<T, F: Fn(&mut String, &T)>(out: &mut String, items: &[T], f: F) {
    out.push('[');
    for (i, item) in items.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        f(out, item);
    }
    out.push(']');
}

/// Writes one column of the JSON frame as GPF1. Returns false for the column kinds the binary
/// writer does not encode (stickers, input history, subtick moves): the caller then answers
/// "unsupported" and the shim uses the JSON frame for that call.
fn p3_bin_col(bin: &mut P3Bin, name: &str, kind: &str, col: &P3Col) -> bool {
    match (kind, col) {
        ("bool", P3Col::Bool(v)) => bin.bools(name, v),
        ("u32", P3Col::U32(v)) => bin.u32s(name, v),
        ("i32", P3Col::I32(v)) => bin.i32s(name, v),
        ("f32", P3Col::F32(v)) => bin.f32s(name, v),
        ("null", P3Col::I32(v)) => bin.nulls(name, v.len()),
        ("str", P3Col::Text(v)) => bin.strs(name, v),
        ("u64", P3Col::Text(v)) => {
            let mut parsed: Vec<Option<u64>> = Vec::with_capacity(v.len());
            for x in v {
                match x {
                    Some(s) => match s.parse::<u64>() {
                        Ok(n) => parsed.push(Some(n)),
                        Err(_) => return false,
                    },
                    None => parsed.push(None),
                }
            }
            bin.u64s(name, &parsed)
        }
        (k, P3Col::TextList(v)) => {
            let mut s = String::new();
            p3j_list(&mut s, v, |o, cell| match cell {
                None => o.push_str("null"),
                Some(items) => p3j_list(o, items, |o2, t| p3j_str(o2, t)),
            });
            bin.json(name, k, v.len(), &s)
        }
        (k, P3Col::Xyz(v)) => {
            let mut s = String::new();
            p3j_list(&mut s, v, |o, cell| match cell {
                None => o.push_str("null"),
                Some(items) => p3j_list(o, &items[..], |o2, t| p3j_f32(o2, *t)),
            });
            bin.json(name, k, v.len(), &s)
        }
        (k, P3Col::Xy(v)) => {
            let mut s = String::new();
            p3j_list(&mut s, v, |o, cell| match cell {
                None => o.push_str("null"),
                Some(items) => p3j_list(o, &items[..], |o2, t| p3j_f32(o2, *t)),
            });
            bin.json(name, k, v.len(), &s)
        }
        _ => return false,
    }
    true
}

fn p3_frame_to_bin(frame: &P3Frame) -> Option<Vec<u8>> {
    if frame.empty_list {
        return Some(P3Bin::empty_list());
    }
    let mut bin = P3Bin::new();
    for ((name, kind), col) in frame.columns.iter().zip(frame.kinds.iter()).zip(frame.data.iter()) {
        if !p3_bin_col(&mut bin, name, kind, col) {
            return None;
        }
    }
    Some(bin.finish())
}

/// Same prop_infos loop as p3_frame_from_df, written straight to GPF1 (no column clones).
/// The frame takes the columns BY VALUE: each column is freed as soon as it is written (or
/// kept until its last use when prop_infos names the same id more than once), so the peak
/// inside the instance is about one copy of the data, not the columns plus the blob.
fn p3_bin_from_df<S: std::hash::BuildHasher>(
    prop_infos: Vec<parser::first_pass::prop_controller::PropInfo>,
    df: &mut std::collections::HashMap<u32, parser::second_pass::variants::PropColumn, S>,
    with_extended: bool,
) -> Option<Vec<u8>> {
    use parser::second_pass::variants::VarVec;
    // Exact size of the fixed-width and string sections, reserved once: no doubling growth
    // (and no old+new copy during a reallocation) inside the WASM memory.
    let mut bin = P3Bin::new();
    bin.buf.reserve(p3_df_bin_bytes(&prop_infos, df));
    let mut uses: HashMap<u32, usize> = HashMap::default();
    for prop_info in &prop_infos {
        *uses.entry(prop_info.id).or_insert(0) += 1;
    }
    for prop_info in prop_infos {
        let left = uses.get_mut(&prop_info.id).map(|n| {
            *n -= 1;
            *n
        });
        let owned;
        let column = if left == Some(0) {
            owned = match df.remove(&prop_info.id) {
                Some(c) => c,
                None => continue,
            };
            &owned
        } else {
            match df.get(&prop_info.id) {
                Some(c) => c,
                None => continue,
            }
        };
        let name = prop_info.prop_friendly_name.as_str();
        match &column.data {
            Some(VarVec::F32(data)) => bin.f32s(name, data),
            Some(VarVec::I32(data)) => bin.i32s(name, data),
            Some(VarVec::U64(data)) => bin.u64s(name, data),
            Some(VarVec::U32(data)) => bin.u32s(name, data),
            Some(VarVec::Bool(data)) => bin.bools(name, data),
            Some(VarVec::String(data)) => bin.strs(name, data),
            Some(VarVec::StringVec(data)) => {
                let col = P3Col::TextList(data.iter().map(|x| Some(x.clone())).collect());
                p3_bin_col(&mut bin, name, "pystrlist", &col);
            }
            Some(VarVec::U64Vec(data)) => {
                p3_bin_col(&mut bin, name, "pyu64list", &P3Col::TextList(p3_u64_lists(data)));
            }
            Some(VarVec::XYZVec(data)) => {
                p3_bin_col(&mut bin, name, "pyxyz", &P3Col::Xyz(data.clone()));
            }
            Some(VarVec::U32Vec(data)) => {
                p3_bin_col(&mut bin, name, "pyu32list", &P3Col::TextList(p3_u32_lists(data)));
            }
            Some(VarVec::Stickers(_)) | Some(VarVec::InputHistory(_)) | Some(VarVec::UserCmdSubtickMoves(_))
                if with_extended =>
            {
                return None
            }
            _ => {}
        }
    }
    Some(bin.finish())
}

/// Upper bound of the GPF1 bytes of the fixed-width/string columns of p3_bin_from_df
/// (headers, validity, data, padding). JSON columns are not counted (they grow the buffer).
fn p3_df_bin_bytes<S: std::hash::BuildHasher>(
    prop_infos: &[parser::first_pass::prop_controller::PropInfo],
    df: &std::collections::HashMap<u32, parser::second_pass::variants::PropColumn, S>,
) -> usize {
    use parser::second_pass::variants::VarVec;
    let pad = |n: usize| (n + 7) / 8 * 8;
    let mut total = 24usize;
    for prop_info in prop_infos {
        let column = match df.get(&prop_info.id) {
            Some(c) => c,
            None => continue,
        };
        let head = pad(4 + prop_info.prop_friendly_name.len() + 1 + 1 + 2 + 4 + 8);
        let (len, data) = match &column.data {
            Some(VarVec::F32(d)) => (d.len(), pad(d.len() * 4)),
            Some(VarVec::I32(d)) => (d.len(), pad(d.len() * 4)),
            Some(VarVec::U32(d)) => (d.len(), pad(d.len() * 4)),
            Some(VarVec::U64(d)) => (d.len(), pad(d.len() * 8)),
            Some(VarVec::Bool(d)) => (d.len(), pad(d.len())),
            Some(VarVec::String(d)) => (
                d.len(),
                pad((d.len() + 1) * 4) + pad(d.iter().map(|x| x.as_ref().map_or(0, |t| t.len())).sum()),
            ),
            _ => (0, 0),
        };
        total += head + pad(len) + data;
    }
    total
}

/// "unsupported" marker: the shim falls back to the JSON frame export for this call.
fn p3_bin_unsupported() -> Vec<u8> {
    b"GPU1".to_vec()
}

fn p3_event_settings<'a>(
    huf: &'a Vec<(u8, u8)>,
    names: Vec<(String, String)>,
    real_player: Vec<String>,
    real_other: Vec<String>,
    wanted_events: Vec<String>,
) -> ParserInputs<'a> {
    let mut names_map = HashMap::default();
    for (real, friendly) in names {
        names_map.insert(real, friendly);
    }
    ParserInputs {
        real_name_to_og_name: names_map.into(),
        wanted_players: vec![],
        wanted_player_props: real_player,
        wanted_other_props: real_other,
        wanted_events,
        wanted_prop_states: HashMap::default().into(),
        parse_ents: true,
        wanted_ticks: vec![],
        parse_projectiles: false,
        parse_grenades: false,
        parse_weapons: false,
        only_header: true,
        list_props: false,
        only_convars: false,
        huffman_lookup_table: huf,
        order_by_steamid: false,
        fallback_bytes: None,
    }
}

/// parse_event as GPF1 (same inputs and mode as parseEventFrame).
fn parseEventFrameBin_inner(input: P3Input,
    event_name: String,
    wanted_player_props: Option<Vec<JsValue>>,
    wanted_other_props: Option<Vec<JsValue>>,
) -> Result<Vec<u8>, JsError> {
    let huf = create_huffman_lookup_table();
    let player_props = p3_strings(wanted_player_props);
    let other_props = p3_strings(wanted_other_props);
    let (real_player, real_other, names, huf_ref) = p3_inputs(&huf, &player_props, &other_props)?;
    let settings = p3_event_settings(huf_ref, names, real_player, real_other, vec![event_name]);
    let mut parser = Parser::new(settings, parser::parse_demo::ParsingMode::Normal);
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    let frame = p3_frame_from_events(&output.game_events)?;
    Ok(p3_frame_to_bin(&frame).unwrap_or_else(p3_bin_unsupported))
}

/// Several parse_event calls that share the same player/other props, in ONE pass over the
/// demo. The parser core gates every event (and every synthesized event) on its own name in
/// wanted_events, so each event's rows do not depend on the other names wanted. The shim
/// never batches item_purchase/item_sold (add_item_purchase_sell_column links them) nor
/// player_first_connect (deduplicated across the output).
///
/// Bundle: "GPB1" | u32 version=1 | u32 count | per event: u32 name_len | name | u8 status
///   (0 = GPF1 frame, 1 = error text, 2 = unsupported) | u32 len | bytes | pad8
fn parseEventFramesBin_inner(input: P3Input,
    event_names: Option<Vec<JsValue>>,
    wanted_player_props: Option<Vec<JsValue>>,
    wanted_other_props: Option<Vec<JsValue>>,
) -> Result<Vec<u8>, JsError> {
    let huf = create_huffman_lookup_table();
    let wanted = p3_strings(event_names);
    let player_props = p3_strings(wanted_player_props);
    let other_props = p3_strings(wanted_other_props);
    let (real_player, real_other, names, huf_ref) = p3_inputs(&huf, &player_props, &other_props)?;
    let settings = p3_event_settings(huf_ref, names, real_player, real_other, wanted.clone());
    let mut parser = Parser::new(settings, parser::parse_demo::ParsingMode::Normal);
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    let mut by_name: HashMap<String, Vec<parser::second_pass::game_events::GameEvent>> = HashMap::default();
    for event in output.game_events {
        by_name.entry(event.name.clone()).or_default().push(event);
    }
    let mut out: Vec<u8> = Vec::new();
    out.extend_from_slice(b"GPB1");
    out.extend_from_slice(&1u32.to_le_bytes());
    out.extend_from_slice(&(wanted.len() as u32).to_le_bytes());
    for name in &wanted {
        let events = by_name.remove(name).unwrap_or_default();
        let (status, bytes): (u8, Vec<u8>) = match p3_frame_from_events_text(&events) {
            Ok(frame) => match p3_frame_to_bin(&frame) {
                Some(b) => (0, b),
                None => (2, vec![]),
            },
            Err(text) => (1, text.into_bytes()),
        };
        out.extend_from_slice(&(name.len() as u32).to_le_bytes());
        out.extend_from_slice(name.as_bytes());
        out.push(status);
        out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(&bytes);
        while out.len() % 8 != 0 {
            out.push(0);
        }
    }
    Ok(out)
}

/// parse_ticks as GPF1.
fn parseTicksFrameBin_inner(input: P3Input,
    wanted_props: Option<Vec<JsValue>>,
    wanted_ticks: Option<Vec<i32>>,
    wanted_players: Option<Vec<JsValue>>,
) -> Result<Vec<u8>, JsError> {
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
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    // Keep only what the frame needs; every other output structure is freed before encoding.
    let parser::parse_demo::DemoOutput { mut df, prop_controller, .. } = { output };
    let prop_infos = prop_controller.prop_infos.clone();
    drop(prop_controller);
    Ok(p3_bin_from_df(prop_infos, &mut *df, true).unwrap_or_else(p3_bin_unsupported))
}

/// parse_grenades as GPF1.
fn parseGrenadesFrameBin_inner(input: P3Input,
    extra: Option<Vec<JsValue>>,
    grenades: Option<bool>,
) -> Result<Vec<u8>, JsError> {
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
    let output = match p3_run(&mut parser, input) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    // Keep only what the frame needs; every other output structure is freed before encoding.
    let parser::parse_demo::DemoOutput { mut df, prop_controller, .. } = { output };
    let prop_infos = prop_controller.prop_infos.clone();
    drop(prop_controller);
    Ok(p3_bin_from_df(prop_infos, &mut *df, false).unwrap_or_else(p3_bin_unsupported))
}

// ---------------------------------------------------------------------------------------------
// Streaming input (performance hardening, EXPERIMENTAL): every export above also exists as
// `<name>Stream(source, ...)`. `source` is a JS object { size: number, read(offset, length):
// Uint8Array } (the Worker answers with FileReaderSync on the user's File). The parser core
// reads through parser::first_pass::stream::DemoReader (one window of P3_STREAM_BLOCK bytes,
// grown only to fit the largest frame), so no call copies the demo into WASM memory. A read
// that fails (cancelled run, short read) fails the call with the host's own error, even when
// the core would have treated the missing bytes as the end of the demo.
// ---------------------------------------------------------------------------------------------
const P3_STREAM_BLOCK: usize = 8 * 1024 * 1024;

enum P3Input<'r, 's> {
    File(Vec<u8>),
    Stream(&'r mut parser::first_pass::stream::DemoReader<'s>),
}

fn p3_run(parser: &mut Parser, input: P3Input) -> Result<parser::parse_demo::DemoOutput, parser::first_pass::read_bits::DemoParserError> {
    match input {
        P3Input::File(file) => {
            let out = parser.parse_demo(&file);
            drop(file);
            out
        }
        P3Input::Stream(reader) => parser.parse_demo_stream(reader),
    }
}

struct P3JsSource {
    this: JsValue,
    read: js_sys::Function,
    len: usize,
    failure: Option<JsValue>,
}

impl parser::first_pass::stream::DemoSource for P3JsSource {
    fn len(&self) -> usize {
        self.len
    }
    fn read_at(&mut self, offset: usize, dst: &mut [u8]) -> Result<(), parser::first_pass::read_bits::DemoParserError> {
        if self.failure.is_some() {
            return Err(parser::first_pass::read_bits::DemoParserError::OutOfBytesError);
        }
        match self.read.call2(&self.this, &JsValue::from_f64(offset as f64), &JsValue::from_f64(dst.len() as f64)) {
            Ok(value) => {
                let bytes = js_sys::Uint8Array::new(&value);
                if bytes.length() as usize != dst.len() {
                    self.failure = Some(JsError::new("demo source: short read").into());
                    return Err(parser::first_pass::read_bits::DemoParserError::OutOfBytesError);
                }
                bytes.copy_to(dst);
                Ok(())
            }
            Err(error) => {
                self.failure = Some(error);
                Err(parser::first_pass::read_bits::DemoParserError::OutOfBytesError)
            }
        }
    }
}

thread_local! {
    static P3_STREAM_STATS: std::cell::Cell<parser::first_pass::stream::ReaderStats> = std::cell::Cell::new(Default::default());
}

/// Reader statistics of the last streaming call of this instance (reads, bytes read,
/// resident window bytes, largest frame).
#[wasm_bindgen]
pub fn streamStats() -> Vec<f64> {
    let s = P3_STREAM_STATS.with(|c| c.get());
    vec![s.reads as f64, s.bytes_read as f64, s.window_bytes as f64, s.largest_frame as f64]
}

fn p3_stream<T, F>(source: &JsValue, run: F) -> Result<T, JsValue>
where
    F: FnOnce(P3Input) -> Result<T, JsError>,
{
    let size = js_sys::Reflect::get(source, &JsValue::from_str("size"))?
        .as_f64()
        .ok_or_else(|| JsValue::from(JsError::new("demo source: size")))?;
    if !(size >= 0.0) || size.fract() != 0.0 || size > 4_294_967_295.0 {
        return Err(JsError::new("demo source: size").into());
    }
    let read: js_sys::Function = js_sys::Reflect::get(source, &JsValue::from_str("read"))?
        .dyn_into()
        .map_err(|_| JsValue::from(JsError::new("demo source: read")))?;
    let mut src = P3JsSource { this: source.clone(), read, len: size as usize, failure: None };
    let result = {
        let mut reader = parser::first_pass::stream::DemoReader::new(&mut src, P3_STREAM_BLOCK);
        let result = run(P3Input::Stream(&mut reader));
        P3_STREAM_STATS.with(|c| c.set(reader.stats));
        result
    };
    if let Some(error) = src.failure.take() {
        return Err(error);
    }
    result.map_err(Into::into)
}

/// parse_header (the upstream `parseHeader` export: FirstPassParser::parse_header_only) as a
/// streaming call.
#[wasm_bindgen]
pub fn parseHeaderStream(source: &JsValue) -> Result<JsValue, JsValue> {
    p3_stream(source, |input| {
        let reader = match input {
            P3Input::Stream(r) => r,
            P3Input::File(_) => return Err(JsError::new("parseHeaderStream: stream input only")),
        };
        let huf = create_huffman_lookup_table();
        let settings = ParserInputs {
            wanted_players: vec![],
            real_name_to_og_name: HashMap::default().into(),
            wanted_player_props: vec![],
            wanted_other_props: vec![],
            wanted_events: vec![],
            parse_ents: false,
            wanted_ticks: vec![],
            parse_projectiles: false,
            only_header: true,
            list_props: false,
            only_convars: false,
            huffman_lookup_table: &huf,
            order_by_steamid: false,
            wanted_prop_states: HashMap::default().into(),
            fallback_bytes: None,
            parse_grenades: false,
            parse_weapons: false,
        };
        let mut parser = FirstPassParser::new(&settings);
        let output = match parser.parse_header_only_stream(reader) {
            Ok(output) => output,
            Err(e) => return Err(JsError::new(&format!("{}", e))),
        };
        let mut hm: HashMap<String, String> = HashMap::default();
        hm.extend(output);
        match serde_wasm_bindgen::to_value(&hm) {
            Ok(s) => Ok(s),
            Err(e) => Err(JsError::new(&format!("{}", e))),
        }
    })
}

#[wasm_bindgen]
pub fn parsePlayerInfoFrame(file: Vec<u8>) -> Result<JsValue, JsError> {
    parsePlayerInfoFrame_inner(P3Input::File(file))
}

/// Streaming input (the demo is read through `source`, never whole in memory).
#[wasm_bindgen]
pub fn parsePlayerInfoFrameStream(source: &JsValue) -> Result<JsValue, JsValue> {
    p3_stream(source, |input| parsePlayerInfoFrame_inner(input))
}

#[wasm_bindgen]
pub fn listUpdatedFieldsNormal(file: Vec<u8>) -> Result<JsValue, JsError> {
    listUpdatedFieldsNormal_inner(P3Input::File(file))
}

/// Streaming input (the demo is read through `source`, never whole in memory).
#[wasm_bindgen]
pub fn listUpdatedFieldsNormalStream(source: &JsValue) -> Result<JsValue, JsValue> {
    p3_stream(source, |input| listUpdatedFieldsNormal_inner(input))
}

#[wasm_bindgen]
pub fn listGameEventsNormal(file: Vec<u8>) -> Result<JsValue, JsError> {
    listGameEventsNormal_inner(P3Input::File(file))
}

/// Streaming input (the demo is read through `source`, never whole in memory).
#[wasm_bindgen]
pub fn listGameEventsNormalStream(source: &JsValue) -> Result<JsValue, JsValue> {
    p3_stream(source, |input| listGameEventsNormal_inner(input))
}

#[wasm_bindgen]
pub fn parseEventFrameBin(file: Vec<u8>, event_name: String, wanted_player_props: Option<Vec<JsValue>>, wanted_other_props: Option<Vec<JsValue>>) -> Result<Vec<u8>, JsError> {
    parseEventFrameBin_inner(P3Input::File(file), event_name, wanted_player_props, wanted_other_props)
}

/// Streaming input (the demo is read through `source`, never whole in memory).
#[wasm_bindgen]
pub fn parseEventFrameBinStream(source: &JsValue, event_name: String, wanted_player_props: Option<Vec<JsValue>>, wanted_other_props: Option<Vec<JsValue>>) -> Result<Vec<u8>, JsValue> {
    p3_stream(source, |input| parseEventFrameBin_inner(input, event_name, wanted_player_props, wanted_other_props))
}

#[wasm_bindgen]
pub fn parseEventFramesBin(file: Vec<u8>, event_names: Option<Vec<JsValue>>, wanted_player_props: Option<Vec<JsValue>>, wanted_other_props: Option<Vec<JsValue>>) -> Result<Vec<u8>, JsError> {
    parseEventFramesBin_inner(P3Input::File(file), event_names, wanted_player_props, wanted_other_props)
}

/// Streaming input (the demo is read through `source`, never whole in memory).
#[wasm_bindgen]
pub fn parseEventFramesBinStream(source: &JsValue, event_names: Option<Vec<JsValue>>, wanted_player_props: Option<Vec<JsValue>>, wanted_other_props: Option<Vec<JsValue>>) -> Result<Vec<u8>, JsValue> {
    p3_stream(source, |input| parseEventFramesBin_inner(input, event_names, wanted_player_props, wanted_other_props))
}

#[wasm_bindgen]
pub fn parseTicksFrameBin(file: Vec<u8>, wanted_props: Option<Vec<JsValue>>, wanted_ticks: Option<Vec<i32>>, wanted_players: Option<Vec<JsValue>>) -> Result<Vec<u8>, JsError> {
    parseTicksFrameBin_inner(P3Input::File(file), wanted_props, wanted_ticks, wanted_players)
}

/// Streaming input (the demo is read through `source`, never whole in memory).
#[wasm_bindgen]
pub fn parseTicksFrameBinStream(source: &JsValue, wanted_props: Option<Vec<JsValue>>, wanted_ticks: Option<Vec<i32>>, wanted_players: Option<Vec<JsValue>>) -> Result<Vec<u8>, JsValue> {
    p3_stream(source, |input| parseTicksFrameBin_inner(input, wanted_props, wanted_ticks, wanted_players))
}

#[wasm_bindgen]
pub fn parseGrenadesFrameBin(file: Vec<u8>, extra: Option<Vec<JsValue>>, grenades: Option<bool>) -> Result<Vec<u8>, JsError> {
    parseGrenadesFrameBin_inner(P3Input::File(file), extra, grenades)
}

/// Streaming input (the demo is read through `source`, never whole in memory).
#[wasm_bindgen]
pub fn parseGrenadesFrameBinStream(source: &JsValue, extra: Option<Vec<JsValue>>, grenades: Option<bool>) -> Result<Vec<u8>, JsValue> {
    p3_stream(source, |input| parseGrenadesFrameBin_inner(input, extra, grenades))
}

#[wasm_bindgen]
pub fn parseEventFrame(file: Vec<u8>, event_name: String, wanted_player_props: Option<Vec<JsValue>>, wanted_other_props: Option<Vec<JsValue>>) -> Result<JsValue, JsError> {
    parseEventFrame_inner(P3Input::File(file), event_name, wanted_player_props, wanted_other_props)
}

/// Streaming input (JSON frame; used by the GPU1 fallback and the json/audit transports).
#[wasm_bindgen]
pub fn parseEventFrameStream(source: &JsValue, event_name: String, wanted_player_props: Option<Vec<JsValue>>, wanted_other_props: Option<Vec<JsValue>>) -> Result<JsValue, JsValue> {
    p3_stream(source, |input| parseEventFrame_inner(input, event_name, wanted_player_props, wanted_other_props))
}

#[wasm_bindgen]
pub fn parseTicksFrame(file: Vec<u8>, wanted_props: Option<Vec<JsValue>>, wanted_ticks: Option<Vec<i32>>, wanted_players: Option<Vec<JsValue>>) -> Result<JsValue, JsError> {
    parseTicksFrame_inner(P3Input::File(file), wanted_props, wanted_ticks, wanted_players)
}

/// Streaming input (JSON frame; used by the GPU1 fallback and the json/audit transports).
#[wasm_bindgen]
pub fn parseTicksFrameStream(source: &JsValue, wanted_props: Option<Vec<JsValue>>, wanted_ticks: Option<Vec<i32>>, wanted_players: Option<Vec<JsValue>>) -> Result<JsValue, JsValue> {
    p3_stream(source, |input| parseTicksFrame_inner(input, wanted_props, wanted_ticks, wanted_players))
}

#[wasm_bindgen]
pub fn parseGrenadesFrame(file: Vec<u8>, extra: Option<Vec<JsValue>>, grenades: Option<bool>) -> Result<JsValue, JsError> {
    parseGrenadesFrame_inner(P3Input::File(file), extra, grenades)
}

/// Streaming input (JSON frame; used by the GPU1 fallback and the json/audit transports).
#[wasm_bindgen]
pub fn parseGrenadesFrameStream(source: &JsValue, extra: Option<Vec<JsValue>>, grenades: Option<bool>) -> Result<JsValue, JsValue> {
    p3_stream(source, |input| parseGrenadesFrame_inner(input, extra, grenades))
}
