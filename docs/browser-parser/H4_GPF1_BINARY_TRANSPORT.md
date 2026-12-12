# Priority 4 — GPF1 binary frame transport (contract version 1)

This replaces JSON text for the frame results that the demoparser2 shim receives from the WASM. The JSON path is kept as a compatibility adapter and for A/B audits.

**Status: PASS.** Implemented, unit-tested, and audited on real demos: every frame call compared, with the binary and JSON DataFrames equal.

## 1. Where the copies were

A frame result used to cross four representations, each a full copy of every cell:

1. Rust `P3Frame` (cloned columns, `Option<T>` cells) is serialized by `serde_wasm_bindgen` into a JS object graph.
2. `toPlainParserValue` copies that graph.
3. `JSON.stringify` turns it into a UTF-16 string.
4. In Python, `json.loads` produces lists of objects, `_column` rebuilds those lists, then `np.array` and the `pd.Series` are built.

With GPF1, the Rust side writes the columns once as packed little-endian arrays into one `Vec<u8>`. wasm-bindgen copies that out once as a `Uint8Array`. Python copies it once into an aligned numpy `uint8` buffer (`JsProxy.assign_to`) and maps the columns with numpy, without creating per-cell objects.

## 2. Format

The writer is `scripts/client-parser/p3_official_frames.rs` (`P3Bin`). The reader is `src/lib/browser-official/python/demoparser2/__init__.py` (`_decode_gpf1`). The test encoder that mirrors the writer is in `scripts/browser-official/tests/test_demoparser2_shim.py`.

### Header (24 bytes)

| Field    | Value                                             |
| -------- | ------------------------------------------------- |
| magic    | `"GPF1"`                                          |
| version  | u32 = 1                                           |
| flags    | u32; bit 0 = emptyList (the binding returns `[]`) |
| columns  | u32                                               |
| rows     | u32 (the longest column)                          |
| reserved | u32 = 0                                           |

### Each column

Every section starts on an 8-byte boundary of the blob.

| Part                            | Content                                             |
| ------------------------------- | --------------------------------------------------- |
| name                            | u32 `name_len` + UTF-8 name                         |
| kind                            | u8 kind + u8 `has_missing`                          |
| subkind                         | u16 `sub_len` + UTF-8 subkind                       |
| length                          | u32 length, then pad to 8 bytes                     |
| valid (only when `has_missing`) | `length` bytes (1 = present, 0 = missing), then pad |
| data                            | depends on the kind (below)                         |

### Kinds and their data

| Code | Kind | Data                                            | Range/precision check                                                                                      |
| ---- | ---- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1    | bool | `length` bytes, 0 or 1                          | bytes > 1 are rejected                                                                                     |
| 2    | u32  | `<u4` × length                                  | exact                                                                                                      |
| 3    | i32  | `<i4` × length                                  | exact                                                                                                      |
| 4    | f32  | `<f4` × length                                  | **bit-exact**, including NaN and ±inf. The JSON path lost the sign of -0.0 (`JSON.stringify(-0)` is `"0"`) |
| 5    | u64  | `<u8` × length                                  | exact to 2^64-1 (the JSON path sent decimal strings)                                                       |
| 6    | str  | u32 offsets × (length+1), pad, then UTF-8 bytes | offsets must start at 0 and not decrease; text must be valid UTF-8                                         |
| 7    | null | nothing                                         | —                                                                                                          |
| 8    | json | u32 `byte_len` + JSON of the cells              | the subkind holds the JSON frame kind; the encoding is the same as the JSON frame's                        |

Kind 8 covers the Python-object columns: `pystrlist`, `pyu64list`, `pyxyz`, `pyxy`. In it:

- u64 values are decimal strings;
- non-finite floats are `{"$f": ...}`;
- finite floats are the shortest text of their exact f64 value.

Stickers, input history and subtick moves are not encoded. For those the result is the marker `"GPU1"`, and the shim makes the same call through JSON.

### Errors and bundles

**Error blob.** `"GPE1"` + JSON `{error, errorKind}`. The shim raises the same Python class as the JSON path:

