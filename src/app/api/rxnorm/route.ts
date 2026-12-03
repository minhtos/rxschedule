// Server-side RxNorm lookup (NLM RxNav). No key needed.
// Modes:
//   ?q=ceph&full=ceph+500 -> prescribable SCD (generic) and SBD (brand) products
//   ?ingredient=723       -> products for one chosen ingredient

const BASE = "https://rxnav.nlm.nih.gov/REST";
const CT = "https://clinicaltables.nlm.nih.gov/api/rxterms/v3/search";

type RxProduct = {
  rxcui: string;
  name: string;
  tty: "SCD" | "SBD";
};

type CacheEntry = {
  products: RxProduct[];
  ingredients: { rxcui: string; name: string }[];
  brandIntent: boolean;
};

const cache = new Map<string, CacheEntry>();
const prodCache = new Map<string, RxProduct[]>();

// Common pharmacy prefix shorthands -> canonical generic or brand name
const PREFIX_MAP: Record<string, string> = {
  ceph: "cephalexin",
  kefl: "keflex",
  amox: "amoxicillin",
  augm: "augmentin",
  metf: "metformin",
  lisin: "lisinopril",
  ator: "atorvastatin",
  mounj: "mounjaro",
  ozemp: "ozempic",
  wegov: "wegovy",
  zepb: "zepbound",
  azith: "azithromycin",
  losar: "losartan",
  amlod: "amlodipine",
  omep: "omeprazole",
  gabap: "gabapentin",
  sertr: "sertraline",
  levot: "levothyroxine",
  furos: "furosemide",
  metop: "metoprolol",
  predn: "prednisone",
  bactr: "bactrim",
  albut: "albuterol",
  ibupr: "ibuprofen",
  acet: "acetaminophen",
};

const BRAND_TERMS = new Set([
  "mounj",
  "mounjaro",
  "kefl",
  "keflex",
  "augm",
  "augmentin",
  "ozemp",
  "ozempic",
  "wegov",
  "wegovy",
  "zepb",
  "zepbound",
  "bactr",
  "bactrim",
  "septra",
  "lipitor",
  "norvasc",
  "zoloft",
  "synthroid",
  "lasix",
  "tylenol",
  "advil",
  "motrin",
]);

async function getJson(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!res.ok) throw new Error("rxnav " + res.status);
  return res.json();
}

function extractPrescribable(groups: { tty?: string; conceptProperties?: { rxcui?: string; name?: string; tty?: string }[] }[]): RxProduct[] {
  const out: RxProduct[] = [];
  for (const g of groups ?? []) {
    for (const p of g.conceptProperties ?? []) {
      const tty = p.tty ?? g.tty;
      if ((tty === "SCD" || tty === "SBD") && p.rxcui && p.name) {
        out.push({ rxcui: p.rxcui, name: p.name, tty });
      }
    }
  }
  return out;
}

async function drugsByName(name: string): Promise<RxProduct[]> {
  const key = "drugs:" + name.toLowerCase();
  if (prodCache.has(key)) return prodCache.get(key)!;
  try {
    const data = await getJson(
      `${BASE}/drugs.json?name=${encodeURIComponent(name)}`
    );
    const groups = data?.drugGroup?.conceptGroup ?? [];
    const products = extractPrescribable(groups);
    prodCache.set(key, products);
    return products;
  } catch {
    return [];
  }
}

async function productsForRxcui(rxcui: string): Promise<RxProduct[]> {
  const key = "rel:" + rxcui;
  if (prodCache.has(key)) return prodCache.get(key)!;
  try {
    const data = await getJson(
      `${BASE}/rxcui/${rxcui}/related.json?tty=SCD+SBD`
    );
    const groups = data?.relatedGroup?.conceptGroup ?? [];
    const products = extractPrescribable(groups);
    prodCache.set(key, products);
    return products;
  } catch {
    return [];
  }
}

// Clinical Tables autocomplete: substring matching. Returns [count, [names], ...]
async function ctNames(q: string): Promise<string[]> {
  try {
    const data = await getJson(`${CT}?terms=${encodeURIComponent(q)}&maxList=7`);
    return (data?.[1] ?? []) as string[];
  } catch {
    return [];
  }
}

function expandPrefix(drugText: string): string {
  const lower = drugText.trim().toLowerCase();
  if (PREFIX_MAP[lower]) return PREFIX_MAP[lower];
  const firstWord = lower.split(/\s+/)[0] ?? "";
  if (PREFIX_MAP[firstWord]) {
    return lower.replace(firstWord, PREFIX_MAP[firstWord]);
  }
  return lower;
}

