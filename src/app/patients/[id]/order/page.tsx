"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { checkAllergy } from "@/lib/allergy";

type OrderDraft = {
  drugName: string;
  strength: string;
  form: string;
  doseQty: string;
  route: string;
  frequency: string;
  times: string[];
  prnReason: string;
  dispenseQty: string;
  refills: string;
  daw: string;
  notes: string;
  rxcui?: string;
  rxDisplay?: string;
  rxIngredients?: string[];
  customDirections?: string;
  modifier?: string;
};

const EMPTY_DRAFT: OrderDraft = {
  drugName: "",
  strength: "",
  form: "tablet",
  doseQty: "1",
  route: "by mouth",
  frequency: "",
  times: [],
  prnReason: "",
  dispenseQty: "",
  refills: "",
  daw: "0",
  notes: "",
};

const FORM_ROUTES: Record<string, string> = {
  tablet: "by mouth",
  capsule: "by mouth",
  liquid: "by mouth",
  cream: "on the skin",
  ointment: "on the skin",
  inhaler: "by inhalation",
  injection: "by injection",
  drops: "in the eye",
};

const FREQ_TIMES: Record<string, string[]> = {
  QD: ["MORN"],
  BID: ["MORN", "EVE"],
  TID: ["MORN", "NOON", "EVE"],
  QID: ["MORN", "NOON", "EVE", "HS"],
  QOD: ["MORN"],
  QHS: ["HS"],
};

const TIME_PHRASES: Record<string, string> = {
  MORN: "in the morning",
  NOON: "at noon",
  EVE: "in the evening",
  HS: "at bedtime",
};

function sigPreview(d: OrderDraft): string {
  const unit = d.form === "liquid" ? "mL" : d.form;
  if (!d.drugName) return "Start by choosing a medication.";
  const mod = d.modifier ? ` ${d.modifier}` : "";
  const intervalH = /^Q(\d+)H$/.exec(d.frequency || "")?.[1];
  if (intervalH) return `Take ${d.doseQty || "?"} ${unit}${unit !== "mL" && Number(d.doseQty) > 1 ? "s" : ""} ${d.route} every ${intervalH} hours${mod}.`;
  const take = `Take ${d.doseQty || "?"} ${unit}${unit !== "mL" && Number(d.doseQty) > 1 ? "s" : ""} ${d.route}`;
  if (d.frequency === "PRN") {
    return `${take} as needed${d.prnReason ? ` for ${d.prnReason}` : ""}${mod}.`;
  }
  if (d.frequency === "ONCE") return `${take} once${mod}.`;
  if (d.times.length === 0) return `${take} — pick a frequency.`;
  const phrases = d.times.map((t) => TIME_PHRASES[t] ?? t);
  const when =
    phrases.length === 1
      ? phrases[0]
      : `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}`;
  return `${take} ${when}${mod}.`;
}

const MEAL_CODES: Record<string, string> = { "with meals": "C", "before meals": "AC" };

function buildRepeat(d: OrderDraft) {
  const intervalH = /^Q(\d+)H$/.exec(d.frequency || "")?.[1];
  if (intervalH) return { frequency: 1, period: Number(intervalH), periodUnit: "h" };
  const meal = d.modifier ? MEAL_CODES[d.modifier] : undefined;
  return { when: meal ? [...d.times, meal] : d.times };
}

function buildMedicationRequest(d: OrderDraft, patientId: string) {
  return {
    resourceType: "MedicationRequest",
    status: "active",
    intent: "order",
    substitution: { allowed: d.daw !== "1" },
    subject: { reference: `Patient/${patientId}` },
    medicationCodeableConcept: d.rxcui
  ? {
      coding: [
        {
          system: "http://www.nlm.nih.gov/research/umls/rxnorm",
          code: d.rxcui,
          display: d.rxDisplay,
        },
      ],
      text: d.rxDisplay,
    }
  : { text: `${d.drugName} ${d.strength}`.trim() },
    authoredOn: todayLocal(),
    dosageInstruction: [
      {
        text: sigPreview(d),
        ...(d.modifier === "on an empty stomach"
          ? {
              additionalInstruction: [
                {
                  coding: [
                    {
                      system: "http://snomed.info/sct",
                      code: "422327006",
                      display: "On an empty stomach",
                    },
                  ],
                  text: "On an empty stomach (1 hour before or 2 hours after a meal)",
                },
              ],
            }
          : {}),
        timing: { repeat: buildRepeat(d) },
        ...(d.frequency === "PRN" ? { asNeededBoolean: true } : {}),
        route: { text: d.route },
        doseAndRate: [
          { doseQuantity: { value: Number(d.doseQty) || 1, unit: d.form === "liquid" ? "mL" : d.form } },
        ],
      },
    ],
    dispenseRequest: {
      quantity: { value: Number(d.dispenseQty) || 0, unit: d.form === "liquid" ? "mL" : d.form },
      numberOfRepeatsAllowed: Number(d.refills) || 0,
    },
  };
}
// ---------- drug search: query parser ----------
type DrugQuery = {
  drugText: string;
  strength: number | null;
  pair: [number, number] | null;
  form: string | null;
};

const FORM_WORDS: Record<string, string> = {
  cap: "capsule", caps: "capsule", capsule: "capsule", capsules: "capsule",
  tab: "tablet", tabs: "tablet", tablet: "tablet", tablets: "tablet",
  susp: "liquid", suspension: "liquid", syrup: "liquid",
  sol: "liquid", soln: "liquid", solution: "liquid", liquid: "liquid",
  cream: "cream", ointment: "ointment", oint: "ointment",
  inhaler: "inhaler", injection: "injection", drops: "drops", drop: "drops",
};

