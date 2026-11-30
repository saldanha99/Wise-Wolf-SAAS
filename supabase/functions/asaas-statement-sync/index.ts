// Extrato do Asaas → financeiro (30/11/2026). Só service_role (cron diário
// wisewolf-asaas-statement-sync). Lê GET /financialTransactions desde o cursor
// (7 dias antes do último lançamento visto, ou 01/01/2026) até hoje, um mês por
// vez, e grava por asaas_statement_ingest. Só leitura no Asaas: nada é criado
// nem alterado lá.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { authorizeRequest, methodNotAllowed } from "../_shared/request-auth.ts";
import {
  resolveAsaasIntegration,
  type ResolvedAsaasIntegration,
} from "../_shared/tenant-integration-broker.ts";
import {
  planStatementWindow,
  splitByMonth,
  type StatementEntry,
} from "./window.ts";

const TENANT_ID = "school-wise-wolf";
const PAGE_SIZE = 100;
const MAX_PAGES = 60;
// O edge runtime mata o worker em 150 s: não começa um mês novo depois de 100 s.
const TIME_BUDGET_MS = 100_000;
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function asaasPage(
  integration: ResolvedAsaasIntegration,
  params: URLSearchParams,
): Promise<{ data: StatementEntry[]; hasMore: boolean }> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(
        `${integration.baseUrl}/financialTransactions?${params}`,
        {
          headers: {
            accept: "application/json",
            access_token: integration.apiKey,
          },
          signal: AbortSignal.timeout(30_000),
        },
      );
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((r) => setTimeout(r, 2_000 * (attempt + 1)));
      continue;
    }
    if (response.ok) {
      const body = await response.json() as {
        data?: StatementEntry[];
        hasMore?: boolean;
      };
      return {
        data: Array.isArray(body.data) ? body.data : [],
        hasMore: body.hasMore === true,
      };
    }
    if (response.status !== 429 && response.status < 500) {
      throw new Error(`asaas_http_${response.status}`);
    }
    await new Promise((r) => setTimeout(r, 1_500 * (attempt + 1)));
  }
  throw new Error("asaas_unavailable");
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return methodNotAllowed(corsHeaders);
  const auth = await authorizeRequest(req, {
    corsHeaders,
    allowService: true,
    allowedRoles: [],
  });
  if (auth.ok === false) return auth.response;
  if (!auth.context.isService) return json({ error: "service_only" }, 403);
  const admin = auth.context.admin;
  const body = (await req.json().catch(() => ({}))) as {
    startDate?: unknown;
    endDate?: unknown;
  };

  const { data: cursor, error: cursorError } = await admin.rpc(
    "asaas_statement_cursor",
    { p_tenant: TENANT_ID },
  );
  if (cursorError) return json({ error: "cursor_failed" }, 500);
  const window = planStatementWindow({
    requestedStart: typeof body.startDate === "string" ? body.startDate : null,
    requestedEnd: typeof body.endDate === "string" ? body.endDate : null,
    cursorStart: String(
      (cursor as { start_date?: string })?.start_date ?? "2026-01-01",
    ),
    today: new Date(),
  });

  const startedAt = Date.now();
  const slices = splitByMonth(window.start, window.end);
  let current = slices[0];
  let saved = 0;
  let inserted = 0;
  const done: string[] = [];
  try {
    const integration = await resolveAsaasIntegration(
      admin,
      TENANT_ID,
      "payment.list",
    );
    for (const slice of slices) {
      if (Date.now() - startedAt > TIME_BUDGET_MS) break;
      current = slice;
      const entries: StatementEntry[] = [];
      let offset = 0;
      for (let page = 0;; page += 1) {
        if (page >= MAX_PAGES) throw new Error("too_many_pages");
        const params = new URLSearchParams({
          startDate: slice.start,
          finishDate: slice.end,
          order: "asc",
          offset: String(offset),
          limit: String(PAGE_SIZE),
        });
        const { data, hasMore } = await asaasPage(integration, params);
        entries.push(...data);
        if (!hasMore || data.length === 0) break;
        offset += data.length;
      }
      // Um registro de sincronização por mês: a cobertura do DRE é contígua por mês.
      const { data, error } = await admin.rpc("asaas_statement_ingest", {
        p_tenant: TENANT_ID,
        p_from: slice.start,
        p_to: slice.end,
        p_entries: entries,
      });
      if (error) throw new Error(`ingest_failed:${error.code ?? ""}`);
      saved += Number((data as { entries?: number })?.entries ?? 0);
      inserted += Number((data as { inserted?: number })?.inserted ?? 0);
      done.push(slice.start.slice(0, 7));
    }
    return json({
      ok: true,
      from: window.start,
      to: window.end,
      months: done,
      more: done.length < slices.length,
      entries: saved,
      inserted,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    await admin.rpc("asaas_statement_ingest", {
      p_tenant: TENANT_ID,
      p_from: current.start,
      p_to: current.end,
      p_entries: null,
      p_error: message,
    });
    console.error("asaas-statement-sync failed", message);
    return json({ ok: false, error: message, months: done }, 502);
  }
});
