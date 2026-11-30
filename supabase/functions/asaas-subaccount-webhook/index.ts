/// <reference lib="deno.ns" />
// Webhook das subcontas Asaas dos professores. Público (o Asaas chama), mas só
// age com o token próprio da subconta (cabeçalho asaas-access-token).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handleSubaccountWebhook } from "./core.ts";

const url = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!url || !serviceKey) return new Response(JSON.stringify({ error: "UNAVAILABLE" }), { status: 503 });
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  let payload: unknown = null;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "INVALID_JSON" }), { status: 400 });
  }
  const result = await handleSubaccountWebhook(
    { admin, fetchImpl: fetch },
    req.headers.get("asaas-access-token"),
    payload,
  );
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "Content-Type": "application/json" },
  });
});
