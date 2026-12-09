import { describe, expect, it } from "vitest";

import { sameNicknameTargets } from "@/lib/onboarding/sameNickname";

const job = (jobId: string, nicks: Array<string | null>, attached = false) => ({
  jobId,
  attached,
  participants: nicks.map((n, i) => ({ participantKey: `r${i}`, nickname: n })),
});

describe("Missão 3 · F6 — same nickname in the other onboarding demos", () => {
  it("exact match of exactly one player per demo", () => {
    expect(
      sameNicknameTargets("sh4dow", [job("j2", ["alpha", "sh4dow"]), job("j3", ["sh4dow", "x"])]),
    ).toEqual([
      { jobId: "j2", participantKey: "r1" },
      { jobId: "j3", participantKey: "r0" },
    ]);
  });
  it("never by similarity: case and different text do not match", () => {
    expect(sameNicknameTargets("sh4dow", [job("j2", ["SH4DOW", "sh4dow_", "sh4d0w"])])).toEqual([]);
  });
  it("ambiguity (two players with the nickname) keeps the full selection", () => {
    expect(sameNicknameTargets("dup", [job("j2", ["dup", "dup"])])).toEqual([]);
  });
  it("demos already attached and empty nicknames are ignored", () => {
    expect(sameNicknameTargets("a", [job("j2", ["a"], true)])).toEqual([]);
    expect(sameNicknameTargets(null, [job("j2", ["a"])])).toEqual([]);
    expect(sameNicknameTargets("  ", [job("j2", [" "])])).toEqual([]);
  });
  it("surrounding spaces are not a difference", () => {
    expect(sameNicknameTargets(" ace ", [job("j2", ["ace"])])).toEqual([
      { jobId: "j2", participantKey: "r0" },
    ]);
  });
});