function parseDrugQuery(raw: string): DrugQuery {
  const words: string[] = [];
  let strength: number | null = null;
  let pair: [number, number] | null = null;
  let form: string | null = null;
  for (const tok of raw.toLowerCase().split(/\s+/).filter(Boolean)) {
    const pairMatch = tok.match(/^(\d+(?:\.\d+)?)[/-](\d+(?:\.\d+)?)$/);
    if (pairMatch) { pair = [Number(pairMatch[1]), Number(pairMatch[2])]; continue; }
    const numMatch = tok.match(/^(\d+(?:\.\d+)?)(mg|mcg|g|ml|%)?$/);
    if (numMatch) { strength = Number(numMatch[1]); continue; }
    if (FORM_WORDS[tok]) { form = FORM_WORDS[tok]; continue; }
    const glued = tok.match(/^([a-z]+)(\d+(?:\.\d+)?)$/);
    if (glued) { words.push(glued[1]); strength = Number(glued[2]); continue; }
    words.push(tok);
  }
  return { drugText: words.join(" "), strength, pair, form };
}
const SIG_FREQS = ["QD", "QAM", "QHS", "BID", "TID", "QID", "QOD", "QW", "ONCE"];
const SIG_UNITS: Record<string, string> = { cap: "capsule", caps: "capsule", capsule: "capsule", capsules: "capsule", tab: "tablet", tabs: "tablet", tablet: "tablet", tablets: "tablet", ml: "liquid", tsp: "liquid", puff: "inhaler", puffs: "inhaler", drop: "drops", drops: "drops" };
type SigParse = { doseQty?: string; form?: string; frequency?: string; prnReason?: string; unknown: string[] };
function parseSig(raw: string): SigParse {
  const out: SigParse = { unknown: [] };
  const tokens = raw.toLowerCase().split(/\s+/).filter(Boolean);
  let prnAt = -1;
  tokens.forEach((tok, i) => {
    if (tok === "prn") { prnAt = i; out.frequency = "PRN"; return; }
    if (prnAt >= 0) return;
    const glued = tok.match(/^(\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?)([a-z]+\d*[a-z]*)$/);
    const word = glued ? glued[2] : tok;
    if (glued) out.doseQty = glued[1];
    else if (/^\d+(?:\.\d+)?(-\d+(?:\.\d+)?)?$/.test(tok)) { out.doseQty = tok; return; }
    if (SIG_UNITS[word]) { out.form = SIG_UNITS[word]; return; }
    if (SIG_FREQS.includes(word.toUpperCase())) { out.frequency = word.toUpperCase(); return; }
    if (/^q\d+h$/.test(word)) { out.frequency = word.toUpperCase(); return; }
    out.unknown.push(tok);
  });
  if (prnAt >= 0) out.prnReason = tokens.slice(prnAt + 1).join(" ");
  return out;
}

// ---------- drug search: product parsing + filtering ----------
type ScdInfo = {
  rxcui: string;
  name: string;
  tty: "SCD" | "SBD";
  combo: boolean;
  ingNames: string[];
  strengths: number[];
  perMl: number | null;
  totalDose: number | null;
  formKey: string;
  er: boolean;
};

function parseScd(p: { rxcui: string; name: string; tty?: "SCD" | "SBD" }): ScdInfo {
  const name = p.name;
  const tty: "SCD" | "SBD" = p.tty ?? (/\[[^\]]+\]\s*$/.test(name) ? "SBD" : "SCD");
  const lower = name.toLowerCase();
  const withoutBrand = name.replace(/\s*\[[^\]]+\]\s*$/, "").trim();
  const withoutLeadingVol = withoutBrand.replace(/^\d+(?:\.\d+)?\s*ML\s+/i, "");
  const combo = withoutLeadingVol.includes(" / ");
  const ingNames = withoutLeadingVol
    .split(" / ")
    .map((seg) => seg.split(/\d/)[0].trim())
    .filter(Boolean);
  const perMlMatch = name.match(/(\d+(?:\.\d+)?)\s*MG\/ML/i);
  const perMl = perMlMatch ? Number(perMlMatch[1]) : null;
  const volMatch = name.match(/^(\d+(?:\.\d+)?)\s*ML\b/i);
  const totalDose =
    volMatch && perMl != null
      ? Math.round(Number(volMatch[1]) * perMl * 100) / 100
      : null;
  const strengths: number[] = [];
  const hits = name.match(/\d+(?:\.\d+)?\s*(?:MG|MCG|G|%)(?![/A-Z])/gi) ?? [];
  for (const h of hits) strengths.push(Number(h.match(/[\d.]+/)?.[0]));
  let formKey = "tablet";
  if (lower.includes("capsule")) formKey = "capsule";
  else if (
    lower.includes("injector") ||
    lower.includes("syringe") ||
    lower.includes("injection") ||
    lower.includes("injectable")
  )
    formKey = "injection";
  else if (
    lower.includes("suspension") ||
    lower.includes("solution") ||
    lower.includes("syrup") ||
    lower.includes("elixir")
  )
    formKey = "liquid";
  else if (lower.includes("cream")) formKey = "cream";
  else if (lower.includes("ointment")) formKey = "ointment";
  else if (lower.includes("inhaler") || lower.includes("aerosol")) formKey = "inhaler";
  else if (lower.includes("ophthalmic")) formKey = "drops";
  const er = lower.includes("extended release") || /^\d+\s*hr\b/i.test(name);
  return { rxcui: p.rxcui, name, tty, combo, ingNames, strengths, perMl, totalDose, formKey, er };
}

function strengthMatches(info: ScdInfo, q: DrugQuery): boolean {
  if (q.pair) {
    const [a, b] = q.pair;
    if (info.strengths.length >= 2) return info.strengths[0] === a && info.strengths[1] === b;
    if (info.perMl != null) return Math.abs(info.perMl - a / b) < 0.01;
    return false;
  }
  if (q.strength != null) {
    if (info.strengths[0] === q.strength) return true;
    if (info.combo && info.strengths.includes(q.strength)) return true;
    if (info.totalDose != null && Math.abs(info.totalDose - q.strength) < 0.01) return true;
    if (info.perMl != null) return info.perMl === q.strength || info.perMl * 5 === q.strength;
    return false;
  }
  return true;
}

