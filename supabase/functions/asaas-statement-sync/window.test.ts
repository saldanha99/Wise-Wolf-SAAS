import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { planStatementWindow, splitByMonth } from "./window.ts";

const today = new Date("2026-11-30T12:00:00Z");

Deno.test("cursor decide o início e hoje (São Paulo) o fim", () => {
  assertEquals(
    planStatementWindow({
      requestedStart: null,
      requestedEnd: null,
      cursorStart: "2026-11-20",
      today,
    }),
    { start: "2026-11-20", end: "2026-11-30" },
  );
});

Deno.test("nunca antes de 01/01/2026 nem depois de hoje", () => {
  assertEquals(
    planStatementWindow({
      requestedStart: "2025-05-01",
      requestedEnd: "2027-01-01",
      cursorStart: "x",
      today,
    }),
    { start: "2026-01-01", end: "2026-11-30" },
  );
});

Deno.test("data inválida cai no cursor; início depois do fim vira o fim", () => {
  assertEquals(
    planStatementWindow({
      requestedStart: "30/11/2026",
      requestedEnd: "2026-03-01",
      cursorStart: "2026-04-01",
      today,
    }),
    { start: "2026-03-01", end: "2026-03-01" },
  );
});

Deno.test("fim do dia UTC ainda é o dia anterior em São Paulo", () => {
  assertEquals(
    planStatementWindow({
      requestedStart: null,
      requestedEnd: null,
      cursorStart: "2026-11-01",
      today: new Date("2026-12-01T02:00:00Z"),
    }),
    { start: "2026-11-01", end: "2026-11-30" },
  );
});

Deno.test("janela vira fatias por mês civil", () => {
  assertEquals(splitByMonth("2026-01-20", "2026-03-05"), [
    { start: "2026-01-20", end: "2026-01-31" },
    { start: "2026-02-01", end: "2026-02-28" },
    { start: "2026-03-01", end: "2026-03-05" },
  ]);
  assertEquals(splitByMonth("2026-11-30", "2026-11-30"), [
    { start: "2026-11-30", end: "2026-11-30" },
  ]);
});
