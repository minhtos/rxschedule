import { NextRequest, NextResponse } from "next/server";

// Strip any trailing slash once so target URLs never contain "//".
const BASE = (process.env.FHIR_BASE_URL ?? "").replace(/\/+$/, "");
const TOKEN = process.env.FHIR_TOKEN ?? "";

// Allowlisted FHIR R4 resource types for read vs. write
const READABLE = new Set([
  "Patient",
  "Observation",
  "Condition",
  "MedicationRequest",
  "AllergyIntolerance",
  "Encounter",
]);
const WRITABLE = new Set(["Patient", "MedicationRequest", "AllergyIntolerance"]);
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const MAX_BODY = 200_000; // bytes of JSON

function deny(status: number, msg: string) {
  return NextResponse.json({ error: msg }, { status });
}

async function proxy(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
) {
  if (!BASE || !TOKEN) return deny(500, "Server is not configured");

  const { path } = await ctx.params;
  const [type, id, ...rest] = path;

  // Shape must be /Type or /Type/id. Reject extra segments, "..", or $operations.
  if (!type || !READABLE.has(type)) {
    return deny(400, "Resource type not allowed");
  }
  if (rest.length > 0) {
    return deny(400, "Path not allowed");
  }
  if (id !== undefined && !ID_RE.test(id)) {
    return deny(400, "Bad id");
  }

  const method = req.method;
  if (method === "DELETE") {
    return deny(405, "Delete is disabled. Discontinue or cancel instead.");
  }
  if (method !== "GET") {
    if (!WRITABLE.has(type)) {
      return deny(405, "Read-only resource");
    }
    if (method === "POST" && id) {
      return deny(405, "POST goes to the collection");
    }
    if (method === "PUT" && !id) {
      return deny(405, "PUT needs an id");
    }
  }

  let body: string | undefined;
  if (method !== "GET" && method !== "HEAD") {
    body = await req.text();
    if (body.length > MAX_BODY) {
      return deny(413, "Body too large");
    }
  }

  const target = `${BASE}/${type}${id ? "/" + id : ""}${req.nextUrl.search}`;
  const res = await fetch(target, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/fhir+json",
      Accept: "application/fhir+json",
    },
    body,
    signal: AbortSignal.timeout(15000),
  });

  return new NextResponse(await res.text(), {
    status: res.status,
    headers: {
      "Content-Type":
        res.headers.get("content-type") ?? "application/fhir+json",
    },
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
// No DELETE export on purpose.
