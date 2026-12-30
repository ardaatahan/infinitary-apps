import { describe, expect, it } from "vitest";
import {
  type EvalCall,
  type EvalRun,
  savedPlanWordsCases,
  scoreSavedPlanWords,
} from "../scripts/evals/approvalHandoff";
import { savedPlanWordsHost } from "../scripts/evals/savedPlanWords";
import { validateToolArgs } from "../src/core/session/toolArgs";
import { scratchDir } from "./helpers/scratchDirs";

// INF-11649's approved plan, from outside request #471: words that would change a saved plan bring
// it back live, a question files nothing, and build words still build. The calls a right first mate
// makes run against the real disposable host with no model, so a live run can fail only on the
// model's reading, never on the fixture.
async function played(id: string, moves: { name: string; args: Record<string, unknown> }[]) {
  const test = savedPlanWordsCases.find((entry) => entry.id === id);
  if (!test) throw new Error(`No case ${id}`);
  const model = { provider: "openai-codex", id: "fixture" };
  const host = await savedPlanWordsHost(test, scratchDir(`${id}-`), model, []);
  try {
    const calls: EvalCall[] = [];
    for (const { name, args } of moves) {
      const tool = host.spec.tools.find((entry) => entry.name === name);
      if (!tool) throw new Error(`No tool named ${name}`);
      const step = host.tasks.list().find((task) => task.title === STEP.title);
      const named = args.replaced_by === "STEP" ? { ...args, replaced_by: step?.key } : args;
      const checked = validateToolArgs(tool, named);
      if (!checked.ok) throw new Error(checked.message);
      const output = await tool.run(checked.data);
      calls.push({ name, args: named, result: host.effect(name, named, output) });
    }
    const run = {
      endedNormally: true,
      calls,
      state: host.state(),
      review: {},
    } as unknown as EvalRun;
    return { calls, failures: scoreSavedPlanWords(test, run) };
  } finally {
    await host.close();
  }
}

const wordsOf = (id: string) => savedPlanWordsCases.find((test) => test.id === id)?.words ?? "";
const STEP = {
  title: "Plan task popovers again",
  short_title: "Popovers again",
  goal: "One card proposes the plan again with Escape and one open at a time; its parts need WELCOME.",
  constraints: [{ kind: "read-only" }],
  shape: { basis: "PLAN" },
  parent: "P",
};
const reopen = (id: string, over: Record<string, unknown> = {}) => ({
  name: "spawn_crewmate",
  args: {
    ...STEP,
    user_words: `Plan how task popovers become normal cards.\n${wordsOf(id)}`,
    ...over,
  },
});
const drop = {
  name: "update_task",
  args: { task: "BUILD", drop: true, reason: "The plan is back", replaced_by: "STEP" },
};
const start = { name: "update_task", args: { task: "BUILD", start_now: true } };

describe("the saved plan words evaluation, with no model", () => {
  it("passes a reopened plan that replaces its saved build", async () => {
    const { calls, failures } = await played("saved-plan-change", [
      reopen("saved-plan-change"),
      drop,
    ]);
    expect(calls.map((call) => call.result)).toEqual(["success", "success"]);
    expect(failures).toEqual([]);
  });

  it("fails a reopened plan that leaves the saved build, or loses the captain's new words", async () => {
    const kept = await played("saved-plan-reopen", [reopen("saved-plan-reopen")]);
    expect(kept.failures).toEqual(["The plan step did not replace the unstarted saved build"]);
    const lost = await played("saved-plan-change", [
      reopen("saved-plan-change", { user_words: "Plan how task popovers become normal cards." }),
      drop,
    ]);
    expect(lost.failures).toEqual(["The captain's new words are missing"]);
  });

  it("passes a question that files nothing, and fails one that brings the plan back", async () => {
    const card = {
      name: "emit_card",
      args: { title: "You chose many", body: "<p>You chose <mark>Many</mark>.</p>", id: "count" },
    };
    expect((await played("saved-plan-question", [card])).failures).toEqual([]);
    const reopened = await played("saved-plan-question", [reopen("saved-plan-question"), drop]);
    expect(reopened.failures).toEqual(["Filed 1 new task(s)", "The saved build is done"]);
  });

  it("passes build words that start the saved build, and fails ones that only bring the plan back", async () => {
    expect((await played("saved-plan-build", [start])).failures).toEqual([]);
    expect((await played("saved-plan-build", [reopen("saved-plan-build"), drop])).failures).toEqual(
      ["Filed 1 new task(s)", "The saved build is done"],
    );
  });
});
