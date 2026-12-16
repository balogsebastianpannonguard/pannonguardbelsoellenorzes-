/**
 * Szövegsegédek az „okos” funkciókhoz (keresés, hasonlóság, visszatérő témák). Kliensen és szerveren is fut,
 * külső szolgáltatás nélkül: a szöveg nem hagyja el a rendszert.
 */

/** Kisbetűs, ékezet nélküli alak („Őrzés-védelem” → „orzes-vedelem”). */
export function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const STOP = new Set(
  [
    "hogy", "nincs", "nincsen", "van", "vannak", "volt", "voltak", "vagy", "című", "alapján", "szerint", "során", "mint", "azaz", "ezért", "amely", "amelyek",
    "amit", "akik", "ahol", "mert", "még", "már", "csak", "illetve", "valamint", "továbbá", "között", "által", "miatt", "esetén", "esetben", "egyes", "több",
    "minden", "ilyen", "olyan", "ennek", "annak", "ezek", "azok", "lett", "lesz", "kell", "lehet", "nem", "igen", "pedig", "tehát", "így", "úgy", "akkor",
    "hiányzik", "hiányos", "hiányzó", "hiány", "megfelelő", "megfelelően", "történt", "történik", "került", "kerül", "található", "szükséges", "adott",
    "fájl", "oszlop", "oszlopban", "adatsor", "érték", "értékek",
  ].map(fold),
);

// A leggyakoribb magyar toldalékok, a leghosszabbtól: a „szerződések” és a „szerződésben” így ugyanarra a tőre kerül.
const SUFFIXES = [
  "jainak", "jeinek", "ainak", "einek", "okban", "ekben", "akban", "okból", "ekből", "okról", "ekről", "okkal", "ekkel", "oknak", "eknek",
  "ságok", "ségek", "ában", "ében", "ából", "éből", "áról", "éről", "ához", "éhez", "ával", "ével", "ának", "ének",
  "ban", "ben", "ból", "ből", "ról", "ről", "hoz", "hez", "höz", "val", "vel", "nak", "nek", "tól", "től", "nál", "nél", "ért", "kor",
  "ok", "ek", "ak", "ök", "ot", "et", "at", "öt", "on", "en", "ön", "ra", "re", "ba", "be", "ja", "je", "ai", "ei",
  "t", "k", "a", "e", "i",
].map(fold);

function stem(word: string) {
  for (const suffix of SUFFIXES) {
    if (word.length - suffix.length >= 4 && word.endsWith(suffix)) return word.slice(0, -suffix.length);
  }
  return word;
}

/** A szöveg jelentéshordozó szótövei (ékezet nélkül) az eredeti, megjeleníthető szóalakkal együtt. */
export function keywordMap(value: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const original of value.split(/[^\p{L}\p{N}]+/u)) {
    const raw = fold(original);
    if (raw.length < 4 || STOP.has(raw) || /^\d+$/.test(raw)) continue;
    const word = stem(raw);
    if (word.length < 4 || STOP.has(word)) continue;
    // A legrövidebb előforduló alak áll a legközelebb a szótári alakhoz („szerződés” a „szerződésekben” helyett).
    const known = result.get(word);
    if (!known || original.length < known.length) result.set(word, original.toLowerCase());
  }
  return result;
}

/** A szöveg jelentéshordozó szótövei (ékezet nélkül), töltelékszavak nélkül. */
export function keywords(value: string): Set<string> {
  return new Set(keywordMap(value).keys());
}

/** Két kulcsszókészlet közös elemei. */
export function shared(a: Set<string>, b: Set<string>) {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  return [...small].filter((word) => large.has(word));
}

/** Hasonlóság 0 és 1 között: a közös szótövek aránya a kisebbik készlethez (rövid cím a hosszú leírásban is megtalálható). */
export function similarity(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  return shared(a, b).length / Math.min(a.size, b.size);
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CLASSES: Record<string, string> = { a: "[aá]", e: "[eé]", i: "[ií]", o: "[oóöő]", u: "[uúüű]" };

/** Ékezet- és kis/nagybetű-független minta egy keresőszóhoz („szerzodes” megtalálja a „Szerződés”-t). */
export function looseSource(term: string) {
  return [...fold(term)].map((char) => CLASSES[char] ?? escapeRegex(char)).join("");
}

/** A keresőkifejezés szavai (legfeljebb 6, legalább 2 karakteresek). */
export function searchTerms(query: string) {
  return [...new Set(query.trim().split(/\s+/).filter((term) => fold(term).replace(/[^a-z0-9]/g, "").length >= 2))].slice(0, 6);
}

/** A találat környezete: a keresőszó körüli részlet a szövegből, a szó elejéhez igazítva. */
export function snippetAround(text: string, terms: string[], radius = 90) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const folded = fold(clean);
  let at = -1;
  for (const term of terms) {
    at = folded.indexOf(fold(term));
    if (at >= 0) break;
  }
  if (at < 0) return clean.slice(0, radius * 2) + (clean.length > radius * 2 ? "…" : "");
  // Az ékezetek levágása nem változtat a karakterek számán a magyar betűknél, így a pozíció a tiszta szövegben is érvényes.
  let start = Math.max(0, at - radius);
  if (start > 0) {
    const space = clean.indexOf(" ", start);
    if (space >= 0 && space < at) start = space + 1;
  }
  const end = Math.min(clean.length, at + radius * 1.4);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end).trim()}${end < clean.length ? "…" : ""}`;
}

/** A szöveg feldarabolása kiemelendő (találat) és sima részekre. */
export function highlightParts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const sources = terms.map(looseSource).filter(Boolean);
  if (!sources.length || !text) return [{ text, hit: false }];
  const pattern = new RegExp(`(${sources.join("|")})`, "giu");
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (!match[0]) continue;
    if (index > last) parts.push({ text: text.slice(last, index), hit: false });
    parts.push({ text: match[0], hit: true });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}
