/**
 * Ellenőri adatpróbák (CAAT): klasszikus belső ellenőrzési vizsgálatok táblázatos adatokon. Tiszta függvények, a
 * böngészőben futnak a már betöltött sorokon – az adat sem AI-hoz, sem más külső szolgáltatóhoz nem kerül.
 *
 * Próbák: Benford-elemzés (első számjegy), duplikátumok, kerek összegek, kiugró értékek, sorszámhiány és -ismétlődés,
 * hétvégi / ünnepnapi / jövőbeli dátumok, értékhatár alatti darabolás, valamint reprodukálható mintavétel
 * (véletlen, szisztematikus, pénzegység-alapú).
 */
import { fold } from "@/lib/smart-text";

export type Cell = string | number | null;
export type TestLevel = "high" | "medium" | "low" | "ok" | "na";
export type TestKind = "benford" | "duplicates" | "round" | "outliers" | "sequence" | "dates" | "splitting";

export type TestResult = {
  key: string;
  test: TestKind;
  level: TestLevel;
  title: string;
  /** Egysoros eredmény, tényszerűen. */
  summary: string;
  /** Mit jelent, és mit érdemes vele kezdeni. */
  advice?: string;
  /** Az érintett sorok indexei (0-tól), a megjelenítéshez és az exporthoz. */
  rows: number[];
  groups?: { label: string; rows: number[]; note?: string }[];
  chart?: { digit: number; observed: number; expected: number; flagged: boolean }[];
  facts?: [string, string][];
};

export const TEST_LABEL: Record<TestKind, string> = {
  benford: "Benford-próba",
  duplicates: "Duplikátumok",
  round: "Kerek összegek",
  outliers: "Kiugró értékek",
  sequence: "Sorszámfolytonosság",
  dates: "Dátumpróba",
  splitting: "Értékhatár alatti darabolás",
};

const hu = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 2 });
const hu0 = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 });
export const fmt = (value: number) => hu.format(value);
const pct = (share: number, digits = 1) => `${(share * 100).toFixed(digits).replace(".", ",")}%`;

/* ---------- Oszlopok felismerése ---------- */

const DATE_ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/;
const DATE_HU = /^(\d{4})[.\/]\s?(\d{1,2})[.\/]\s?(\d{1,2})\.?(?:\s.*)?$/;
const DATE_EU = /^(\d{1,2})[.\/]\s?(\d{1,2})[.\/]\s?(\d{4})\.?$/;

/** Dátumcella ÉÉÉÉ-HH-NN alakban; ha nem (érvényes) dátum, `null`. */
export function parseDay(cell: Cell): string | null {
  if (typeof cell !== "string") return null;
  const text = cell.trim();
  let match = DATE_ISO.exec(text) ?? DATE_HU.exec(text);
  let parts: [number, number, number] | null = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
  if (!parts) {
    match = DATE_EU.exec(text);
    if (match) parts = [Number(match[3]), Number(match[2]), Number(match[1])];
  }
  if (!parts) return null;
  const [year, month, day] = parts;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return date.toISOString().slice(0, 10);
}

export type ColumnInfo = {
  index: number;
  name: string;
  kind: "number" | "date" | "text" | "mixed" | "empty";
  filled: number;
  unique: number;
  /** Pénzösszeg jellegű számoszlop (nem sorszám, nem évszám). */
  amount: boolean;
  /** Sorszám / bizonylatszám jellegű oszlop. */
  idLike: boolean;
};

const AMOUNT_NAME = /osszeg|ertek|netto|brutto|dij|\bar\b|ar$|koltseg|kifizet|szamla ?ert|forint|\bft\b|huf|eur|amount|total|price|sum|ber\b|berek|afa/;
const ID_NAME = /sorsz|azonos|\bid\b|^id|szamlaszam|bizonylat|iktato|kod\b|szam$|number|\bnr\b|\bno\b/;

/** A sorszám számrésze és előtagja („SZ-2026/00123” → előtag „SZ-2026/”, szám 123). */
function sequencePart(cell: Cell): { prefix: string; n: number } | null {
  if (typeof cell === "number") return Number.isInteger(cell) && cell >= 0 && cell < 1e12 ? { prefix: "", n: cell } : null;
  if (typeof cell !== "string") return null;
  const match = /^(.*?)(\d{1,12})$/.exec(cell.trim());
  return match ? { prefix: match[1], n: Number(match[2]) } : null;
}

