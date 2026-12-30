import { withoutSignIn } from "@shared/forge";
import type Database from "better-sqlite3";
import { escapeCardText } from "../orchestrator/cardText";
import { type SqliteStatement, sqliteThread } from "./sqliteThread";
import { markTaskSearchForRemake } from "./taskSearchFile";

/**
 * A saved project's address holds no sign-in (`withoutSignIn`), and neither
 * does anything the record says about it: a story's destination, an approval,
 * a card or a brief names the same place as its project, letter for letter.
 * Each open checks the project rows and the app's own project cards, which
 * costs a few rows, and only when an address there holds a sign-in rewrites it
 * wherever the record's text has it (docs/saved-data/project-addresses.md).
 */

/** Freed bytes are zeroed, or a rewritten sign-in would stay readable in the file. */
// i18n-exempt: a database setting, never shown to a person
const SECURE_DELETE = "secure_delete";

/** A text to find and the text that takes its place. */
type Rewrite = readonly [from: string, to: string];

/** The addresses with a sign-in the record names as a project's: its rows', and its open or past setup and address cards'. */
function addressesWithSignIn(db: Database.Database): string[] {
  const found = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && withoutSignIn(value) !== value) found.add(value);
  };
  const read = (table: string, column: string, rows = "1") =>
    // A database opened through an older version may not have the column yet.
    // i18n-exempt: SQL, never shown to a person
    db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name = ?").get(table, column)
      ? db
          // i18n-exempt: SQL, never shown to a person
          .prepare(`SELECT ${column} FROM ${table} WHERE ${rows} AND ${column} LIKE '%://%@%'`)
          .pluck()
          .all()
      : [];
  for (const origin of read("repos", "origin")) add(origin);
  for (const origin of read("forge_backfill", "origin")) add(origin);
  // i18n-exempt: SQL, never shown to a person
  const projectCards = "id >= 'card-project-' AND id < 'card-project.'";
  for (const actions of read("cards", "actions_json", projectCards))
    eachOrigin(parsed(actions), add);
  return [...found];
}

/** Every `origin` a saved value holds; a button's argument is JSON of its own inside a string. */
function eachOrigin(value: unknown, add: (origin: unknown) => void): void {
  if (typeof value === "string") {
    if (value.startsWith("{")) eachOrigin(parsed(value), add);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, held] of Object.entries(value)) {
    if (key === "origin") add(held);
    eachOrigin(held, add);
  }
}

function parsed(text: unknown): unknown {
  try {
    return typeof text === "string" ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

/** An address up to the end of its host, before and after: git's own words name that much of it. */
function throughHost(address: string): Rewrite {
  const kept = withoutSignIn(address);
  const host = /^.*?:\/\/[^/?#]*/s.exec(kept)?.[0] ?? kept;
  const rest = kept.slice(host.length);
  return address.endsWith(rest)
    ? [address.slice(0, address.length - rest.length), host]
    : [address, kept];
}

/** The spellings one text takes in the record: as it is, in a card's markup, and in JSON up to three deep. */
function spellings([from, to]: Rewrite): Rewrite[] {
  const all = new Map<string, string>();
  for (const spell of [(text: string) => text, escapeCardText]) {
    let pair: Rewrite = [spell(from), spell(to)];
    for (let depth = 0; depth <= 3; depth++) {
      all.set(...pair);
      pair = [inJson(pair[0]), inJson(pair[1])];
    }
  }
  return [...all];
}

const inJson = (text: string) => JSON.stringify(text).slice(1, -1);

/**
 * The statements that clean the record, or none when no address in it holds a
 * sign-in. The word index beside the record is marked first, so a start that
 * stops in between finds both still to do.
 */
function cleaning(db: Database.Database): SqliteStatement[] {
  const rewrites = addressesWithSignIn(db)
    .flatMap((address) => spellings(throughHost(address)))
    // A longer text may hold a shorter one, which would leave part of it behind.
    .sort((a, b) => b[0].length - a[0].length);
  if (rewrites.length === 0) return [];
  markTaskSearchForRemake(db);
  const columns = db
    .prepare(
      // i18n-exempt: SQL, never shown to a person
      `SELECT held.name AS "table", col.name AS "column"
       FROM pragma_table_list AS held JOIN pragma_table_xinfo(held.name) AS col
       WHERE held.schema = 'main' AND held.type = 'table' AND held.name NOT LIKE 'sqlite_%'
         AND col.type = 'TEXT' AND col.hidden = 0`,
    )
    .all() as { table: string; column: string }[];
  const byTable = new Map<string, string[]>();
  for (const { table, column } of columns)
    byTable.set(table, [...(byTable.get(table) ?? []), `"${column}"`]);
  return rewrites.flatMap(([from, to]) =>
    [...byTable].map(([table, names]): SqliteStatement => {
      return [
        // Two keys that differ only by the sign-in name one thing, so the row kept is the one rewritten.
        // i18n-exempt: SQL, never shown to a person
        `UPDATE OR REPLACE "${table}" SET ${names.map((name) => `${name} = replace(${name}, ?, ?)`).join(", ")}
         WHERE ${names.map((name) => `instr(${name}, ?)`).join(" OR ")}`,
        ...names.flatMap(() => [from, to]),
        ...names.map(() => from),
      ];
    }),
  );
}

/** Cleans the record on the calling thread. */
export function cleanSavedAddresses(db: Database.Database): void {
  const statements = cleaning(db);
  if (statements.length === 0) return;
  const held = db.pragma(SECURE_DELETE, { simple: true });
  db.pragma(`${SECURE_DELETE} = ON`);
  try {
    db.transaction(() => {
      for (const [sql, ...params] of statements) db.prepare(sql).run(...params);
    })();
  } finally {
    db.pragma(`${SECURE_DELETE} = ${held}`);
  }
}

/**
 * Cleans the record on the database thread, for a start: it reads every row
 * once for each sign-in found. Nothing may read a project until it answers. A
 * thread that fails keeps none of it, and the record is then cleaned here.
 */
export async function cleanSavedAddressesOffThread(db: Database.Database): Promise<void> {
  const statements = cleaning(db);
  if (statements.length === 0) return;
  const thread = sqliteThread();
  try {
    const handle = await thread.open(db.name, `PRAGMA ${SECURE_DELETE} = ON`);
    try {
      await thread.write(handle, statements);
    } finally {
      await thread.close(handle);
    }
  } catch (error) {
    // i18n-exempt: a log line, never shown to a person
    console.warn(`[start] saved addresses are cleaned on the main thread: ${String(error)}`);
    cleanSavedAddresses(db);
  }
}
