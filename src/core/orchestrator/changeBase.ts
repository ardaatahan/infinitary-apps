import type { RepoView } from "@shared/repos";
import { branchWorkGoesInto } from "@shared/workingBranch";
import type { TaskDelivery, TaskRecord } from "../storage/taskRecords";
import { defaultBranchName } from "../workspace/changeReading";

const REREAD_MS = 60_000;

/**
 * The branch a merge card's change goes into, which its fact strip names on
 * every one (docs/forge.md, "A task's own branch").
 */
export class ChangeBase {
  /** Each project's default branch as its folder last read, by project id, and when that read began. */
  private readonly defaults = new Map<string, { name?: string; at: number }>();

  /** `redraw` draws every open strip again once a default branch is read: any of them may name it. */
  constructor(
    private readonly now: () => number,
    private readonly redraw?: () => void,
  ) {}

  /**
   * The request's own base first, since a request can be moved where the
   * project lives, then the branch the task's work goes into. A request in
   * another project (`elsewhere`) with no base read names none, never this
   * project's.
   */
  of(
    record: TaskRecord,
    repo: RepoView | undefined,
    delivery: TaskDelivery | null | undefined,
    elsewhere: boolean,
  ): string | undefined {
    const base = delivery?.checkTarget?.base ?? delivery?.prBase;
    if (base || elsewhere || !repo) return base;
    return branchWorkGoesInto(record, repo) ?? this.defaultOf(repo);
  }

  /**
   * The last reading. A project's default branch can change, so a draw reads
   * it again, at most once a minute: every record change draws the open
   * cards, and each read runs git.
   */
  private defaultOf(repo: RepoView): string | undefined {
    const last = this.defaults.get(repo.id);
    const at = this.now();
    if (!last || at - last.at >= REREAD_MS) {
      this.defaults.set(repo.id, { ...last, at });
      void defaultBranchName(repo.path).then((name) => {
        this.defaults.set(repo.id, { name, at });
        if (name !== last?.name) this.redraw?.();
      });
    }
    return last?.name;
  }
}
