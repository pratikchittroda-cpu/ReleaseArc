import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  isRecord,
  normalizeEvent,
  numberAt,
  recordAt,
  type JsonRecord,
} from "./normalize.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const webhookSecret = Deno.env.get("GITHUB_WEBHOOK_SECRET");

const admin =
  supabaseUrl && serviceRoleKey
    ? createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : null;

async function verifySignature(payload: string, signature: string | null) {
  if (!webhookSecret || !signature?.startsWith("sha256=")) return false;
  const expected = signature.slice("sha256=".length).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(webhookSecret),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  const actual = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < actual.length; index += 1) {
    difference |=
      (actual.charCodeAt(index) ?? 0) ^ (expected.charCodeAt(index) ?? 0);
  }
  return difference === 0;
}

function jsonResponse(body: JsonRecord, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    status,
  });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  if (!admin || !webhookSecret) {
    return jsonResponse({ error: "GitHub webhook is not configured" }, 503);
  }

  const rawPayload = await request.text();
  if (
    !(await verifySignature(
      rawPayload,
      request.headers.get("x-hub-signature-256"),
    ))
  ) {
    return jsonResponse({ error: "Invalid webhook signature" }, 401);
  }

  const deliveryId = request.headers.get("x-github-delivery");
  const eventName = request.headers.get("x-github-event")?.toLowerCase();
  if (!deliveryId || !eventName) {
    return jsonResponse({ error: "GitHub delivery headers are required" }, 400);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawPayload);
  } catch {
    return jsonResponse({ error: "Webhook payload must be valid JSON" }, 400);
  }
  if (!isRecord(payload)) {
    return jsonResponse({ error: "Webhook payload must be an object" }, 400);
  }

  const repositoryPayload = recordAt(payload, "repository");
  const githubRepositoryId = numberAt(repositoryPayload, "id");
  if (
    githubRepositoryId === undefined ||
    !Number.isSafeInteger(githubRepositoryId) ||
    githubRepositoryId <= 0
  ) {
    return jsonResponse({
      accepted: true,
      ignored: true,
      reason: "repository_id_missing",
    });
  }

  const { data: repository, error: repositoryError } = await admin
    .from("repositories")
    .select("id, github_repository_id")
    .eq("provider", "github")
    .eq("github_repository_id", githubRepositoryId)
    .maybeSingle();
  if (repositoryError) {
    return jsonResponse(
      { error: "Could not resolve the GitHub repository" },
      500,
    );
  }

  if (!repository) {
    return jsonResponse({
      accepted: true,
      ignored: true,
      reason: "repository_not_registered",
    });
  }

  const normalizedEvents = normalizeEvent(eventName, payload, deliveryId);
  const { data, error } = await admin.rpc("ingest_github_delivery", {
    target_delivery_id: deliveryId,
    target_event_type: eventName,
    target_normalized_events: normalizedEvents,
    target_payload: payload,
    target_repository_id: repository.id,
  });
  if (error) {
    return jsonResponse(
      { error: "Could not persist the GitHub delivery" },
      500,
    );
  }

  return jsonResponse({ accepted: true, result: data ?? null });
});
