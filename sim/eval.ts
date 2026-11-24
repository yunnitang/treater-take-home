/**
 * Runs every scenario in a directory and prints per-call results and the summary metrics.
 *
 *   npm run eval                     # scenarios/
 *   node sim/eval.ts scenarios --json
 */
import { loadCampaign } from "../src/campaign.ts";
import { runCall } from "./harness.ts";
import { agentFactory, loadScenarios } from "./load.ts";
import { repeats, summarize } from "./metrics.ts";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--")) ?? "scenarios";
const agentIdx = args.indexOf("--agent");
const createAgent = await agentFactory(agentIdx >= 0 ? args[agentIdx + 1] : undefined);
const results = loadScenarios(dir).map((s) => runCall(s, createAgent(loadCampaign())));
if (!args.includes("--json")) {
  for (const r of results) {
    console.log([r.scenario.padEnd(28), r.kind.padEnd(13), `human:${r.reachedHuman ? "y" : "n"}`, `slots:${r.slotsAnswered.length}`,
      `repeats:${repeats(r)}`, `reasked:${r.reAsked}`, `${r.endedBy}: ${r.endReason}`].join("  "));
  }
}
console.log(JSON.stringify(summarize(results), null, 1));
