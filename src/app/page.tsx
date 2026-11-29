"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Patient = {
  id: string;
  name?: { family?: string; given?: string[] }[];
  gender?: string;
  birthDate?: string;
  address?: {
    line?: string[];
    city?: string;
    state?: string;
    postalCode?: string;
  }[];
};

type Bundle = {
  entry?: { resource: Patient }[];
  link?: { relation: string; url: string }[];
};

type Parsed = { family: string; given: string; dob: string };

const PAGE_SIZE = 5;
const EMPTY: Parsed = { family: "", given: "", dob: "" };

// Smart-bar grammar: words = last name, comma switches to first name,
// numbers = date of birth (1984, 1984-06-21, 06/21/1984, or 06/21/84).
// Two-digit years use a pivot: birthdates are never in the future, so
// YY above the current year's last two digits means 19YY, else 20YY.
function parseSmart(raw: string): Parsed {
  let rest = raw;
  let dob = "";

  const slash = rest.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/);
  const iso = rest.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const year = rest.match(/\b(\d{4})\b/);
  if (slash) {
    const [, m, d, yRaw] = slash;
    const y =
      yRaw.length === 2
        ? Number(yRaw) <= new Date().getFullYear() % 100
          ? 2000 + Number(yRaw)
          : 1900 + Number(yRaw)
        : Number(yRaw);
    dob = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    rest = rest.replace(slash[0], " ");
  } else if (iso) {
    dob = iso[1];
    rest = rest.replace(iso[0], " ");
  } else if (year) {
    dob = year[1];
    rest = rest.replace(year[0], " ");
  }

  let family = "";
  let given = "";
  if (rest.includes(",")) {
    const [fam, giv] = rest.split(",", 2);
    family = fam.trim();
    given = (giv ?? "").trim();
  } else {
    const words = rest.trim().split(/\s+/).filter(Boolean);
    family = words[0] ?? "";
    given = words.slice(1).join(" ");
  }
  return { family, given, dob };
}

