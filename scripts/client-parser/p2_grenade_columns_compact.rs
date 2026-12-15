
// ---- P2 (CS2 PRO): compact column transport for the grenade table -----------------
// Same ParserInputs, same parse and the same columns as parseGrenadesColumns; only the
// transport differs. Instead of one JS value per cell (serde_wasm_bindgen), each column
// crosses as typed arrays (numbers, validity) or a string dictionary plus indices.
// The demo bytes are released right after parsing and each column is released right
// after it is encoded, so the linear memory freed by Rust is reused instead of growing.
// Column order and inclusion follow OutputSerdeHelperStruct::serialize exactly.
use parser::second_pass::variants::VarVec;

const P2_CHUNK: usize = 65_536;
const P2_NONE_INDEX: u32 = u32::MAX;

fn p2_set(object: &js_sys::Object, key: &str, value: &JsValue) -> Result<(), JsError> {
    js_sys::Reflect::set(object, &JsValue::from_str(key), value)
        .map(|_| ())
        .map_err(|_| JsError::new("p2_reflect_set_failed"))
}

fn p2_valid(values: &[bool]) -> js_sys::Uint8Array {
    let out = js_sys::Uint8Array::new_with_length(values.len() as u32);
    let mut buffer: Vec<u8> = Vec::with_capacity(P2_CHUNK);
    for (index, chunk) in values.chunks(P2_CHUNK).enumerate() {
        buffer.clear();
        buffer.extend(chunk.iter().map(|v| *v as u8));
        out.subarray((index * P2_CHUNK) as u32, (index * P2_CHUNK + chunk.len()) as u32)
            .copy_from(&buffer);
    }
    out
}

macro_rules! p2_numeric {
    ($values:expr, $array:ty, $elem:ty, $default:expr) => {{
        let values = $values;
        let out = <$array>::new_with_length(values.len() as u32);
        let mut buffer: Vec<$elem> = Vec::with_capacity(P2_CHUNK);
        let mut valid: Vec<bool> = Vec::with_capacity(values.len());
        for (index, chunk) in values.chunks(P2_CHUNK).enumerate() {
            buffer.clear();
            for cell in chunk {
                match cell {
                    Some(v) => {
                        buffer.push(*v as $elem);
                        valid.push(true);
                    }
                    None => {
                        buffer.push($default);
                        valid.push(false);
                    }
                }
            }
            out.subarray((index * P2_CHUNK) as u32, (index * P2_CHUNK + chunk.len()) as u32)
                .copy_from(&buffer);
        }
        (out, p2_valid(&valid))
    }};
}

fn p2_dictionary<I: Iterator<Item = Option<String>>>(len: usize, cells: I) -> (js_sys::Array, js_sys::Uint32Array) {
    let dictionary = js_sys::Array::new();
    let mut seen: std::collections::HashMap<String, u32> = std::collections::HashMap::new();
    let out = js_sys::Uint32Array::new_with_length(len as u32);
    let mut buffer: Vec<u32> = Vec::with_capacity(P2_CHUNK);
    let mut written = 0usize;
    for cell in cells {
        let index = match cell {
            None => P2_NONE_INDEX,
            Some(text) => match seen.get(&text) {
                Some(index) => *index,
                None => {
                    let index = seen.len() as u32;
                    dictionary.push(&JsValue::from_str(&text));
                    seen.insert(text, index);
                    index
                }
            },
        };
        buffer.push(index);
        if buffer.len() == P2_CHUNK {
            out.subarray(written as u32, (written + buffer.len()) as u32).copy_from(&buffer);
            written += buffer.len();
            buffer.clear();
        }
    }
    if !buffer.is_empty() {
        out.subarray(written as u32, (written + buffer.len()) as u32).copy_from(&buffer);
    }
    (dictionary, out)
}

