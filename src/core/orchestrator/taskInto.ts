import { BATCH_BRANCH_PREFIX } from "@shared/batches";
import type { PlanPart } from "@shared/planParts";
import { opensPullRequest, type RepoView } from "@shared/repos";
import { isWorkingBranchName } from "@shared/workingBranch";
import { pushRef } from "../batches/combine";
import type { IntoChecker } from "../pi/crewTools";
import { type PartBranch, type PlanBranches, partRepoId } from "../tasks/planChain";
import type { TaskService } from "../tasks/taskService";
import {
  branchWhereProjectLives,
  commitWhereProjectLives,
  makeLocalBranch,
} from "../workspace/branchWhereProjectLives";
import { gitFailure } from "../workspace/git";
import { branchProjectMergesInto, type HostDefaultBranch } from "./projectBranch";

// i18n-exempt: served to the first mate's tool, never shown to a person
export const INTO_PERSONAL_REFUSAL =
  "into does not apply to the personal workspace, which builds in place on no branch of its own. Leave into out.";

/** What the tool call keeps of an `into` the first mate wrote, or why it refuses it. */
export type IntoCheck =
  | { refused: string }
  | {
      into?: string;
      note?: string;
      /** The branch is not there yet and may be made: the project's own, which it is made from. */
      newFrom?: string;
    };

/**
 * Checks the branch a task starts from and its change goes into, as the
 * first mate wrote it on create_task, spawn_crewmate or update_task
 * (docs/forge.md, "A task's own branch"). It refuses a task with no project
 * or on the personal workspace, a name git takes as no branch, one under
 * the app's batch branches, the task's own branch, and a branch that is not
 * where the project lives. A branch that is already the project's own is
 * kept as nothing, so the task follows its project and still batches. An
 * empty name clears it.
 */
export async function checkTaskInto(input: {
  into: string;
  repo: RepoView | undefined;
  /** The task's own branch, as written or as it already is, when it has one. */
  ownBranches?: readonly (string | undefined)[];
  hostDefault?: HostDefaultBranch;
  /** A branch that is not there answers `newFrom` instead of a refusal, for a plan that makes it. */
  mayBeNew?: boolean;
}): Promise<IntoCheck> {
  const into = input.into.trim();
  if (!into) return {};
  const repo = input.repo;
  if (!repo)
    return {
      // i18n-exempt: served to the first mate's tool, never shown to a person
      refused: `into needs a project: a task with none has no branch where a project lives to start from. Pass repo_id, or leave into out.`,
    };
  if (repo.kind === "personal") return { refused: INTO_PERSONAL_REFUSAL };
  if (!isWorkingBranchName(into))
    // i18n-exempt: served to the first mate's tool, never shown to a person
    return { refused: `into "${into}" is not a branch name git takes.` };
  if (into.startsWith(BATCH_BRANCH_PREFIX))
    return {
      // i18n-exempt: served to the first mate's tool, never shown to a person
      refused: `into "${into}" starts with ${BATCH_BRANCH_PREFIX}, which the app keeps for its batches; work never goes into one.`,
    };
  const own = input.ownBranches?.map((name) => name?.trim()).filter(Boolean) ?? [];
  if (own.includes(into))
    return {
      // i18n-exempt: served to the first mate's tool, never shown to a person
      refused: `into "${into}" is this task's own branch, where its change is made; name the branch its change goes into.`,
    };
  let found: boolean;
  try {
    found = await branchWhereProjectLives(repo.path, into);
  } catch (caught) {
    return {
      // i18n-exempt: served to the first mate's tool, never shown to a person
      refused: `into "${into}" could not be looked up where ${repo.name} lives, so nothing says whether it is there: ${gitFailure(caught)}. Try again.`,
    };
  }
  const project = () =>
    branchProjectMergesInto(repo, !opensPullRequest(repo.delivery), input.hostDefault);
  if (!found) {
    let newFrom: string | undefined;
    try {
      newFrom = input.mayBeNew ? await project() : undefined;
    } catch (caught) {
      return {
        // i18n-exempt: served to the first mate's tool, never shown to a person
        refused: `into "${into}" is not a branch where ${repo.name} lives, and ${repo.name}'s own branch, which a new one is made from, could not be read: ${gitFailure(caught)}. Try again.`,
      };
    }
    if (newFrom && newFrom !== into) return { into, newFrom };
    return {
      // i18n-exempt: served to the first mate's tool, never shown to a person
      refused: `into "${into}" is not a branch where ${repo.name} lives. Name a branch that is there, or have it made there first; leaving into out sends the work into the project's own branch instead.`,
    };
  }
  if ((await project().catch(() => undefined)) === into)
    return {
      // i18n-exempt: served to the first mate's tool, never shown to a person
      note: `${into} is already ${repo.name}'s branch, so the task follows its project and nothing was kept for into.`,
    };
  return { into };
}

/**
 * The tool calls' own-branch check: it finds the task's project - the task
 * an edit changes, the project named on the call, else the named parent's -
 * and checks `into` there.
 */
