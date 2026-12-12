// CS2 PRO performance hardening (EXPERIMENTAL browser-official variant only).
//
// Streaming demo input for the demoparser2 core. Both parser passes read the demo strictly
// frame by frame: read_frame (three varints at `ptr`), then `size` bytes, then `ptr += size`.
// The upstream functions take the whole demo as one `&[u8]`; the *_stream methods appended to
// first_pass/parser.rs, second_pass/parser.rs and parse_demo.rs do the same steps through a
// DemoReader instead, which keeps ONE window of the file resident (refilled from a
// DemoSource), so the demo is never whole in memory.
//
// Equivalence rules kept byte for byte:
// * frame header: the same `read_varint` on at least min(15, len - ptr) resident bytes (three
//   varints are at most 15 bytes), so OutOfBytesError happens at exactly the same place;
// * frame bytes: the same bound check (`ptr + size >= len` -> MalformedMessage) on the TOTAL
//   file length, then exactly [ptr, ptr + size);
// * header: the first HEADER_ENDS_AT_BYTE bytes (a shorter file panics as the slice does).
// Window size = max(block, largest frame read); it never shrinks during one parse.
use crate::first_pass::read_bits::{read_varint, DemoParserError};

pub trait DemoSource {
    /// Total length of the demo in bytes.
    fn len(&self) -> usize;
    /// Fills `dst` with the demo bytes [offset, offset + dst.len()). Every call is within the file.
    fn read_at(&mut self, offset: usize, dst: &mut [u8]) -> Result<(), DemoParserError>;
}

#[derive(Debug, Default, Clone, Copy)]
pub struct ReaderStats {
    pub reads: u64,
    pub bytes_read: u64,
    pub window_bytes: usize,
    pub largest_frame: usize,
}

pub struct DemoReader<'s> {
    src: &'s mut dyn DemoSource,
    len: usize,
    block: usize,
    win: Vec<u8>,
    win_start: usize,
    win_len: usize,
    pub stats: ReaderStats,
}

impl<'s> DemoReader<'s> {
    pub fn new(src: &'s mut dyn DemoSource, block: usize) -> Self {
        let len = src.len();
        DemoReader {
            src,
            len,
            block: block.max(64),
            win: vec![],
            win_start: 0,
            win_len: 0,
            stats: ReaderStats::default(),
        }
    }
    pub fn len(&self) -> usize {
        self.len
    }
    /// Makes [ptr, ptr + n) resident (n <= len - ptr).
    fn fill(&mut self, ptr: usize, n: usize) -> Result<(), DemoParserError> {
        if ptr >= self.win_start && ptr + n <= self.win_start + self.win_len {
            return Ok(());
        }
        let want = n.max(self.block).min(self.len - ptr);
        if self.win.len() < want {
            self.win.resize(want, 0);
        }
        self.src.read_at(ptr, &mut self.win[..want])?;
        self.win_start = ptr;
        self.win_len = want;
        self.stats.reads += 1;
        self.stats.bytes_read += want as u64;
        self.stats.window_bytes = self.stats.window_bytes.max(self.win.len());
        Ok(())
    }
    /// The first `n` bytes (a copy; used for the 16-byte header only).
    pub fn head(&mut self, n: usize) -> Result<Vec<u8>, DemoParserError> {
        let m = n.min(self.len);
        if m == 0 {
            return Ok(vec![]);
        }
        self.fill(0, m)?;
        Ok(self.win[..m].to_vec())
    }
    /// One varint at `*ptr` (read_varint on the resident window; same errors).
    pub fn varint(&mut self, ptr: &mut usize) -> Result<u32, DemoParserError> {
        if *ptr >= self.len {
            return Err(DemoParserError::OutOfBytesError);
        }
        let n = 5usize.min(self.len - *ptr);
        self.fill(*ptr, n)?;
        let base = self.win_start;
        // Only the bytes up to the end of the FILE may be seen, as with the whole-file slice.
        let visible = (self.len - base).min(self.win_len);
        let mut local = *ptr - base;
        let value = read_varint(&self.win[..visible], &mut local)?;
        *ptr = base + local;
        Ok(value)
    }
    /// Exactly [ptr, ptr + size) after the upstream bound check on the total length.
    pub fn frame(&mut self, ptr: usize, size: usize) -> Result<&[u8], DemoParserError> {
        if ptr + size >= self.len {
            return Err(DemoParserError::MalformedMessage);
        }
        self.fill(ptr, size)?;
        self.stats.largest_frame = self.stats.largest_frame.max(size);
        let at = ptr - self.win_start;
        Ok(&self.win[at..at + size])
    }
}