const FORM_ORDER: Record<string, number> = {
  tablet: 0,
  capsule: 1,
  injection: 2,
  inhaler: 3,
  drops: 4,
  cream: 5,
  ointment: 5,
  liquid: 6,
};

function isPenProduct(name: string): boolean {
  return /auto-injector|pen injector|prefilled syringe/i.test(name);
}

function isPowderOrRareSolution(name: string): boolean {
  return /\b(powder|granules|suspension|solution|elixir|syrup|paste|suspension)\b/i.test(name);
}

function filterProducts(
  products: { rxcui: string; name: string; tty?: "SCD" | "SBD" }[],
  q: DrugQuery
) {
  const all = products.map(parseScd);
  const keep = (i: ScdInfo) =>
    strengthMatches(i, q) && (!q.form || i.formKey === q.form);

  const formRank = (i: ScdInfo): number => {
    if (i.formKey === "tablet") return 0;
    if (i.formKey === "capsule") return 1;
    if (isPenProduct(i.name)) return 2;
    if (i.formKey === "injection") return 3;
    if (isPowderOrRareSolution(i.name)) return 7;
    return FORM_ORDER[i.formKey] ?? 6;
  };

  const sortFn = (a: ScdInfo, b: ScdInfo) =>
    // Generics (SCD) strictly above brands (SBD)
    (a.tty === "SCD" ? 0 : 1) - (b.tty === "SCD" ? 0 : 1) ||
    formRank(a) - formRank(b) ||
    Number(a.er) - Number(b.er) ||
    (a.strengths[0] ?? a.totalDose ?? 0) - (b.strengths[0] ?? b.totalDose ?? 0);

  const allSingles = all.filter((i) => !i.combo && keep(i)).sort(sortFn);
  const allCombos = all.filter((i) => i.combo && keep(i)).sort(sortFn);

  // Cap total displayed results to 12 while keeping combinations visible at the bottom
  const MAX_TOTAL = 12;
  const comboReserve = allCombos.length > 0 ? Math.min(allCombos.length, 4) : 0;
  const singles = allSingles.slice(0, MAX_TOTAL - comboReserve);
  const combos = allCombos.slice(0, MAX_TOTAL - singles.length);

  const available = [
    ...new Set(
      all
        .filter((i) => !i.combo && (i.strengths.length > 0 || i.totalDose != null))
        .map((i) => i.strengths[0] ?? i.totalDose!)
    ),
  ].sort((a, b) => a - b);
  return { singles, combos, available };
}

function isNkdaA(a: any): boolean {
  const codings = a?.code?.coding ?? [];
  if (codings.some((c: any) => c?.code === "409137002" || c?.code === "716186003")) return true;
  const text = (a?.code?.text ?? codings[0]?.display ?? "").toLowerCase();
  return text.includes("no known allerg");
}

