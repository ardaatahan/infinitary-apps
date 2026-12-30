# A project's address holds no sign-in

Where a project lives is saved, shown and sent without the user name and password or token that can stand in a remote's address.
The folder's own git settings keep the address as the person wrote it, so git there goes on signing in with it.

`withoutSignIn` (`src/shared/forge.ts`) is the one rule:

- A web address loses its whole sign-in, since a token can stand alone as the user name.
- Any other address, such as `ssh://git@host/`, keeps the user name, which says whom to connect as, and loses the password.
- The rest stays letter for letter, so the address still names the same place.
- An address no URL reader takes loses everything up to its last `@`.

`withoutSignIns` applies it to every address inside other text, such as what a failed git prints (`src/core/workspace/gitProcess.ts`).

- **Where an address arrives.**
  `RepoRegistry` reads a folder's origin through `folderOrigin`,
  and `saveNewRepo` and `configure`,
  the writers of a project's address,
  apply the rule again.
  A clone runs with the address as given, so its folder keeps the sign-in, and its project is saved without it.
  A setup card holds the address without it, so the clone its button starts uses the person's own sign-in for that host.
- **Where two addresses are compared.**
  The project's address is matched against the folder's with the sign-in taken out,
  in Settings' check,
  a plain Git host's write check (`PlainGitForge`) and the check before a story's range is read (`ChangeContext`).
- **When the record opens.**
  `src/core/storage/savedAddresses.ts` reads the project rows and the app's own project cards.
  When an address there holds a sign-in, it rewrites that address in every text column of the record, down to JSON inside JSON and a card's markup.
  A story, an approval or a brief about the project so goes on naming the same place as its project.
  The rewrite is one transaction with freed bytes zeroed (`secure_delete`), and a second open finds nothing to do.
  The word index beside the record is made again from the cleaned record (`docs/saved-data/task-search-index.md`).
  A start makes the rewrite on the database thread before anything reads a project (`openDatabaseForStart`), and on the main thread when that thread fails.

No database migration or saved-data format revision is needed: an older build reads the address as any other.

What the rule does not reach:

- a key in an address's query, or in one git itself reads as holding no sign-in (`https://sam:12/key@host/`);
- the folder's own git settings, which a crewmate's git reads and a move of the first mate to another computer carries along.

`src/shared/forge.address.bounded.test.ts` checks the rule for every scheme, sign-in, host and path it lists.
`src/core/workspace/projectAddress.bounded.test.ts` checks each way a project's address arrives, with real git at a host that asks for the key.
`src/core/storage/savedAddresses.bounded.test.ts` checks every text column of the record, the thread it runs on and the failed thread.
