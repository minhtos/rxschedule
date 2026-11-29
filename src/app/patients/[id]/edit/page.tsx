"use client";

import { Suspense, use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import PatientForm, {
  EMPTY_FORM,
  PatientFormValues,
} from "@/components/PatientForm";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPatient = Record<string, any>;

export default function EditPatientPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-3xl p-8">
          <p>Loading…</p>
        </main>
      }
    >
      <EditPatientInner params={params} />
    </Suspense>
  );
}

function EditPatientInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [original, setOriginal] = useState<AnyPatient | null>(null);
  const [initial, setInitial] = useState<PatientFormValues>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/fhir/Patient/${id}`)
      .then((r) => {
        if (!r.ok) throw new Error(`FHIR server said ${r.status}`);
        return r.json();
      })
      .then((p: AnyPatient) => {
        setOriginal(p);
        const n = p.name?.[0];
        const a = p.address?.[0];
        setInitial({
          family: n?.family ?? "",
          given: (n?.given ?? []).join(" "),
          gender: p.gender ?? "",
          birthDate: p.birthDate ?? "",
          line: (a?.line ?? []).join(" "),
          city: a?.city ?? "",
          state: a?.state ?? "",
          postalCode: a?.postalCode ?? "",
        });
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const save = async (v: PatientFormValues) => {
    if (!original) return;
    // GET-whole → change edited fields → PUT-whole.
    // Everything the form doesn't show (identifiers, telecom,
    // meta) rides along untouched in `original`.
    const updated: AnyPatient = {
      ...original,
      name: [
        {
          ...(original.name?.[0] ?? {}),
          family: v.family.trim(),
          given: [v.given.trim()],
        },
      ],
      gender: v.gender,
      birthDate: v.birthDate,
    };
    if (v.line || v.city || v.state || v.postalCode) {
      updated.address = [
        {
          line: v.line ? [v.line] : [],
          city: v.city,
          state: v.state,
          postalCode: v.postalCode,
        },
      ];
    } else {
      delete updated.address;
    }

    const r = await fetch(`/api/fhir/Patient/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/fhir+json" },
      body: JSON.stringify(updated),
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
          Edit patient
        </h1>
        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            Error: {error}
          </p>
        )}
        {!original && !error && (
          <p className="text-sm text-slate-500">Loading…</p>
        )}
        {original && (
          <PatientForm
            initial={initial}
            submitLabel="Save changes"
            onSubmit={save}
          />
        )}
      </section>
    </main>
  );
}