export function describeColumns(headers: string[], rows: Cell[][]): ColumnInfo[] {
  return headers.map((name, index) => {
    let numbers = 0;
    let dates = 0;
    let texts = 0;
    let integers = 0;
    let years = 0;
    let sequenceLike = 0;
    let low = Infinity;
    let high = -Infinity;
    const unique = new Set<string>();
    for (const row of rows) {
      const cell = row[index];
      if (cell === null || cell === undefined) continue;
      if (typeof cell === "number") {
        numbers += 1;
        if (Number.isInteger(cell)) integers += 1;
        if (cell < low) low = cell;
        if (cell > high) high = cell;
        if (Number.isInteger(cell) && cell >= 1900 && cell <= 2100) years += 1;
      } else if (parseDay(cell)) dates += 1;
      else texts += 1;
      if (sequencePart(cell)) sequenceLike += 1;
      unique.add(String(cell));
    }
    const filled = numbers + dates + texts;
    const top = Math.max(numbers, dates, texts);
    const kind: ColumnInfo["kind"] = filled === 0 ? "empty" : top / filled < 0.8 ? "mixed" : top === numbers ? "number" : top === dates ? "date" : "text";
    const folded = fold(name);
    const uniqueShare = filled ? unique.size / filled : 0;
    // Számoszlop akkor sorszám, ha a neve erre utal, vagy az egész értékek sűrűn követik egymást (a forintösszegek is
    // egészek és egyediek, de szórtan helyezkednek el).
    const dense = kind === "number" && integers === numbers && uniqueShare >= 0.98 && high - low + 1 <= numbers * 2;
    const idLike = filled >= 5 && sequenceLike / filled >= 0.9 && uniqueShare >= 0.9 && kind !== "date" && ((ID_NAME.test(folded) && !AMOUNT_NAME.test(folded)) || dense);
    const yearColumn = kind === "number" && years / Math.max(1, numbers) > 0.9;
    const amount = kind === "number" && !yearColumn && (AMOUNT_NAME.test(folded) || !idLike);
    return { index, name, kind, filled, unique: unique.size, amount, idLike };
  });
}

type Value = { row: number; value: number };

function numbersOf(rows: Cell[][], column: number): Value[] {
  const list: Value[] = [];
  rows.forEach((row, index) => {
    const cell = row[column];
    if (typeof cell === "number" && Number.isFinite(cell)) list.push({ row: index, value: cell });
  });
  return list;
}

/* ---------- 1. Benford ---------- */

const BENFORD = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => Math.log10(1 + 1 / digit));

function firstDigit(value: number) {
  let abs = Math.abs(value);
  if (!Number.isFinite(abs) || abs === 0) return 0;
  while (abs < 1) abs *= 10;
  while (abs >= 10) abs /= 10;
  return Math.floor(abs);
}

/**
 * Benford-törvény: természetes úton keletkező összegeknél az első számjegy eloszlása logaritmikus (az 1-es ~30%,
 * a 9-es ~4,6%). A jelentős eltérés kitalált, kerekített vagy értékhatárhoz igazított összegekre utalhat.
 * Az illeszkedést a Nigrini-féle átlagos abszolút eltérés (MAD) alapján minősítjük.
 */
export function benford(rows: Cell[][], column: ColumnInfo): TestResult {
  const title = `${TEST_LABEL.benford} – ${column.name}`;
  const key = `benford:${column.index}`;
  const values = numbersOf(rows, column.index).filter((item) => Math.abs(item.value) >= 1);
  const n = values.length;
  const abs = values.map((item) => Math.abs(item.value));
  const spread = n ? Math.max(...abs) / Math.min(...abs) : 0;
  if (n < 50 || spread < 100) {
    return {
      key,
      test: "benford",
      level: "na",
      title,
      summary: n < 50 ? `Nem alkalmazható: csak ${n} érték van (legalább 50 kell, megbízható eredményhez 300+).` : "Nem alkalmazható: az értékek nem fognak át legalább két nagyságrendet.",
      rows: [],
    };
  }
  const counts = new Array<number>(9).fill(0);
  for (const item of values) counts[firstDigit(item.value) - 1] += 1;
  let chi2 = 0;
  let mad = 0;
  const chart = counts.map((count, index) => {
    const expected = BENFORD[index];
    const observed = count / n;
    chi2 += (count - expected * n) ** 2 / (expected * n);
    mad += Math.abs(observed - expected);
    // Számjegyenkénti z-próba folytonossági korrekcióval; 1,96 fölött 5%-os szinten szignifikáns.
    const z = (Math.abs(observed - expected) - 1 / (2 * n)) / Math.sqrt((expected * (1 - expected)) / n);
    return { digit: index + 1, observed, expected, flagged: z > 1.96 && observed > expected };
  });
  mad /= 9;
  const verdict = mad <= 0.006 ? "szoros egyezés" : mad <= 0.012 ? "elfogadható egyezés" : mad <= 0.015 ? "határeset" : "nem illeszkedik";
  const level: TestLevel = mad > 0.015 ? (n >= 300 ? "high" : "medium") : mad > 0.012 ? "medium" : "ok";
  const flagged = chart.filter((item) => item.flagged).map((item) => item.digit);
  const affected = level === "ok" ? [] : values.filter((item) => flagged.includes(firstDigit(item.value))).map((item) => item.row);
  return {
    key,
    test: "benford",
    level,
    title,
    summary:
      level === "ok"
        ? `Az első számjegyek eloszlása megfelel a Benford-törvénynek (${verdict}, ${hu0.format(n)} érték).`
        : `Az első számjegyek eloszlása eltér a várttól (${verdict})${flagged.length ? `: a(z) ${flagged.join(", ")} kezdetű összegekből a vártnál több van` : ""}.`,
    advice:
      level === "ok"
        ? undefined
        : `Nézd át a túlreprezentált kezdőszámjegyű tételeket: gyakori ok az értékhatár alá igazított vagy becsült összeg.${n < 300 ? " Kevés az adat, ezért az eredmény csak tájékoztató." : ""} Az eltérés önmagában nem bizonyíték, csak kiválasztási szempont.`,
    rows: affected,
    chart,
    facts: [
      ["Vizsgált érték", hu0.format(n)],
      ["MAD (átlagos abszolút eltérés)", mad.toFixed(4).replace(".", ",")],
      ["Khi-négyzet (8 szabadságfok)", `${fmt(chi2)}${chi2 > 20.09 ? " – 1%-os szinten szignifikáns" : chi2 > 15.51 ? " – 5%-os szinten szignifikáns" : " – nem szignifikáns"}`],
      ["Minősítés", verdict],
    ],
  };
}

