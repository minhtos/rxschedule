// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRes = Record<string, any>;

export type AllergyConflict = {
  level: "high" | "advisory";
  allergen: string;
  reason: string;
};

export const ALLERGY_CLASSES: Record<string, string[]> = {
  penicillin: [
    "penicillin",
    "amoxicillin",
    "ampicillin",
    "augmentin",
    "piperacillin",
    "nafcillin",
    "dicloxacillin",
    "oxacillin",
  ],
  cephalosporin: [
    "cephalexin",
    "cefazolin",
    "cefdinir",
    "ceftriaxone",
    "cefuroxime",
    "cefpodoxime",
    "cefadroxil",
    "cefaclor",
    "cefepime",
  ],
  sulfonamide: [
    "sulfamethoxazole",
    "trimethoprim-sulfamethoxazole",
    "bactrim",
    "septra",
    "sulfadiazine",
    "sulfasalazine",
    "sulfisoxazole",
    "dapsone",
  ],
};

const R1_SIDE_CHAIN_CEPHALOSPORINS = [
  "cephalexin",
  "cefadroxil",
  "cefaclor",
  "cefprozil",
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWord(text: string, term: string): boolean {
  if (!text || !term) return false;
  return new RegExp(`\\b${escapeRegExp(term)}\\b`, "i").test(text);
}

function stripSulfate(text: string): string {
  return text.replace(/\bsulfates?\b/gi, "").trim();
}

export function allergyNames(a: AnyRes): string[] {
  const out: string[] = [];
  const text = (a?.code?.text ?? "").trim();
  if (text) out.push(text);
  for (const c of a?.code?.coding ?? []) {
    if (c?.display) out.push(String(c.display).trim());
  }
  return out;
}

export function allergyConflict(
  allergyText: string,
  drugName: string
): AllergyConflict | null {
  const allergen = allergyText.trim();
  const a = allergen.toLowerCase();
  const d = stripSulfate(drugName.trim().toLowerCase());
  if (!a || !d) return null;

  const isPenAllergy =
    hasWord(a, "penicillin") ||
    hasWord(a, "penicillins") ||
    ALLERGY_CLASSES.penicillin.some((m) => hasWord(a, m));
  const isPenDrug = ALLERGY_CLASSES.penicillin.some((m) => hasWord(d, m));
  if (isPenAllergy && isPenDrug) {
    return {
      level: "high",
      allergen,
      reason: "Same-class beta-lactam (penicillin)",
    };
  }

  const isCephAllergy =
    hasWord(a, "cephalosporin") ||
    hasWord(a, "cephalosporins") ||
    ALLERGY_CLASSES.cephalosporin.some((m) => hasWord(a, m));
  const isCephDrug = ALLERGY_CLASSES.cephalosporin.some((m) => hasWord(d, m));
  if (isCephAllergy && isCephDrug) {
    return {
      level: "high",
      allergen,
      reason: "Same-class beta-lactam (cephalosporin)",
    };
  }

  const isSulfaAllergy =
    hasWord(a, "sulfa") ||
    hasWord(a, "sulfonamide") ||
    hasWord(a, "sulfonamides") ||
    ALLERGY_CLASSES.sulfonamide.some((m) => hasWord(a, m));
  const isSulfaDrug = ALLERGY_CLASSES.sulfonamide.some((m) => hasWord(d, m));
  if (isSulfaAllergy && isSulfaDrug) {
    return {
      level: "high",
      allergen,
      reason: "Sulfonamide class match",
    };
  }

  // Direct word-boundary allergen match (never matches sulfa against sulfate)
  if (!isSulfaAllergy && (hasWord(d, a) || hasWord(a, d))) {
    return {
      level: "high",
      allergen,
      reason: "Direct allergen match",
    };
  }

  // Tier 2: Penicillin allergy + R1 side-chain similar cephalosporins
  const isR1CephDrug = R1_SIDE_CHAIN_CEPHALOSPORINS.some((m) => hasWord(d, m));
  if (isPenAllergy && isR1CephDrug) {
    return {
      level: "advisory",
      allergen,
      reason:
        "Cross-reactivity advisory: shares R1 side chain with aminopenicillins",
    };
  }

  return null;
}

export function isActiveConfirmedAllergy(a: AnyRes): boolean {
  const clinical = a?.clinicalStatus?.coding?.[0]?.code;
  if (clinical && clinical !== "active") return false;
  const verification = a?.verificationStatus?.coding?.[0]?.code;
  if (verification === "refuted" || verification === "entered-in-error") return false;
  return true;
}

export function checkAllergy(ingNames: string[], allergies: AnyRes[]) {
  let advisoryHit: {
    allergy: AnyRes;
    ingredient: string;
    level: "high" | "advisory";
    allergen: string;
    reason: string;
    via: string;
  } | null = null;

  for (const a of allergies) {
    if (!isActiveConfirmedAllergy(a)) continue;
    const names = allergyNames(a);
    const displayAllergen =
      a?.code?.coding?.[0]?.display ?? a?.code?.text ?? names[0] ?? "Allergy";
    for (const ing of ingNames) {
      for (const n of names) {
        const hit = allergyConflict(n, ing);
        if (!hit) continue;
        const result = {
          allergy: a,
          ingredient: ing.toLowerCase(),
          level: hit.level,
          allergen: displayAllergen,
          reason: hit.reason,
          via: hit.reason,
        };
        if (hit.level === "high") return result;
        if (!advisoryHit) advisoryHit = result;
      }
    }
  }
  return advisoryHit;
}

export function findMedAllergyConflict(
  drugName: string,
  allergies: AnyRes[]
): AllergyConflict | null {
  let advisory: AllergyConflict | null = null;
  for (const a of allergies) {
    if (!isActiveConfirmedAllergy(a)) continue;
    const names = allergyNames(a);
    const displayAllergen =
      a?.code?.coding?.[0]?.display ?? a?.code?.text ?? names[0] ?? "Allergy";
    for (const n of names) {
      const hit = allergyConflict(n, drugName);
      if (!hit) continue;
      const result: AllergyConflict = {
        level: hit.level,
        allergen: displayAllergen,
        reason: hit.reason,
      };
      if (hit.level === "high") return result;
      if (!advisory) advisory = result;
    }
  }
  return advisory;
}