| errorKind     | Python exception    |
| ------------- | ------------------- |
| panic         | `PanicException`    |
| memory        | `MemoryError`       |
| cancelled     | `KeyboardInterrupt` |
| value         | `ValueError`        |
| anything else | `Exception`         |

**Batched events (GPB1 bundle).** `"GPB1"` | u32 version = 1 | u32 count. Then, for each event:

| Part    | Content                                              |
| ------- | ---------------------------------------------------- |
| name    | u32 `name_len` + name                                |
| status  | u8 (0 = GPF1 frame, 1 = error text, 2 = unsupported) |
| body    | u32 len + bytes                                      |
| padding | pad to 8 bytes                                       |

## 3. Validation (fail-closed)

Each of the following raises `PanicException`, a `BaseException`, so the official parser cannot swallow it and the run stops:

- bad magic or version;
- non-zero reserved field or unknown flags;
- row count over 50 M or column count over 100 k;
- a column length greater than the row count;
- an unknown kind, or a subkind that does not match the kind;
- a validity or bool byte greater than 1;
- string offsets that decrease or do not start at 0;
- invalid UTF-8;
- truncation;
- trailing bytes;
- a malformed JSON column or one of the wrong length.

The bridge also caps any result at `BRIDGE_LIMITS.resultBytes` (512 MiB); above that the call fails as "memory".

## 4. DataFrame semantics

These are the same rules as the JSON frame, which follows `polars.DataFrame.to_pandas()` under pandas 3:

| Column            | Without missing cells   | With missing cells             |
| ----------------- | ----------------------- | ------------------------------ |
| int (i32/u32/u64) | int32 / uint32 / uint64 | float64, NaN where missing     |
| f32               | float32                 | float32, NaN where missing     |
| bool              | bool                    | object (`True`/`False`/`None`) |
| str               | pandas `str` dtype      | NaN where missing              |
| null              | float64 NaN             | —                              |

Column order is unchanged:

- `parse_event`: sorted;
- `parse_ticks` and `parse_grenades`: Python-object columns first (last inserted first), then the others.

## 5. Evidence

| Check                                                                                                                                                                                    | Result                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Shim unit tests: binary equals JSON for every kind (missing cells, NaN/inf, u64 max, Unicode, null, pyxyz); JSON fallback; audit mode; error classes; 5 corruption cases; batching rules | 17/17 PASS (`test_demoparser2_shim.py`)                                                                                             |
| Real WASM through the bridge (stream and preload; error blobs identical)                                                                                                                 | PASS (`browserOfficial.bridge.test.ts`)                                                                                             |
| **Audit on real demos** (`TRANSPORT=audit`: every frame call decoded both ways and compared with `pd.testing.assert_frame_equal`, exact values, dtypes, column order)                    | test60: 54/54 binary frame calls equal (47 events, 6 ticks, 1 grenades); cache112: 50/50 (46, 3, 1). Both runs ok, 0 audit failures |
| Full pipeline: binary transport + batching vs the JSON reference (digest tree + HOT)                                                                                                     | test60: EQUIVALENT, 214,575 leaves, 0 differences                                                                                   |

## 6. Measured effect

Node host, Pyodide 314.0.8, same code, A/B on the transport only (batching included in "binary"):

| Demo                | Transport | Wall       | WASM time (sum of calls) | Calls | Peak RSS      | Pyodide heap (high-water) |
| ------------------- | --------- | ---------- | ------------------------ | ----- | ------------- | ------------------------- |
| test60 (60.6 MB)    | JSON      | 115.6 s    | 62.4 s                   | 58    | 1,306 MiB     | 795 MiB                   |
| test60              | binary    | **65.5 s** | **15.5 s**               | 14    | **1,151 MiB** | **703 MiB**               |
| cache112 (112.2 MB) | JSON      | 218.6 s    | 164.4 s                  | 54    | 1,615 MiB     | 416 MiB                   |
| cache112            | binary    | **83.0 s** | **32.8 s**               | 11    | **1,086 MiB** | **324 MiB**               |

Payload size:

- test60 grenades: 32.4 MB (binary) vs 49 M characters (JSON);
- test60 first `parse_ticks`: 20.5 MB vs about 27 M characters.

The JSON text also exists as a UTF-16 JS string (2 bytes per character) and as a Python `str` before parsing.
