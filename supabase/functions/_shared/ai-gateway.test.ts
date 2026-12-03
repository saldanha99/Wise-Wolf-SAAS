/// <reference lib="deno.ns" />
// Ponte de IA sem OpenRouter (22/11/2026): nada sai para openrouter.ai.
import { aiFetch, pickModel, textAiKey } from "./ai-gateway.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) {
    throw new Error(`expected ${expected}, got ${actual}`);
  }
}

Deno.test("endereço do OpenRouter que não é chat nem embeddings é bloqueado sem rede", async () => {
  const response = await aiFetch("https://openrouter.ai/api/v1/key", {
    method: "GET",
  });
  assertEquals(response.status, 410);
});

Deno.test("chat sem chave da Anthropic volta 503, sem reserva no OpenRouter", async () => {
  const previous = Deno.env.get("ANTHROPIC_API_KEY");
  Deno.env.delete("ANTHROPIC_API_KEY");
  try {
    assertEquals(textAiKey(), "");
    const response = await aiFetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        body: JSON.stringify({
          model: "anthropic/claude-haiku-4.5",
          messages: [],
        }),
      },
    );
    assertEquals(response.status, 503);
  } finally {
    if (previous) Deno.env.set("ANTHROPIC_API_KEY", previous);
  }
});

Deno.test("embeddings sem chave da OpenAI voltam 503 em vez de ir ao OpenRouter", async () => {
  const previous = Deno.env.get("OPENAI_API_KEY");
  Deno.env.delete("OPENAI_API_KEY");
  try {
    const response = await aiFetch("https://openrouter.ai/api/v1/embeddings", {
      method: "POST",
      body: JSON.stringify({
        model: "openai/text-embedding-3-small",
        input: "x",
      }),
    });
    assertEquals(response.status, 503);
  } finally {
    if (previous) Deno.env.set("OPENAI_API_KEY", previous);
  }
});

Deno.test("Sonnet só onde a função pede Sonnet", () => {
  assertEquals(/sonnet/.test(pickModel("anthropic/claude-sonnet-4")), true);
  assertEquals(/haiku/.test(pickModel("google/gemini-3.6-flash")), true);
});

Deno.test("embeddings vão para a OpenAI só com os campos que ela aceita", async () => {
  const previous = Deno.env.get("OPENAI_API_KEY");
  Deno.env.set("OPENAI_API_KEY", "test-key");
  const realFetch = globalThis.fetch;
  let sent: Record<string, unknown> = {};
  let url = "";
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    url = String(input);
    sent = JSON.parse(String(init?.body ?? "{}"));
    return Promise.resolve(new Response("{}", { status: 200 }));
  }) as typeof fetch;
  try {
    const mod = await import(`./ai-gateway.ts?case=${Date.now()}`);
    await mod.aiFetch("https://openrouter.ai/api/v1/embeddings", {
      method: "POST",
      body: JSON.stringify({
        model: "openai/text-embedding-3-small",
        input: "x",
        dimensions: 1536,
        provider: { zdr: true },
      }),
    });
    assertEquals(url, "https://api.openai.com/v1/embeddings");
    assertEquals(sent.model, "text-embedding-3-small");
    assertEquals("provider" in sent, false);
    assertEquals(sent.dimensions, 1536);
  } finally {
    globalThis.fetch = realFetch;
    if (previous) Deno.env.set("OPENAI_API_KEY", previous);
    else Deno.env.delete("OPENAI_API_KEY");
  }
});

// ── Teto mensal da Anthropic (22/11/2026) ──
import {
  anthropicCostUsd,
  anthropicRoutingOff,
  monthlyBudgetUsd,
  overBudget,
} from "./ai-gateway.ts";

function assertClose(actual: number | null, expected: number) {
  if (actual === null || Math.abs(actual - expected) > 1e-9) {
    throw new Error(`expected ${expected}, got ${actual}`);
  }
}

Deno.test("custo do Haiku 5.5: entrada, saída e cache pelo preço oficial", () => {
  // 17.000 entrada (2.000 em cache) + 1.600 saída
  assertClose(
    anthropicCostUsd("claude-haiku-5-5", {
      prompt_tokens: 17_000,
      completion_tokens: 1_600,
      prompt_tokens_details: { cached_tokens: 2_000 },
    }),
    (15_000 * 0.10 + 2_000 * 0.01 + 1_600 * 0.50) / 1e6,
  );
});

