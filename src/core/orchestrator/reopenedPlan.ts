import { questionForms } from "@shared/cardQuestions";
import { type Card, type CardAnswer, cardAnswersSchema } from "@shared/cards";
import type { CardStore } from "../storage/cardStore";
import type { TaskRecord } from "../storage/taskRecords";
import type { TaskService } from "../tasks/taskService";
import { replaced } from "../tasks/taskView";
import type { CardService } from "./cardService";

/**
 * A saved plan brought back live (docs/sequences.md, "A plan saved for
 * later"): the plan step the first mate started on the captain's words, and
 * the answers they gave on the plan it builds on.
 */

/**
 * The plan a task brings back, or undefined when it brings back none: the
 * task is itself a plan step, its basis is a finished one, and it replaced
 * unstarted work saved on that same basis, which closed in its favor. A
 * second reader of an answer, such as a follow-on plan, replaced nothing and
 * is no reopening.
 */
export function reopenedPlanOf(tasks: TaskService, record: TaskRecord): TaskRecord | undefined {
  if (record.shape?.deliverable !== "answer") return undefined;
  const planOf = (task: TaskRecord): TaskRecord | undefined => {
    const basis = tasks.graph.basisOf(task);
    return basis ? tasks.resolve(basis.ref) : undefined;
  };
  const plan = planOf(record);
  if (plan?.status !== "done" || plan.shape?.deliverable !== "answer") return undefined;
  const replacesSaved = tasks.graph
    .replacedPredecessors(record.id)
    .some((saved) => replaced(saved) && saved.startedAt == null && planOf(saved)?.id === plan.id);
  return replacesSaved ? plan : undefined;
}

/** The answers the captain sent last on a card, by a choice or a reply. */
export function captainSubmission(
  cardStore: Pick<CardStore, "observations">,
  cardId: string,
): CardAnswer[] | undefined {
  return cardStore
    .observations(cardId)
    .filter(
      (event) =>
        (event.kind === "action" || event.kind === "message_ref") && event.actor === "captain",
    )
    .map((event) => cardAnswersSchema.safeParse((event.payload as { answers?: unknown }).answers))
    .filter((parsed) => parsed.success)
    .at(-1)?.data;
}

/** One card the captain answered: what it asked, what they sent, and the questions that were a consent. */
export type EarlierCard = {
  body: string;
  answers: readonly CardAnswer[];
  consents: ReadonlySet<string>;
};

/** The questions a marked yes (`allows.when`) reads on a card: answering one is giving the consent. */
export function consentQuestions(
  delivery: TaskRecord["delivery"] | undefined,
  cardId: string,
): Set<string> {
  return new Set(
    (delivery?.allowanceOffers ?? [])
      .filter((offer) => offer.card === cardId)
      .flatMap((offer) => offer.when ?? [])
      .map((answer) => answer.question),
  );
}

/** The answered cards of the plan a task brings back, newest first; undefined when it brings back none. */
export function earlierCardsOf(
  tasks: TaskService,
  cards: Pick<CardService, "answersForTask" | "newestResolutionForTask">,
  cardStore: Pick<CardStore, "observations">,
  record: TaskRecord,
): EarlierCard[] | undefined {
  const plan = reopenedPlanOf(tasks, record);
  if (!plan) return undefined;
  return cards.answersForTask(plan.id).flatMap((card: Card) => {
    // Without the app's own choices: a pick it made was never the captain's.
    const resolution = cards.newestResolutionForTask(plan.id, card.id);
    const answers = captainSubmission(cardStore, card.id) ?? resolution?.answers;
    if (!answers) return [];
    const body = resolution?.offer?.body ?? resolution?.card.body ?? card.body;
    return [{ body, answers, consents: consentQuestions(plan.delivery, card.id) }];
  });
}

/**
 * The captain's earlier picks as answers of a new body, by question name and
 * an option it still offers. Never a consent, on either card. A question they
 * skipped sent the card's own Default, so it holds no pick of theirs, and one
 * whose options are all gone stays unpicked.
 *
 * An option the earlier card never offered keeps how the new body opens it in
 * a checkbox question: a new part's recommended review arrives ticked, and
 * restoring the older ticks alone would untick it unseen.
 */
export function earlierPicks(
  body: string,
  earlier: readonly EarlierCard[],
  consents: ReadonlySet<string>,
): CardAnswer[] {
  return questionForms(body).flatMap((question): CardAnswer[] => {
    const { name, kind, options, opening } = question;
    if (consents.has(name) || earlier.some((card) => card.consents.has(name))) return [];
    const source = earlier.find((card) => card.answers.some((answer) => answer.name === name));
    const answer = source?.answers.find((entry) => entry.name === name);
    if (!source || !answer || answer.skipped || answer.json) return [];
    const kept = options.filter((option) => answer.values.includes(option.value));
    const written = question.writeIn ? answer.written : undefined;
    const several = kind === "checkbox";
    const emptied = several && answer.changed && answer.values.length === 0;
    if (kept.length === 0 && !written && !emptied) return [];
    if (!several && kept.length > 1) return [];
    const asked = new Set(
      questionForms(source.body)
        .find((entry) => entry.name === name)
        ?.options.map((option) => option.value),
    );
    const picked = several
      ? options.filter(
          (option) =>
            kept.includes(option) || (!asked.has(option.value) && opening.includes(option)),
        )
      : kept;
    const values = picked.map((option) => option.value);
    const marked = options.filter((option) => option.recommended);
    const proposed = (marked.length > 0 ? marked : opening).map((option) => option.value);
    const differs = JSON.stringify([...values].sort()) !== JSON.stringify([...proposed].sort());
    return [
      {
        name,
        values,
        ...(picked.length > 0
          ? { labels: picked.map((option) => option.label || option.value) }
          : {}),
        changed: written !== undefined || differs,
        ...(written !== undefined ? { written } : {}),
      },
    ];
  });
}
