import { describe, expect, it } from "vitest";

import { loadAxi, peakLine } from "./loadCommands";

// #3556: on Windows a run's declaration is committed memory, since the memory ceiling refuses by
// it, so the command says so and the run's end line gives the figure to declare next time.
// Fixture: the reproduction's refused run, which declared 640 MiB and had 5,206 MiB committed.
const MIB = 1024 ** 2;
const refused = {
  id: "6f1c1d4e-9a8b-4c3d-8e7f-1a2b3c4d5e6f",
  demand: { cpu: 0.4, memoryBytes: 640 * MIB },
  peakBytes: 5206 * MIB,
  peakCommitted: true as const,
  readings: 0,
  ended: true,
};

describe("a run's end line on Windows", () => {
  it("gives the committed peak, also of a run that ended before any reading", () => {
    expect(peakLine(refused)).toBe(
      "peak memory 5206 MiB committed of 640 MiB declared (the most the run's processes had committed together, touched or not and any refused request included, which Windows counts against the memory ceiling; declare more than this for the same work, and more still if Windows refused it memory)",
    );
  });
});

describe("the load command's help", () => {
  it("says on Windows alone that a run declares committed memory", () => {
    const help = (platform: NodeJS.Platform) =>
      loadAxi(
        "9.9.9-test",
        async () => {
          throw new Error("help asks no line");
        },
        platform,
      ).commands.run?.description;
    expect(help("win32")).toContain(
      "On this Windows computer --memory-mib declares committed memory",
    );
    expect(help("darwin")).not.toContain("Windows");
    expect(help("linux")).not.toContain("Windows");
  });
});
