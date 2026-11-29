"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import PatientForm, {
  EMPTY_FORM,
  PatientFormValues,
} from "@/components/PatientForm";

type ExistingPatient = {
  id: string;
  name?: { family?: string; given?: string[] }[];
  birthDate?: string;
  address?: { line?: string[]; city?: string; state?: string }[];
};

// Create is gated behind a search (registration workflow):
// search last + first + DOB, review who already exists,
// and only then does the create form appear.
export default function NewPatientPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<"search" | "form">("search");
  const [family, setFamily] = useState("");
  const [given, setGiven] = useState("");
  const [dob, setDob] = useState("");
  const [results, setResults] = useState<ExistingPatient[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const runGateSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearching(true);
    setSearchError(null);
    const params = new URLSearchParams({
      family: family.trim(),
      given: given.trim(),
      birthdate: dob,
    });
    try {
      const r = await fetch(`/api/fhir/Patient?${params}`);
      if (!r.ok) throw new Error(`FHIR server said ${r.status}`);
      const b = await r.json();
      setResults(
        (b.entry ?? []).map(
          (en: { resource: ExistingPatient }) => en.resource
        )
      );
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : "Search failed."
      );
    } finally {
      setSearching(false);
    }
  };

  const doCreate = async (v: PatientFormValues) => {
    const patient: Record<string, unknown> = {
      resourceType: "Patient",
      name: [{ family: v.family.trim(), given: [v.given.trim()] }],
      gender: v.gender,
      birthDate: v.birthDate,
    };
    if (v.line || v.city || v.state || v.postalCode) {
      patient.address = [
        {
          line: v.line ? [v.line] : [],
          city: v.city,
          state: v.state,
          postalCode: v.postalCode,
        },
      ];
    }
    const r = await fetch("/api/fhir/Patient", {
      method: "POST",
      headers: { "Content-Type": "application/fhir+json" },
      body: JSON.stringify(patient),
    });
    if (!r.ok) {
      let msg = `FHIR server said ${r.status}`;
      try {
        const oo = await r.json();
        const d = oo?.issue?.[0]?.diagnostics;
        if (d) msg = d;
      } catch {}
      throw new Error(msg);
    }
    router.push("/");
  };

  const describe = (p: ExistingPatient) => {
    const n = p.name?.[0];
    const a = p.address?.[0];
    const addr = a
      ? ` — ${(a.line ?? []).join(" ")}, ${a.city ?? ""}, ${a.state ?? ""}`
      : "";
    return `${n?.family ?? ""}, ${(n?.given ?? []).join(" ")} · DOB ${p.birthDate ?? "?"}${addr}`;
  };

  const inputCls =
    "w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-mist-500 focus:outline-none focus:ring-2 focus:ring-mist-200";
  const labelCls = "mb-1.5 block text-xs font-medium text-slate-600";

  if (phase === "form") {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <Link
          href="/"
          className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 no-underline transition-colors hover:text-mist-700"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5"
          >
            <path d="M10.5 3.5L6 8l4.5 4.5" />
          </svg>
          Back to patients
        </Link>
        <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6">
          <h1 className="mb-6 text-2xl font-semibold tracking-tight text-mist-900">
            New patient
          </h1>
          <PatientForm
            initial={{
              ...EMPTY_FORM,
              family,
              given,
              birthDate: dob,
            }}
            submitLabel="Create patient"
            onSubmit={doCreate}
          />
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <Link
        href="/"
        className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-slate-600 no-underline transition-colors hover:text-mist-700"
      >
        ← Back to patients
      </Link>
      <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6">
        <h1 className="text-2xl font-semibold tracking-tight text-mist-900">
          New patient
        </h1>
        <p className="mb-6 mt-1 text-sm text-slate-600">
          First, search to make sure this patient doesn&apos;t already exist.
        </p>

        <form onSubmit={runGateSearch} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className={labelCls}>Last name</label>
              <input
                value={family}
                onChange={(e) => setFamily(e.target.value)}
                className={inputCls}
                autoFocus
              />
            </div>
            <div>
              <label className={labelCls}>First name</label>
              <input
                value={given}
                onChange={(e) => setGiven(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Date of birth</label>
              <input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={searching || !family || !given || !dob}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900 disabled:pointer-events-none disabled:opacity-40"
          >
            {searching ? "Searching…" : "Search"}
          </button>
        </form>

        {searchError && (
          <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {searchError}
          </p>
        )}

        {results !== null && (
          <div className="mt-6 border-t border-slate-100 pt-5">
            {results.length === 0 ? (
              <p className="mb-4 text-sm text-slate-600">
                No existing patient matches that search.
              </p>
            ) : (
              <>
                <p className="mb-3 text-sm font-medium text-mist-900">
                  Existing patients matching that search:
                </p>
                <ul className="mb-4 space-y-2">
                  {results.map((p) => (
                    <li key={p.id}>
                      <Link
                        href={`/patients/${p.id}`}
                        className="block rounded-lg border border-slate-200 bg-mist-50/50 px-3.5 py-2.5 text-sm font-medium text-mist-800 no-underline transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
                      >
                        {describe(p)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <button
              onClick={() => setPhase("form")}
              className="rounded-lg bg-mist-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-mist-700"
            >
              {results.length === 0
                ? "Create new patient"
                : "None of these is my patient — create new"}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
