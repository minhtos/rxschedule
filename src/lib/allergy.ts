// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRes = Record<string, any>;

export const ALLERGY_CLASSES: Record<string, string[]> = {
  penicillin: [
    "penicillin",
    "amoxicillin",
    "ampicillin",
    "dicloxacillin",
    "nafcillin",
    "oxacillin",
    "piperacillin",
  ],
  cephalosporin: [
    "cephalexin",
    "cefazolin",
    "ceftriaxone",
    "cefuroxime",
    "cefdinir",
    "cefepime",
  ],
  sulfonamide: [
    "sulfa",
    "sulfonamide",
    "sulfamethoxazole",
    "sulfasalazine",
    "sulfadiazine",
  ],
};

export function allergyNames(a: AnyRes): string[] {
  const out: string[] = [];
  const text = (a?.code?.text ?? "").toLowerCase();
  if (text) out.push(text);
  for (const c of a?.code?.coding ?? []) {
    if (c?.display) out.push(String(c.display).toLowerCase());
  }
  return out;
}

export function allergyConflict(allergyText: string, drugName: string): boolean {
  const a = allergyText.trim().toLowerCase();
  const d = drugName.trim().toLowerCase();
  if (!a || !d) return false;
  if (a.includes(d) || d.includes(a)) return true;

  for (const [cls, members] of Object.entries(ALLERGY_CLASSES)) {
    const allergenInClass =
      a.includes(cls) || members.some((m) => a.includes(m) || m.includes(a));
    const drugInClass =
      d.includes(cls) || members.some((m) => d.includes(m));
    if (allergenInClass && drugInClass) return true;
  }
  return false;
}

export function checkAllergy(ingNames: string[], allergies: AnyRes[]) {
  const ings = ingNames.map((s) => s.toLowerCase());
  for (const a of allergies) {
    const names = allergyNames(a);
    for (const ing of ings) {
      if (names.some((n) => n.includes(ing) || ing.includes(n))) {
        return { allergy: a, ingredient: ing, via: "name match" };
      }
      for (const [cls, members] of Object.entries(ALLERGY_CLASSES)) {
        const allergenInClass =
          names.some((n) => n.includes(cls)) ||
          names.some((n) => members.some((m) => n.includes(m) || m.includes(n)));
        const drugInClass = members.some((m) => ing.includes(m) || m.includes(ing));
        if (allergenInClass && drugInClass) {
          return { allergy: a, ingredient: ing, via: `${cls} class` };
        }
      }
    }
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

export function findMedAllergyConflict(
  drugName: string,
  allergies: AnyRes[]
): string | null {
  for (const a of allergies) {
    if (!isActiveConfirmedAllergy(a)) continue;
    const names = allergyNames(a);
    if (names.some((n) => allergyConflict(n, drugName))) {
      return a?.code?.coding?.[0]?.display ?? a?.code?.text ?? "Allergy";
    }
  }
  return null;
}
