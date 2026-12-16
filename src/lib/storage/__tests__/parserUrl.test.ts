import { describe, expect, it } from "vitest";

import { parserUrlFor } from "@/lib/pipeline/parser/remoteParser.server";
import { isParserEndpointConfigured } from "@/lib/pipeline/parser/parserEndpoint";

const PRD = "https://parser.gamepro.network/v1/parse";
const STG = "https://cs2pro-parser-staging.up.railway.app/v1/parse";

describe("parser endpoint per environment", () => {
  it("staging requires its own parser and never falls back to production", () => {
    const base = { NODE_ENV: "production", STAGING_GATE: "on" };
    expect(parserUrlFor({ ...base, DEMO_PARSER_URL: STG })).toBe(STG);
    expect(parserUrlFor(base)).toBe("");
    expect(parserUrlFor({ ...base, DEMO_PARSER_URL: PRD })).toBe("");
    expect(parserUrlFor({ ...base, DEMO_PARSER_URL: "https://parser.gamepro.network/other" })).toBe(
      "",
    );
    expect(parserUrlFor({ ...base, DEMO_PARSER_URL: "not a url" })).toBe("");
    expect(isParserEndpointConfigured(parserUrlFor(base))).toBe(false);
  });
  it("production stays pinned to the production parser whatever DEMO_PARSER_URL says", () => {
    expect(parserUrlFor({ NODE_ENV: "production" })).toBe(PRD);
    expect(parserUrlFor({ NODE_ENV: "production", DEMO_PARSER_URL: STG })).toBe(PRD);
  });
  it("local development keeps its override", () => {
    expect(parserUrlFor({ DEMO_PARSER_URL: STG })).toBe(STG);
    expect(parserUrlFor({})).toBe(PRD);
  });
});
