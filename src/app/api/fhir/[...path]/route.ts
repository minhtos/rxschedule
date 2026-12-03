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
const BLOCKED_IN_DEMO = new Set(["Patient", "AllergyIntolerance"]);
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const MAX_BODY = 25_000; // bytes of JSON (25 KB)

// Session-scoped demo MedicationRequest cookie
const DEMO_COOKIE = "rx_demo_meds";
const MAX_DEMO_MEDS = 10;
const MAX_COOKIE_BYTES = 3800;

// Lightweight sliding-window IP rate limiters
const RATE_LIMIT = 120; // GET requests per 10 minutes
const WRITE_RATE_LIMIT = 10; // POST/PUT requests per 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;
const rateHits = new Map<string, number[]>();
const writeRateHits = new Map<string, number[]>();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRes = Record<string, any>;

function deny(status: number, msg: string) {
  return NextResponse.json({ error: msg }, { status });
}

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(
  req: NextRequest,
  bucket: Map<string, number[]>,
  limit: number
): boolean {
  const ip = getClientIp(req);
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;

  if (bucket.size > 1000) {
    for (const [key, times] of bucket.entries()) {
      const fresh = times.filter((t) => t > cutoff);
      if (fresh.length === 0) bucket.delete(key);
      else bucket.set(key, fresh);
    }
  }

  const hits = (bucket.get(ip) ?? []).filter((t) => t > cutoff);
  if (hits.length >= limit) {
    bucket.set(ip, hits);
    return true;
  }
  hits.push(now);
  bucket.set(ip, hits);
  return false;
}

