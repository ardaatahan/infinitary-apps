/**
 * The captain's earlier answers on a saved plan they asked back (INF-11649's
 * approved plan, from outside request #471): the reopened card arrives with
 * them picked, by question name and an option that still exists, and "Never
 * pick a consent (allows.when)". A bounded check: every combination of the
 * facts below runs through the real `earlierPicks`, and the expected answer
 * is worked out here from the case alone.
 */

import { cardAnswersSchema } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { type EarlierCard, earlierPicks } from "./reopenedPlan";

const option = (kind: string, value: string, marks = "") =>
  `<label><input type="${kind}" name="where" value="${value}"${marks}> At the ${value}</label>`;
const WRITE_IN = `<label><input type="radio" name="where" value="else" data-inf-write-in> Something else</label>`;
const ask = (rows: string) => `<fieldset><legend>Where notes go</legend>${rows}</fieldset>`;
const OLD_BODY = ask(option("radio", "top", " data-inf-recommended") + option("radio", "bottom"));

const flags = [false, true];
const PICKS = ["top", "bottom"] as const;

describe("the captain's earlier answers on a reopened plan", () => {
  it("are picked wherever the option still exists, and never where the answer is a consent or was no pick of theirs", () => {
    let tried = 0;
    for (const pick of PICKS)
      for (const topOffered of flags)
        for (const bottomOffered of flags)
          for (const newConsent of flags)
            for (const oldConsent of flags)
              for (const skipped of flags)
                for (const sameName of flags)
                  for (const recommended of ["top", "bottom", "none"] as const) {
                    tried += 1;
                    const mark = (value: string) =>
                      recommended === value ? " data-inf-recommended" : "";
                    const body = ask(
                      (topOffered ? option("radio", "top", mark("top")) : "") +
                        (bottomOffered ? option("radio", "bottom", mark("bottom")) : "") +
                        option("radio", "side"),
                    );
                    const earlier: EarlierCard = {
                      body: OLD_BODY,
                      answers: [
                        {
                          name: sameName ? "where" : "place",
                          values: [pick],
                          labels: ["As it read then"],
                          changed: pick === "bottom",
                          ...(skipped ? { skipped: true as const } : {}),
                        },
                      ],
                      consents: new Set(oldConsent ? ["where"] : []),
                    };
                    const offered = pick === "top" ? topOffered : bottomOffered;
                    const picked = offered && sameName && !skipped && !newConsent && !oldConsent;
                    expect(
                      earlierPicks(body, [earlier], new Set(newConsent ? ["where"] : [])),
                      JSON.stringify({ pick, body, newConsent, oldConsent, skipped, sameName }),
                    ).toEqual(
                      picked
                        ? [
                            {
                              name: "where",
                              values: [pick],
                              labels: [`At the ${pick}`],
                              changed: recommended !== pick,
                            },
                          ]
                        : [],
                    );
                  }
    expect(tried).toBe(2 * 2 ** 6 * 3);
  });

  it("keep the words they wrote under Something else while the question still has that row", () => {
    const answers = [{ name: "where", values: [], changed: true, written: "In a drawer" }];
    const earlier = [{ body: OLD_BODY, answers, consents: new Set<string>() }];
    const picks = earlierPicks(ask(option("radio", "top") + WRITE_IN), earlier, new Set());
    expect(picks).toEqual(answers);
    expect(cardAnswersSchema.parse(picks)).toEqual(picks);
    expect(earlierPicks(ask(option("radio", "top")), earlier, new Set())).toEqual([]);
  });

  // Every plan draws a careful review tick per part under one question name: a part the
  // reopened plan adds arrives ticked when recommended, and the old ticks must not untick it.
  it("keep a newly offered tick as the plan opens it beside the earlier ones", () => {
    const ticked = " checked data-inf-recommended";
    const old = ask(option("checkbox", "top", ticked) + option("checkbox", "bottom"));
    const body = old.replace("</fieldset>", `${option("checkbox", "side", ticked)}</fieldset>`);
    const sent = (values: string[]) => [
      {
        body: old,
        answers: [{ name: "where", values, changed: true }],
        consents: new Set<string>(),
      },
    ];
    expect(earlierPicks(body, sent(["bottom"]), new Set())[0]?.values).toEqual(["bottom", "side"]);
    expect(earlierPicks(body, sent([]), new Set())[0]?.values).toEqual(["side"]);
  });
});