Deno.test("Haiku acima de 100K tokens de prompt usa o preço longo", () => {
  assertClose(
    anthropicCostUsd("claude-haiku-5-5", {
      prompt_tokens: 120_000,
      completion_tokens: 1_000,
    }),
    (120_000 * 0.50 + 1_000 * 2.50) / 1e6,
  );
});

Deno.test("Sonnet 5.5 e modelo desconhecido custam como Sonnet", () => {
  const expected = (10_000 * 2 + 1_000 * 10) / 1e6;
  assertClose(
    anthropicCostUsd("claude-sonnet-5-5", {
      prompt_tokens: 10_000,
      completion_tokens: 1_000,
    }),
    expected,
  );
  assertClose(
    anthropicCostUsd("claude-novo", {
      prompt_tokens: 10_000,
      completion_tokens: 1_000,
    }),
    expected,
  );
});

Deno.test("resposta sem usage não é medida", () => {
  assertEquals(anthropicCostUsd("claude-haiku-5-5", undefined), null);
  assertEquals(
    anthropicCostUsd("claude-haiku-5-5", { prompt_tokens: "x" }),
    null,
  );
});

Deno.test("teto: padrão 50, valor configurado, off = sem teto, inválido = 50", () => {
  const previous = Deno.env.get("ANTHROPIC_MONTHLY_BUDGET_USD");
  try {
    Deno.env.delete("ANTHROPIC_MONTHLY_BUDGET_USD");
    assertEquals(monthlyBudgetUsd(), 50);
    Deno.env.set("ANTHROPIC_MONTHLY_BUDGET_USD", "80");
    assertEquals(monthlyBudgetUsd(), 80);
    Deno.env.set("ANTHROPIC_MONTHLY_BUDGET_USD", "off");
    assertEquals(monthlyBudgetUsd(), Number.POSITIVE_INFINITY);
    Deno.env.set("ANTHROPIC_MONTHLY_BUDGET_USD", "-3");
    assertEquals(monthlyBudgetUsd(), 50);
  } finally {
    if (previous === undefined) Deno.env.delete("ANTHROPIC_MONTHLY_BUDGET_USD");
    else Deno.env.set("ANTHROPIC_MONTHLY_BUDGET_USD", previous);
  }
});

Deno.test("acima do teto só com gasto conhecido; leitura falha não bloqueia", () => {
  assertEquals(overBudget(49.99, 50), false);
  assertEquals(overBudget(50, 50), true);
  assertEquals(overBudget(null, 50), false);
  assertEquals(overBudget(1_000, Number.POSITIVE_INFINITY), false);
});

Deno.test("ANTHROPIC_ROUTING=off é a chave para voltar ao OpenRouter", () => {
  const previous = Deno.env.get("ANTHROPIC_ROUTING");
  try {
    Deno.env.set("ANTHROPIC_ROUTING", "on");
    assertEquals(anthropicRoutingOff(), false);
    Deno.env.set("ANTHROPIC_ROUTING", "off");
    assertEquals(anthropicRoutingOff(), true);
  } finally {
    if (previous === undefined) Deno.env.delete("ANTHROPIC_ROUTING");
    else Deno.env.set("ANTHROPIC_ROUTING", previous);
  }
});

Deno.test("com ANTHROPIC_ROUTING=off e sem chave da Anthropic, as funções ainda acham a chave do OpenRouter", () => {
  const saved = {
    a: Deno.env.get("ANTHROPIC_API_KEY"),
    r: Deno.env.get("ANTHROPIC_ROUTING"),
    o: Deno.env.get("OPENROUTER_API_KEY"),
  };
  try {
    Deno.env.delete("ANTHROPIC_API_KEY");
    Deno.env.set("OPENROUTER_API_KEY", "or-test");
    Deno.env.set("ANTHROPIC_ROUTING", "on");
    assertEquals(textAiKey(), "");
    Deno.env.set("ANTHROPIC_ROUTING", "off");
    assertEquals(textAiKey(), "or-test");
  } finally {
    for (
      const [name, value] of [["ANTHROPIC_API_KEY", saved.a], [
        "ANTHROPIC_ROUTING",
        saved.r,
      ], ["OPENROUTER_API_KEY", saved.o]] as const
    ) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});

// ── Reserva automática no OpenRouter (01/12/2026) ──────────────────────────
type Call = { url: string; body: Record<string, unknown> };

async function withGateway(
  responder: (url: string) => Response,
  run: (mod: typeof import("./ai-gateway.ts"), calls: Call[]) => Promise<void>,
) {
  const saved = [
    "ANTHROPIC_API_KEY",
    "OPENROUTER_API_KEY",
    "AI_OPENROUTER_FALLBACK",
    "ANTHROPIC_ROUTING",
    "SUPABASE_URL",
  ]
    .map((k) => [k, Deno.env.get(k)] as const);
  Deno.env.set("ANTHROPIC_API_KEY", "anthropic-test");
  Deno.env.set("OPENROUTER_API_KEY", "openrouter-test");
  Deno.env.delete("AI_OPENROUTER_FALLBACK");
  Deno.env.delete("ANTHROPIC_ROUTING");
  Deno.env.delete("SUPABASE_URL");
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
    return Promise.resolve(responder(url));
  }) as typeof fetch;
  try {
    const mod = await import(`./ai-gateway.ts?fallback=${crypto.randomUUID()}`);
    mod.resetAnthropicFallbackState();
    await run(mod, calls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of saved) {
      v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
    }
  }
}

