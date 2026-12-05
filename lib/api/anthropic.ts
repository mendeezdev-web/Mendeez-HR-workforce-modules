export function anthropicConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function anthropicText(system: string, user: string, maxTokens = 700) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("missing-key");
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!resp.ok) throw new Error("anthropic-" + resp.status);
  const body = (await resp.json()) as { content?: { type: string; text?: string }[] };
  const answer = (body.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text || "")
    .join("\n")
    .trim();
  if (!answer) throw new Error("empty-answer");
  return answer;
}