/* ---------- 2. Duplikátumok ---------- */

const keyPart = (cell: Cell) => (cell === null || cell === undefined ? "" : typeof cell === "number" ? String(cell) : fold(cell).replace(/\s+/g, " ").trim());

/** Az automatikus duplikátumkereséshez illő oszlopok: bizonylatszám, vagy partner + összeg (+ dátum). */
export function suggestDuplicateKey(columns: ColumnInfo[], rowCount: number): number[] {
  const id = columns.find((column) => column.idLike && column.kind !== "number") ?? columns.find((column) => column.idLike);
  if (id) return [id.index];
  const amount = columns.find((column) => column.amount && column.filled >= rowCount * 0.5);
  const date = columns.find((column) => column.kind === "date");
  const partner = columns
    .filter((column) => column.kind === "text" && column.unique > 1 && column.unique < column.filled * 0.9)
    .sort((a, b) => b.unique - a.unique)[0];
  const key = [partner, amount, date].filter((column): column is ColumnInfo => Boolean(column)).map((column) => column.index);
  return key.length >= 2 ? key : columns.filter((column) => column.kind !== "empty").map((column) => column.index);
}

/** Tartalmi kulcs a kettős kifizetés kereséséhez: azonos partner, összeg és dátum – a bizonylatszámtól függetlenül. */
export function contentDuplicateKey(columns: ColumnInfo[], rowCount: number): number[] {
  const amount = columns.find((column) => column.amount && column.filled >= rowCount * 0.5);
  const date = columns.find((column) => column.kind === "date");
  const partner = columns
    .filter((column) => column.kind === "text" && !column.idLike && column.unique > 1 && column.unique < column.filled * 0.9)
    .sort((a, b) => b.unique - a.unique)[0];
  const key = [partner, amount, date].filter((column): column is ColumnInfo => Boolean(column)).map((column) => column.index);
  return amount && key.length >= 2 ? key : [];
}

export function duplicates(rows: Cell[][], columns: ColumnInfo[], keyColumns: number[]): TestResult {
  const names = keyColumns.map((index) => columns[index]?.name ?? `#${index + 1}`);
  const whole = keyColumns.length === columns.filter((column) => column.kind !== "empty").length;
  const title = `${TEST_LABEL.duplicates} – ${whole ? "teljes sor" : names.join(" + ")}`;
  const key = `duplicates:${keyColumns.join(",")}`;
  if (!keyColumns.length) return { key, test: "duplicates", level: "na", title: TEST_LABEL.duplicates, summary: "Válassz legalább egy oszlopot.", rows: [] };
  const seen = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const parts = keyColumns.map((column) => keyPart(row[column]));
    if (parts.every((part) => part === "")) return;
    const id = parts.join("\u0001");
    const list = seen.get(id);
    if (list) list.push(index);
    else seen.set(id, [index]);
  });
  const groups = [...seen.values()].filter((list) => list.length > 1).sort((a, b) => b.length - a.length);
  const extra = groups.reduce((sum, list) => sum + list.length - 1, 0);
  if (!groups.length) return { key, test: "duplicates", level: "ok", title, summary: `Nincs ismétlődés (${whole ? "teljesen azonos sor" : names.join(" + ")} alapján).`, rows: [] };
  const share = extra / Math.max(1, rows.length);
  return {
    key,
    test: "duplicates",
    level: keyColumns.length === 1 && columns[keyColumns[0]]?.idLike ? "high" : share > 0.05 ? "high" : "medium",
    title,
    summary: `${groups.length} ismétlődő csoport, összesen ${extra} többlet sor (${pct(share)}).`,
    advice: "Ellenőrizd, hogy kétszer rögzített vagy kétszer kifizetett tételekről van-e szó; az azonos bizonylatszám mindig kivizsgálandó.",
    rows: groups.flat(),
    groups: groups.slice(0, 200).map((list) => ({
      label: keyColumns.map((column) => String(rows[list[0]][column] ?? "–")).join(" · "),
      rows: list,
      note: `${list.length}×`,
    })),
    facts: [
      ["Kulcs", whole ? "teljes sor" : names.join(" + ")],
      ["Ismétlődő csoport", hu0.format(groups.length)],
      ["Többlet sor", hu0.format(extra)],
    ],
  };
}

