import { type Card, type CardAnswer, onStage } from "@shared/cards";
import {
  type AutomaticChoiceFacts,
  automaticChoice,
  automaticChoiceNote,
  cardConsents,
  recommendedPicks,
} from "./automaticChoice";
import type { WakeChoice } from "./captainWakes";
import type { CardInteractionEvidence } from "./cardEvidence";
import { forCrewmate } from "./cardSubmissionValue";
import type { CrewCore } from "./crewCore";
import { SUPERVISOR_STEER } from "./crewRuntime";
import { stillAskingOf } from "./keepsOpen";
import { consentQuestions, type EarlierCard, earlierCardsOf, earlierPicks } from "./reopenedPlan";
import { reviewedTaskOf } from "./reviewCard";

export class CardDecisionActions {
  constructor(
    private readonly core: CrewCore,
    private readonly reviewChoice: (
      card: Card,
      reviewId: string,
      source: "host",
      choice: WakeChoice,
    ) => void,
  ) {}

  /**
   * Under Recommend defaults, a crewmate's card that was revised or came
   * back after the captain's reply takes its newest recommendation in each
   * question that still holds no pick or the app's last pick untouched
   * (`CardDrafts.prefill`); one the captain changed keeps their pick. A
   * card that no longer qualifies, or a setting that no longer recommends,
   * takes back the app's untouched picks.
   */
  recommendAgain(cardId: string): void {
    const card = this.core.cards.shown(cardId);
    if (!card?.taskId || !onStage(card)) return;
    const facts = this.decisionFacts(card);
    this.core.options.prefillCard?.(
      card.id,
      card.lifecycleId,
      facts ? this.picksFor(card, facts, this.earlierCards(card)) : [],
    );
  }

  /** The cards the captain answered on the plan this card's task brings back; undefined when it brings back none. */
  private earlierCards(card: Card): EarlierCard[] | undefined {
    const { tasks, cardStore } = this.core.options;
    const record = card.taskId ? tasks.get(card.taskId) : undefined;
    return record && earlierCardsOf(tasks, this.core.cards, cardStore, record);
  }

  /**
   * What the app picks in a card's draft: Recommend defaults' proposals, and
   * over them, in every setting, the captain's own earlier answers on a
   * reopened plan. A card a live check's question waits on takes neither.
   */
  private picksFor(
    card: Card,
    facts: AutomaticChoiceFacts,
    earlier: readonly EarlierCard[] | undefined,
  ): CardAnswer[] {
    const proposed = recommendedPicks(card, facts) ?? [];
    if (!earlier || facts.validationDecision || !card.taskId) return proposed;
    const delivery = this.core.options.tasks.get(card.taskId)?.delivery;
    const own = earlierPicks(card.body, earlier, consentQuestions(delivery, card.id));
    const answered = new Set(own.map((answer) => answer.name));
    return [...proposed.filter((answer) => !answered.has(answer.name)), ...own];
  }

  /** The typed facts a Decision cards setting decides a crewmate's card by. */
  private decisionFacts(card: Card): AutomaticChoiceFacts | undefined {
    if (!card.taskId || !onStage(card) || card.status !== "ready") return undefined;
    const tasks = this.core.options.tasks;
    const record = tasks.get(card.taskId);
    if (!record) return undefined;
    // A reviewer's finding asks about the reviewed task, so that task's own
    // setting decides it, its override included.
    const reviewed = reviewedTaskOf(card, tasks);
    const setting = tasks.decisionCardsOf((reviewed && tasks.get(reviewed)) || record);
    return {
      setting,
      task: {
        status: record.status,
        kind: record.kind,
        repoKind: record.repoId ? this.core.options.repos.get(record.repoId)?.kind : undefined,
        unsafeDataReader: record.shape?.unsafe_data_reader === true,
      },
      ...cardConsents(record.delivery, card.id),
    };
  }

  /**
   * The app's own part in a crewmate's decision card as it first reaches
   * the stage (docs/fleet.md, "Decision cards"). In a project or task set
   * to Decide automatically, the card's default action and every proposed
   * answer, through the same resolution as a click, recorded as the host's,
   * never the captain's. Under Recommend defaults, the proposed answers are
   * picked in the card's draft and the card waits for the captain's press.
   * `automaticChoice` and `recommendedPicks` decide from typed facts alone;
   * a card they refuse stays for the captain, unpicked. A plan the captain
   * asked back is theirs to talk over: its cards arrive with their earlier
   * answers picked and wait for them in every setting. Returns whether it
   * chose.
   */
  chooseAutomatically(cardId: string): boolean {
    const card = this.core.cards.shown(cardId);
    const facts = card && this.decisionFacts(card);
    if (!card?.taskId || !facts) return false;
    const tasks = this.core.options.tasks;
    const record = tasks.get(card.taskId);
    if (!record) return false;
    const earlier = this.earlierCards(card);
    const picks = this.picksFor(card, facts, earlier);
    if (picks.length > 0) this.core.options.prefillCard?.(card.id, card.lifecycleId, picks);
    if (earlier) return false;
    const chosen = automaticChoice(card, facts);
    if (!chosen) return false;
    const context = tasks.capture.decisionContext(card.taskId);
    const evidence: CardInteractionEvidence = {
      source: "host",
      ...(context ? { context } : { contextGap: "task-missing" }),
      ...(record.repoId ? { automatic: { ...chosen.mark, repoId: record.repoId } } : {}),
    };
    const action = chosen.action;
    const answers = chosen.answers.length ? chosen.answers : undefined;
    const closedAnswer = this.core.cards.resolve(
      card,
      action.id,
      action.id,
      answers,
      "host",
      evidence,
    );
    const automatic = chosen.mark;
    const choice: WakeChoice = {
      id: action.id,
      label: action.label,
      ...(answers ? { answers } : {}),
    };
    const stillAsks = stillAskingOf(closedAnswer);
    const closed = closedAnswer === true;
    if (!closed && card.reviewTaskId) this.reviewChoice(card, card.taskId, "host", choice);
    else if (!closed)
      void this.core.steer
        .steerInternal(
          card.taskId,
          {
            facts: {
              kind: "card-choice",
              to: "crewmate",
              card: { title: card.title, id: card.id },
              choice: forCrewmate(choice),
              automatic,
              ...(stillAsks ? { stillAsks } : {}),
            },
          },
          { ...SUPERVISOR_STEER, cardId: card.id },
        )
        .catch((caught: unknown) => {
          console.warn("[crew] automatic choice not delivered:", caught);
        });
    this.core.cards.put({
      ...automaticChoiceNote(card, chosen, facts.setting.source),
      createdAt: this.core.now(),
    });
    return true;
  }
}
