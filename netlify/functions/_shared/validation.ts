import type { InventoryItem } from "./state";

export type SerializedInventoryItem = InventoryItem & {
  is_low_stock: boolean;
  stock_delta: number;
  restock_gap: number;
};

export function serializeItem(item: InventoryItem): SerializedInventoryItem {
  const stockDelta = item.current_stock - item.threshold_limit;
  return {
    ...item,
    is_low_stock: item.current_stock <= item.threshold_limit,
    stock_delta: stockDelta,
    restock_gap: stockDelta < 0 ? Math.abs(stockDelta) : 0,
  };
}

export function parseNonNegativeInt(value: unknown, fieldName: string): number {
  if (typeof value === "boolean") {
    throw new Error(`${fieldName} must be a whole number.`);
  }

  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${fieldName} must be zero or greater.`);
    }
    return value;
  }

  if (typeof value !== "string") {
    throw new Error(`${fieldName} must be a whole number.`);
  }

  const cleanedValue = value.trim().startsWith("+") ? value.trim().slice(1) : value.trim();
  if (cleanedValue === "") {
    throw new Error(`${fieldName} is required.`);
  }
  if (!/^\d+$/.test(cleanedValue)) {
    throw new Error(`${fieldName} must be a whole number.`);
  }

  const parsed = Number(cleanedValue);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${fieldName} must be zero or greater.`);
  }

  return parsed;
}

export function validateInventoryPayload(payload: unknown): {
  value?: Omit<InventoryItem, "id">;
  error?: string;
} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: "Request body must be a JSON object." };
  }

  const source = payload as Record<string, unknown>;
  const requiredFields = ["item_name", "current_stock", "threshold_limit", "manager_email"];
  const missing = requiredFields.filter((field) => !(field in source));
  if (missing.length > 0) {
    return { error: `Missing required field(s): ${missing.join(", ")}` };
  }

  const itemName = String(source.item_name ?? "").trim();
  const managerEmail = String(source.manager_email ?? "").trim();

  if (!itemName) {
    return { error: "Item name is required." };
  }

  if (!managerEmail) {
    return { error: "Manager email is required." };
  }

  if (!managerEmail.includes("@") || !managerEmail.split("@")[1]?.includes(".")) {
    return { error: "Manager email must look like a valid email address." };
  }

  try {
    const currentStock = parseNonNegativeInt(source.current_stock, "current_stock");
    const thresholdLimit = parseNonNegativeInt(source.threshold_limit, "threshold_limit");
    return {
      value: {
        item_name: itemName,
        current_stock: currentStock,
        threshold_limit: thresholdLimit,
        manager_email: managerEmail,
      },
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid input." };
  }
}

