import { getStore } from "@netlify/blobs";

export type InventoryItem = {
  id: number;
  item_name: string;
  current_stock: number;
  threshold_limit: number;
  manager_email: string;
};

export type InventoryState = {
  nextId: number;
  items: InventoryItem[];
  activeLowStockAlerts: number[];
};

const STORE_NAME = "smart-stock";
const STATE_KEY = "inventory-state";

function getInventoryStore() {
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

function defaultState(): InventoryState {
  return {
    nextId: 1,
    items: [],
    activeLowStockAlerts: [],
  };
}

function normalizeState(raw: unknown): InventoryState {
  if (!raw || typeof raw !== "object") {
    return defaultState();
  }

  const value = raw as Partial<InventoryState>;
  const items = Array.isArray(value.items) ? value.items : [];
  const normalizedItems = items
    .filter(
      (item): item is InventoryItem =>
        Boolean(item) &&
        typeof item.id === "number" &&
        typeof item.item_name === "string" &&
        typeof item.current_stock === "number" &&
        typeof item.threshold_limit === "number" &&
        typeof item.manager_email === "string",
    )
    .map((item) => ({
      id: item.id,
      item_name: item.item_name.trim(),
      current_stock: Math.max(0, Math.floor(item.current_stock)),
      threshold_limit: Math.max(0, Math.floor(item.threshold_limit)),
      manager_email: item.manager_email.trim(),
    }));

  const maxId = normalizedItems.reduce((max, item) => Math.max(max, item.id), 0);
  const nextIdCandidate =
    typeof value.nextId === "number" && Number.isFinite(value.nextId) ? Math.floor(value.nextId) : maxId + 1;
  const nextId = Math.max(nextIdCandidate, maxId + 1, 1);

  const activeLowStockAlerts = Array.isArray(value.activeLowStockAlerts)
    ? value.activeLowStockAlerts
        .filter((id): id is number => typeof id === "number" && Number.isInteger(id))
        .filter((id) => normalizedItems.some((item) => item.id === id))
    : [];

  return {
    nextId,
    items: normalizedItems,
    activeLowStockAlerts,
  };
}

export async function loadState(): Promise<InventoryState> {
  const store = getInventoryStore();
  const rawState = await store.get(STATE_KEY, { type: "json" });
  const state = normalizeState(rawState);

  if (!rawState) {
    await store.setJSON(STATE_KEY, state);
  }

  return state;
}

export async function saveState(state: InventoryState): Promise<void> {
  const store = getInventoryStore();
  await store.setJSON(STATE_KEY, normalizeState(state));
}

