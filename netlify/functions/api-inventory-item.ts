import type { Config, Context } from "@netlify/functions";
import { jsonResponse, methodNotAllowed } from "./_shared/http";
import { loadState, saveState } from "./_shared/state";
import { serializeItem } from "./_shared/validation";

function parseItemId(context: Context): number | null {
  const raw = context.params?.id;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

export default async (req: Request, context: Context) => {
  if (req.method !== "DELETE") {
    return methodNotAllowed(["DELETE"]);
  }

  const itemId = parseItemId(context);
  if (itemId === null) {
    return jsonResponse({ error: "Invalid inventory item id." }, 400);
  }

  const state = await loadState();
  const existing = state.items.find((item) => item.id === itemId);
  if (!existing) {
    return jsonResponse({ error: "Inventory item not found." }, 404);
  }

  const nextState = {
    ...state,
    items: state.items.filter((item) => item.id !== itemId),
    activeLowStockAlerts: state.activeLowStockAlerts.filter((id) => id !== itemId),
  };

  await saveState(nextState);
  return jsonResponse({ deleted_item: serializeItem(existing) });
};

export const config: Config = {
  path: "/api/inventory/:id",
  method: ["DELETE"],
};

