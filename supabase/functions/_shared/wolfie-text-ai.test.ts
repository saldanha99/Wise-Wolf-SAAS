/// <reference lib="deno.ns" />
// Wolfie na OpenAI (02/12/2026): só o chat do wolfie-brain sai da ponte.

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) {
    throw new Error(`expected ${expected}, got ${actual}`);
  }
}

type Call = { url: string; auth: string; body: Record<string, unknown> };
const KEYS = [
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "WOLFIE_TEXT_PROVIDER",
  "WOLFIE_OPENAI_MODEL",
  "AI_OPENROUTER_FALLBACK",
  "ANTHROPIC_ROUTING",
  "SUPABASE_URL",
];

async function withModule(
  env: Record<string, string>,
  responder: (url: string) => Response | Promise<Response>,
  run: (
    mod: typeof import("./wolfie-text-ai.ts"),
    calls: Call[],
  ) => Promise<void> | void,
) {
  const saved = KEYS.map((k) => [k, Deno.env.get(k)] as const);
  for (const k of KEYS) Deno.env.delete(k);
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      url: String(input),
      auth: headers.get("Authorization") ?? "",
      body: JSON.parse(String(init?.body ?? "{}")),
    });
    return Promise.resolve(responder(String(input)));
  }) as typeof fetch;
  try {
    const mod = await import(`./wolfie-text-ai.ts?t=${crypto.randomUUID()}`);
    await run(mod, calls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of saved) {
      v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
    }
  }
}

const ok = (model: string) =>
  new Response(
    JSON.stringify({
      model,
      choices: [{ message: { content: '{"chatResponse":"Hi!"}' } }],
    }),
    { status: 200 },
  );

const wolfieChat = () => ({
  method: "POST",
  body: JSON.stringify({
    model: "anthropic/claude-haiku-4.5",
    messages: [
      { role: "system", content: "s" },
      { role: "user", content: "u" },
    ],
    max_tokens: 1_800,
    temperature: 0.3,
    response_format: { type: "json_object" },
  }),
});
const CHAT = "https://openrouter.ai/api/v1/chat/completions";

Deno.test("chat do Wolfie vai à OpenAI com gpt-6-luna, raciocínio desligado e a chave da OpenAI", async () => {
  await withModule(
    { OPENAI_API_KEY: "openai-test", ANTHROPIC_API_KEY: "anthropic-test" },
    () => ok("gpt-6-luna"),
    async (mod, calls) => {
      const resp = await mod.wolfieAiFetch(CHAT, wolfieChat());
      assertEquals(resp.status, 200);
      assertEquals(calls.length, 1);
      assertEquals(calls[0].url, "https://api.openai.com/v1/chat/completions");
      assertEquals(calls[0].auth, "Bearer openai-test");
      assertEquals(calls[0].body.model, "gpt-6-luna");
      assertEquals(calls[0].body.reasoning_effort, "none");
      assertEquals(calls[0].body.max_completion_tokens, 1_800);
      assertEquals(calls[0].body.max_tokens, undefined);
      assertEquals(calls[0].body.temperature, undefined);
      assertEquals(
        (calls[0].body.response_format as { type: string }).type,
        "json_object",
      );
      assertEquals((calls[0].body.messages as unknown[]).length, 2);
    },
  );
});

Deno.test("falha da OpenAI não cai na Anthropic nem no OpenRouter", async () => {
  await withModule(
    {
      OPENAI_API_KEY: "openai-test",
      ANTHROPIC_API_KEY: "anthropic-test",
      OPENROUTER_API_KEY: "openrouter-test",
    },
    () => new Response("down", { status: 500 }),
    async (mod, calls) => {
      const resp = await mod.wolfieAiFetch(CHAT, wolfieChat());
      assertEquals(resp.status, 500);
      assertEquals(calls.length, 1);
      assertEquals(calls[0].url, "https://api.openai.com/v1/chat/completions");
    },
  );
});

Deno.test("sem OPENAI_API_KEY: 503 e chave vazia, sem rede", async () => {
  await withModule(
    { ANTHROPIC_API_KEY: "anthropic-test" },
    () => ok("x"),
    async (mod, calls) => {
      assertEquals(mod.wolfieTextAiKey(), "");
      const resp = await mod.wolfieAiFetch(CHAT, wolfieChat());
      assertEquals(resp.status, 503);
      assertEquals(calls.length, 0);
    },
  );
});

