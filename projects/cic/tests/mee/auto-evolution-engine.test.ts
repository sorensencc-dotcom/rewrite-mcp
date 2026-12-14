import { describe, it, expect } from "vitest";
import { AutoEvolutionEngine } from "../../src/mee/auto-evolution-engine.js";

function stubEngine(trigger: { detectTriggers: () => unknown }) {
  return new AutoEvolutionEngine(
    trigger as any,
    { generate: () => ({ title: "t", objectives: [] }) } as any,
    { synthesize: () => ({ patches: [] }) } as any,
    { validateAll: async () => ({ passed: true }) } as any,
    { add: () => {}, update: () => {}, claimStatus: () => false } as any
  );
}

describe("AutoEvolutionEngine lastRun", () => {
  it("skips a tick while inFlight", async () => {
    const engine = stubEngine({ detectTriggers: () => [{ type: "ckg_orphan_skill" }] });
    (engine as any).enabled = true;
    (engine as any).inFlight = true;
    await engine.tick();
    expect(engine.status().lastRun).toBeNull();
  });

  it("does not stamp lastRun when tick throws", async () => {
    const engine = stubEngine({
      detectTriggers: () => {
        throw new Error("boom");
      },
    });
    (engine as any).enabled = true;
    await expect(engine.tick()).rejects.toThrow("boom");
    expect(engine.status().lastRun).toBeNull();
    expect((engine as any).inFlight).toBe(false);
  });
});
