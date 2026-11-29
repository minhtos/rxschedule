"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { findMedAllergyConflict } from "@/lib/allergy";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRes = Record<string, any>;

function displayName(p: AnyRes): string {
  const n = p.name?.[0];
  if (!n) return "(no name)";
  return `${n.family ?? ""}, ${(n.given ?? []).join(" ")}`.trim();
}

function displayDob(iso?: string): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[1]}/${parts[2]}/${parts[0]}`;
}

function ageFrom(iso?: string): string {
  if (!iso || iso.split("-").length !== 3) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d))
    age--;
  return `${age} y/o`;
}

function allergyLabel(a: AnyRes): string {
  const substance =
    a.code?.coding?.[0]?.display ?? a.code?.text ?? "Unknown substance";
  const reaction =
    a.reaction?.[0]?.manifestation?.[0]?.coding?.[0]?.display ??
    a.reaction?.[0]?.manifestation?.[0]?.text;
  const crit = a.criticality === "high" ? " — HIGH criticality" : "";
  return reaction
    ? `${substance} — ${reaction}${crit}`
    : `${substance}${crit}`;
}

function isNkda(a: any): boolean {
  const codings = a?.code?.coding ?? [];
  if (codings.some((c: any) => c.code === "409137002" || c.code === "716186003")) {
    return true;
  }
  const label = (a?.code?.text ?? codings[0]?.display ?? "").toLowerCase();
  return label.includes("no known allerg");
}

function clean(s?: string): string {
  return (s ?? "").replace(
    /\s*\((procedure|disorder|finding|situation|environment|regime\/therapy|observable entity|substance|product)\)\s*$/i,
    ""
  );
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function conditionLabel(c: any): string {
  return clean(c?.code?.coding?.[0]?.display ?? c?.code?.text ?? "Condition");
}

function conditionOnset(c: any): string {
  const d = c?.onsetDateTime ?? c?.recordedDate;
  return d ? displayDob(String(d).slice(0, 10)) : "";
}

function medLabel(m: any): string {
  const cc = m?.medicationCodeableConcept;
  if (cc) return cap(cc.coding?.[0]?.display ?? cc.text ?? "Medication");
  const ref = m?.medicationReference;
  if (ref) return cap(ref.display ?? "Medication");
  return "Medication";
}

function medSig(m: any): string {
  return m?.dosageInstruction?.[0]?.text ?? "";
}

function medOverrideNote(m: any): string {
  const notes: { text?: string }[] = Array.isArray(m?.note) ? m.note : [];
  const match = notes.find((n) => /^allergy override\b/i.test(n?.text?.trim() ?? ""));
  return match?.text?.trim() ?? "";
}

function medTiming(mr: any) {
  return mr?.dosageInstruction?.[0]?.timing?.repeat ?? {};
}

function medWhen(mr: any): string[] {
  return medTiming(mr)?.when ?? [];
}

function formatPhysicalUnit(qty: number | string, rawUnit: string): string {
  const n = Number(qty);
  const plural = !Number.isNaN(n) && n !== 1;
  const u = rawUnit.trim().toLowerCase();
  if (["tablet", "tablets", "tab", "tabs"].includes(u)) return plural ? "tabs" : "tab";
  if (["capsule", "capsules", "cap", "caps"].includes(u)) return plural ? "caps" : "cap";
  if (u === "ml") return "mL";
  if (["drop", "drops"].includes(u)) return plural ? "drops" : "drop";
  if (["puff", "puffs", "inhaler", "inhalers"].includes(u)) return plural ? "puffs" : "puff";
  if (["patch", "patches"].includes(u)) return plural ? "patches" : "patch";
  if (["spray", "sprays"].includes(u)) return plural ? "sprays" : "spray";
  if (["unit", "units"].includes(u)) return plural ? "units" : "unit";
  return rawUnit.trim();
}

const STRENGTH_UNITS = new Set(["mg", "mcg", "ug", "g", "gm", "meq"]);

function toMg(value: number, unit: string): number | null {
  const u = unit.trim().toLowerCase();
  if (u === "mg") return value;
  if (u === "mcg" || u === "ug") return value / 1000;
  if (u === "g" || u === "gm") return value * 1000;
  return null;
}

function medDose(mr: any): string {
  const dq = mr?.dosageInstruction?.[0]?.doseAndRate?.[0]?.doseQuantity;
  const dqUnit = (dq?.unit ?? "").trim();

  // 1. If doseQuantity already uses a physical dosage form unit (e.g. tablet, capsule, mL)
  if (dq?.value != null && dqUnit && !STRENGTH_UNITS.has(dqUnit.toLowerCase())) {
    return `${dq.value} ${formatPhysicalUnit(dq.value, dqUnit)}`.trim();
  }

  // 2. If sig text explicitly specifies a physical dose (e.g. "Take 1 tablet", "Take 2 capsules", "5 mL")
  const sig = medSig(mr);
  const sigMatch = sig.match(
    /\b(\d+(?:\.\d+)?(?:\/\d+)?)\s*(tablets?|tabs?|capsules?|caps?|mL|ml|drops?|puffs?|patches?|sprays?|tsp|tbsp)\b/i
  );
  if (sigMatch) {
    return `${sigMatch[1]} ${formatPhysicalUnit(sigMatch[1], sigMatch[2])}`;
  }

  // 3. Derive physical unit count from doseQuantity strength vs. medication label strength + form
  const label = medLabel(mr);
  const formMatch = label.match(/\b(tablet|capsule)\b/i);
  if (dq?.value != null && dqUnit && formMatch) {
    const strMatch = label.match(/\b(\d+(?:\.\d+)?)\s*(mg|mcg|ug|g)\b/i);
    if (strMatch) {
      const doseMg = toMg(Number(dq.value), dqUnit);
      const unitMg = toMg(Number(strMatch[1]), strMatch[2]);
      if (doseMg != null && unitMg != null && unitMg > 0) {
        const count = Math.round((doseMg / unitMg) * 100) / 100;
        if (count > 0 && Number.isInteger(count * 2)) {
          return `${count} ${formatPhysicalUnit(count, formMatch[1])}`;
        }
      }
    }
  }

  // 4. Clean fallback if form isn't specified
  if (dq?.value != null) {
    return `${dq.value}${dqUnit ? ` ${dqUnit}` : ""}`.trim();
  }
  return "1 dose";
}

const DAY_SLOTS = ["MORN", "NOON", "EVE", "HS"];
function isGridMed(mr: any): boolean {
  return medWhen(mr).some((w: string) => DAY_SLOTS.includes(w));
}

function isWeeklyMed(mr: any): boolean {
  return (medTiming(mr)?.dayOfWeek?.length ?? 0) > 0;
}

function patientPhone(p: any): string {
  const t = (p?.telecom ?? []).find((x: any) => x.system === "phone");
  return t?.value ?? "";
}

function patientAddress(p: any): string {
  const a = p?.address?.[0];
  if (!a) return "";
  const street = (a.line ?? []).join(" ");
  return [street, a.city, a.state, a.postalCode].filter(Boolean).join(", ");
}

function obsCode(o: any): string {
  return o?.code?.coding?.[0]?.code ?? "";
}

function latestObs(observations: any[], codes: string[]) {
  return observations.find((o) => codes.includes(obsCode(o)));
}

function obsValue(o: any): string {
  const v = o?.valueQuantity;
  if (!v) return "—";
  return `${v.value}${v.unit ? " " + v.unit : ""}`;
}

function obsDate(o: any): string {
  const d = o?.effectiveDateTime;
  return d ? displayDob(d.slice(0, 10)) : "";
}

function bpPart(panel: any, code: string): string {
  const c = panel?.component?.find((x: AnyRes) => x.code?.coding?.[0]?.code === code);
  return c?.valueQuantity ? `${c.valueQuantity.value}` : "—";
}

function isFlagged(code: string, value: number, unit: string): boolean {
  if (code === "8867-4") return value < 60 || value > 100;
  if (code === "9279-1") return value < 12 || value > 20;
  if (code === "59408-5" || code === "2708-6") return value < 95;
  if (code === "8310-5") return unit.includes("Cel") ? value < 36 || value > 37.5 : value < 97 || value > 99.5;
  return false;
}

function obsSeries(observations: any[], codes: string[]) {
  return observations
    .filter((o) => codes.includes(obsCode(o)))
    .map((o) => ({
      date: obsDate(o),
      value: o?.valueQuantity?.value as number | undefined,
      unit: o?.valueQuantity?.unit ?? "",
    }));
}

function bpSeries(observations: any[]) {
  return observations
    .filter((o) => ["85354-9", "55284-4"].includes(obsCode(o)))
    .map((o) => ({
      date: obsDate(o),
      sys: Number(bpPart(o, "8480-6")) || undefined,
      dia: Number(bpPart(o, "8462-4")) || undefined,
    }));
}

type ChartPoint = { date: string; value: number };

function TrendChart({ lines }: { lines: { color: string; unit: string; points: ChartPoint[] }[] }) {
  const all = lines.flatMap((l) => l.points.map((p) => p.value));
  if (all.length < 2) {
    return <p className="text-sm text-slate-600">Not enough readings to chart yet.</p>;
  }
  const min = Math.min(...all);
  const max = Math.max(...all);
  const range = max - min || 1;
  const W = 600;
  const H = 160;
  const PAD = 14;
  const x = (i: number, n: number) => PAD + (i / Math.max(n - 1, 1)) * (W - PAD * 2);
  const y = (v: number) => H - PAD - ((v - min) / range) * (H - PAD * 2);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      {lines.map((l, li) => (
        <g key={li}>
          <polyline
            fill="none"
            stroke={l.color}
            strokeWidth="2"
            points={l.points.map((p, i) => `${x(i, l.points.length)},${y(p.value)}`).join(" ")}
          />
          {l.points.map((p, i) => (
            <circle key={i} cx={x(i, l.points.length)} cy={y(p.value)} r="5" fill={l.color} className="cursor-pointer">
              <title>{`${p.date} — ${p.value} ${l.unit}`}</title>
            </circle>
          ))}
        </g>
      ))}
    </svg>
  );
}

function Section({ title, defaultOpen = true, printHidden = false, children }: any) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section
      className={
        printHidden
          ? "mt-6 rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6 print:hidden"
          : "mt-6 rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6 print:mt-6 print:rounded-none print:border-0 print:bg-transparent print:p-0 print:shadow-none"
      }
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="group flex w-full items-center justify-between text-left"
      >
        <h2 className="text-base font-semibold tracking-tight text-mist-900 print:text-lg print:text-black">
          {title}
        </h2>
        <span className="text-xs font-medium text-slate-500 transition-colors group-hover:text-mist-700 print:hidden">
          {open ? "▾ Hide" : "▸ Show"}
        </span>
      </button>
      {open && children}
    </section>
  );
}

export default function PatientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-5xl p-8">
          <p>Loading…</p>
        </main>
      }
    >
      <PatientDetailInner params={params} />
    </Suspense>
  );
}

function PatientDetailInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [patient, setPatient] = useState<AnyRes | null>(null);
  const [allergies, setAllergies] = useState<AnyRes[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [encounters, setEncounters] = useState<AnyRes[]>([]);
  const [observations, setObservations] = useState<AnyRes[]>([]);
  const [conditions, setConditions] = useState<any[]>([]);
  const [medRequests, setMedRequests] = useState<any[]>([]);
  const [openVital, setOpenVital] = useState<string | null>(null);
  const [trendMode, setTrendMode] = useState<"table" | "graph">("table");

  useEffect(() => {
  const obsUrl = `/api/fhir/Observation?patient=${id}&category=vital-signs&_sort=-date&_count=100`;
  const condUrl = `/api/fhir/Condition?patient=${id}&clinical-status=active&_count=100`;
  const medUrl = `/api/fhir/MedicationRequest?patient=${id}&_sort=-authoredon&_count=100`;
  Promise.all([
    fetch(`/api/fhir/Patient/${id}`).then((r) => {
      if (!r.ok) throw new Error(`Patient: FHIR server said ${r.status}`);
      return r.json();
    }),
    fetch(`/api/fhir/AllergyIntolerance?patient=${id}`).then((r) =>
      r.ok ? r.json() : { entry: [] }
    ),
    fetch(`/api/fhir/Encounter?patient=${id}&_sort=-date&_count=20`).then((r) =>
      r.ok ? r.json() : { entry: [] }
    ),
    fetch(obsUrl).then((r) => (r.ok ? r.json() : { entry: [] })),
    fetch(condUrl).then((r) => (r.ok ? r.json() : { entry: [] })),
    fetch(medUrl).then((r) => (r.ok ? r.json() : { entry: [] })),
  ])
    .then(([p, ab, eb, ob, cb, mb]) => {
      setPatient(p);
      setAllergies((ab.entry ?? []).map((e: AnyRes) => e.resource));
      setEncounters((eb.entry ?? []).map((e: AnyRes) => e.resource));
      setObservations((ob.entry ?? []).map((e: AnyRes) => e.resource));
      setConditions((cb.entry ?? []).map((e: AnyRes) => e.resource));
      setMedRequests((mb.entry ?? []).map((e: AnyRes) => e.resource));
    })
    .catch((e) => setError(e.message));
}, [id]);

  useEffect(() => {
    if (patient) {
      document.title = `${displayName(patient)} — RxSchedule`;
    }
  }, [patient]);

  if (error)
    return (
      <main className="mx-auto max-w-5xl p-8">
        <p className="text-red-600">Error: {error}</p>
      </main>
    );
  if (!patient)
        return (
      <main className="mx-auto max-w-5xl p-8">
        <p>Loading…</p>
      </main>
    );
const realAllergies = allergies.filter((a) => !isNkda(a));
const hasNkda = allergies.some(isNkda);
const visibleConditions = conditions.filter((c) => {
  const v = c?.verificationStatus?.coding?.[0]?.code;
  return v !== "refuted" && v !== "entered-in-error";
});
const isPrn = (mr: any) =>
  !!(
    mr?.dosageInstruction?.[0]?.asNeededBoolean ||
    mr?.dosageInstruction?.[0]?.asNeededCodeableConcept
  );

const activeMeds = medRequests.filter((m) => m.status === "active");
const gridMeds = activeMeds.filter((m) => !isPrn(m) && isGridMed(m));
const weeklyMeds = activeMeds.filter((m) => !isPrn(m) && !isGridMed(m) && isWeeklyMed(m));
const prnMeds = activeMeds.filter(isPrn);
const otherMeds = activeMeds.filter((m) => !isGridMed(m) && !isWeeklyMed(m) && !isPrn(m));
const anyTiming = activeMeds.some((m) => m.dosageInstruction?.length);
const DAY_NAMES: Record<string, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const nowD = new Date();
const todayStr = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, "0")}-${String(nowD.getDate()).padStart(2, "0")}`;
const startedToday = activeMeds.filter((m) => (m.authoredOn ?? "").slice(0, 10) === todayStr);
const bp = latestObs(observations, ["85354-9", "55284-4"]);
const hr = latestObs(observations, ["8867-4"]);
const temp = latestObs(observations, ["8310-5"]);
const rr = latestObs(observations, ["9279-1"]);
const spo2 = latestObs(observations, ["59408-5", "2708-6"]);
const heightO = latestObs(observations, ["8302-2"]);
const weightO = latestObs(observations, ["29463-7"]);
const bmiO = latestObs(observations, ["39156-5"]);

