import { spawn } from "node:child_process";
import { chmodSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { onTestFinished } from "vitest";
import { git } from "../../src/core/workspace/git";

// A Windows check machine names its temporary folder by a short name
// (`RUNNER~1`), while git answers with the long one, so the app would read no
// throwaway repository there as its own folder. Set as this file loads,
// before a test makes one.
if (process.platform === "win32")
  process.env.TEMP = process.env.TMP = realpathSync.native(tmpdir());

/**
 * Puts a working copy in use, so the system refuses to move it out of its
 * path while every file in it can still be deleted (#3565). On Windows a
 * program works in it, which is the report's own case. macOS and Linux move
 * a folder whatever stands in it, so there the folder that holds the copy
 * stops taking changes, which refuses the same rename and nothing else.
 * Answers how to free it, once the program has ended.
 */
export async function holdCopy(cwd: string): Promise<() => Promise<void>> {
  const free = process.platform === "win32" ? await standIn(cwd) : holdParent(cwd);
  onTestFinished(free);
  return free;
}

function holdParent(cwd: string): () => Promise<void> {
  chmodSync(dirname(cwd), 0o555);
  return async () => chmodSync(dirname(cwd), 0o755);
}

async function standIn(cwd: string): Promise<() => Promise<void>> {
  const program = spawn(
    process.execPath,
    ["-e", "process.stdout.write('here'); setInterval(() => {}, 1000)"],
    { cwd, stdio: ["ignore", "pipe", "inherit"], windowsHide: true },
  );
  const ended = new Promise<void>((resolve) => program.once("exit", () => resolve()));
  await new Promise<void>((resolve, reject) => {
    program.stdout.once("data", () => resolve());
    program.once("error", reject);
  });
  return async () => {
    program.kill();
    await ended;
  };
}

/** Everything a retirement could take from a copy: each file but git's own with its text, and what is checked out. */
export async function copyWhole(cwd: string) {
  const files = readdirSync(cwd, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(cwd, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .filter((file) => !file.startsWith(".git/"))
    .sort();
  return {
    files: Object.fromEntries(files.map((file) => [file, readFileSync(join(cwd, file), "utf8")])),
    branch: await git(cwd, ["symbolic-ref", "HEAD"]),
    status: await git(cwd, ["status", "--porcelain", "--ignored"]),
  };
}
