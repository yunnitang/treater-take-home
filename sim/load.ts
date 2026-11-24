import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Agent, Campaign } from "../src/types.ts";
import type { Scenario } from "./scenario.ts";

export function loadScenarios(path: string): Scenario[] {
  if (statSync(path).isFile()) return [JSON.parse(readFileSync(path, "utf8"))];
  return readdirSync(path).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(join(path, f), "utf8")));
}

/** Imports createAgent from an agent module (default: this repo's src/agent.ts). */
export async function agentFactory(agentPath = "src/agent.ts"): Promise<(c: Campaign) => Agent> {
  const mod = await import(pathToFileURL(resolve(agentPath)).href);
  return mod.createAgent;
}
