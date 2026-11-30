/// <reference lib="deno.ns" />

// deno-lint-ignore no-import-prefix
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  DEFAULT_LIVE_SETTINGS,
  geminiVoiceFor,
  parseLiveSettings,
} from "./live-settings.ts";

Deno.test("sem linha ou leitura estranha = padrão seguro (Gemini, 20 min, 75 s, 200 tokens)", () => {
  assertEquals(parseLiveSettings(null), DEFAULT_LIVE_SETTINGS);
  assertEquals(parseLiveSettings([]), DEFAULT_LIVE_SETTINGS);
  assertEquals(DEFAULT_LIVE_SETTINGS, {
    provider: "GEMINI",
    modelMode: "MINI",
    dailyCapMinutes: 20,
    idleSeconds: 75,
    maxOutputTokens: 200,
  });
});

Deno.test("interruptor de provedor; linha antiga só com model_mode continua valendo", () => {
  assertEquals(
    parseLiveSettings({ provider: "OPENAI_FULL" }).modelMode,
    "FULL",
  );
  assertEquals(
    parseLiveSettings({ provider: "OPENAI_MINI" }).provider,
    "OPENAI_MINI",
  );
  assertEquals(
    parseLiveSettings({ model_mode: "FULL" }).provider,
    "OPENAI_FULL",
  );
  assertEquals(parseLiveSettings({ provider: "outro" }).provider, "GEMINI");
});

Deno.test("faixas: teto 0–240 min, ociosidade 30–600 s, resposta 100–1024 tokens", () => {
  assertEquals(parseLiveSettings({ daily_cap_minutes: 0 }).dailyCapMinutes, 0);
  assertEquals(
    parseLiveSettings({ daily_cap_minutes: 999 }).dailyCapMinutes,
    20,
  );
  assertEquals(parseLiveSettings({ idle_seconds: 10 }).idleSeconds, 75);
  assertEquals(parseLiveSettings({ idle_seconds: 90 }).idleSeconds, 90);
  assertEquals(
    parseLiveSettings({ max_output_tokens: 50 }).maxOutputTokens,
    200,
  );
});

Deno.test("voz do Gemini pelo gênero da escola", () => {
  assertEquals(geminiVoiceFor("female"), "Kore");
  assertEquals(geminiVoiceFor(undefined), "Puck");
});
