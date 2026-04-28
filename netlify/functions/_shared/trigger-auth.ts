const FALLBACK_TRIGGER_TOKEN = "cd0fbe3670fd41bcbe8b6ef524553fb9796e43477957cb04d4f5caef94b31ff6";

function env(name: string): string {
  return (Netlify.env.get(name) ?? process.env[name] ?? "").trim();
}

export function resolveTriggerToken(): string {
  return env("ALERT_TRIGGER_TOKEN") || FALLBACK_TRIGGER_TOKEN;
}

export function triggerTokenSource(): "env" | "fallback" {
  return env("ALERT_TRIGGER_TOKEN") ? "env" : "fallback";
}