const ok = (who: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: who } }] }), {
    status: 200,
  });
const creditError = () =>
  new Response(
    JSON.stringify({
      error: {
        message: "Your credit balance is too low to access the Anthropic API.",
      },
    }),
    {
      status: 400,
    },
  );
const chat = (model: string) => ({
  method: "POST",
  body: JSON.stringify({
    model,
    messages: [{ role: "user", content: "oi" }],
    max_tokens: 50,
    response_format: { type: "json_object" },
  }),
});

Deno.test("Anthropic sem crédito: mesmo pedido vai ao OpenRouter com o modelo equivalente", async () => {
  await withGateway(
    (url) => url.includes("anthropic.com") ? creditError() : ok("openrouter"),
    async (mod, calls) => {
      const resp = await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      assertEquals(resp.status, 200);
      assertEquals(calls.length, 2);
      assertEquals(
        calls[1].url,
        "https://openrouter.ai/api/v1/chat/completions",
      );
      assertEquals(calls[1].body.model, "anthropic/claude-haiku-5.5");
      assertEquals(
        JSON.stringify(calls[1].body.messages),
        JSON.stringify([{ role: "user", content: "oi" }]),
      );
      assertEquals(
        (calls[1].body.response_format as { type: string }).type,
        "json_object",
      );
    },
  );
});

Deno.test("Sonnet cai no Sonnet do OpenRouter; pedido Gemini usa o Haiku que a Anthropic usaria", async () => {
  await withGateway(
    (url) =>
      url.includes("anthropic.com")
        ? new Response("down", { status: 529 })
        : ok("or"),
    async (mod, calls) => {
      await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-sonnet-4"),
      );
      assertEquals(calls[1].body.model, "anthropic/claude-sonnet-5.5");
      mod.resetAnthropicFallbackState();
      calls.length = 0;
      await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("google/gemini-3.8-flash"),
      );
      assertEquals(calls[1].body.model, "anthropic/claude-haiku-5.5");
    },
  );
});

Deno.test("depois da falha fica 10 min no OpenRouter e volta sozinho à Anthropic", async () => {
  let anthropicUp = false;
  await withGateway(
    (url) =>
      url.includes("anthropic.com")
        ? (anthropicUp ? ok("anthropic") : creditError())
        : ok("or"),
    async (mod, calls) => {
      await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      calls.length = 0;
      await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      assertEquals(calls.length, 1);
      assertEquals(calls[0].url.includes("openrouter.ai"), true);
      // passaram os 10 min: a Anthropic voltou e é a primeira tentada
      mod.resetAnthropicFallbackState();
      anthropicUp = true;
      calls.length = 0;
      const resp = await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      assertEquals(resp.status, 200);
      assertEquals(calls.length, 1);
      assertEquals(calls[0].url.includes("anthropic.com"), true);
    },
  );
});

Deno.test("erro de pedido (400 comum) não troca de provedor", async () => {
  await withGateway(
    (url) =>
      url.includes("anthropic.com")
        ? new Response(
          JSON.stringify({ error: { message: "messages: invalid" } }),
          { status: 400 },
        )
        : ok("or"),
    async (mod, calls) => {
      const resp = await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      assertEquals(resp.status, 400);
      assertEquals(calls.length, 1);
    },
  );
});

Deno.test("AI_OPENROUTER_FALLBACK=off ou sem chave do OpenRouter: comportamento antigo", async () => {
  await withGateway(
    (url) => url.includes("anthropic.com") ? creditError() : ok("or"),
    async (mod, calls) => {
      Deno.env.set("AI_OPENROUTER_FALLBACK", "off");
      const resp = await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      assertEquals(resp.status, 400);
      assertEquals(calls.length, 1);
    },
  );
});