#[wasm_bindgen]
pub fn parseGrenadesColumnsCompact(
    file: Vec<u8>,
    extra: Option<Vec<JsValue>>,
    grenades: Option<bool>,
) -> Result<JsValue, JsError> {
    a91_mark(1);
    let extra = match extra {
        Some(p) => p.iter().map(|s| s.as_string().unwrap()).collect::<Vec<_>>(),
        None => vec![],
    };
    let real_names = match rm_user_friendly_names(&extra) {
        Ok(names) => names,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    let grenades = grenades.unwrap_or(true);
    let arc_huf = Arc::new(create_huffman_lookup_table());
    let mut real_name_to_og_name = HashMap::default();
    for (real_name, user_friendly_name) in real_names.iter().zip(&extra) {
        real_name_to_og_name.insert(real_name.clone(), user_friendly_name.clone());
    }
    let settings = ParserInputs {
        wanted_players: vec![],
        real_name_to_og_name: real_name_to_og_name.into(),
        wanted_player_props: real_names.clone(),
        wanted_other_props: vec![],
        wanted_events: vec![],
        parse_ents: true,
        wanted_ticks: vec![],
        parse_projectiles: true,
        only_header: false,
        list_props: false,
        only_convars: false,
        huffman_lookup_table: &arc_huf.clone(),
        order_by_steamid: false,
        wanted_prop_states: HashMap::default().into(),
        fallback_bytes: None,
        parse_grenades: grenades,
        parse_weapons: false,
    };
    let mut parser = Parser::new(settings, ForceSingleThreaded);
    let output = match parser.parse_demo(&file) {
        Ok(output) => output,
        Err(e) => return Err(JsError::new(&format!("{}", e))),
    };
    // P2: the demo bytes are not needed past this point.
    drop(file);
    a91_rows(&output.df);
    a91_mark(2);
    let (mut df, mut prop_infos) = {
        let output = output;
        (output.df, output.prop_controller.prop_infos.clone())
    };
    prop_infos.sort_by_key(|x| x.prop_name.clone());
    let mut remaining: std::collections::HashMap<u32, usize> = std::collections::HashMap::new();
    for info in &prop_infos {
        *remaining.entry(info.id).or_insert(0) += 1;
    }
    let columns = js_sys::Array::new();
    for prop_info in &prop_infos {
        let left = remaining.get_mut(&prop_info.id).map(|n| {
            *n -= 1;
            *n
        });
        // Release a column after its last use; keep it if another prop_info shares the id.
        let column = if left == Some(0) { df.remove(&prop_info.id) } else { df.get(&prop_info.id).cloned() };
        let data = match column.and_then(|c| c.data) {
            Some(data) => data,
            None => continue,
        };
        let entry = js_sys::Object::new();
        p2_set(&entry, "name", &JsValue::from_str(&prop_info.prop_friendly_name))?;
        match data {
            VarVec::F32(values) => {
                let (out, valid) = p2_numeric!(&values, js_sys::Float32Array, f32, 0.0);
                p2_set(&entry, "kind", &JsValue::from_str("f32"))?;
                p2_set(&entry, "values", &out)?;
                p2_set(&entry, "valid", &valid)?;
            }
            VarVec::I32(values) => {
                let (out, valid) = p2_numeric!(&values, js_sys::Int32Array, i32, 0);
                p2_set(&entry, "kind", &JsValue::from_str("i32"))?;
                p2_set(&entry, "values", &out)?;
                p2_set(&entry, "valid", &valid)?;
            }
            VarVec::U32(values) => {
                let (out, valid) = p2_numeric!(&values, js_sys::Uint32Array, u32, 0);
                p2_set(&entry, "kind", &JsValue::from_str("u32"))?;
                p2_set(&entry, "values", &out)?;
                p2_set(&entry, "valid", &valid)?;
            }
            VarVec::Bool(values) => {
                let (out, valid) = p2_numeric!(&values, js_sys::Uint8Array, u8, 0);
                p2_set(&entry, "kind", &JsValue::from_str("bool"))?;
                p2_set(&entry, "values", &out)?;
                p2_set(&entry, "valid", &valid)?;
            }
            VarVec::String(values) => {
                let len = values.len();
                let (dictionary, indices) = p2_dictionary(len, values.into_iter());
                p2_set(&entry, "kind", &JsValue::from_str("dict"))?;
                p2_set(&entry, "dictionary", &dictionary)?;
                p2_set(&entry, "indices", &indices)?;
            }
            VarVec::U64(values) => {
                // Same text as OutputSerdeHelperStruct::serialize (u64::to_string).
                let len = values.len();
                let (dictionary, indices) = p2_dictionary(len, values.into_iter().map(|x| x.map(|u| u.to_string())));
                p2_set(&entry, "kind", &JsValue::from_str("dict"))?;
                p2_set(&entry, "dictionary", &dictionary)?;
                p2_set(&entry, "indices", &indices)?;
            }
            other => {
                // Any other column type keeps the original per-cell serialization.
                let mut single = OutputSerdeHelperStruct { prop_infos: vec![prop_info.clone()], inner: Default::default() };
                single.inner.insert(prop_info.id, PropColumn { data: Some(other), num_nones: 0 });
                let value = match serde_wasm_bindgen::to_value(&single) {
                    Ok(s) => s,
                    Err(e) => return Err(JsError::new(&format!("{}", e))),
                };
                p2_set(&entry, "kind", &JsValue::from_str("values"))?;
                p2_set(&entry, "table", &value)?;
            }
        }
        columns.push(&entry);
    }
    let result = js_sys::Object::new();
    p2_set(&result, "kind", &JsValue::from_str("COMPACT_COLUMN_TABLE"))?;
    p2_set(&result, "columns", &columns)?;
    a91_mark(5);
    Ok(result.into())
}