const TREND_CODES: Record<string, string[]> = {
  hr: ["8867-4"],
  temp: ["8310-5"],
  rr: ["9279-1"],
  spo2: ["59408-5", "2708-6"],
  height: ["8302-2"],
  weight: ["29463-7"],
  bmi: ["39156-5"],
};

const TREND_TITLES: Record<string, string> = {
  bp: "Blood pressure",
  hr: "Heart rate",
  temp: "Temperature",
  rr: "Resp rate",
  spo2: "SpO2",
  height: "Height",
  weight: "Weight",
  bmi: "BMI",
};

const isBp = openVital === "bp";
const bpRows = isBp ? bpSeries(observations) : [];
const singleRows =
  openVital && !isBp ? obsSeries(observations, TREND_CODES[openVital] ?? []) : [];
const chartLines = isBp
  ? [
      {
        color: "#f87171",
        unit: "mmHg",
        points: [...bpRows].reverse().filter((r) => typeof r.sys === "number").map((r) => ({ date: r.date, value: r.sys as number })),
      },
      {
        color: "#60a5fa",
        unit: "mmHg",
        points: [...bpRows].reverse().filter((r) => typeof r.dia === "number").map((r) => ({ date: r.date, value: r.dia as number })),
      },
    ]
  : [
      {
        color: "#7dd3fc",
        unit: singleRows[0]?.unit ?? "",
        points: [...singleRows].reverse().filter((r) => typeof r.value === "number").map((r) => ({ date: r.date, value: r.value as number })),
      },
    ];

