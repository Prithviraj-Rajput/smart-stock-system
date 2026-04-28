import type { Config } from "@netlify/functions";
import { jsonResponse, methodNotAllowed } from "./_shared/http";
import { loadState, saveState } from "./_shared/state";
import { runLowStockMonitor } from "./_shared/alerts";
import { serializeItem } from "./_shared/validation";
import { resolveTriggerToken } from "./_shared/trigger-auth";

export default async (req: Request) => {
  if (req.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  const expectedToken = resolveTriggerToken();
  const providedToken = req.headers.get("x-trigger-token")?.trim() ?? "";
  if (!providedToken || providedToken !== expectedToken) {
    return jsonResponse({ error: "Unauthorized trigger." }, 401);
  }

  const state = await loadState();
  const monitoredState = await runLowStockMonitor(state);
  await saveState(monitoredState);

  const lowStockItems = monitoredState.items.map(serializeItem).filter((item) => item.is_low_stock);
  return jsonResponse({
    status: "ok",
    checked_items: monitoredState.items.length,
    low_stock_count: lowStockItems.length,
    active_alerts_count: monitoredState.activeLowStockAlerts.length,
    checked_at_utc: new Date().toISOString(),
  });
};

export const config: Config = {
  path: "/api/trigger-alerts",
  method: ["POST"],
};
