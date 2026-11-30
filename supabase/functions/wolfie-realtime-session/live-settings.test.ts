/// <reference lib="deno.ns" />

// deno-lint-ignore no-import-prefix
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { DEFAULT_LIVE_SETTINGS, parseLiveSettings } from "./live-settings.ts";

Deno.test("sem linha ou leitura estranha = padrão seguro (mini, 20 min, 300 tokens)", () => {
  assertEquals(parseLiveSettings(null), DEFAULT_LIVE_SETTINGS);
  assertEquals(parseLiveSettings([]), DEFAULT_LIVE_SETTINGS);
  assertEquals(DEFAULT_LIVE_SETTINGS, {
    modelMode: "MINI",
    dailyCapMinutes: 20,
    maxOutputTokens: 300,
  });
});

Deno.test("interruptor FULL volta ao modelo atual; qualquer outro valor fica no mini", () => {
  assertEquals(parseLiveSettings({ model_mode: "FULL" }).modelMode, "FULL");
  assertEquals(parseLiveSettings({ model_mode: "full" }).modelMode, "MINI");
});

Deno.test("faixas: teto 0–240 min (0 = sem teto), resposta 100–1024 tokens", () => {
  assertEquals(parseLiveSettings({ daily_cap_minutes: 0 }).dailyCapMinutes, 0);
  assertEquals(
    parseLiveSettings({ daily_cap_minutes: 45 }).dailyCapMinutes,
    45,
  );
  assertEquals(
    parseLiveSettings({ daily_cap_minutes: 999 }).dailyCapMinutes,
    20,
  );
  assertEquals(
    parseLiveSettings({ daily_cap_minutes: "x" }).dailyCapMinutes,
    20,
  );
  assertEquals(
    parseLiveSettings({ max_output_tokens: 50 }).maxOutputTokens,
    300,
  );
  assertEquals(
    parseLiveSettings({ max_output_tokens: 400 }).maxOutputTokens,
    400,
  );
});