function cleanCandidateName(raw: string): string {
  return raw
    .replace(/\s*\[[^\]]*\]\s*/g, " ")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesPrefix(name: string, prefixes: string[]): boolean {
  const lower = name.toLowerCase();
  const brandMatch = lower.match(/\[([^\]]+)\]\s*$/);
  const brand = brandMatch ? brandMatch[1].trim() : "";
  const withoutBrand = lower.replace(/\s*\[[^\]]+\]\s*$/, "").trim();
  const segments = withoutBrand.split(" / ").map((seg) =>
    seg
      .trim()
      .replace(/^\d+(?:\.\d+)?\s*(?:hr|ml|actuat)\s+/i, "")
      .trim()
  );

  return prefixes.some(
    (p) =>
      p.length >= 2 &&
      (segments.some((s) => s.startsWith(p)) ||
        (brand !== "" && brand.startsWith(p)))
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ingredient = url.searchParams.get("ingredient");
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const full = (url.searchParams.get("full") ?? q).trim().toLowerCase();

  try {
    if (ingredient) {
      const products = await productsForRxcui(ingredient);
      return Response.json({ products });
    }
    if (q.length < 3) {
      return Response.json({ ingredients: [], products: [], brandIntent: false });
    }

    const cacheKey = `q:${q}|full:${full}`;
    if (cache.has(cacheKey)) {
      return Response.json(cache.get(cacheKey));
    }

    const expandedDrug = expandPrefix(q);
    const expandedFull =
      expandedDrug !== q ? full.replace(q, expandedDrug) : full;
    const firstToken = q.split(/\s+/)[0] ?? "";
    const isShorthandBrand =
      BRAND_TERMS.has(firstToken) || BRAND_TERMS.has(expandedDrug);

    // 1. Run approximateTerm (using full query) + direct drugs.json + Clinical Tables autocomplete in parallel
    const [approxData, directProducts, ctList] = await Promise.all([
      getJson(
        `${BASE}/approximateTerm.json?term=${encodeURIComponent(expandedFull)}&maxEntries=25`
      ).catch(() => null),
      drugsByName(expandedDrug),
      ctNames(expandedDrug),
    ]);

    const rawCandidates: { rxcui?: string; name?: string }[] =
      approxData?.approximateGroup?.candidate ?? [];

    // Collect top 5 distinct candidate names and RxCUIs (skipping raw component noise)
    const candidateNames = new Set<string>();
    const candidateRxcuis: string[] = [];
    const seenRxcui = new Set<string>();

    // Prioritize Clinical Tables prefix matches (e.g. "ceph" -> "Cephalexin")
    for (const rawName of ctList) {
      const base = cleanCandidateName(rawName);
      if (base && !base.includes("/") && candidateNames.size < 5) {
        candidateNames.add(base.toLowerCase());
      }
    }

    for (const c of rawCandidates) {
      if (c.rxcui && !seenRxcui.has(c.rxcui) && candidateRxcuis.length < 5) {
        seenRxcui.add(c.rxcui);
        candidateRxcuis.push(c.rxcui);
      }
      if (c.name && candidateNames.size < 5) {
        const cleaned = cleanCandidateName(c.name);
        // Extract leading drug word(s) before strength digits
        const drugOnly = cleaned.split(/\s+\d/)[0]?.trim().toLowerCase();
        if (drugOnly && drugOnly.length >= 3 && !drugOnly.includes("/")) {
          candidateNames.add(drugOnly);
        }
      }
    }
    candidateNames.delete(expandedDrug);

    // 2. Fetch drugs.json for top 5 candidate names + related SCD/SBD for top candidate RxCUIs in parallel
    const extraFetches: Promise<RxProduct[]>[] = [
      ...[...candidateNames].slice(0, 5).map((name) => drugsByName(name)),
      ...candidateRxcuis.slice(0, 5).map((id) => productsForRxcui(id)),
    ];
    const extraResults = await Promise.all(extraFetches);

    // 3. Merge, deduplicate, and enforce strict prefix relevance (keeping relevant combos)
    const prefixes = [...new Set([firstToken, expandedDrug.split(/\s+/)[0] ?? ""].filter(Boolean))];
    const seenProd = new Set<string>();
    const products: RxProduct[] = [];
    const addProducts = (list: RxProduct[]) => {
      for (const p of list) {
        if (!p.rxcui || !p.name || seenProd.has(p.rxcui)) continue;
        if (p.tty !== "SCD" && p.tty !== "SBD") continue;
        if (!matchesPrefix(p.name, prefixes)) continue;
        seenProd.add(p.rxcui);
        products.push(p);
      }
    };

    addProducts(directProducts);
    for (const batch of extraResults) {
      addProducts(batch);
    }

    // Detect brand intent if user typed a known brand or a prefix matching a [Brand] bracket
    const brandIntent =
      isShorthandBrand ||
      products.some((p) => {
        if (p.tty !== "SBD") return false;
        const m = p.name.match(/\[([^\]]+)\]\s*$/);
        if (!m) return false;
        const brand = m[1].toLowerCase();
        return brand.startsWith(firstToken) || brand.startsWith(expandedDrug);
      });

    const payload: CacheEntry = {
      ingredients: [],
      products,
      brandIntent,
    };
    cache.set(cacheKey, payload);
    return Response.json(payload);
  } catch {
    return Response.json(
      { unavailable: true, ingredients: [], products: [], brandIntent: false },
      { status: 502 }
    );
  }
}