function todayLocal(): string {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

function fmtDob(iso?: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${m}/${d}/${y}`;
}

function doseUnit(name: string): string {
  const n = name.toLowerCase();
  if (/injector|pen\b|syringe/.test(n)) return "pens";
  if (/capsule/.test(n)) return "capsules";
  if (/tablet/.test(n)) return "tablets";
  if (/solution|suspension|syrup|elixir/.test(n)) return "mL";
  if (/patch/.test(n)) return "patches";
  return "units";
}

function allergyLabelA(a: any): string {
  return a?.code?.coding?.[0]?.display ?? a?.code?.text ?? "Allergy";
}

function allergyReaction(a: any): string {
  const parts: string[] = [];
  const man = a?.reaction?.[0]?.manifestation?.[0];
  const r = man?.text ?? man?.coding?.[0]?.display;
  if (r) parts.push(r);
    return parts.join(" · ");
}

function OrderInner({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [patient, setPatient] = useState<any>(null);
  const [allergies, setAllergies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<OrderDraft>(EMPTY_DRAFT);

  const [query, setQuery] = useState("");
const [rx, setRx] = useState<any>(null);
const [rxFor, setRxFor] = useState("");
const [picked, setPicked] = useState<ScdInfo | null>(null);
const [listOpen, setListOpen] = useState(false);

const parsed = parseDrugQuery(query);

useEffect(() => {
  const trimmed = query.trim().toLowerCase();
  const drugText = parseDrugQuery(query).drugText;
  if (picked || drugText.length < 3 || trimmed === rxFor) return;
  let cancelled = false;
  const t = setTimeout(() => {
    fetch(
      `/api/rxnorm?q=${encodeURIComponent(drugText)}&full=${encodeURIComponent(trimmed)}`
    )
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setRx(data);
        setRxFor(trimmed);
      })
      .catch(() => {
        if (!cancelled) {
          setRx({ unavailable: true, ingredients: [], products: [], brandIntent: false });
          setRxFor(trimmed);
        }
      });
  }, 300);
  return () => {
    cancelled = true;
    clearTimeout(t);
  };
}, [query, rxFor, picked]);

  const [showPayload, setShowPayload] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideNote, setOverrideNote] = useState("");
  const [ackAllergy, setAckAllergy] = useState(false);
  const [sigText, setSigText] = useState("");
  const [sigUnknown, setSigUnknown] = useState<string[]>([]);
  const [freeform, setFreeform] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [botField, setBotField] = useState("");
  
useEffect(() => {
  setOverrideReason("");
  setOverrideNote("");
}, [draft.rxcui]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [p, ab] = await Promise.all([
          fetch(`/api/fhir/Patient/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch(`/api/fhir/AllergyIntolerance?patient=${id}`).then((r) => (r.ok ? r.json() : { entry: [] })).catch(() => ({ entry: [] })),
        ]);
        if (cancelled) return;
        setPatient(p);
        setAllergies((ab.entry ?? []).map((e: any) => e.resource));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (patient) {
      const fullName = `${patient.name?.[0]?.family ?? ""}, ${patient.name?.[0]?.given?.join(" ") ?? ""}`.trim();
      document.title = `New Order · ${fullName} — RxSchedule`;
    }
  }, [patient]);

  if (loading) return <p className="p-6 opacity-70">Loading…</p>;
  if (!patient) return <p className="p-6 text-red-400">Patient not found.</p>;

  const set = (patch: Partial<OrderDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const pickFrequency = (code: string) => set({ frequency: code, times: FREQ_TIMES[code] ?? [] });
  const applySig = (raw: string) => {
  setSigText(raw);
  const p = parseSig(raw);
  const patch: Partial<OrderDraft> = {};
  if (p.doseQty) patch.doseQty = p.doseQty;
  if (p.form && !picked) patch.form = p.form;
  if (p.prnReason !== undefined) patch.prnReason = p.prnReason;
  if (Object.keys(patch).length) set(patch);
  if (p.frequency) pickFrequency(p.frequency);
  setSigUnknown(p.unknown);
};

const submitOrder = async () => {
  if (botField.trim().length > 0) return;
  setSubmitError("");
  if (allergyHit && !overrideReason) { setSubmitError("This drug matches a documented allergy. Choose an override reason in the alert, or change the drug."); return; }
  if (allergyHit && overrideReason === "Other" && !overrideNote.trim()) { setSubmitError("Type the override reason, or pick one of the listed reasons."); return; }
  if (allergies.length === 0 && !ackAllergy) { setSubmitError("Allergy status is not recorded for this patient. Confirm it with the patient and check the box above."); return; }
  const missing: string[] = [];
  if (!picked) missing.push("a drug — pick one from the search results");
  if (freeform) { if (!draft.customDirections?.trim()) missing.push("directions"); }
  else {
    if (!draft.doseQty) missing.push("a dose quantity");
    if (!draft.frequency) missing.push("a frequency");
  }
  if (!draft.dispenseQty) missing.push("a dispense quantity");
  if (draft.refills === "") missing.push("refills (type 0 if none)");
  if (missing.length) { setSubmitError(`Still needed: ${missing.join(", ")}.`); return; }
  setSubmitting(true);
  try {
    const body: any = buildMedicationRequest(draft, id);
    if (freeform) body.dosageInstruction = [{ text: draft.customDirections, ...(draft.notes ? { patientInstruction: draft.notes } : {}) }];
    else if (draft.notes) body.dosageInstruction[0].patientInstruction = draft.notes;
    if (overrideReason) body.note = [{ text: `Allergy override — ${overrideReason === "Other" ? overrideNote : overrideReason}` }];
    const res = await fetch(`/api/fhir/MedicationRequest`, { method: "POST", headers: { "Content-Type": "application/fhir+json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    if (!res.ok) { setSubmitError(data?.issue?.[0]?.diagnostics ?? `Server said ${res.status}.`); return; }
    setSubmitted(true);
  } catch { setSubmitError("Could not reach the FHIR server."); }
  finally { setSubmitting(false); }
};

  const resetForm = () => {
  setDraft(EMPTY_DRAFT);
  setQuery("");
  setRx(null);
  setRxFor("");
  setPicked(null);
  setListOpen(false);
  setSigText("");
  setSigUnknown([]);
  setFreeform(false);
  setOverrideReason("");
  setOverrideNote("");
  setAckAllergy(false);
  setSubmitError("");
  setSubmitted(false);
  setShowPayload(false);
  setBotField("");
};

  const toggleTime = (t: string) =>
    set({ times: draft.times.includes(t) ? draft.times.filter((x) => x !== t) : [...draft.times, t] });
  const pickForm = (form: string) => {set({ form, route: FORM_ROUTES[form] ?? draft.route });
  clearCoding();
};

const filtered = rx?.products
  ? filterProducts(rx.products, parsed)
  : { singles: [] as ScdInfo[], combos: [] as ScdInfo[], available: [] as number[] };

const distinctIngs = (rx?.ingredients ?? []).filter(
  (ing: any, idx: number, arr: any[]) =>
    arr.findIndex(
      (x: any) => x.name.toLowerCase().split(/\s+/)[0] === ing.name.toLowerCase().split(/\s+/)[0]
    ) === idx
);

function clearCoding() {
  set({ rxcui: undefined, rxDisplay: undefined, rxIngredients: undefined });
  setPicked(null);
}

function chooseIngredient(ing: any) {
  fetch(`/api/rxnorm?ingredient=${ing.rxcui}`)
    .then((r) => r.json())
    .then((data) => setRx({ ingredients: [ing], products: data.products ?? [] }))
    .catch(() => {});
}

function pickProduct(info: ScdInfo) {
  setPicked(info);
  setListOpen(false);
  setQuery(info.name);
  set({
    drugName: info.ingNames.join(" / "),
    strength:
      info.perMl != null && info.strengths.length < 2
        ? `${info.perMl * 5} MG per 5 ML`
        : info.strengths.map((s) => `${s} MG`).join(" / "),
    form: info.formKey,
    route: FORM_ROUTES[info.formKey] ?? draft.route,
    rxcui: info.rxcui,
    rxDisplay: info.name,
    rxIngredients: info.ingNames,
  });
}

const rowBtn = (info: ScdInfo) => (
  <button
    key={info.rxcui}
    type="button"
    className="block w-full px-3.5 py-2 text-left text-sm text-slate-800 transition-colors hover:bg-mist-50 hover:text-mist-900"
    onClick={() => pickProduct(info)}
  >
    {info.name}
    {info.er ? " · ER" : ""}
  </button>
);

  const realAllergies = allergies.filter((a) => !isNkdaA(a));
  const name = `${patient.name?.[0]?.family ?? ""}, ${patient.name?.[0]?.given?.join(" ") ?? ""}`;
  const inputCls =
    "w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-mist-500 focus:outline-none focus:ring-2 focus:ring-mist-200 disabled:bg-slate-50 disabled:text-slate-400";
  const labelCls = "mb-1.5 block text-xs font-medium text-slate-600";
  const allergyHit = draft.rxIngredients?.length
  ? checkAllergy(draft.rxIngredients, realAllergies)
  : null;

const PER_DAY: Record<string, number> = { QD: 1, QHS: 1, BID: 2, TID: 3, QID: 4, QOD: 0.5, Q4H: 6, Q6H: 4, Q8H: 3, Q12H: 2};
const doseN = Number(draft.doseQty);
const dispN = Number(draft.dispenseQty);
const perDay = PER_DAY[draft.frequency] ?? 0;
const topical = draft.form === "cream" || draft.form === "ointment";
const daysSupply = !freeform && !topical && perDay > 0 && doseN > 0 && dispN > 0 ? dispN / (doseN * perDay) : null;
const wholeDays = daysSupply !== null && Number.isInteger(daysSupply);
const fixLow = daysSupply !== null ? Math.floor(daysSupply) * doseN * perDay : 0;
const fixHigh = daysSupply !== null ? Math.ceil(daysSupply) * doseN * perDay : 0;
const qwDoses = draft.frequency === "QW" && doseN > 0 && dispN > 0 ? dispN / doseN : null;
const unitWord = picked ? doseUnit(picked.name) : "";
const isPen = (draft.rxDisplay ?? "").toLowerCase().includes("pen injector");
const pens = isPen && dispN > 0 ? dispN / 3 : null;
const allergyRuleMet =
  !(allergies.length === 0 && !ackAllergy) &&
  !(allergyHit && (!overrideReason || (overrideReason === "Other" && !overrideNote.trim())));
const canSubmit = allergyRuleMet && !submitting;

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6">
        <Link
          href={`/patients/${id}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 no-underline transition-colors hover:text-mist-700"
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
          Back to chart
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-mist-900">
          New order
        </h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-600">
          <span className="font-medium text-slate-800">{name}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums text-slate-700">
            DOB {fmtDob(patient.birthDate)}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums text-slate-700">
            Order date {fmtDob(todayLocal())}
          </span>
        </p>
        {realAllergies.length > 0 ? (
          <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50/75 px-3.5 py-2.5 text-sm text-rose-900">
            <strong className="font-semibold">⚠ Allergies:</strong>{" "}
            {realAllergies.map((a) => allergyLabelA(a)).join(", ")}
          </p>
        ) : allergies.length > 0 ? (
          <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700">
            ✓ No known allergies — documented
          </p>
        ) : (
          <p className="mt-4 rounded-lg border border-dashed border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            ⚠ Allergies not recorded — verify before prescribing
          </p>
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Left column: Medication, Dispense & Supply, Directions */}
        <div className="space-y-5 lg:col-span-7">
          {/* Medication */}
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6">
            <h2 className="text-base font-semibold tracking-tight text-mist-900">
              Medication {picked && <span className="ml-1 text-emerald-600">✓</span>}
            </h2>
            <div className="mt-4 space-y-4">
              <div className="relative">
                <label className={labelCls}>Medication</label>
                <input
                  className={inputCls}
                  value={query}
                  placeholder="Start typing a drug name — e.g. amox 500"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setListOpen(true);
                    clearCoding();
                  }}
                  onFocus={() => setListOpen(true)}
                />
                {query.trim() && !picked && (
                  <p className="mt-1.5 text-xs text-slate-500">
                    Drug: {parsed.drugText || "—"}
                    {parsed.strength != null && ` · Strength: ${parsed.strength}`}
                    {parsed.pair && ` · Combo strength: ${parsed.pair[0]}/${parsed.pair[1]}`}
                    {parsed.form && ` · Form: ${parsed.form}`}
                  </p>
                )}
                {listOpen && !picked && rx && rxFor === query.trim().toLowerCase() && (
                  <div className="absolute z-10 mt-1.5 max-h-80 w-full overflow-auto rounded-lg border border-slate-200 bg-white text-slate-900 shadow-lg ring-1 ring-slate-900/5">
                    {rx.unavailable ? (
                      <p className="px-3.5 py-2.5 text-sm text-slate-600">
                        RxNorm unavailable — keep typing to use free text.
                      </p>
                    ) : filtered.singles.length === 0 && filtered.combos.length === 0 && distinctIngs.length > 1 ? (
                      <>
                        <p className="border-b border-slate-100 bg-mist-50/70 px-3.5 py-2 text-xs font-medium text-slate-600">
                          More than one drug matches — pick the drug first:
                        </p>
                        {distinctIngs.map((ing: any) => (
                          <button
                            key={ing.rxcui}
                            type="button"
                            className="block w-full px-3.5 py-2 text-left text-sm text-slate-800 transition-colors hover:bg-mist-50 hover:text-mist-900"
                            onClick={() => chooseIngredient(ing)}
                          >
                            {ing.name}
                          </button>
                        ))}
                      </>
                    ) : filtered.singles.length === 0 && filtered.combos.length === 0 ? (
                      <p className="px-3.5 py-2.5 text-sm text-slate-600">
                        {filtered.available.length === 0 ? (
                          <>No drug matches &quot;{parsed.drugText}&quot; — keep typing, or try the full drug name.</>
                        ) : (
                          <>
                            No {parsed.drugText} products match that strength.
                            {filtered.available.length > 0 && (
                              <> Available strengths: {filtered.available.join(", ")}</>
                            )}
                          </>
                        )}
                      </p>
                    ) : (
                      <>
                        {filtered.singles.map(rowBtn)}
                        {filtered.combos.length > 0 && (
                          <>
                            <p className="border-t border-slate-100 bg-mist-50/60 px-3.5 py-1.5 text-xs font-medium text-slate-500">
                              Combination products
                            </p>
                            {filtered.combos.map(rowBtn)}
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="sm:max-w-sm">
                <label className={labelCls}>DAW</label>
                <select
                  className={inputCls}
                  value={draft.daw}
                  onChange={(e) => set({ daw: e.target.value })}
                >
                  <option value="0">0 — substitution allowed</option>
                  <option value="1">1 — dispense as written</option>
                  <option value="2">2 — patient requested brand</option>
                </select>
              </div>

              {picked && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-4 py-3">
                  <p className="text-sm font-medium text-emerald-900">{draft.rxDisplay} ✓</p>
                  <p className="mt-0.5 text-xs tabular-nums text-emerald-700">
                    RxNorm code {draft.rxcui}
                  </p>
                </div>
              )}

              {allergyHit && (
                <div
                  className={
                    allergyHit.level === "advisory"
                      ? "mt-4 rounded-xl border border-amber-200 bg-amber-50/75 p-4"
                      : "mt-4 rounded-xl border border-rose-200 bg-rose-50/75 p-4"
                  }
                >
                  <p
                    className={
                      allergyHit.level === "advisory"
                        ? "text-sm font-semibold text-amber-950"
                        : "text-sm font-semibold text-rose-900"
                    }
                  >
                    {allergyHit.level === "advisory"
                      ? "⚠ CROSS-REACTIVITY ADVISORY"
                      : "⚠ ALLERGY ALERT"}{" "}
                    — {allergyLabelA(allergyHit.allergy)}
                    {allergyReaction(allergyHit.allergy)
                      ? ` (${allergyReaction(allergyHit.allergy)})`
                      : ""}
                  </p>
                  <p
                    className={
                      allergyHit.level === "advisory"
                        ? "mt-0.5 text-xs text-amber-800"
                        : "mt-0.5 text-xs text-rose-700"
                    }
                  >
                    {allergyHit.reason} —{" "}
                    {allergyHit.ingredient.charAt(0).toUpperCase() +
                      allergyHit.ingredient.slice(1)}
                  </p>
                  <div className="mt-3 space-y-2">
                    <p
                      className={
                        allergyHit.level === "advisory"
                          ? "text-xs font-medium text-amber-900"
                          : "text-xs font-medium text-rose-800"
                      }
                    >
                      Override — choose a reason:
                    </p>
                    {[
                      "Side effect, not a true allergy — confirmed with patient",
                      "Patient has taken this drug successfully before",
                      "Other",
                    ].map((r) => (
                      <label
                        key={r}
                        className={
                          allergyHit.level === "advisory"
                            ? "flex cursor-pointer items-center gap-2.5 rounded-lg border border-amber-200/80 bg-white/85 px-3 py-2 text-xs text-slate-800 transition-colors hover:bg-white"
                            : "flex cursor-pointer items-center gap-2.5 rounded-lg border border-rose-200/70 bg-white/85 px-3 py-2 text-xs text-slate-800 transition-colors hover:bg-white"
                        }
                      >
                        <input
                          type="radio"
                          name="overrideReason"
                          checked={overrideReason === r}
                          onChange={() => setOverrideReason(r)}
                          className={
                            allergyHit.level === "advisory"
                              ? "accent-amber-600"
                              : "accent-rose-600"
                          }
                        />
                        {r}
                      </label>
                    ))}
                    {overrideReason === "Other" && (
                      <input
                        className={
                          allergyHit.level === "advisory"
                            ? "mt-2 w-full rounded-lg border border-amber-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-200/50"
                            : "mt-2 w-full rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-200/50"
                        }
                        value={overrideNote}
                        onChange={(e) => setOverrideNote(e.target.value)}
                        placeholder="Type the override reason"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Dispense & Supply */}
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6">
            <h2 className="text-base font-semibold tracking-tight text-mist-900">
              Dispense &amp; Supply {draft.dispenseQty && <span className="ml-1 text-emerald-600">✓</span>}
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Dispense quantity</label>
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <input
                      className={`${inputCls} tabular-nums`}
                      value={draft.dispenseQty}
                      placeholder="Total for the bottle"
                      onChange={(e) => set({ dispenseQty: e.target.value })}
                    />
                  </div>
                  <span className="shrink-0 text-sm text-slate-500">{unitWord}</span>
                </div>
              </div>
              <div>
                <label className={labelCls}>Refills</label>
                <input
                  className={`${inputCls} tabular-nums`}
                  value={draft.refills}
                  onChange={(e) => set({ refills: e.target.value })}
                  placeholder="Type 0 if none"
                />
              </div>
            </div>

            {daysSupply !== null &&
              (wholeDays ? (
                <p className="mt-3 text-sm font-medium tabular-nums text-emerald-700">
                  = {daysSupply} days supply ✓
                </p>
              ) : daysSupply <= 14 ? (
                <p className="mt-3 text-sm tabular-nums text-slate-600">
                  = {daysSupply.toFixed(1)} days supply at this rate. Round to{" "}
                  <button
                    type="button"
                    className="font-medium text-mist-700 underline underline-offset-2 hover:text-mist-900"
                    onClick={() => set({ dispenseQty: String(fixLow) })}
                  >
                    {fixLow} ({Math.floor(daysSupply)} days)
                  </button>{" "}
                  or{" "}
                  <button
                    type="button"
                    className="font-medium text-mist-700 underline underline-offset-2 hover:text-mist-900"
                    onClick={() => set({ dispenseQty: String(fixHigh) })}
                  >
                    {fixHigh} ({Math.ceil(daysSupply)} days)
                  </button>{" "}
                  if you want whole days.
                </p>
              ) : (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm tabular-nums text-amber-800">
                  {dispN} {unitWord} at {doseN * perDay} per day = {daysSupply.toFixed(1)} days — not whole days. Use{" "}
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2 hover:text-amber-950"
                    onClick={() => set({ dispenseQty: String(fixLow) })}
                  >
                    {fixLow} ({Math.floor(daysSupply)} days)
                  </button>{" "}
                  or{" "}
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2 hover:text-amber-950"
                    onClick={() => set({ dispenseQty: String(fixHigh) })}
                  >
                    {fixHigh} ({Math.ceil(daysSupply)} days)
                  </button>
                </p>
              ))}
            {qwDoses !== null && (
              <p className="mt-3 text-sm font-medium tabular-nums text-emerald-700">
                = {qwDoses} weekly doses ({qwDoses} weeks)
              </p>
            )}
            {pens !== null &&
              (Number.isInteger(pens) ? (
                <p className="mt-3 text-sm tabular-nums text-slate-600">
                  ({dispN} mL = {pens} pens
                  {pens % 5 === 0 ? ` = ${pens / 5} pack${pens === 5 ? "" : "s"}` : ""})
                </p>
              ) : (
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm tabular-nums text-amber-800">
                  Pens are 3 mL each — use {Math.floor(pens) * 3} mL ({Math.floor(pens)} pens) or{" "}
                  {Math.ceil(pens) * 3} mL ({Math.ceil(pens)} pens)
                </p>
              ))}
          </section>

          {/* Patient Directions (Sig) */}
          <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-6">
            <h2 className="text-base font-semibold tracking-tight text-mist-900">
              Patient Directions (Sig){" "}
              {(freeform ? !!draft.customDirections?.trim() : !!draft.frequency) && (
                <span className="ml-1 text-emerald-600">✓</span>
              )}
            </h2>

            <div className="mt-4 space-y-5">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-600">Sig</label>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFreeform(false)}
                      className={`rounded-lg border px-3 py-1 text-xs transition-colors ${
                        !freeform
                          ? "border-mist-600 bg-mist-600 font-semibold text-white shadow-xs"
                          : "border-slate-200 bg-slate-50/70 font-medium text-slate-700 hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
                      }`}
                    >
                      Structured
                    </button>
                    <button
                      type="button"
                      onClick={() => setFreeform(true)}
                      className={`rounded-lg border px-3 py-1 text-xs transition-colors ${
                        freeform
                          ? "border-mist-600 bg-mist-600 font-semibold text-white shadow-xs"
                          : "border-slate-200 bg-slate-50/70 font-medium text-slate-700 hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
                      }`}
                    >
                      Freeform
                    </button>
                  </div>
                </div>
                <input
                  className={inputCls}
                  value={sigText}
                  disabled={freeform}
                  placeholder="e.g. 1 cap tid — or tap the helpers below"
                  onChange={(e) => applySig(e.target.value)}
                />
                {picked && (
                  <p className="mt-1.5 text-xs text-slate-500">
                    Reads as:{" "}
                    {[
                      draft.doseQty,
                      draft.form,
                      draft.frequency === "PRN" ? `PRN ${draft.prnReason}`.trim() : draft.frequency,
                    ]
                      .filter(Boolean)
                      .join(" ") || "—"}
                  </p>
                )}
                {sigUnknown.length > 0 && (
                  <p className="mt-1 text-xs font-medium text-amber-700">
                    Didn&apos;t understand: {sigUnknown.join(", ")}
                  </p>
                )}
              </div>

              {freeform && (
                <div>
                  <label className={labelCls}>
                    Custom directions — printed on the label exactly as typed
                  </label>
                  <textarea
                    className={inputCls}
                    rows={3}
                    value={draft.customDirections ?? ""}
                    placeholder="e.g. Apply a pea-sized amount to the affected area twice daily"
                    onChange={(e) => set({ customDirections: e.target.value })}
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    While Freeform is on, the label uses this text and the structured helpers are ignored.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Take (quantity per dose)</label>
                  <input
                    className={`${inputCls} tabular-nums`}
                    value={draft.doseQty}
                    onChange={(e) => set({ doseQty: e.target.value })}
                  />
                </div>
                <div>
                  <label className={labelCls}>Route</label>
                  <input
                    className={inputCls}
                    value={draft.route}
                    onChange={(e) => set({ route: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="block text-xs font-medium text-slate-600">Frequency</span>
                  {draft.frequency && (
                    <span className="text-xs text-slate-500">
                      {{
                        QD: "Once daily",
                        QAM: "Every morning",
                        BID: "Twice daily",
                        TID: "Three times daily",
                        QID: "Four times daily",
                        QHS: "At bedtime",
                        Q4H: "Every 4 hours",
                        Q6H: "Every 6 hours",
                        Q8H: "Every 8 hours",
                        Q12H: "Every 12 hours",
                        PRN: "As needed",
                        ONCE: "Single dose",
                        QOD: "Every other day",
                        QW: "Once weekly",
                      }[draft.frequency] ??
                        (/^Q(\d+)H$/.test(draft.frequency)
                          ? `Every ${draft.frequency.slice(1, -1)} hours`
                          : draft.frequency)}
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {(
                    [
                      ["Daily", ["QD", "BID", "TID", "QID", "QHS"]],
                      ["Hourly", ["Q4H", "Q6H", "Q8H", "Q12H"]],
                      ["Other", ["PRN", "ONCE", "QOD", "QW"]],
                    ] as const
                  ).map(([group, codes]) => (
                    <div key={group} className="flex items-center gap-2.5">
                      <span className="w-16 shrink-0 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                        {group}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {codes.map((code) => (
                          <button
                            key={code}
                            type="button"
                            onClick={() => pickFrequency(code)}
                            className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                              draft.frequency === code
                                ? "border-mist-600 bg-mist-600 font-semibold text-white shadow-xs"
                                : "border-slate-200 bg-slate-50/70 font-medium text-slate-700 hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
                            }`}
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {draft.frequency !== "PRN" &&
                draft.frequency !== "ONCE" &&
                draft.frequency !== "" &&
                !/^Q\d+H$/.test(draft.frequency) && (
                  <div>
                    <span className={labelCls}>Times of day</span>
                    <div className="flex flex-wrap gap-2">
                      {Object.keys(TIME_PHRASES).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleTime(t)}
                          className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                            draft.times.includes(t)
                              ? "border-mist-600 bg-mist-600 font-semibold text-white shadow-xs"
                              : "border-slate-200 bg-slate-50/70 font-medium text-slate-700 hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {draft.frequency === "PRN" && (
                <div>
                  <label className={labelCls}>As needed for</label>
                  <input
                    className={inputCls}
                    value={draft.prnReason}
                    onChange={(e) => set({ prnReason: e.target.value })}
                    placeholder="e.g. pain"
                  />
                </div>
              )}

              <div>
                <label className={labelCls}>Meal timing</label>
                <div className="flex flex-wrap gap-2">
                  {[
                    ["", "None"],
                    ["with meals", "With meals"],
                    ["before meals", "Before meals"],
                    ["on an empty stomach", "On an empty stomach"],
                  ].map(([value, label]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => set({ modifier: value })}
                      className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                        (draft.modifier ?? "") === value
                          ? "border-mist-600 bg-mist-600 font-semibold text-white shadow-xs"
                          : "border-slate-200 bg-slate-50/70 font-medium text-slate-700 hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>Notes for the patient</label>
                <input
                  className={inputCls}
                  value={draft.notes}
                  onChange={(e) => set({ notes: e.target.value })}
                  placeholder="e.g. Take with food"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Right column: Sticky Pharmacy Label Preview + Submit CTA + FHIR Inspector */}
        <aside className="space-y-4 self-start lg:sticky lg:top-6 lg:col-span-5">
          <div className="overflow-hidden rounded-xl border-2 border-mist-200 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.06)]">
            <div className="flex items-center justify-between border-b border-mist-200/80 bg-mist-50 px-5 py-3">
              <p className="text-[11px] font-bold uppercase tracking-widest text-mist-800">
                Pharmacy label preview
              </p>
              <p className="text-xs tabular-nums text-slate-600">
                Written: {fmtDob(todayLocal())}
              </p>
            </div>
            <div className="space-y-3 p-5 text-slate-900">
              <div className="border-b border-slate-100 pb-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Patient
                </p>
                <p className="mt-0.5 text-base font-semibold text-mist-900">
                  {patient.name?.[0]?.family}, {patient.name?.[0]?.given?.join(" ")}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Medication
                </p>
                <p className="mt-0.5 text-sm font-semibold text-slate-900">
                  {(draft.rxDisplay ?? `${draft.drugName} ${draft.strength}`.trim()) || (
                    <span className="font-normal text-slate-400">No medication selected</span>
                  )}
                </p>
              </div>

              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Directions
                </p>
                <p className="mt-1 rounded-lg border border-slate-200/90 bg-slate-50/80 px-3.5 py-2.5 text-[15px] font-medium leading-relaxed text-slate-900">
                  {freeform && draft.customDirections?.trim()
                    ? draft.customDirections
                    : sigPreview(draft)}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs tabular-nums">
                <div className="rounded-lg bg-mist-50/60 px-3 py-2">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Quantity
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold text-mist-900">
                    {draft.dispenseQty || "—"} {unitWord}
                  </span>
                </div>
                <div className="rounded-lg bg-mist-50/60 px-3 py-2">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Refills
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold text-mist-900">
                    {draft.refills === "" ? "—" : draft.refills}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {submitted ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <p className="text-sm font-semibold text-emerald-900">Order placed ✓</p>
              <div className="mt-2.5 flex flex-col gap-2.5">
                <Link
                  href={`/patients/${id}`}
                  className="text-sm font-medium text-mist-700 no-underline transition-colors hover:text-mist-900"
                >
                  Back to chart to see it in the medication list →
                </Link>
                <button
                  type="button"
                  onClick={resetForm}
                  className="w-fit rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-mist-300 hover:bg-mist-50"
                >
                  Place another order
                </button>
              </div>
            </div>
          ) : (
            <div>
              <input
                type="text"
                name="website"
                value={botField}
                onChange={(e) => setBotField(e.target.value)}
                aria-hidden="true"
                tabIndex={-1}
                autoComplete="off"
                className="sr-only"
              />
              {allergies.length === 0 && (
                <label className="mb-3 flex cursor-pointer items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-950">
                  <input
                    type="checkbox"
                    checked={ackAllergy}
                    onChange={(e) => setAckAllergy(e.target.checked)}
                    className="accent-mist-600"
                  />
                  Allergy status confirmed with patient (none recorded on chart)
                </label>
              )}
              <button
                type="button"
                disabled={!canSubmit}
                onClick={submitOrder}
                className="w-full rounded-xl bg-mist-600 px-5 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-mist-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "Placing order…" : "Submit order"}
              </button>
              {submitError && (
                <p className="mt-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                  {submitError}
                </p>
              )}
            </div>
          )}

          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowPayload((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-mist-300 hover:bg-mist-50 hover:text-mist-900"
            >
              <span aria-hidden="true" className="font-mono text-[11px] text-slate-400">
                &lt;/&gt;
              </span>
              {showPayload ? "Hide FHIR payload" : "Inspect FHIR payload"}
            </button>

            {showPayload && (
              <pre className="mt-3 max-h-96 overflow-auto rounded-xl border border-slate-200/90 bg-white p-4 font-mono text-xs text-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                {JSON.stringify(buildMedicationRequest(draft, id), null, 2)}
              </pre>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-6 opacity-70">Loading…</p>}>
      <OrderInner params={params} />
    </Suspense>
  );
}

