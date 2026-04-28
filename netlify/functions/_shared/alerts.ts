import nodemailer from "nodemailer";
import type { InventoryState } from "./state";
import { serializeItem } from "./validation";

function env(name: string): string {
  return (Netlify.env.get(name) ?? process.env[name] ?? "").trim();
}

function emailAlertsConfigured(): boolean {
  return Boolean(env("EMAIL_SENDER").trim() && env("EMAIL_PASSWORD").trim());
}

function smtpHost(): string {
  return env("SMTP_HOST").trim() || "smtp.gmail.com";
}

function smtpPort(): number {
  const port = Number(env("SMTP_PORT") || "587");
  return Number.isInteger(port) && port > 0 ? port : 587;
}

function buildEmailBody(item: ReturnType<typeof serializeItem>): string {
  const unitsToRecover = item.is_low_stock ? item.restock_gap + 1 : 0;
  return [
    "Smart Stock Alert",
    "",
    `Item: ${item.item_name}`,
    `Current Stock: ${item.current_stock}`,
    `Threshold Limit: ${item.threshold_limit}`,
    `Units Needed To Go Above Threshold: ${unitsToRecover}`,
    "",
    "Please restock this item as soon as possible.",
  ].join("\n");
}

async function sendLowStockAlertEmail(item: ReturnType<typeof serializeItem>): Promise<"sent" | "skipped" | "failed"> {
  const sender = env("EMAIL_SENDER").trim();
  const password = env("EMAIL_PASSWORD").trim();

  if (!emailAlertsConfigured()) {
    console.log(`Email alert skipped for ${item.item_name}. Configure EMAIL_SENDER and EMAIL_PASSWORD in Netlify env vars.`);
    return "skipped";
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost(),
      port: smtpPort(),
      secure: false,
      auth: {
        user: sender,
        pass: password,
      },
    });

    await transporter.sendMail({
      from: sender,
      to: item.manager_email,
      subject: `Please restock ${item.item_name}`,
      text: buildEmailBody(item),
    });

    console.log(`Sent low-stock alert to ${item.manager_email} for ${item.item_name}.`);
    return "sent";
  } catch (error) {
    console.error(`Email delivery failed for ${item.item_name}:`, error);
    return "failed";
  }
}

export async function runLowStockMonitor(state: InventoryState): Promise<InventoryState> {
  const activeAlerts = new Set<number>(state.activeLowStockAlerts);
  const currentlyLow = new Set<number>();

  for (const item of state.items) {
    const serializedItem = serializeItem(item);
    if (!serializedItem.is_low_stock) {
      continue;
    }

    currentlyLow.add(item.id);
    if (activeAlerts.has(item.id)) {
      continue;
    }

    const status = await sendLowStockAlertEmail(serializedItem);
    if (status === "sent" || status === "skipped") {
      activeAlerts.add(item.id);
    }
  }

  for (const id of [...activeAlerts]) {
    if (!currentlyLow.has(id)) {
      activeAlerts.delete(id);
    }
  }

  return {
    ...state,
    activeLowStockAlerts: [...activeAlerts],
  };
}

export function readEmailHealth() {
  const sender = env("EMAIL_SENDER").trim();
  const configured = emailAlertsConfigured();
  return {
    mode: configured ? "live" : "not_configured",
    sender: configured ? sender : "Not set",
  };
}