let bmi = bmiO ? obsValue(bmiO) : "—";
if (!bmiO && heightO?.valueQuantity && weightO?.valueQuantity) {
  const m = heightO.valueQuantity.value / 100;
  bmi = (weightO.valueQuantity.value / (m * m)).toFixed(1) + " kg/m2 (calc)";
}

function tile(label: string, o: any, value: string, flagged: boolean,vitalKey: string) {
  return { label, value, date: o ? obsDate(o) : "", flagged, key: vitalKey };
}

const tiles = [
  tile("Blood pressure", bp,
    bp ? `${bpPart(bp, "8480-6")} / ${bpPart(bp, "8462-4")} mmHg` : "—",
    bp ? Number(bpPart(bp, "8480-6")) >= 140 || Number(bpPart(bp, "8462-4")) >= 90 : false, "bp"),
  tile("Heart rate", hr, hr ? obsValue(hr) : "—",
    hr?.valueQuantity ? isFlagged("8867-4", hr.valueQuantity.value, hr.valueQuantity.unit ?? "") : false, "hr"),
  tile("Temperature", temp, temp ? obsValue(temp) : "—",
    temp?.valueQuantity ? isFlagged("8310-5", temp.valueQuantity.value, temp.valueQuantity.unit ?? "") : false, "temp"),
  tile("Resp. rate", rr, rr ? obsValue(rr) : "—",
    rr?.valueQuantity ? isFlagged("9279-1", rr.valueQuantity.value, rr.valueQuantity.unit ?? "") : false, "rr"),
  tile("SpO2", spo2, spo2 ? obsValue(spo2) : "—",
    spo2?.valueQuantity ? isFlagged("2708-6", spo2.valueQuantity.value, spo2.valueQuantity.unit ?? "") : false, "spo2"),
  tile("Height", heightO, heightO ? obsValue(heightO) : "—", false, "height"),
  tile("Weight", weightO, weightO ? obsValue(weightO) : "—", false, "weight"),
  tile("BMI", bmiO ?? heightO, bmi, false, "bmi"),
];

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 print:max-w-none print:p-0">
      <div className="sticky top-3 z-10 rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6 print:static print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <Link
          href="/"
          className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 no-underline transition-colors hover:text-mist-700 print:hidden"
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
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-mist-900 print:text-black">
              {displayName(patient)}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-600 print:text-black">
              <span className="tabular-nums">{ageFrom(patient.birthDate)}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{patient.gender ?? ""}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-slate-800 print:text-black">
                DOB {displayDob(patient.birthDate)}
              </span>
            </p>
            {(patientAddress(patient) || patientPhone(patient)) && (
              <p className="mt-1 text-sm text-slate-600 print:text-black">
                {[patientAddress(patient), patientPhone(patient)].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <a
              href={`/patients/${id}/order`}
              className="rounded-lg bg-mist-600 px-4 py-2 text-sm font-medium text-white no-underline shadow-xs transition-colors hover:bg-mist-700"
            >
              New order
            </a>
            <Link
              href={`/patients/${id}/edit`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 no-underline shadow-xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
            >
              Edit
            </Link>
          </div>
        </div>
        {realAllergies.length > 0 && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/75 px-3.5 py-2.5 text-sm text-rose-900 print:rounded-lg print:border-2 print:border-black print:bg-white print:text-black">
            <strong className="font-semibold">⚠ Allergies:</strong>{" "}
            {realAllergies.map(allergyLabel).join(" · ")}
          </div>
        )}
        {realAllergies.length === 0 && hasNkda && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 print:border print:border-slate-400 print:bg-white print:text-black">
            ✓ No known allergies — documented
          </div>
        )}

        {allergies.length === 0 && (
          <div className="mt-4 rounded-lg border border-dashed border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:border-amber-700 print:bg-white print:text-black">
            ⚠ Allergies not recorded — verify before prescribing
          </div>
        )}
      </div>

      <Section title="Vitals" printHidden>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tiles.map((t) => {
            const isSelected = openVital === t.key;
            return (
              <div
                key={t.label}
                onClick={() => setOpenVital(isSelected ? null : t.key)}
                className={`cursor-pointer rounded-lg border p-3.5 transition-all ${
                  isSelected
                    ? "border-mist-500 bg-mist-50/80 ring-2 ring-mist-200"
                    : "border-slate-200/90 bg-slate-50/40 hover:border-mist-300 hover:bg-mist-50/60"
                }`}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {t.label}
                </div>
                <div
                  className={`mt-1 text-lg font-semibold tabular-nums ${
                    t.flagged ? "text-red-600" : "text-mist-900"
                  }`}
                >
                  {t.value}
                  {t.flagged ? " ⚠" : ""}
                </div>
                <div className="mt-0.5 text-xs tabular-nums text-slate-500">
                  {t.date}
                </div>
              </div>
            );
          })}
        </div>

        {openVital && (
          <div className="mt-4 rounded-lg border border-slate-200/90 bg-mist-50/40 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-mist-900">
                {TREND_TITLES[openVital]}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setTrendMode("table")}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                    trendMode === "table"
                      ? "border-mist-600 bg-mist-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:border-mist-300 hover:bg-mist-50"
                  }`}
                >
                  Table
                </button>
                <button
                  type="button"
                  onClick={() => setTrendMode("graph")}
                  className={`rounded-lg border px-3 py-1 text-xs font-medium transition-colors ${
                    trendMode === "graph"
                      ? "border-mist-600 bg-mist-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:border-mist-300 hover:bg-mist-50"
                  }`}
                >
                  Graph
                </button>
              </div>
            </div>
            {(isBp ? bpRows.length : singleRows.length) === 0 ? (
              <p className="text-sm text-slate-600">No readings recorded.</p>
            ) : trendMode === "table" ? (
              <ul className="divide-y divide-slate-200/80 text-sm">
                {(isBp ? bpRows : singleRows).map((r: any, i: number) => (
                  <li
                    key={i}
                    className="flex justify-between py-2 tabular-nums text-slate-700"
                  >
                    <span className="text-slate-500">{r.date}</span>
                    <span className="font-medium text-mist-900">
                      {isBp
                        ? `${r.sys ?? "—"} / ${r.dia ?? "—"} mmHg`
                        : `${r.value ?? "—"} ${r.unit ?? ""}`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <TrendChart lines={chartLines} />
            )}
          </div>
        )}
      </Section>

      <Section title="Past visits" printHidden>
        {encounters.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No visits on file.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {encounters.map((en) => (
              <li
                key={en.id}
                className="rounded-lg border border-slate-200/80 bg-slate-50/40 px-4 py-3 text-sm text-slate-800 transition-colors hover:border-mist-200 hover:bg-mist-50/40"
              >
                <span className="font-medium tabular-nums text-mist-900">
                  {displayDob((en.period?.start ?? "").slice(0, 10))}
                </span>{" "}
                <span className="text-slate-400">·</span>{" "}
                <span className="font-medium text-slate-800">
                  {clean(
                    en.type?.[0]?.coding?.[0]?.display ??
                      en.type?.[0]?.text ??
                      en.class?.display ??
                      "Visit"
                  )}
                </span>
                {en.reasonCode?.[0]?.coding?.[0]?.display && (
                  <span className="text-slate-600">
                    {" "}
                    — {clean(en.reasonCode[0].coding[0].display)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Conditions" printHidden>
        {visibleConditions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No active conditions on file.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {visibleConditions.map((c) => (
              <li
                key={c.id}
                className="rounded-lg border border-slate-200/80 bg-slate-50/40 px-4 py-3 text-sm text-slate-800 transition-colors hover:border-mist-200 hover:bg-mist-50/40"
              >
                <span className="font-medium text-mist-900">{conditionLabel(c)}</span>
                {conditionOnset(c) && (
                  <span className="text-xs tabular-nums text-slate-500">
                    {" "}
                    · since {conditionOnset(c)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Medications" printHidden>
        {activeMeds.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No active medications.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {activeMeds.map((m) => {
              const conflictName = findMedAllergyConflict(medLabel(m), realAllergies);
              const overrideNote = medOverrideNote(m);
              return (
                <li
                  key={m.id}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/40 px-4 py-3 transition-colors hover:border-mist-200 hover:bg-mist-50/40"
                >
                  <div className="text-sm font-medium text-mist-900">
                    {medLabel(m)}
                    {conflictName && (
                      <span className="ml-2 inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-800 print:border-black print:bg-white print:text-black">
                        Allergy conflict: {conflictName}
                      </span>
                    )}
                  </div>
                  {medSig(m) && (
                    <div className="mt-0.5 text-sm text-slate-600">{medSig(m)}</div>
                  )}
                  {overrideNote && (
                    <p className="mt-1 text-xs font-medium text-amber-800">{overrideNote}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Medication schedule">
        {activeMeds.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No active medications.</p>
        ) : !anyTiming ? (
          <p className="mt-3 text-sm text-slate-600">
            No schedule data recorded for these medications — timing wasn&apos;t captured on the orders.
          </p>
        ) : (
          <>
            <div className="mt-3 flex justify-end print:hidden">
              <button
                onClick={() => window.print()}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
              >
                Print handout
              </button>
            </div>
            {startedToday.length > 0 && (
              <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/80 p-3.5 text-emerald-900 print:border-slate-400 print:bg-white print:text-black">
                <p className="text-sm font-semibold">Started today</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {startedToday.map((m) => (
                    <li key={m.id}>
                      {medLabel(m)}
                      {medSig(m) ? ` — ${medSig(m)}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {gridMeds.length > 0 && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-mist-50/80 print:bg-white">
                      <th className="border border-slate-200 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-mist-900 print:border-slate-500 print:px-2 print:py-1 print:text-sm print:normal-case print:tracking-normal print:text-black">
                        Medication
                      </th>
                      <th className="border border-slate-200 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-mist-900 print:border-slate-500 print:px-2 print:py-1 print:text-sm print:normal-case print:tracking-normal print:text-black">
                        Morning
                      </th>
                      <th className="border border-slate-200 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-mist-900 print:border-slate-500 print:px-2 print:py-1 print:text-sm print:normal-case print:tracking-normal print:text-black">
                        Noon
                      </th>
                      <th className="border border-slate-200 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-mist-900 print:border-slate-500 print:px-2 print:py-1 print:text-sm print:normal-case print:tracking-normal print:text-black">
                        Evening
                      </th>
                      <th className="border border-slate-200 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-mist-900 print:border-slate-500 print:px-2 print:py-1 print:text-sm print:normal-case print:tracking-normal print:text-black">
                        Bedtime
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {gridMeds.map((m) => {
                      const conflictName = findMedAllergyConflict(medLabel(m), realAllergies);
                      return (
                        <tr
                          key={m.id}
                          className="transition-colors hover:bg-mist-50/50 print:hover:bg-transparent"
                        >
                          <td className="border border-slate-200 px-3 py-2.5 text-slate-900 print:border-slate-500 print:px-2 print:py-1 print:text-black">
                            <span className="font-medium print:font-normal">{medLabel(m)}</span>
                            {conflictName && (
                              <span className="ml-2 inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-800 print:border-black print:bg-white print:text-black">
                                Allergy conflict: {conflictName}
                              </span>
                            )}
                            {m.reasonCode?.[0]?.text && (
                              <span className="block text-xs text-slate-600">
                                {m.reasonCode[0].text}
                              </span>
                            )}
                          </td>
                          {DAY_SLOTS.map((s) => (
                            <td
                              key={s}
                              className="border border-slate-200 px-3 py-2.5 text-center font-medium tabular-nums text-mist-900 print:border-slate-500 print:px-2 print:py-1 print:font-normal print:text-black"
                            >
                              {medWhen(m).includes(s) ? medDose(m) : ""}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {weeklyMeds.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-semibold text-mist-900 print:text-black">Weekly</p>
                <ul className="mt-1 space-y-1 text-sm text-slate-700 print:text-black">
                  {weeklyMeds.map((m) => {
                    const conflictName = findMedAllergyConflict(medLabel(m), realAllergies);
                    return (
                      <li key={m.id}>
                        {medLabel(m)}
                        {conflictName && (
                          <span className="ml-2 inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-800 print:border-black print:bg-white print:text-black">
                            Allergy conflict: {conflictName}
                          </span>
                        )}{" "}
                        —{" "}
                        {(medTiming(m)?.dayOfWeek ?? [])
                          .map((d: string) => DAY_NAMES[d] ?? d)
                          .join(", ")}
                        {medSig(m) ? ` · ${medSig(m)}` : ""}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {prnMeds.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-semibold text-mist-900 print:text-black">
                  As needed
                </p>
                <ul className="mt-1 space-y-1 text-sm text-slate-700 print:text-black">
                  {prnMeds.map((m) => {
                    const conflictName = findMedAllergyConflict(medLabel(m), realAllergies);
                    return (
                      <li key={m.id}>
                        {medLabel(m)}
                        {conflictName && (
                          <span className="ml-2 inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-800 print:border-black print:bg-white print:text-black">
                            Allergy conflict: {conflictName}
                          </span>
                        )}
                        {medSig(m) ? ` — ${medSig(m)}` : ""}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {otherMeds.length > 0 && (
              <div className="mt-4">
                <p className="text-sm font-semibold text-mist-900 print:text-black">
                  Other timing
                </p>
                <ul className="mt-1 space-y-1 text-sm text-slate-700 print:text-black">
                  {otherMeds.map((m) => {
                    const conflictName = findMedAllergyConflict(medLabel(m), realAllergies);
                    return (
                      <li key={m.id}>
                        {medLabel(m)}
                        {conflictName && (
                          <span className="ml-2 inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-800 print:border-black print:bg-white print:text-black">
                            Allergy conflict: {conflictName}
                          </span>
                        )}
                        {medSig(m) ? ` — ${medSig(m)}` : ""}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        )}
      </Section>

      <Section title="Medication history" defaultOpen={false} printHidden>
        {medRequests.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">No medication history.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {medRequests.map((m) => {
              const overrideNote = medOverrideNote(m);
              return (
                <li
                  key={m.id}
                  className="rounded-lg border border-slate-200/80 bg-slate-50/40 px-4 py-3 transition-colors hover:border-mist-200 hover:bg-mist-50/40"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-mist-900">{medLabel(m)}</span>
                    <span className="rounded-full border border-mist-200 bg-mist-50 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-mist-800">
                      {m.status ?? "unknown"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-sm text-slate-600">
                    {m.authoredOn ? (
                      <span className="text-xs tabular-nums text-slate-500">
                        Ordered {displayDob(m.authoredOn.slice(0, 10))}
                      </span>
                    ) : (
                      ""
                    )}
                    {medSig(m) ? ` · ${medSig(m)}` : ""}
                  </div>
                  {overrideNote && (
                    <p className="mt-1 text-xs font-medium text-amber-800">{overrideNote}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <p className="mt-6 hidden text-sm print:block">
        Prepared {new Date().toLocaleDateString("en-US")} from your medication list — confirm with your pharmacist.
      </p>
    </main>
  );
}