/* ---------- 3. Kerek összegek ---------- */

export function roundNumbers(rows: Cell[][], column: ColumnInfo): TestResult {
  const title = `${TEST_LABEL.round} – ${column.name}`;
  const key = `round:${column.index}`;
  const values = numbersOf(rows, column.index).filter((item) => Math.abs(item.value) >= 1000);
  if (values.length < 20) return { key, test: "round", level: "na", title, summary: "Nem alkalmazható: kevés (20-nál kevesebb) ezer fölötti érték van.", rows: [] };
  const isRound = (value: number, unit: number) => Math.abs(value) >= unit && Math.abs(value) % unit === 0;
  const by = (unit: number) => values.filter((item) => isRound(item.value, unit));
  const thousand = by(1000);
  const tenThousand = by(10_000);
  const hundredThousand = by(100_000);
  const share = thousand.length / values.length;
  // Véletlenszerű összegeknél az ezerre kerek értékek aránya 0,1% körüli; a szerződéses díjak miatt ennél jóval több is természetes lehet.
  const level: TestLevel = share > 0.4 ? "medium" : share > 0.15 ? "low" : "ok";
  return {
    key,
    test: "round",
    level,
    title,
    summary: `Az ezer fölötti értékek ${pct(share)}-a ezerre kerek (${hu0.format(thousand.length)} / ${hu0.format(values.length)}); tízezerre kerek: ${hu0.format(tenThousand.length)}, százezerre kerek: ${hu0.format(hundredThousand.length)}.`,
    advice:
      level === "ok"
        ? undefined
        : "A kerek összeg becslésre, átalányra vagy alátámasztás nélküli tételre utalhat. Válassz mintát a legnagyobb kerek tételekből, és kérd be a bizonylatokat.",
    rows: [...thousand].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).map((item) => item.row),
    facts: [
      ["Ezerre kerek", `${hu0.format(thousand.length)} (${pct(share)})`],
      ["Tízezerre kerek", hu0.format(tenThousand.length)],
      ["Százezerre kerek", hu0.format(hundredThousand.length)],
    ],
  };
}

/* ---------- 4. Kiugró értékek ---------- */

function quantile(sorted: number[], q: number) {
  const position = (sorted.length - 1) * q;
  const base = Math.floor(position);
  const rest = position - base;
  return sorted[base + 1] !== undefined ? sorted[base] + rest * (sorted[base + 1] - sorted[base]) : sorted[base];
}

/** Kiugró értékek a kvartilisek alapján (Tukey): a Q1 − 3·IQR alatti és a Q3 + 3·IQR fölötti tételek. */
export function outliers(rows: Cell[][], column: ColumnInfo): TestResult {
  const title = `${TEST_LABEL.outliers} – ${column.name}`;
  const key = `outliers:${column.index}`;
  const values = numbersOf(rows, column.index);
  if (values.length < 12) return { key, test: "outliers", level: "na", title, summary: "Nem alkalmazható: 12-nél kevesebb számérték van.", rows: [] };
  const sorted = values.map((item) => item.value).sort((a, b) => a - b);
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const median = quantile(sorted, 0.5);
  const iqr = q3 - q1;
  let low = q1 - 3 * iqr;
  let high = q3 + 3 * iqr;
  // Pénzösszegeknél az eloszlás jellemzően erősen jobbra ferde: ilyenkor logaritmikus léptékben keressük a szélsőségeket,
  // különben a nagyobb, de szokásos tételek tömege is „kiugrónak” látszana.
  const skewed = sorted[0] > 0 && q1 > 0 && q3 / q1 > 4;
  if (skewed) {
    const l1 = Math.log(q1);
    const l3 = Math.log(q3);
    low = Math.exp(l1 - 1.5 * (l3 - l1));
    high = Math.exp(l3 + 1.5 * (l3 - l1));
  }
  if (iqr === 0) {
    // Ha az értékek fele azonos, a kvartilis nem használható: a mediántól vett abszolút eltérés (MAD) alapján szűrünk.
    const deviations = sorted.map((value) => Math.abs(value - median)).sort((a, b) => a - b);
    const madValue = quantile(deviations, 0.5) || quantile(deviations, 0.9);
    if (!madValue) return { key, test: "outliers", level: "ok", title, summary: "Nincs kiugró érték (az értékek gyakorlatilag azonosak).", rows: [] };
    low = median - 10 * madValue;
    high = median + 10 * madValue;
  }
  const hits = values.filter((item) => item.value < low || item.value > high).sort((a, b) => Math.abs(b.value - median) - Math.abs(a.value - median));
  if (!hits.length) return { key, test: "outliers", level: "ok", title, summary: `Nincs kiugró érték (medián ${fmt(median)}, a szokásos sáv ${fmt(low)} – ${fmt(high)}).`, rows: [] };
  const total = sorted.reduce((sum, value) => sum + Math.abs(value), 0);
  const weight = total ? hits.reduce((sum, item) => sum + Math.abs(item.value), 0) / total : 0;
  return {
    key,
    test: "outliers",
    level: hits.length / values.length > 0.05 || weight > 0.5 ? "medium" : "low",
    title,
    summary: `${hits.length} kiugró érték (legszélső: ${fmt(hits[0].value)}; medián ${fmt(median)}). Ezek adják az oszlop összértékének ${pct(weight, 0)}-át.`,
    advice: "A kiugró tételek egyenként ellenőrizendők: elírás (pl. plusz egy nulla), rendkívüli ügylet vagy téves mértékegység állhat mögöttük.",
    rows: hits.map((item) => item.row),
    facts: [
      ["Medián", fmt(median)],
      ["Alsó / felső kvartilis", `${fmt(q1)} / ${fmt(q3)}`],
      ["Szokásos sáv", `${fmt(low)} – ${fmt(high)}`],
      ...(skewed ? ([["Lépték", "logaritmikus (ferde eloszlás)"]] as [string, string][]) : []),
    ],
  };
}

