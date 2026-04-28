import type { Config, Context } from "@netlify/functions";
import { resolveTriggerToken } from "./_shared/trigger-auth";

function siteUrl(context: Context): string {
  const fromContext = context.site?.url?.trim() ?? "";
  const fromEnv = Netlify.env.get("URL")?.trim() ?? "";
  return (fromContext || fromEnv).replace(/\/+$/, "");
}

export default async (req: Request, context: Context) => {
  // Netlify sends a JSON payload with `next_run` for scheduled functions.
  try {
    await req.json();
  } catch {
    // Ignore malformed or empty request body.
  }

  const token = resolveTriggerToken();

  const baseUrl = siteUrl(context);
  if (!baseUrl) {
    console.error("Could not resolve site URL from context/env. Scheduled alert check skipped.");
    return new Response(null, { status: 500 });
  }

  const response = await fetch(`${baseUrl}/api/trigger-alerts`, {
    method: "POST",
    headers: {
      "x-trigger-token": token,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      source: "netlify-schedule",
      triggered_at_utc: new Date().toISOString(),
    }),
  });

  if (!response.ok) {
    const responseText = await response.text();
    console.error(`Scheduled trigger failed with ${response.status}: ${responseText}`);
    return new Response(null, { status: 500 });
  }

  const payload = (await response.json()) as {
    checked_items?: number;
    low_stock_count?: number;
    active_alerts_count?: number;
  };
  console.log(
    `Scheduled alert check completed. checked_items=${payload.checked_items ?? 0}, ` +
      `low_stock_count=${payload.low_stock_count ?? 0}, active_alerts_count=${payload.active_alerts_count ?? 0}`,
  );
  return new Response(null, { status: 200 });
};

export const config: Config = {
  schedule: "*/1 * * * *",
};
