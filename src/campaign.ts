import { readFileSync } from "node:fs";
import type { Campaign } from "./types.ts";

export function loadCampaign(path = new URL("../campaign.json", import.meta.url)): Campaign {
  return JSON.parse(readFileSync(path, "utf8")) as Campaign;
}