function isSameOrigin(req: NextRequest): boolean {
  const host = req.headers.get("host")?.trim().toLowerCase();
  if (!host) return false;
  const source = req.headers.get("origin") || req.headers.get("referer");
  if (!source) return false;
  try {
    return new URL(source).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function readDemoMeds(req: NextRequest): AnyRes[] {
  const raw = req.cookies.get(DEMO_COOKIE)?.value;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function attachDemoCookie(res: NextResponse, meds: AnyRes[]) {
  const trimmed = meds.slice(0, MAX_DEMO_MEDS);
  while (
    trimmed.length > 1 &&
    encodeURIComponent(JSON.stringify(trimmed)).length > MAX_COOKIE_BYTES
  ) {
    trimmed.pop();
  }
  res.cookies.set(DEMO_COOKIE, JSON.stringify(trimmed), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}

function matchesPatient(med: AnyRes, patientParam: string | null): boolean {
  if (!patientParam) return true;
  const targetId = patientParam.replace(/^Patient\//, "").trim();
  const ref = String(med?.subject?.reference ?? "").replace(/^Patient\//, "").trim();
  return ref === targetId;
}

function matchesStatus(med: AnyRes, statusParam: string | null): boolean {
  if (!statusParam) return true;
  const allowed = statusParam
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  return allowed.includes(String(med?.status ?? "").toLowerCase());
}

async function proxy(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
) {
  const method = req.method;
  const isWrite = method === "POST" || method === "PUT";

  if (isWrite) {
    if (!isSameOrigin(req)) {
      return deny(403, "Invalid request origin");
    }
    if (checkRateLimit(req, writeRateHits, WRITE_RATE_LIMIT)) {
      return NextResponse.json(
        { error: "Too many write requests. Please try again later." },
        { status: 429, headers: { "Retry-After": "600" } }
      );
    }
  }

  if (checkRateLimit(req, rateHits, RATE_LIMIT)) {
    return deny(429, "Too many requests. Please try again later.");
  }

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

  if (method === "DELETE") {
    return deny(405, "Delete is disabled. Discontinue or cancel instead.");
  }

  // Block Patient & AllergyIntolerance writes in Portfolio Demo Mode
  if (method !== "GET" && BLOCKED_IN_DEMO.has(type)) {
    return deny(
      403,
      "Patient creation and editing are disabled in Portfolio Demo Mode."
    );
  }

  // Intercept session-scoped MedicationRequest writes (never forward to upstream)
  if (type === "MedicationRequest" && method === "POST") {
    if (id) return deny(405, "POST goes to the collection");
    const raw = await req.text();
    if (raw.length > MAX_BODY) return deny(413, "Body too large");

    let parsed: AnyRes;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return deny(400, "Invalid JSON body");
    }

    if (parsed?.resourceType !== "MedicationRequest") {
      return deny(400, "resourceType must be MedicationRequest");
    }

    const existing = readDemoMeds(req);
    if (existing.length >= MAX_DEMO_MEDS) {
      return deny(429, "Demo session limit reached (10 orders max).");
    }

    const created: AnyRes = {
      ...parsed,
      id: `demo-${Date.now()}`,
      meta: {
        ...(parsed.meta ?? {}),
        lastUpdated: new Date().toISOString(),
      },
    };

    const updated = [created, ...existing];

    const res = new NextResponse(JSON.stringify(created), {
      status: 201,
      headers: { "Content-Type": "application/fhir+json" },
    });
    attachDemoCookie(res, updated);
    return res;
  }

  if (type === "MedicationRequest" && method === "PUT") {
    if (!id) return deny(405, "PUT needs an id");
    if (!id.startsWith("demo-")) {
      return deny(
        403,
        "Seeded medication orders cannot be modified in Portfolio Demo Mode."
      );
    }

    const raw = await req.text();
    if (raw.length > MAX_BODY) return deny(413, "Body too large");

    let parsed: AnyRes;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return deny(400, "Invalid JSON body");
    }

    const existing = readDemoMeds(req);
    const idx = existing.findIndex((m) => m.id === id);
    if (idx === -1) {
      return deny(404, "Demo medication order not found in this session");
    }

    const updatedMed: AnyRes = {
      ...existing[idx],
      ...(parsed?.status ? { status: parsed.status } : {}),
      meta: {
        ...(existing[idx].meta ?? {}),
        lastUpdated: new Date().toISOString(),
      },
    };
    const nextMeds = [...existing];
    nextMeds[idx] = updatedMed;

    const res = new NextResponse(JSON.stringify(updatedMed), {
      status: 200,
      headers: { "Content-Type": "application/fhir+json" },
    });
    attachDemoCookie(res, nextMeds);
    return res;
  }

  // Any other non-GET write (Observation, Condition, Encounter) is read-only
  if (method !== "GET") {
    return deny(405, "Read-only resource");
  }

  // Serve individual demo MedicationRequest directly from session cookie
  if (type === "MedicationRequest" && id?.startsWith("demo-")) {
    const found = readDemoMeds(req).find((m) => m.id === id);
    if (!found) return deny(404, "Demo medication order not found");
    return new NextResponse(JSON.stringify(found), {
      status: 200,
      headers: { "Content-Type": "application/fhir+json" },
    });
  }

  if (!BASE || !TOKEN) return deny(500, "Server is not configured");

  const target = `${BASE}/${type}${id ? "/" + id : ""}${req.nextUrl.search}`;
  const res = await fetch(target, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/fhir+json",
      Accept: "application/fhir+json",
    },
    signal: AbortSignal.timeout(15000),
  });

  const text = await res.text();
  const contentType =
    res.headers.get("content-type") ?? "application/fhir+json";

  // Merge session-scoped demo MedicationRequests into GET collection Bundles
  if (res.ok && type === "MedicationRequest" && !id) {
    const demoMeds = readDemoMeds(req);
    if (demoMeds.length > 0) {
      const patientParam = req.nextUrl.searchParams.get("patient");
      const statusParam = req.nextUrl.searchParams.get("status");
      const matching = demoMeds.filter(
        (m) => matchesPatient(m, patientParam) && matchesStatus(m, statusParam)
      );
      if (matching.length > 0) {
        try {
          const bundle: AnyRes = JSON.parse(text);
          if (bundle?.resourceType === "Bundle") {
            const upstreamEntries: AnyRes[] = Array.isArray(bundle.entry)
              ? bundle.entry
              : [];
            const demoEntries = matching.map((resource) => ({ resource }));
            bundle.entry = [...demoEntries, ...upstreamEntries];
            if (typeof bundle.total === "number") {
              bundle.total += demoEntries.length;
            }
            return new NextResponse(JSON.stringify(bundle), {
              status: res.status,
              headers: { "Content-Type": contentType },
            });
          }
        } catch {
          // Fall through and return raw upstream response if not valid JSON
        }
      }
    }
  }

  return new NextResponse(text, {
    status: res.status,
    headers: { "Content-Type": contentType },
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
// No DELETE export on purpose.
