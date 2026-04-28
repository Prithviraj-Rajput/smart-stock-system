import type { Config } from "@netlify/functions";
import { jsonResponse, methodNotAllowed } from "./_shared/http";
import { readEmailHealth } from "./_shared/alerts";
import { triggerTokenSource } from "./_shared/trigger-auth";

export default async (req: Request) => {
  if (req.method !== "GET") {
    return methodNotAllowed(["GET"]);
  }

  const email = readEmailHealth();
  const tokenSource = triggerTokenSource();
  return jsonResponse({
    status: "ok",
    scheduler_running: true,
    trigger_endpoint: "/api/trigger-alerts",
    trigger_token_configured: true,
    trigger_token_source: tokenSource,
    email_alerts_mode: email.mode,
    email_sender: email.sender,
  });
};

export const config: Config = {
  path: "/api/health",
  method: ["GET"],
};