Deno.test("reserva também sem crédito: devolve o erro da Anthropic, como antes", async () => {
  await withGateway(
    (url) =>
      url.includes("anthropic.com")
        ? creditError()
        : new Response("{}", { status: 402 }),
    async (mod, calls) => {
      const resp = await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      assertEquals(resp.status, 400);
      assertEquals(calls.length, 2);
    },
  );
});

Deno.test("erro de rede no OpenRouter não chama a reserva duas vezes", async () => {
  let openrouterCalls = 0;
  await withGateway((url) => {
    if (url.includes("anthropic.com")) return creditError();
    openrouterCalls++;
    throw new TypeError("network");
  }, async (mod) => {
    const resp = await mod.aiFetch(
      "https://openrouter.ai/api/v1/chat/completions",
      chat("anthropic/claude-haiku-5.5"),
    );
    assertEquals(resp.status, 400);
    assertEquals(openrouterCalls, 1);
  });
});

Deno.test("Anthropic respondendo de novo encerra a pausa", async () => {
  await withGateway(
    (url) => url.includes("anthropic.com") ? ok("anthropic") : ok("or"),
    async (mod) => {
      mod.markAnthropicDown();
      assertEquals(mod.anthropicCoolingDown(), true);
      mod.resetAnthropicFallbackState();
      await mod.aiFetch(
        "https://openrouter.ai/api/v1/chat/completions",
        chat("anthropic/claude-haiku-5.5"),
      );
      assertEquals(mod.anthropicCoolingDown(), false);
    },
  );
});

Deno.test("reserva no OpenRouter tira temperature (5.5 recusa; require_parameters daria 404)", async () => {
  const mod = await import(`./ai-gateway.ts?temp=${crypto.randomUUID()}`);
  const body = JSON.parse(mod.bodyForOpenRouter({
    model: "anthropic/claude-haiku-4.5",
    temperature: 0.1,
    messages: [{ role: "user", content: "oi" }],
    response_format: { type: "json_schema" },
    provider: { require_parameters: true, data_collection: "deny" },
  }, "claude-haiku-5-5"));
  assertEquals(body.temperature, undefined);
  assertEquals(body.model, "anthropic/claude-haiku-5.5");
  assertEquals(body.provider.require_parameters, true);
  assertEquals(body.provider.data_collection, "deny");
  assertEquals(body.response_format.type, "json_schema");
});

Deno.test("Planner fallback sends the schema as instructions only on OpenRouter", async () => {
  const messages = [{ role: "user", content: "Synthetic lesson" }];
  const responseFormat = {
    type: "json_schema",
    json_schema: { name: "planner" },
  };
  const provider = {
    require_parameters: true,
    data_collection: "deny",
    zdr: true,
  };
  const init = {
    method: "POST",
    body: JSON.stringify({
      model: "anthropic/claude-sonnet-5.5",
      messages,
      response_format: responseFormat,
      provider,
      temperature: 0.1,
    }),
  };
  const instruction = "Return one JSON object with the planning fields.";
  await withGateway(
    (url) => url.includes("anthropic.com") ? creditError() : ok("{}"),
    async (mod, calls) => {
      const options = { openRouterFallbackJsonInstruction: instruction };
      const url = "https://openrouter.ai/api/v1/chat/completions";
      assertEquals((await mod.aiFetch(url, init, options)).status, 200);
      assertEquals(
        JSON.stringify(calls[0].body.response_format),
        JSON.stringify(responseFormat),
      );
      assertEquals(
        JSON.stringify(calls[0].body.messages),
        JSON.stringify(messages),
      );

      assertEquals(calls.length, 2);
      for (const call of calls.slice(1)) {
        assertEquals(call.body.model, "anthropic/claude-sonnet-5.5");
        assertEquals(call.body.temperature, undefined);
        assertEquals(call.body.response_format, undefined);
        assertEquals(
          JSON.stringify(call.body.provider),
          JSON.stringify(provider),
        );
        assertEquals(
          JSON.stringify(call.body.messages),
          JSON.stringify([
            { role: "system", content: instruction },
            ...messages,
          ]),
        );
      }

      calls.length = 0;
      assertEquals((await mod.aiFetch(url, init, options)).status, 200);
      assertEquals(calls.length, 1);
      assertEquals(calls[0].body.response_format, undefined);

      calls.length = 0;
      assertEquals((await mod.aiFetch(url, init)).status, 200);
      assertEquals(calls.length, 1);
      assertEquals(
        JSON.stringify(calls[0].body.response_format),
        JSON.stringify(responseFormat),
      );
    },
  );
});