/* ---------- 5. Sorszámfolytonosság ---------- */

function ranges(numbers: number[]) {
  const parts: string[] = [];
  let start = numbers[0];
  let previous = numbers[0];
  for (let index = 1; index <= numbers.length; index++) {
    const current = numbers[index];
    if (current === previous + 1) {
      previous = current;
      continue;
    }
    parts.push(start === previous ? String(start) : `${start}–${previous}`);
    start = current;
    previous = current;
  }
  return parts;
}

/** Hiányzó és ismétlődő sorszámok (pl. számlaszám, bizonylatszám). Előtagonként külön vizsgálva („2026/”, „SZ-”). */
export function sequence(rows: Cell[][], column: ColumnInfo): TestResult {
  const title = `${TEST_LABEL.sequence} – ${column.name}`;
  const key = `sequence:${column.index}`;
  const byPrefix = new Map<string, Map<number, number[]>>();
  let parsed = 0;
  let filled = 0;
  rows.forEach((row, index) => {
    const cell = row[column.index];
    if (cell === null || cell === undefined) return;
    filled += 1;
    const part = sequencePart(cell);
    if (!part) return;
    parsed += 1;
    const numbers = byPrefix.get(part.prefix) ?? new Map<number, number[]>();
    numbers.set(part.n, [...(numbers.get(part.n) ?? []), index]);
    byPrefix.set(part.prefix, numbers);
  });
  if (filled < 5 || parsed / filled < 0.9) return { key, test: "sequence", level: "na", title, summary: "Nem alkalmazható: az oszlop értékei nem sorszám jellegűek.", rows: [] };

  const groups: NonNullable<TestResult["groups"]> = [];
  const affected: number[] = [];
  let missingTotal = 0;
  let duplicateTotal = 0;
  let checked = 0;
  for (const [prefix, numbers] of byPrefix) {
    if (numbers.size < 5) continue;
    const sorted = [...numbers.keys()].sort((a, b) => a - b);
    const span = sorted[sorted.length - 1] - sorted[0] + 1;
    // Ha a tartomány jóval ritkább, mint a meglévő számok (pl. dátumból képzett azonosító), az nem folyamatos sorszám.
    if (span > sorted.length * 2 || span > 500_000) continue;
    checked += 1;
    const have = new Set(sorted);
    const missing: number[] = [];
    for (let value = sorted[0]; value <= sorted[sorted.length - 1]; value++) if (!have.has(value)) missing.push(value);
    const repeated = sorted.filter((value) => (numbers.get(value)?.length ?? 0) > 1);
    missingTotal += missing.length;
    duplicateTotal += repeated.length;
    if (missing.length) {
      // A hiány két szomszédját mutatjuk, hogy a táblázatban a helye megtalálható legyen.
      const edges = new Set<number>();
      for (const value of missing) {
        for (const neighbour of [value - 1, value + 1]) for (const row of numbers.get(neighbour) ?? []) edges.add(row);
      }
      const list = ranges(missing);
      groups.push({ label: `${prefix || "(előtag nélkül)"} – hiányzik: ${list.slice(0, 12).join(", ")}${list.length > 12 ? " …" : ""}`, rows: [...edges].sort((a, b) => a - b), note: `${missing.length} hiány` });
      for (const row of edges) affected.push(row);
    }
    for (const value of repeated) {
      const list = numbers.get(value) ?? [];
      groups.push({ label: `${prefix}${value} – többször szerepel`, rows: list, note: `${list.length}×` });
      affected.push(...list);
    }
  }
  if (!checked) return { key, test: "sequence", level: "na", title, summary: "Nem alkalmazható: nem találtunk folyamatos sorszámozást.", rows: [] };
  if (!missingTotal && !duplicateTotal) return { key, test: "sequence", level: "ok", title, summary: "A sorszámozás folyamatos: nincs hiányzó vagy ismétlődő sorszám.", rows: [] };
  return {
    key,
    test: "sequence",
    level: duplicateTotal ? "high" : missingTotal > 3 ? "high" : "medium",
    title,
    summary: `${missingTotal ? `${hu0.format(missingTotal)} hiányzó sorszám` : "Nincs hiányzó sorszám"}${duplicateTotal ? `, ${hu0.format(duplicateTotal)} sorszám többször szerepel` : ""}.`,
    advice: "A hiányzó sorszám sztornózott, kihagyott vagy a nyilvántartásból kimaradt bizonylatot jelezhet – kérd be a hiányzó tételek magyarázatát. Az ismétlődő sorszám szigorú számadású bizonylatnál szabálytalan.",
    rows: [...new Set(affected)].sort((a, b) => a - b),
    groups: groups.slice(0, 200),
    facts: [
      ["Hiányzó sorszám", hu0.format(missingTotal)],
      ["Ismétlődő sorszám", hu0.format(duplicateTotal)],
      ["Vizsgált sorszámtartomány", hu0.format(checked)],
    ],
  };
}

