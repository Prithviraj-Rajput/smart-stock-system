import type { Config, Context } from "@netlify/functions";
import { jsonResponse, methodNotAllowed } from "./_shared/http";
import { loadState, saveState } from "./_shared/state";
import { runLowStockMonitor } from "./_shared/alerts";
import { parseNonNegativeInt, serializeItem } from "./_shared/validation";

async function readRequestJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function parseItemId(context: Context): number | null {
  const raw = context.params?.id;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

export default async (req: Request, context: Context) => {
  if (req.method !== "PUT") {
    return methodNotAllowed(["PUT"]);
  }

  const itemId = parseItemId(context);
  if (itemId === null) {
    return jsonResponse({ error: "Invalid inventory item id." }, 400);
  }

  const payload = (await readRequestJson(req)) as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(payload, "current_stock")) {
    return jsonResponse({ error: "current_stock is required." }, 400);
  }

  let currentStock: number;
  try {
    currentStock = parseNonNegativeInt(payload.current_stock, "current_stock");
  } catch (error) {
    return jsonResponse({ error: error instanceof Error ? error.message : "Invalid current_stock." }, 400);
  }

  const state = await loadState();
  const existingItem = state.items.find((item) => item.id === itemId);
  if (!existingItem) {
    return jsonResponse({ error: "Inventory item not found." }, 404);
  }

  const updatedItem = { ...existingItem, current_stock: currentStock };
  const nextState = {
    ...state,
    items: state.items.map((item) => (item.id === itemId ? updatedItem : item)),
    activeLowStockAlerts:
      currentStock > updatedItem.threshold_limit
        ? state.activeLowStockAlerts.filter((id) => id !== itemId)
        : state.activeLowStockAlerts,
  };

  const monitoredState = await runLowStockMonitor(nextState);
  await saveState(monitoredState);
  return jsonResponse(serializeItem(updatedItem));
};

export const config: Config = {
  path: "/api/inventory/:id/stock",
  method: ["PUT"],
};

