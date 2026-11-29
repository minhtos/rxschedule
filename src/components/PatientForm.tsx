"use client";

import { useState } from "react";

export type PatientFormValues = {
  family: string;
  given: string;
  gender: string;
  birthDate: string;
  line: string;
  city: string;
  state: string;
  postalCode: string;
};

export const EMPTY_FORM: PatientFormValues = {
  family: "",
  given: "",
  gender: "",
  birthDate: "",
  line: "",
  city: "",
  state: "",
  postalCode: "",
};

// Local today as YYYY-MM-DD (string compare works for ISO dates)
function todayIso() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export default function PatientForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: PatientFormValues;
  submitLabel: string;
  onSubmit: (v: PatientFormValues) => Promise<void>;
}) {
  const [v, setV] = useState<PatientFormValues>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set =
    (field: keyof PatientFormValues) =>
    (
      e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
    ) =>
      setV({ ...v, [field]: e.target.value });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Completeness rules: identity fields are all required,
    // and a birthdate can never be in the future.
    if (!v.family.trim() || !v.given.trim())
      return setError("First and last name are both required.");
    if (!v.gender) return setError("Select a gender.");
    if (!v.birthDate) return setError("Date of birth is required.");
    if (v.birthDate > todayIso())
      return setError("Date of birth can't be in the future.");
  setError(null);
  setSaving(true);
  try {
    await onSubmit(v);
  } catch (err) {
    setError(err instanceof Error ? err.message : "Save failed.");
  } finally {
    setSaving(false);
  }
};


  const inputCls =
    "w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-mist-500 focus:outline-none focus:ring-2 focus:ring-mist-200";
  const labelCls = "mb-1.5 block text-xs font-medium text-slate-600";

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Last name</label>
          <input value={v.family} onChange={set("family")} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>First name</label>
          <input value={v.given} onChange={set("given")} className={inputCls} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls}>Gender</label>
          <select value={v.gender} onChange={set("gender")} className={inputCls}>
            <option value="">Select…</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="other">Other</option>
            <option value="unknown">Unknown</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Date of birth</label>
          <input
            type="date"
            value={v.birthDate}
            max={todayIso()}
            onChange={set("birthDate")}
            className={`${inputCls} tabular-nums`}
          />
        </div>
      </div>

      <fieldset className="space-y-4 rounded-xl border border-slate-200/90 bg-mist-50/40 p-4 sm:p-5">
        <legend className="px-1.5 text-xs font-medium text-slate-600">
          Address (optional)
        </legend>
        <div>
          <label className={labelCls}>Street</label>
          <input value={v.line} onChange={set("line")} className={inputCls} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className={labelCls}>City</label>
            <input value={v.city} onChange={set("city")} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>State</label>
            <input value={v.state} onChange={set("state")} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>ZIP</label>
            <input
              value={v.postalCode}
              onChange={set("postalCode")}
              className={`${inputCls} tabular-nums`}
            />
          </div>
        </div>
      </fieldset>

      {error && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="pt-1">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-mist-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-mist-700 disabled:pointer-events-none disabled:opacity-40"
        >
          {saving ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
