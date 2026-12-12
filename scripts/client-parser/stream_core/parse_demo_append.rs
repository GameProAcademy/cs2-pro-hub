
// CS2 PRO performance hardening (EXPERIMENTAL browser-official variant): parse_demo through
// a DemoReader (first_pass/stream.rs) so the demo is never whole in memory. Same mode choice
// and the same post-processing as parse_demo / second_pass_multi_threaded /
// second_pass_single_threaded above. The multi-threaded second pass runs one
// SecondPassParser per full packet in offset order with a plain iterator: on wasm32
// rayon-core has no threads and runs the same closures on the current thread, and every
// chunk parser starts from its own clone of the first-pass output, so the outputs (sorted by
// ptr in combine_outputs) are the same.
impl<'a> Parser<'a> {
    pub fn parse_demo_stream(&mut self, reader: &mut crate::first_pass::stream::DemoReader) -> Result<DemoOutput, DemoParserError> {
        let mut first_pass_parser = FirstPassParser::new(&self.input);
        let first_pass_output = first_pass_parser.parse_demo_stream(reader, false)?;
        if self.parsing_mode == ParsingMode::Normal
            && check_multithreadability(&self.input.wanted_player_props)
            && !(self.parsing_mode == ParsingMode::ForceSingleThreaded)
            || self.parsing_mode == ParsingMode::ForceMultiThreaded
        {
            return self.second_pass_multi_threaded_stream(reader, first_pass_output);
        } else {
            self.second_pass_single_threaded_stream(reader, first_pass_output)
        }
    }

    fn second_pass_multi_threaded_stream(&self, reader: &mut crate::first_pass::stream::DemoReader, first_pass_output: FirstPassOutput) -> Result<DemoOutput, DemoParserError> {
        let mut ok = vec![];
        for offset in first_pass_output.fullpacket_offsets.iter() {
            let mut parser = SecondPassParser::new(first_pass_output.clone(), *offset, false, None)?;
            parser.start_stream(reader)?;
            ok.push(parser.create_output());
        }
        let mut outputs = self.combine_outputs(&mut ok, first_pass_output);
        if let Some(new_df) = self.rm_unwanted_ticks(&mut outputs.df) {
            outputs.df = new_df;
        }
        Parser::remove_duplicate_player_connects(&mut outputs.game_events);
        Parser::add_item_purchase_sell_column(&mut outputs.game_events);
        Parser::remove_item_sold_events(&mut outputs.game_events);
        Ok(outputs)
    }

    fn second_pass_single_threaded_stream(&self, reader: &mut crate::first_pass::stream::DemoReader, first_pass_output: FirstPassOutput) -> Result<DemoOutput, DemoParserError> {
        let mut parser = SecondPassParser::new(first_pass_output.clone(), 16, true, None)?;
        parser.start_stream(reader)?;
        let second_pass_output = parser.create_output();
        let mut outputs = self.combine_outputs(&mut vec![second_pass_output], first_pass_output);
        if let Some(new_df) = self.rm_unwanted_ticks(&mut outputs.df) {
            outputs.df = new_df;
        }
        Parser::add_item_purchase_sell_column(&mut outputs.game_events);
        Parser::remove_item_sold_events(&mut outputs.game_events);
        Ok(outputs)
    }
}
