import type { Config } from "@netlify/functions";
import { jsonResponse, methodNotAllowed } from "./_shared/http";
import { loadState, saveState } from "./_shared/state";
import { runLowStockMonitor } from "./_shared/alerts";
import { serializeItem, validateInventoryPayload } from "./_shared/validation";

async function readRequestJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function sortByName<T extends { item_name: string }>(items: T[]): T[] {
  return [...items].sort((left, right) => left.item_name.localeCompare(right.item_name, undefined, { sensitivity: "base" }));
}

export default async (req: Request) => {
  if (req.method === "GET") {
    const state = await loadState();
    const items = sortByName(state.items).map(serializeItem);
    return jsonResponse(items);
  }

  if (req.method !== "POST") {
    return methodNotAllowed(["GET", "POST"]);
  }

  const payload = await readRequestJson(req);
  const { value, error } = validateInventoryPayload(payload);

  if (error || !value) {
    return jsonResponse({ error: error ?? "Invalid payload." }, 400);
  }

  const state = await loadState();
  const newItem = {
    id: state.nextId,
    ...value,
  };

  const monitoredState = await runLowStockMonitor({
    ...state,
    nextId: state.nextId + 1,
    items: [...state.items, newItem],
  });

  await saveState(monitoredState);
  return jsonResponse(serializeItem(newItem), 201);
};

export const config: Config = {
  path: "/api/inventory",
  method: ["GET", "POST"],
};

