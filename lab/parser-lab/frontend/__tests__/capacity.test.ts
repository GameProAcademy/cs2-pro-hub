import { describe, expect, it } from "vitest";
import { adviseCapacity, estimatePeakBrowserBytes } from "../capacity";

const GiB = 1024 ** 3;
describe("capacity advice (Lab 3.0 experiment H)", () => {
  it("covers the measured peaks with a margin", () => {
    // measured total browser RSS: test60 2.32 GiB, cache112 2.29, faceit266 4.05, nuke415 5.28
    expect(estimatePeakBrowserBytes(60_601_900)).toBeGreaterThan(2.32 * GiB);
    expect(estimatePeakBrowserBytes(112_183_291)).toBeGreaterThan(2.29 * GiB);
    expect(estimatePeakBrowserBytes(266_500_000)).toBeGreaterThan(4.05 * GiB);
    expect(estimatePeakBrowserBytes(415_800_000)).toBeGreaterThan(5.28 * GiB);
  });
  it("grades the risk by the machine's memory and never blocks without saying why", () => {
    const at = (gib: number | null) =>
      adviseCapacity({
        demoBytes: 112_183_291,
        deviceMemoryGiB: gib,
        cores: 8,
        measuredMsPerMB: null,
      });
    expect(at(16).level).toBe("ok");
    expect(at(8).level).toBe("caution");
    expect(at(4).level).toBe("high-risk");
    expect(at(null).level).toBe("unknown");
    expect(at(4).message).toMatch(/servidor/);
  });
  it("uses the measured rate when there is one and slows the estimate on few cores", () => {
    const base = { demoBytes: 100_000_000, deviceMemoryGiB: 16 };
    expect(adviseCapacity({ ...base, cores: 8, measuredMsPerMB: 500 }).estimatedSeconds).toBe(50);
    expect(adviseCapacity({ ...base, cores: 2, measuredMsPerMB: 500 }).estimatedSeconds).toBe(80);
  });
});
