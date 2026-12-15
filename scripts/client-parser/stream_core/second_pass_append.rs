
// CS2 PRO performance hardening (EXPERIMENTAL browser-official variant): `start` through a
// DemoReader (first_pass/stream.rs). Same loop, same frame handling and break rules; only the
// byte access goes through the reader. (The CS2_PROF timers of `start` are not repeated.)
impl<'a> SecondPassParser<'a> {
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
    pub fn start_stream(&mut self, reader: &mut crate::first_pass::stream::DemoReader) -> Result<(), DemoParserError> {
        let started_at = self.ptr;
        let mut buf = vec![0_u8; INNER_BUF_DEFAULT_LEN];
        let mut buf2 = vec![0_u8; OUTER_BUF_DEFAULT_LEN];

        loop {
            if self.ptr + 3 > reader.len() {
                break;
            }
            let frame = match self.read_frame_stream(reader) {
                Ok(f) => f,
                Err(DemoParserError::OutOfBytesError) => break,
                Err(e) => return Err(e),
            };
            if frame.demo_cmd == DemAnimationData || frame.demo_cmd == DemSendTables || frame.demo_cmd == DemStringTables {
                self.ptr += frame.size as usize;
                continue;
            }
            let bytes = match reader.frame(self.ptr, frame.size) {
                Ok(b) => b,
                Err(_) => {
                    self.ptr += frame.size;
                    continue;
                }
            };
            let bytes = self.decompress_if_needed(&mut buf, bytes, &frame)?;
            self.ptr += frame.size;

            let ok = match frame.demo_cmd {
                DemSignonPacket => self.parse_packet(&bytes, &mut buf2),
                DemPacket => self.parse_packet(&bytes, &mut buf2),
                DemStop => break,
                DemUserCmd => Ok(()),
                DemFullPacket => {
                    if self.parse_full_packet_and_break_if_needed(&bytes, &mut buf2, started_at)? {
                        break;
                    }
                    Ok(())
                }
                _ => Ok(()),
            };
            ok?;
        }
        Ok(())
    }
}
