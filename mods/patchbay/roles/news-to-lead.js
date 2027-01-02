import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { claimLead, handOver } from "./report-lead.js";
import { keepWaiting } from "./reports-kept.js";

export function sendNews(view, { worldId, text, meant }) {
  const now = Date.now(), entry = { worldId, cardId: null, text, ...(meant ? { meant } : {}), at: now, until: now + REPORT_KEEP_MS };
  if (!claimLead(view)) { handOver([entry]); return; }
  view.reportsWaiting.push(entry);
  keepWaiting(view);
}
