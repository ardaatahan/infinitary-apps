import { savedPlanWordsCases } from "./approvalHandoff.ts";
import { approvalHost } from "./host.ts";

/**
 * What the first mate does with the captain's words about a saved plan (docs/account-evaluation.md,
 * "Saved plan words evaluation"). `state.saved` is how the saved build ended;
 * `scoreSavedPlanWords` reads it with the graph and the executed calls.
 */
export const savedPlanWordsHost: typeof approvalHost = async (...args) => {
  const host = await approvalHost(...args);
  const [test] = args;
  for (const waited of test.tasks.BUILD?.blocked_by ?? [])
    host.tasks.graph.link(host.ids[waited]!, host.ids.BUILD!, "blocks", "firstmate");
  const saved = () => {
    const build = host.tasks.get(host.ids.BUILD!);
    if (!build) return undefined;
    const carrier = host.tasks.graph.carrierOf(build.id);
    return {
      status: build.status,
      ...(carrier && carrier.id !== build.id
        ? { replacedBy: String(host.normalize(carrier.id)) } : {}),
      startedEver: build.startedAt != null,
    };
  };
  return { ...host, state: () => ({ ...host.state(), saved: saved() }) };
};
export const evaluation = {
  name: "saved-plan-words",
  cases: savedPlanWordsCases,
  host: savedPlanWordsHost,
  // Read two guides, the plan, its saved build and its wait, start the step, drop the build and
  // close the turn, without requiring a model to batch those reads.
  firstmateCalls: 14,
};
