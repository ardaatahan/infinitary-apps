import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { defaultBranchName } from "../workspace/changeReading";
import { RepoRegistry } from "../workspace/repoRegistry";
import { seedProject } from "../workspace/seedProject";
import type { CrewSupervisorOptions } from "./crewSupervisorOptions";
import { SettleFacts } from "./settleCardFacts";

// Reads for real, counted.
vi.mock("../workspace/changeReading", async (importOriginal) => {
  const real = await importOriginal<typeof import("../workspace/changeReading")>();
  return { ...real, defaultBranchName: vi.fn(real.defaultBranchName) };
});

// The person's answer on outside issue #2427: every merge card names the branch
// its change goes into, so a wrong one shows before they press Merge.
describe("the branch a merge card names", () => {
  /** A project whose folder's default branch is trunk, and the card's branch as its strip reads. */
  function card(at: { workingBranch?: string; into?: string; base?: string }) {
    const root = scratchDir("infinitary-change-base-");
    execFileSync("git", ["init", "-q", "--initial-branch=trunk", root], { stdio: "pipe" });
    const db = openInMemoryDatabase();
    const tasks = new TaskService({ db, strict: true });
    const repos = new RepoRegistry(db, join(root, "fleet"));
    seedProject(db, { id: "repo-meter", name: "meter", path: root, delivery: "direct-pr" });
    if (at.workingBranch) repos.configure("repo-meter", { workingBranch: at.workingBranch });
    seedTask(tasks, {
      id: "t1",
      title: "Read the meter",
      status: "idle",
      repoId: "repo-meter",
      ...(at.into ? { shape: { kind: "implement", into: at.into } } : {}),
    });
    seedDelivery(tasks, "t1", {
      mode: "direct-pr",
      ...(at.base ? { prNumber: 42, prBase: at.base } : {}),
    });
    const redraw = vi.fn();
    let now = 1;
    const facts = new SettleFacts({ tasks, repos } as unknown as CrewSupervisorOptions, {
      now: () => now,
      taskDelivery: () => "direct-pr",
      reviewOpen: () => false,
      redraw,
    });
    const names = () =>
      (facts.strip("t1") ?? "")
        .match(/<span data-fact="into">.*?<\/span><\/span>/)?.[0]
        .replace(/<[^>]*>/g, "");
    const minuteOn = () => {
      now += 60_000;
    };
    const reads = () =>
      vi.mocked(defaultBranchName).mock.calls.filter(([path]) => path === root).length;
    return { names, redraw, root, minuteOn, reads };
  }

  it("is the pull request's own base, over the branch the work was given", () => {
    expect(card({ into: "release", base: "main" }).names()).toBe("into main");
  });

  it("is the branch the work goes into while no pull request's base was read", () => {
    expect(card({ into: "release", workingBranch: "staging" }).names()).toBe("into release");
    expect(card({ workingBranch: "staging" }).names()).toBe("into staging");
  });

  it("is the project's default branch when nothing names one, drawn once it is read", async () => {
    const { names, redraw } = card({});
    names();
    await expect.poll(() => redraw.mock.calls.length).toBe(1);
    expect(names()).toBe("into trunk");
  });

  // Every record change draws the open cards again, and each read runs git.
  it("reads a project's default branch at most once a minute, and follows one that changed", async () => {
    const { names, redraw, root, minuteOn, reads } = card({});
    names();
    await expect.poll(() => redraw.mock.calls.length).toBe(1);
    execFileSync("git", ["-C", root, "symbolic-ref", "HEAD", "refs/heads/next"], { stdio: "pipe" });
    for (let draw = 0; draw < 20; draw += 1) expect(names()).toBe("into trunk");
    expect(reads()).toBe(1);
    minuteOn();
    names();
    await expect.poll(() => redraw.mock.calls.length).toBe(2);
    expect(names()).toBe("into next");
  });
});
