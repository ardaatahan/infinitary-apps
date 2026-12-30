import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { removeFiles, removeTree } from "./removeTree";

/** Begins the name of a folder on its way out: whatever a stop leaves of one, the next start removes. */
const GOING = "going-";

/**
 * The home's folder for what a standby stream keeps on disk. Everything let
 * go is removed one file after another off the main thread: a long queue's
 * files take seconds to remove.
 */
export class ChangeFiles {
  private going: Promise<void> = Promise.resolve();

  constructor(
    private readonly dir: string,
    private readonly log: (line: string) => void,
  ) {}

  /**
   * Where a change's pages are kept. The stream is part of the name: numbers
   * start over with each stream, while files of the one before may still be
   * on their way out.
   */
  change(stream: string, seq: number): string {
    return join(this.dir, "log", `${stream}-${seq}`);
  }

  remove(files: readonly string[]): void {
    if (files.length) this.later(() => removeFiles(files));
  }

  /** Takes everything out of the way at once, and removes it while the home goes on. */
  clear(): void {
    if (!existsSync(this.dir)) return;
    for (const name of readdirSync(this.dir)) {
      const aside = name.startsWith(GOING) ? name : `${GOING}${randomUUID()}`;
      try {
        if (aside !== name) renameSync(join(this.dir, name), join(this.dir, aside));
      } catch (error) {
        this.failed(error);
        continue;
      }
      this.later(() => removeTree(join(this.dir, aside)));
    }
  }

  private later(remove: () => Promise<void>): void {
    this.going = this.going.then(remove).catch((error: unknown) => this.failed(error));
  }

  private failed(error: unknown): void {
    // i18n-exempt: a developer log line.
    this.log(`could not remove kept changes, tried again at the next start: ${String(error)}`);
  }
}