/* ---------- 6. Dátumok ---------- */

function easter(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const holidayCache = new Map<number, Map<string, string>>();

/** A magyar munkaszüneti napok egy évre (az Mt. 102. § szerint), a mozgó ünnepekkel együtt. */
export function hungarianHolidays(year: number): Map<string, string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;
  const fixed: [string, string][] = [
    ["01-01", "Újév"],
    ["03-15", "Nemzeti ünnep"],
    ["05-01", "A munka ünnepe"],
    ["08-20", "Államalapítás ünnepe"],
    ["10-23", "Nemzeti ünnep"],
    ["11-01", "Mindenszentek"],
    ["12-25", "Karácsony"],
    ["12-26", "Karácsony"],
  ];
  const map = new Map<string, string>(fixed.map(([day, name]) => [`${year}-${day}`, name]));
  const sunday = easter(year);
  const shift = (days: number) => new Date(sunday.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  map.set(shift(-2), "Nagypéntek");
  map.set(shift(1), "Húsvéthétfő");
  map.set(shift(50), "Pünkösdhétfő");
  holidayCache.set(year, map);
  return map;
}

export function dates(rows: Cell[][], column: ColumnInfo, today: string): TestResult {
  const title = `${TEST_LABEL.dates} – ${column.name}`;
  const key = `dates:${column.index}`;
  const weekend: number[] = [];
  const holiday: number[] = [];
  const future: number[] = [];
  let count = 0;
  let min = "9999";
  let max = "0000";
  rows.forEach((row, index) => {
    const day = parseDay(row[column.index]);
    if (!day) return;
    count += 1;
    if (day < min) min = day;
    if (day > max) max = day;
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) weekend.push(index);
    if (hungarianHolidays(Number(day.slice(0, 4))).has(day)) holiday.push(index);
    if (day > today) future.push(index);
  });
  if (count < 5) return { key, test: "dates", level: "na", title, summary: "Nem alkalmazható: 5-nél kevesebb értelmezhető dátum van.", rows: [] };
  const offDays = new Set([...weekend, ...holiday]);
  const share = offDays.size / count;
  const groups: NonNullable<TestResult["groups"]> = [];
  if (holiday.length) groups.push({ label: "Munkaszüneti napra eső tételek", rows: holiday, note: `${holiday.length} db` });
  if (weekend.length) groups.push({ label: "Szombatra vagy vasárnapra eső tételek", rows: weekend, note: `${weekend.length} db` });
  if (future.length) groups.push({ label: `Jövőbeli dátum (${today} utáni)`, rows: future, note: `${future.length} db` });
  if (!groups.length) return { key, test: "dates", level: "ok", title, summary: `Minden dátum munkanapra esik (${min} – ${max}).`, rows: [], facts: [["Időszak", `${min} – ${max}`]] };
  // Őrzés-védelemnél a hétvégi szolgálat természetes, ezért a hétvégi tétel önmagában csak alacsony jelzés.
  const level: TestLevel = future.length ? "medium" : share > 0.35 ? "low" : holiday.length || share > 0.02 ? "low" : "ok";
  return {
    key,
    test: "dates",
    level,
    title,
    summary: `${hu0.format(offDays.size)} tétel esik hétvégére vagy munkaszüneti napra (${pct(share)})${future.length ? `, ${hu0.format(future.length)} tétel dátuma jövőbeli` : ""}. Időszak: ${min} – ${max}.`,
    advice:
      "Könyvelési, jóváhagyási vagy kifizetési tételnél a munkaidőn kívüli dátum magyarázatot kíván; szolgálati beosztásnál természetes. Az áthelyezett munkanapokat (szombati munkanap) a próba nem ismeri – ezeket vedd figyelembe.",
    rows: [...new Set([...future, ...holiday, ...weekend])],
    groups,
    facts: [
      ["Időszak", `${min} – ${max}`],
      ["Hétvégi", hu0.format(weekend.length)],
      ["Munkaszüneti napi", hu0.format(holiday.length)],
      ["Jövőbeli", hu0.format(future.length)],
    ],
  };
}

