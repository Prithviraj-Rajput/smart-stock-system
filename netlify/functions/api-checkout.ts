import type { Config } from "@netlify/functions";
import { jsonResponse, methodNotAllowed } from "./_shared/http";
import { runLowStockMonitor } from "./_shared/alerts";
import { loadState, saveState } from "./_shared/state";
import { parseNonNegativeInt, serializeItem } from "./_shared/validation";

type CheckoutLine = {
  item_id: number;
  quantity: number;
};

async function readRequestJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function parsePositiveInt(value: unknown, fieldName: string): number {
  const parsed = parseNonNegativeInt(value, fieldName);
  if (parsed <= 0) {
    throw new Error(`${fieldName} must be greater than zero.`);
  }
  return parsed;
}

function validateCheckoutPayload(payload: unknown): {
  value?: CheckoutLine[];
  error?: string;
} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "Request body must be a JSON object." };
  }

  const source = payload as Record<string, unknown>;
  const rawCart = source.cart;

  if (!Array.isArray(rawCart) || rawCart.length === 0) {
    return { error: "cart must be a non-empty list." };
  }

  const aggregated = new Map<number, number>();

  for (const [index, rawEntry] of rawCart.entries()) {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
      return { error: `cart[${index + 1}] must be an object.` };
    }

    const entry = rawEntry as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(entry, "item_id")) {
      return { error: `cart[${index + 1}] is missing item_id.` };
    }
    if (!Object.prototype.hasOwnProperty.call(entry, "quantity")) {
      return { error: `cart[${index + 1}] is missing quantity.` };
    }

    try {
      const itemId = parsePositiveInt(entry.item_id, `cart[${index + 1}].item_id`);
      const quantity = parsePositiveInt(entry.quantity, `cart[${index + 1}].quantity`);
      aggregated.set(itemId, (aggregated.get(itemId) ?? 0) + quantity);
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Invalid cart payload." };
    }
  }

  const normalized = [...aggregated.entries()]
    .map(([item_id, quantity]) => ({ item_id, quantity }))
    .sort((left, right) => left.item_id - right.item_id);

  return { value: normalized };
}

export default async (req: Request) => {
  if (req.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  const payload = await readRequestJson(req);
  const { value: cartItems, error } = validateCheckoutPayload(payload);
  if (error || !cartItems) {
    return jsonResponse({ error: error ?? "Invalid payload." }, 400);
  }

  const state = await loadState();
  const itemsById = new Map(state.items.map((item) => [item.id, item]));

  const missingItemIds = cartItems
    .map((cartItem) => cartItem.item_id)
    .filter((itemId) => !itemsById.has(itemId));
  if (missingItemIds.length > 0) {
    return jsonResponse(
      {
        error: `Inventory item(s) not found: ${missingItemIds.join(", ")}`,
      },
      404,
    );
  }

  const insufficientStock = cartItems
    .map((cartItem) => {
      const inventoryItem = itemsById.get(cartItem.item_id);
      if (!inventoryItem) {
        return null;
      }

      if (cartItem.quantity <= inventoryItem.current_stock) {
        return null;
      }

      return {
        item_id: inventoryItem.id,
        item_name: inventoryItem.item_name,
        available_stock: inventoryItem.current_stock,
        requested_quantity: cartItem.quantity,
      };
    })
    .filter(Boolean);

  if (insufficientStock.length > 0) {
    return jsonResponse(
      {
        error: "Insufficient stock for one or more items.",
        details: insufficientStock,
      },
      400,
    );
  }

  const cartById = new Map(cartItems.map((item) => [item.item_id, item.quantity]));
  let purchasedUnits = 0;
  const nextItems = state.items.map((item) => {
    const quantity = cartById.get(item.id);
    if (!quantity) {
      return item;
    }

    purchasedUnits += quantity;
    return {
      ...item,
      current_stock: item.current_stock - quantity,
    };
  });

  const monitoredState = await runLowStockMonitor({
    ...state,
    items: nextItems,
  });

  await saveState(monitoredState);

  const purchasedIdSet = new Set(cartItems.map((item) => item.item_id));
  const purchasedItems = monitoredState.items
    .filter((item) => purchasedIdSet.has(item.id))
    .map(serializeItem)
    .sort((left, right) => left.item_name.localeCompare(right.item_name, undefined, { sensitivity: "base" }));

  const previousAlertSet = new Set(state.activeLowStockAlerts);
  const currentAlertSet = new Set(monitoredState.activeLowStockAlerts);
  const lowStockAlerts = purchasedItems
    .filter((item) => item.is_low_stock && currentAlertSet.has(item.id) && !previousAlertSet.has(item.id))
    .map((item) => ({
      item_id: item.id,
      item_name: item.item_name,
      delivery_status: "sent_or_skipped",
    }));

  return jsonResponse({
    message: "Checkout completed.",
    purchased_units: purchasedUnits,
    items: purchasedItems,
    low_stock_alerts: lowStockAlerts,
  });
};

export const config: Config = {
  path: "/api/checkout",
  method: ["POST"],
};
