
// CS2 PRO performance hardening (EXPERIMENTAL browser-official variant): parse_demo and
// parse_header_only through a DemoReader (first_pass/stream.rs). Same steps as above, in the
// same order, with the same errors; only the byte access goes through the reader.
impl<'a> FirstPassParser<'a> {
    fn read_frame_stream(&mut self, reader: &mut crate::first_pass::stream::DemoReader) -> Result<Frame, DemoParserError> {
        let frame_starts_at = self.ptr;
        let cmd = reader.varint(&mut self.ptr)?;
        let tick = reader.varint(&mut self.ptr)?;
        let size = reader.varint(&mut self.ptr)?;
        self.tick = tick as i32;

        let msg_type = cmd & !64;
        let is_compressed = (cmd & 64) == 64;
        let demo_cmd = demo_cmd_type_from_int(msg_type as i32)?;

        Ok(Frame {
            size: size as usize,
            frame_starts_at,
            is_compressed,
            demo_cmd,
            tick: self.tick,
        })
    }
    fn short_header_stream(&mut self, reader: &mut crate::first_pass::stream::DemoReader) -> Result<(), DemoParserError> {
        let head = reader.head(HEADER_ENDS_AT_BYTE)?;
        // `&demo_bytes[..HEADER_ENDS_AT_BYTE]` of the whole-file path (panics on a shorter file).
        self.handle_short_header(reader.len(), &head[..HEADER_ENDS_AT_BYTE])
    }
    pub fn parse_header_only_stream(&mut self, reader: &mut crate::first_pass::stream::DemoReader) -> Result<AHashMap<String, String>, DemoParserError> {
        self.short_header_stream(reader)?;
        let frame = self.read_frame_stream(reader)?;
        let bytes = reader.frame(self.ptr, frame.size)?;
        if frame.demo_cmd != EDemoCommands::DemFileHeader {
            return Err(DemoParserError::MalformedMessage);
        }
        self.parse_header(bytes)?;
        Ok(self.header.clone())
    }
    pub fn parse_demo_stream(&mut self, reader: &mut crate::first_pass::stream::DemoReader, exit_early: bool) -> Result<FirstPassOutput, DemoParserError> {
        self.short_header_stream(reader)?;
        let mut reuseable_buffer = vec![0_u8; 100_000];
        loop {
            if self.ptr + 3 > reader.len() {
                break;
            }
            if exit_early && self.cls_by_id.is_some() && !self.ge_list.is_empty() {
                break;
            }
            let frame = match self.read_frame_stream(reader) {
                Ok(f) => f,
                Err(DemoParserError::OutOfBytesError) => break,
                Err(e) => return Err(e),
            };
            if self.is_packet_we_skip_on_first_pass(frame.demo_cmd) {
                self.ptr += frame.size;
                continue;
            }
            let bytes = match reader.frame(self.ptr, frame.size) {
                Ok(b) => b,
                Err(_) => {
                    self.ptr += frame.size;
                    continue;
                }
            };
            let bytes = self.decompress_if_needed(&mut reuseable_buffer, bytes, &frame)?;
            self.ptr += frame.size;
            match frame.demo_cmd {
                EDemoCommands::DemSendTables => self.parse_sendtable_bytes(bytes)?,
                EDemoCommands::DemFileHeader => self.parse_header(bytes)?,
                EDemoCommands::DemClassInfo => self.parse_class_info(bytes)?,
                EDemoCommands::DemSignonPacket => self.parse_packet(bytes)?,
                EDemoCommands::DemFullPacket => self.parse_full_packet(bytes, &frame)?,
                EDemoCommands::DemStop => break,
                _ => {}
            };
        }
        self.fallback_if_first_pass_missing_data()?;
        self.create_first_pass_output()
    }
}