Deno.test("erro de rede vira 503", async () => {
  await withModule(
    { OPENAI_API_KEY: "openai-test" },
    () => Promise.reject(new TypeError("network")),
    async (mod) => {
      const resp = await mod.wolfieAiFetch(CHAT, wolfieChat());
      assertEquals(resp.status, 503);
    },
  );
});

// A ponte guarda o fetch real ao carregar; por isso estes testes usam só as
// respostas dela que não saem para a rede.
Deno.test("WOLFIE_TEXT_PROVIDER=gateway devolve a rota antiga (ponte), sem tocar na OpenAI", async () => {
  await withModule(
    { OPENAI_API_KEY: "openai-test", WOLFIE_TEXT_PROVIDER: "gateway" },
    () => ok("x"),
    async (mod, calls) => {
      assertEquals(mod.wolfieTextAiKey(), "");
      assertEquals(mod.wolfieUsageProvider(), "openrouter");
      const resp = await mod.wolfieAiFetch(CHAT, wolfieChat());
      assertEquals(resp.status, 503);
      const body = await resp.json();
      assertEquals(body.error.message, "Anthropic API key missing");
      assertEquals(calls.length, 0);
      const gatewayModels = [
        "anthropic/claude-haiku-4.5",
        "openai/gpt-4o-mini",
      ];
      assertEquals(
        mod.wolfieModelsToTry(gatewayModels).join(","),
        gatewayModels.join(","),
      );
      assertEquals(
        mod.wolfieUsageModel("anthropic/claude-haiku-4.5", { model: "x" }),
        "anthropic/claude-haiku-4.5",
      );
    },
  );
});

Deno.test("embeddings e outros endereços continuam na ponte", async () => {
  await withModule(
    {},
    () => ok("x"),
    async (mod, calls) => {
      const emb = await mod.wolfieAiFetch(
        "https://openrouter.ai/api/v1/embeddings",
        { method: "POST", body: JSON.stringify({ input: "a" }) },
      );
      assertEquals(emb.status, 503);
      assertEquals((await emb.json()).error.code, "embeddings_unavailable");
      const blocked = await mod.wolfieAiFetch(
        "https://openrouter.ai/api/v1/key",
        { method: "GET" },
      );
      assertEquals(blocked.status, 410);
      assertEquals(calls.length, 0);
    },
  );
});

Deno.test("modelo: padrão gpt-6-luna, troca por env só com nome gpt-*", async () => {
  await withModule(
    { WOLFIE_OPENAI_MODEL: "gpt-5.4-nano" },
    () => ok("x"),
    (mod) => {
      assertEquals(mod.wolfieOpenAiModel(), "gpt-5.4-nano");
      assertEquals(
        mod.wolfieModelsToTry(["a/b"]).join(","),
        "gpt-5.4-nano,gpt-5.4-nano",
      );
    },
  );
  await withModule(
    { WOLFIE_OPENAI_MODEL: "anthropic/claude" },
    () => ok("x"),
    (mod) => {
      assertEquals(mod.wolfieOpenAiModel(), "gpt-6-luna");
    },
  );
});

Deno.test("consumo tira a data do snapshot para casar com o preço", async () => {
  await withModule({ OPENAI_API_KEY: "k" }, () => ok("x"), (mod) => {
    assertEquals(
      mod.wolfieUsageModel("a/b", { model: "gpt-6-luna-2026-09-22" }),
      "gpt-6-luna",
    );
    assertEquals(
      mod.wolfieUsageModel("a/b", { model: "gpt-5.4-nano-2026-03-17" }),
      "gpt-5.4-nano",
    );
  });
});

Deno.test("consumo grava o modelo que a OpenAI respondeu e o provedor openai", async () => {
  await withModule({ OPENAI_API_KEY: "k" }, () => ok("x"), (mod) => {
    assertEquals(mod.wolfieUsageProvider(), "openai");
    assertEquals(
      mod.wolfieUsageModel("anthropic/claude-haiku-4.5", {
        model: "gpt-6-luna",
      }),
      "gpt-6-luna",
    );
    assertEquals(
      mod.wolfieUsageModel("anthropic/claude-haiku-4.5", {}),
      "gpt-6-luna",
    );
  });
});