export default function Home() {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [parsed, setParsed] = useState<Parsed>(EMPTY);

  useEffect(() => {
    document.title = "Patients — RxSchedule";
  }, []);

  // On first load, pick up ?q= from the URL and run that search
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q");
    if (initial) {
      setQuery(initial);
      setParsed(parseSmart(initial));
    }
  }, []);

  const searchFor = (term: string) => {
    setQuery(term);
    setParsed(parseSmart(term));
    setOffset(0);
    const url = new URL(window.location.href);
    if (term) url.searchParams.set("q", term);
    else url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  };

  // Query-then-list: typing only updates the bar + preview (both local).
  // The server query fires once, on submit — Enter key or Search button.
  const runSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    searchFor(query);
  };

  const clearSearch = () => {
    setQuery("");
    setParsed(EMPTY);
    setOffset(0);
    const url = new URL(window.location.href);
    url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  };

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({
      _count: String(PAGE_SIZE),
      _offset: String(offset),
      _elements: "name,gender,birthDate,address",
    });
    if (parsed.family) params.set("family", parsed.family);
    if (parsed.given) params.set("given", parsed.given);
    if (parsed.dob) params.set("birthdate", parsed.dob);
    fetch(`/api/fhir/Patient?${params}`)
      .then((r) => {
        if (!r.ok) throw new Error(`FHIR server said ${r.status}`);
        return r.json();
      })
      .then((b: Bundle) => {
        setPatients((b.entry ?? []).map((e) => e.resource));
        setHasNext((b.link ?? []).some((l) => l.relation === "next"));
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [offset, parsed]);

  const displayName = (p: Patient) => {
    const n = p.name?.[0];
    if (!n) return "(no name)";
    return `${n.family ?? ""}, ${(n.given ?? []).join(" ")}`.trim();
  };

  // Display DOB the US way (MM/DD/YYYY); storage stays ISO.
  // Partial dates (YYYY, YYYY-MM) display as stored.
  const displayDob = (d?: string) => {
    if (!d) return "—";
    const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return d;
    return `${m[2]}/${m[3]}/${m[1]}`;
  };

  // Address rides with identity: it disambiguates same-name patients.
  const displayAddress = (p: Patient) => {
    const a = p.address?.[0];
    if (!a) return "";
    const street = (a.line ?? []).join(" ");
    const cityState = [a.city, a.state].filter(Boolean).join(", ");
    return [street, cityState, a.postalCode].filter(Boolean).join(" · ");
  };

  // Preview parses the bar live — pure local string work, no server call.
  const live = parseSmart(query);
  const preview = [
    live.family && `Last: ${live.family}`,
    live.given && `First: ${live.given}`,
    live.dob && `DOB: ${live.dob}`,
  ].filter(Boolean);
  const isSearching = parsed.family || parsed.given || parsed.dob;

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-mist-900">
            Patients
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Search the patient directory or register a new patient
          </p>
        </div>
        <Link
          href="/patients/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-mist-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-mist-700"
        >
          + New patient
        </Link>
      </div>

      <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6 print:border-0 print:shadow-none">
        <form onSubmit={runSearch} className="flex flex-wrap gap-2 sm:flex-nowrap">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search: Last, First, or DOB — e.g. Delaney, Marcus 1958"
            autoFocus
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-mist-500 focus:outline-none focus:ring-2 focus:ring-mist-200"
          />
          <button
            type="submit"
            className="shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
          >
            Search
          </button>
          {isSearching && (
            <button
              type="button"
              onClick={clearSearch}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
            >
              Clear
            </button>
          )}
        </form>
        <p className="mb-5 mt-2 min-h-5 text-xs text-slate-500">
          {preview.length > 0
            ? `Will search — ${preview.join(" · ")}`
            : "Formats: Last · Last, First · add a year or MM/DD/YYYY"}
        </p>

        {loading && (
          <p className="py-6 text-sm text-slate-500">Loading…</p>
        )}
        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Error: {error}
          </p>
        )}

        {!loading && !error && patients.length === 0 && (
          <p className="rounded-lg border border-slate-200/80 bg-mist-50/50 px-4 py-6 text-center text-sm text-slate-600">
            No patients match that search.
          </p>
        )}

        {!loading && !error && patients.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 pl-2 pr-4">Name</th>
                    <th className="py-3 pr-4">Gender</th>
                    <th className="py-3 pr-4">Date of birth</th>
                    <th className="py-3 pr-2 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {patients.map((p) => {
                    const initials = (
                      (p.name?.[0]?.given?.[0]?.[0] ?? "") +
                      (p.name?.[0]?.family?.[0] ?? "")
                    ).toUpperCase() || "?";
                    return (
                      <tr
                        key={p.id}
                        className="group transition-colors hover:bg-mist-50/70"
                      >
                        <td className="py-3.5 pl-2 pr-4">
                          <div className="flex items-center gap-3">
                            <span
                              aria-hidden="true"
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-mist-200/90 bg-mist-100 text-xs font-semibold text-mist-700"
                            >
                              {initials}
                            </span>
                            <div className="min-w-0">
                              <div>
                                <Link
                                  href={`/patients/${p.id}`}
                                  className="font-medium text-mist-900 no-underline transition-colors hover:text-mist-600"
                                >
                                  {displayName(p)}
                                </Link>
                              </div>
                              {displayAddress(p) && (
                                <div className="truncate text-xs text-slate-500">
                                  {displayAddress(p)}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 pr-4 text-sm capitalize text-slate-600">
                          {p.gender ?? "—"}
                        </td>
                        <td className="py-3.5 pr-4 text-sm tabular-nums text-slate-700">
                          {displayDob(p.birthDate)}
                        </td>
                        <td className="py-3.5 pl-4 pr-2 text-right">
                          <Link
                            href={`/patients/${p.id}/edit`}
                            className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 no-underline shadow-2xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
                          >
                            Edit
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
              <div className="flex gap-2">
                <button
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900 disabled:pointer-events-none disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  disabled={!hasNext}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900 disabled:pointer-events-none disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