/* ---------- 7. Értékhatár alatti darabolás ---------- */

/**
 * Értékhatár-kerülés: (a) közvetlenül a határ alatti (annak legalább 90%-át elérő) tételek, és (b) azok a csoportok
 * (pl. azonos partner, azonos nap), ahol minden tétel a határ alatt marad, de az összegük eléri azt.
 */
export function splitting(rows: Cell[][], amount: ColumnInfo, limit: number, groupColumns: ColumnInfo[]): TestResult {
  const title = `${TEST_LABEL.splitting} – ${amount.name} < ${fmt(limit)}`;
  const key = `splitting:${amount.index}:${limit}:${groupColumns.map((column) => column.index).join(",")}`;
  if (!(limit > 0)) return { key, test: "splitting", level: "na", title: TEST_LABEL.splitting, summary: "Adj meg egy pozitív értékhatárt.", rows: [] };
  const values = numbersOf(rows, amount.index).filter((item) => item.value > 0);
  const near = values.filter((item) => item.value < limit && item.value >= limit * 0.9).sort((a, b) => b.value - a.value);
  const groups: NonNullable<TestResult["groups"]> = [];
  if (near.length) groups.push({ label: `Közvetlenül a határ alatt (${fmt(limit * 0.9)} – ${fmt(limit)})`, rows: near.map((item) => item.row), note: `${near.length} db` });

  let split = 0;
  if (groupColumns.length) {
    const buckets = new Map<string, Value[]>();
    for (const item of values) {
      if (item.value >= limit) continue;
      const parts = groupColumns.map((column) => (column.kind === "date" ? (parseDay(rows[item.row][column.index]) ?? "") : keyPart(rows[item.row][column.index])));
      if (parts.some((part) => part === "")) continue;
      const id = parts.join("\u0001");
      buckets.set(id, [...(buckets.get(id) ?? []), item]);
    }
    const suspicious = [...buckets.values()]
      .map((list) => ({ list, sum: list.reduce((total, item) => total + item.value, 0) }))
      .filter((bucket) => bucket.list.length >= 2 && bucket.sum >= limit)
      .sort((a, b) => b.sum - a.sum);
    split = suspicious.length;
    for (const bucket of suspicious.slice(0, 150)) {
      groups.push({
        label: groupColumns.map((column) => String(rows[bucket.list[0].row][column.index] ?? "–")).join(" · "),
        rows: bucket.list.map((item) => item.row),
        note: `${bucket.list.length} tétel, együtt ${fmt(bucket.sum)}`,
      });
    }
  }
  const nearShare = values.length ? near.length / values.length : 0;
  if (!groups.length) return { key, test: "splitting", level: "ok", title, summary: "Nincs a határ alá közvetlenül eső tétel, és nincs olyan csoport, amely együtt átlépné a határt.", rows: [] };
  return {
    key,
    test: "splitting",
    level: split ? "high" : nearShare > 0.03 || near.length >= 5 ? "medium" : "low",
    title,
    summary: `${near.length} tétel esik közvetlenül a határ alá${groupColumns.length ? `; ${split} csoportban a határ alatti tételek együtt átlépik az értékhatárt` : ""}.`,
    advice: "A részekre bontott beszerzés vagy kifizetés a jóváhagyási, illetve közbeszerzési értékhatár megkerülésére utalhat. Vizsgáld meg, ki hagyta jóvá a tételeket, és összetartoznak-e.",
    rows: [...new Set(groups.flatMap((group) => group.rows))],
    groups,
    facts: [
      ["Értékhatár", fmt(limit)],
      ["Közvetlenül a határ alatt", hu0.format(near.length)],
      ["Együtt határt átlépő csoport", hu0.format(split)],
    ],
  };
}

/* ---------- Gyorsvizsgálat ---------- */

const LEVEL_RANK: Record<TestLevel, number> = { high: 0, medium: 1, low: 2, ok: 3, na: 4 };
export const byLevel = (a: TestResult, b: TestResult) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level];

