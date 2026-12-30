# Words that change a saved plan bring it back live

A plan closed with Save and defer could only be started: the plans guide named the captain's Start or build words and nothing else, so words that asked to reopen the plan, or to change it, met a card asking whether to build.
INF-11649's approved plan, from outside request #471, gives those words a turn of their own.

The plans guide now says that words asking to bring back, revise or talk over a saved plan, or that would change it, start one plan step in that turn: read-only, with the saved plan as its basis, the plan's original words plus the new ones, the saved build's parent, and in its goal what the saved build waits on.
The saved build is then dropped with `replaced_by` that step.
A question that changes nothing is answered from the plan's record and files nothing, words to build still build, and none of these is answered with a card asking whether to build.
Its one home is the plans guide, which is read on demand.

The core's list of guides names the moment, "words that bring back, talk over or change a saved plan", so the first mate opens the guide for it; that is about 13 tokens of fixed context.
The sequences seed says in one line that words changing a saved plan bring it back as a plan step.

The planner's half is not the first mate's: a crewmate whose basis is a saved answer reads in its brief to check what changed since the save and say so first, ask the same questions under the same names, name in its parts' needs what the saved build waited on, and end in the usual three choices (`ANSWER_BASIS_HANDOFF`).
The host picks the captain's earlier answers in that card, never a consent, and keeps the card waiting in every Decision cards setting (`src/core/orchestrator/reopenedPlan.ts`).

## Served sentences altered

1. The prompt's GUIDES list, altered in its `plans` entry.
   - Before: "plans - a choice, Start or build words on a plan or answer card, or authorized work to file or start, before any create_task, update_task or link_tasks it brings"
   - After: "plans - a choice, Start or build words on a plan or answer card, words that bring back, talk over or change a saved plan, or authorized work to file or start, before any create_task, update_task or link_tasks it brings"
   - Marked: kept; it says all it did and names one more moment.
2. The plans guide gains its paragraph on words about a saved plan; no sentence of it was removed.