export function intoChecker(deps: {
  hostDefault?: HostDefaultBranch;
  repos: { get(id: string): RepoView | undefined };
  tasks: {
    resolve(
      ref: string,
    ):
      | { repoId: string | null; branch?: string | null; shape?: { branch?: string } | null }
      | undefined;
  };
}): IntoChecker {
  return async (input) => {
    const record = input.task ? deps.tasks.resolve(input.task) : undefined;
    const parent = !record && input.parent ? deps.tasks.resolve(input.parent) : undefined;
    const repoId = record ? record.repoId : (input.repoId ?? parent?.repoId ?? null);
    return checkTaskInto({
      into: input.into,
      repo: repoId ? deps.repos.get(repoId) : undefined,
      ownBranches: [input.branch, record?.shape?.branch, record?.branch ?? undefined],
      hostDefault: deps.hostDefault,
    });
  };
}

type PlanRecords = {
  tasks: Pick<TaskService, "get">;
  repos: { get(id: string): RepoView | undefined; list(): RepoView[] };
  hostDefaultBranch?: HostDefaultBranch;
};

/**
 * Every branch a plan's parts name, checked where each part's project lives,
 * by part id (docs/task-graph.md, "A part's branch"): on the plan card
 * before it goes up, and again as the plan starts, when `make` creates each
 * one declared new. `declared` is the whole declaration, so a branch one
 * part says is new is new for every part that names it, one that part's drop
 * left behind included. Any branch that cannot be used refuses them all, so
 * no part falls back to its project's own.
 */
export async function checkPlanBranches(
  { tasks, repos, hostDefaultBranch }: PlanRecords,
  planId: string,
  parts: readonly PlanPart[],
  make?: { declared: readonly PlanPart[] },
): Promise<PlanBranches | { refused: string }> {
  const planRepo = tasks.get(planId)?.repoId ?? undefined;
  const repoOf = (part: PlanPart) => partRepoId(repos, part, planRepo);
  const placeOf = (part: PlanPart) => `${repoOf(part)}\0${part.into}`;
  const saidNew = new Set(
    (make?.declared ?? parts)
      .concat(parts)
      .flatMap((part) => (part.into_new ? [placeOf(part)] : [])),
  );
  const checked = new Map<string, IntoCheck>();
  const branches = new Map<string, PartBranch>();
  for (const part of parts) {
    if (!part.into) continue;
    const repoId = repoOf(part);
    const repo = repoId ? repos.get(repoId) : undefined;
    const place = placeOf(part);
    const isNew = saidNew.has(place);
    const check =
      checked.get(place) ??
      (await checkTaskInto({
        into: part.into,
        repo,
        mayBeNew: true,
        hostDefault: hostDefaultBranch,
      }));
    checked.set(place, check);
    // i18n-exempt: served to the model that declares or starts the plan, never shown to a person
    if ("refused" in check) return { refused: `part ${part.id}: ${check.refused}` };
    if (check.newFrom && !isNew)
      return {
        // i18n-exempt: served to the model that declares or starts the plan, never shown to a person
        refused: `part ${part.id}: into "${part.into}" is not a branch where ${repo?.name} lives. Name one that is there, or, when the plan makes this branch, add into_new true: starting the plan then makes it from ${check.newFrom}.`,
      };
    if (!check.newFrom && isNew && !make)
      return {
        // i18n-exempt: served to the model that declares or starts the plan, never shown to a person
        refused: `part ${part.id}: into_new says "${part.into}" is a new branch, but it is already where ${repo?.name} lives. Leave into_new out to go into the one that is there, or give the new branch another name.`,
      };
    branches.set(part.id, {
      named: part.into,
      repoId,
      ...(check.into ? { into: check.into } : {}),
      ...(check.newFrom ? { newFrom: check.newFrom } : {}),
    });
  }
  if (!make) return branches;
  const made = new Set<string>();
  for (const { repoId, into, newFrom } of branches.values()) {
    const repo = repoId ? repos.get(repoId) : undefined;
    if (!repo || !into || !newFrom || made.has(`${repoId}\0${into}`)) continue;
    made.add(`${repoId}\0${into}`);
    try {
      await makeBranch(repo.path, into, newFrom);
    } catch (caught) {
      return {
        // i18n-exempt: served to the model that declares or starts the plan, never shown to a person
        refused: `the new branch "${into}" could not be made from ${newFrom} where ${repo.name} lives: ${gitFailure(caught)}.`,
      };
    }
  }
  return branches;
}

/**
 * Makes `branch` where the project lives, at the newest `from` there. The
 * send only ever creates, so a branch someone made meanwhile keeps its
 * commits and is the one the work goes into.
 */
async function makeBranch(path: string, branch: string, from: string): Promise<void> {
  const source = await commitWhereProjectLives(path, from);
  try {
    if (source.remote)
      await pushRef({ repoDir: path, ref: `refs/heads/${branch}`, head: source.commit });
    else await makeLocalBranch(path, branch, source.commit);
  } catch (caught) {
    if (!(await branchWhereProjectLives(path, branch).catch(() => false))) throw caught;
  }
}

/**
 * The brief's line for a task with its own branch (docs/forge.md, "A task's
 * own branch"): where it started, what it is brought up to date with and
 * what its change is offered onto. A change going into a branch other than
 * the project's own also hears that it ships alone.
 */
export function renderIntoLine(input: { into: string; alone: boolean }): string {
  // i18n-exempt: served to the crewmate in its brief, stays English
  return `Your work goes into \`${input.into}\`, the branch set for this task: your working copy started there, bring your branch up to date with it, and offer your change onto it, never onto the project's own branch.${input.alone ? " Your change opens its own pull request onto it and merges alone at the captain's click, never in a batch." : ""}`;
}
