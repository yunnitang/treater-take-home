/**
 * Plays one scenario and prints the call.
 *
 *   npm run call -- scenarios/06_menu_operator_zero.json
 */
import { loadCampaign } from "../src/campaign.ts";
import { formatCall, runCall } from "./harness.ts";
import { agentFactory, loadScenarios } from "./load.ts";
import { repeats } from "./metrics.ts";

const [path, agentPath] = process.argv.slice(2);
const createAgent = await agentFactory(agentPath);
for (const s of loadScenarios(path)) {
  const r = runCall(s, createAgent(loadCampaign()));
  console.log(`== ${s.id} (${s.kind})${s.description ? ": " + s.description : ""}`);
  console.log(formatCall(r));
  const { log: _log, humanTurns: _h, ...rest } = r;
  console.log(JSON.stringify({ ...rest, repeatedLines: repeats(r) }));
  console.log();
}
