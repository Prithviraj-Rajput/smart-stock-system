export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

export function methodNotAllowed(allowed: string[]): Response {
  return new Response(
    JSON.stringify({
      error: `Method not allowed. Use: ${allowed.join(", ")}`,
    }),
    {
      status: 405,
      headers: {
        "Content-Type": "application/json",
        Allow: allowed.join(", "),
      },
    },
  );
}

