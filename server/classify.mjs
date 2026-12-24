// Fixed, traceable rules. Whole words are compared, not parts of words.
export const LEVELS = ["Public", "Internal", "Confidential", "Strictly confidential"];
export const NONE = "Not classified";
export const rank = (level) => LEVELS.indexOf(level) + 1;

export const DEFAULT_TERMS = {
  "Strictly confidential": ["streng vertraulich", "geheim", "strictly confidential", "highly confidential", "top secret", "secret", "restricted"],
  Confidential: ["vertraulich", "confidential"],
  Internal: ["intern", "nur für den internen gebrauch", "internal", "internal use only", "nichtöffentlich"],
  Public: ["öffentlich", "public"],
};
const NEGATIONS = new Set(["nicht", "non", "not", "kein", "keine", "none", "no", "un"]);
const ENDINGS = ["", "e", "er", "es", "en", "em"];

export function words(text) {
  return String(text ?? "").normalize("NFC")
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").toLowerCase()
    .replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue").replaceAll("ß", "ss")
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function hits(tokens, term) {
  const parts = words(term), found = [];
  if (!parts.length) return found;
  for (let i = 0; i + parts.length <= tokens.length; i += 1) {
    if (parts.every((part, k) => ENDINGS.some((ending) => tokens[i + k] === part + ending))) found.push(NEGATIONS.has(tokens[i - 1]));
  }
  return found;
}

export function levelFromText(text, terms = DEFAULT_TERMS) {
  const tokens = words(text);
  let best = "";
  for (const level of LEVELS) {
    for (const term of terms[level] || []) {
      for (const negated of hits(tokens, term)) {
        // “not public” means at least internal, other negations say nothing
        const result = !negated ? level : level === "Public" ? "Internal" : "";
        if (rank(result) > rank(best)) best = result;
      }
    }
  }
  return best;
}

export function classify({ name, folders = [], label = "", labelId = "" }, { terms = DEFAULT_TERMS, labels = {} } = {}) {
  if (label || labelId) {
    const mapped = labels[label] || labels[labelId] || levelFromText(label, terms);
    if (mapped) return { level: mapped, source: "Sensitivity label" };
  }
  const own = levelFromText(name.replace(/\.[^.]+$/, ""), terms);
  if (own) return { level: own, source: "Rule: file name" };
  for (const folder of [...folders].reverse()) {
    const level = levelFromText(folder, terms);
    if (level) return { level, source: "Rule: folder" };
  }
  return { level: NONE, source: "None" };
}

// broad: [{ group, write, wide }] – wide stands for “Everyone” and similarly large groups
export function riskScore(level, broad = []) {
  const base = { "Strictly confidential": 75, Confidential: 55, Internal: 25, Public: 5 }[level] ?? 35;
  let extra = 0;
  for (const item of broad) {
    if (item.write) extra = Math.max(extra, item.wide ? 30 : 15);
    else if (level !== "Public") extra = Math.max(extra, item.wide ? 20 : 5);
  }
  return Math.min(100, base + extra);
}
