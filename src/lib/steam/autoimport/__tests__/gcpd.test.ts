import { describe, expect, it } from "vitest";

import {
  gcpdUrl,
  isSteamLoginUrl,
  mapFromModeLine,
  matchIdFromReplayUrl,
  parseGcpdHtml,
  steamIdFromProfileUrl,
  steamIdFromProfileXml,
} from "../gcpd";
import { cell } from "./fixtures/gcpdCell";

describe("GCPD page reader", () => {
  it("extracts match id, replay URL, UTC start and map; never invents a match without a replay", () => {
    const html = `<table>${cell({ map: "Premier Mirage", time: "2026-11-30 21:04:11 GMT", url: "http://replay183.valve.net/730/003741234567890123456_1234567890.dem.bz2" })}${cell({ map: "Premier Dust II", time: "2026-10-01 10:00:00 GMT" })}</table>`;
    const page = parseGcpdHtml(html, "matchhistorypremier");
    expect(page.matches).toEqual([
      {
        valveMatchId: "3741234567890123456",
        replayUrl: "http://replay183.valve.net/730/003741234567890123456_1234567890.dem.bz2",
        matchStartedAt: "2026-11-30T21:04:11Z",
        mapName: "Mirage",
        tab: "matchhistorypremier",
      },
    ]);
    expect(page.withoutReplay).toBe(1);
    expect(page.unparsed).toBe(0);
  });

  it("ignores links that are not Valve replay URLs", () => {
    const html = cell({
      map: "Competitive Inferno",
      time: "2026-11-30 21:04:11 GMT",
      url: "https://evil.example/730/1_2.dem.bz2",
    });
    const page = parseGcpdHtml(html, "matchhistorycompetitive");
    expect(page.matches).toHaveLength(0);
  });

  it("counts unknown structures as unparsed", () => {
    expect(
      parseGcpdHtml(`<td class="val_left">something else</td>`, "matchhistorywingman").unparsed,
    ).toBe(1);
  });

  it("builds only the three allow-listed tab URLs", () => {
    expect(gcpdUrl("matchhistorypremier")).toBe(
      "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=matchhistorypremier",
    );
    expect(gcpdUrl("matchhistorywingman", "abc_123")).toBe(
      "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=matchhistorywingman&continue_token=abc_123",
    );
  });

  it("reads match ids and identities strictly", () => {
    expect(
      matchIdFromReplayUrl("http://replay1.valve.net/730/000000000000000000042_7.dem.bz2"),
    ).toBe("42");
    expect(matchIdFromReplayUrl("http://replay1.valve.net.evil.com/730/42_7.dem.bz2")).toBeNull();
    expect(
      steamIdFromProfileUrl("https://steamcommunity.com/profiles/76561198000000001/gcpd/730?tab=x"),
    ).toBe("76561198000000001");
    expect(steamIdFromProfileUrl("https://steamcommunity.com/id/vanity/gcpd/730")).toBeNull();
    expect(
      steamIdFromProfileXml("<profile><steamID64>76561198000000009</steamID64></profile>"),
    ).toBe("76561198000000009");
    expect(isSteamLoginUrl("https://steamcommunity.com/login/home/?goto=")).toBe(true);
    expect(isSteamLoginUrl("https://steamcommunity.com/id/x/gcpd/730")).toBe(false);
    expect(mapFromModeLine("Competitive Dust II")).toBe("Dust II");
    expect(mapFromModeLine("<script>")).toBeNull();
  });
});