/** Minden alkalmazható próba lefuttatása automatikusan választott oszlopokon; a legfontosabb jelzések elöl. */
export function quickScan(headers: string[], rows: Cell[][], today: string): { columns: ColumnInfo[]; results: TestResult[] } {
  const columns = describeColumns(headers, rows);
  const results: TestResult[] = [];
  const amounts = columns.filter((column) => column.amount).slice(0, 6);
  for (const column of amounts) results.push(benford(rows, column), roundNumbers(rows, column), outliers(rows, column));
  const dupKey = suggestDuplicateKey(columns, rows.length);
  results.push(duplicates(rows, columns, dupKey));
  const all = columns.filter((column) => column.kind !== "empty").map((column) => column.index);
  if (dupKey.length !== all.length) results.push(duplicates(rows, columns, all));
  // Eltérő bizonylatszámmal, de azonos partnerrel, összeggel és dátummal rögzített tételek: a kettős kifizetés klasszikus jele.
  const contentKey = contentDuplicateKey(columns, rows.length);
  if (contentKey.length && contentKey.join() !== dupKey.join() && contentKey.length !== all.length) results.push(duplicates(rows, columns, contentKey));
  for (const column of columns.filter((item) => item.idLike).slice(0, 4)) results.push(sequence(rows, column));
  for (const column of columns.filter((item) => item.kind === "date").slice(0, 4)) results.push(dates(rows, column, today));
  return { columns, results: results.sort(byLevel) };
}

/* ---------- Mintavétel ---------- */

/** Determinisztikus véletlenszám-generátor: azonos maggal a minta bármikor újra előállítható (dokumentálható). */
export function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SampleMethod = "random" | "systematic" | "mus";
export const SAMPLE_METHODS: Record<SampleMethod, { label: string; hint: string }> = {
  random: { label: "Egyszerű véletlen", hint: "Minden sornak azonos az esélye." },
  systematic: { label: "Szisztematikus", hint: "Véletlen kezdőpont, utána minden k-adik sor." },
  mus: { label: "Pénzegység-alapú (MUS)", hint: "A nagyobb összegű tételek arányosan nagyobb eséllyel kerülnek a mintába." },
};

export type Sample = { rows: number[]; note: string; population: number };

export function sample(rows: Cell[][], size: number, method: SampleMethod, seed: number, amountColumn?: number): Sample {
  const population = rows.length;
  const n = Math.max(0, Math.min(Math.floor(size), population));
  const random = mulberry32(seed);
  if (!n) return { rows: [], note: "A minta üres.", population };

  if (method === "systematic") {
    const step = population / n;
    const start = random() * step;
    const picked = Array.from({ length: n }, (_, index) => Math.min(population - 1, Math.floor(start + index * step)));
    return { rows: [...new Set(picked)], note: `Lépésköz: ${fmt(step)}; kezdőpont: ${Math.floor(start) + 1}. sor.`, population };
  }

  if (method === "mus" && amountColumn !== undefined) {
    const items = numbersOf(rows, amountColumn).filter((item) => item.value !== 0);
    const total = items.reduce((sum, item) => sum + Math.abs(item.value), 0);
    if (!items.length || !total) return { rows: [], note: "A kiválasztott oszlopban nincs összeg.", population };
    const interval = total / n;
    let point = random() * interval;
    let cumulative = 0;
    const picked: number[] = [];
    for (const item of items) {
      cumulative += Math.abs(item.value);
      if (cumulative >= point) {
        picked.push(item.row);
        // Az intervallumnál nagyobb tétel több kiválasztási pontot is lefed, de csak egyszer kerül a mintába.
        while (point <= cumulative) point += interval;
      }
    }
    return { rows: picked, note: `Mintavételi intervallum: ${fmt(interval)}; alapsokaság értéke: ${fmt(total)}. Az intervallumnál nagyobb tételek biztosan a mintába kerülnek.`, population: items.length };
  }

  const indexes = Array.from({ length: population }, (_, index) => index);
  for (let index = 0; index < n; index++) {
    const swap = index + Math.floor(random() * (population - index));
    [indexes[index], indexes[swap]] = [indexes[swap], indexes[index]];
  }
  return { rows: indexes.slice(0, n).sort((a, b) => a - b), note: "Visszatevés nélküli egyszerű véletlen minta.", population };
}

/**
 * Javasolt mintaelemszám megfelelőségi (attribútum) vizsgálathoz, nulla várt hibával: n = ln(1 − megbízhatóság) /
 * ln(1 − tolerálható hibaarány), véges sokaságra korrigálva.
 */
export function suggestedSampleSize(population: number, confidence: number, tolerable: number) {
  if (population <= 0) return 0;
  const base = Math.log(1 - confidence) / Math.log(1 - tolerable);
  return Math.min(population, Math.max(1, Math.ceil(base / (1 + (base - 1) / population))));
}

/* ---------- Export ---------- */

/** Pontosvesszővel tagolt, Excelben megnyitható CSV a kijelölt sorokból (képletinjekció ellen védve). */
export function rowsToCsv(headers: string[], rows: Cell[][], indexes: number[]) {
  const escape = (raw: string) => {
    const text = /^[=+\-@\t\r]/.test(raw) && !/^-?\d/.test(raw) ? `'${raw}` : raw;
    return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const cell = (value: Cell) => (value === null || value === undefined ? "" : typeof value === "number" ? String(value).replace(".", ",") : escape(value));
  const lines = [["Sor", ...headers].map((header) => escape(String(header))).join(";"), ...indexes.map((index) => [String(index + 1), ...headers.map((_, column) => cell(rows[index]?.[column] ?? null))].join(";"))];
  return "\uFEFF" + lines.join("\r\n");
}
