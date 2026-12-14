import { describe, expect, it } from "vitest";
import { planAdaptive } from "../adaptive";

const MB = 1_000_000;

describe("Lab 4.0 Adaptive Memory Engine (prototype)", () => {
  it("falls back to Conservador when the browser reports nothing", () => {
    const plan = planAdaptive({ demoBytes: 60 * MB, deviceMemoryGiB: null, cores: null });
    expect(plan.profile).toBe("conservador");
    expect(plan.options.labPrefetch).toBe(false);
    expect(plan.options.instancePolicy).toBe("fresh");
    expect(plan.prefetchExtraBytes).toBe(0);
  });

  it("is Conservador when the estimated peak exceeds half of the reported memory", () => {
    expect(planAdaptive({ demoBytes: 100 * MB, deviceMemoryGiB: 4, cores: 8 }).profile).toBe(
      "conservador",
    );
  });

  it("is Normal in the middle and Avançado only with room and cores", () => {
    const normal = planAdaptive({ demoBytes: 100 * MB, deviceMemoryGiB: 8, cores: 4 });
    expect(planAdaptive({ demoBytes: 120 * MB, deviceMemoryGiB: 8, cores: 6 }).profile).toBe(
      "normal",
    );
    // a demo far above the measured range is Conservador even on the best reported machine
    expect(planAdaptive({ demoBytes: 300 * MB, deviceMemoryGiB: 8, cores: 16 }).profile).toBe(
      "conservador",
    );
    expect(normal.profile).toBe("normal");
    expect(normal.options).toMatchObject({ labPrefetch: true, labPrefetchWorkers: 1 });
    // deviceMemory is capped at 8 by Chromium: the realistic best case must reach Avançado
    const adv = planAdaptive({ demoBytes: 60 * MB, deviceMemoryGiB: 8, cores: 12 });
    expect(adv.profile).toBe("avancado");
    expect(adv.options.labPrefetchWorkers).toBe(3);
    expect(adv.prefetchExtraBytes).toBeGreaterThan(normal.prefetchExtraBytes);
  });

  it("never changes what is computed: every profile runs the same proven code", () => {
    for (const requested of ["conservador", "normal", "avancado"] as const) {
      const plan = planAdaptive({ demoBytes: 60 * MB, deviceMemoryGiB: 8, cores: 8, requested });
      expect(plan.profile).toBe(requested);
      expect(plan.options.labAccel).toBe(true);
    }
  });
});
