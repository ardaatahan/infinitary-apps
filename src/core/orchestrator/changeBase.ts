import type { RepoView } from "@shared/repos";
import { branchWorkGoesInto } from "@shared/workingBranch";
import type { TaskDelivery, TaskRecord } from "../storage/taskRecords";
import { defaultBranchName } from "../workspace/changeReading";

/**
 * The branch a merge card's change goes into, which its fact strip names on
 * every one (docs/forge.md, "A task's own branch").
 */
export class ChangeBase {
  /** Each project's default branch as its folder last read, by project id. */
  private readonly defaults = new Map<string, string>();
  private readonly reading = new Set<string>();

  /** `redraw` draws a task's open strips again once its project's default branch is read. */
  constructor(private readonly redraw?: (taskId: string) => void) {}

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
    return branchWorkGoesInto(record, repo) ?? this.defaultOf(repo, record.id);
  }

  /** The last reading; each call starts one more, since a project's default branch can change. */
  private defaultOf(repo: RepoView, taskId: string): string | undefined {
    if (!this.reading.has(repo.id)) {
      this.reading.add(repo.id);
      void defaultBranchName(repo.path).then((name) => {
        this.reading.delete(repo.id);
        if (this.defaults.get(repo.id) === name) return;
        this.defaults.set(repo.id, name);
        this.redraw?.(taskId);
      });
    }
    return this.defaults.get(repo.id);
  }
}
