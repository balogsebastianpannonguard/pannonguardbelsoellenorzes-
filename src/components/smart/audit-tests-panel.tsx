"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  ArrowRight,
  ChevronDown,
  CircleCheck,
  Dices,
  Download,
  FlaskConical,
  Info,
  LoaderCircle,
  Play,
  Radar,
  SearchX,
  ShieldAlert,
  Siren,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Input, Label, Panel, Pill, Select, buttonClass, type Tone } from "@/components/ui";
import { createFindingFromTest } from "@/lib/actions/smart";
import {
  SAMPLE_METHODS,
  TEST_LABEL,
  benford,
  byLevel,
  dates,
  duplicates,
  fmt,
  outliers,
  quickScan,
  roundNumbers,
  rowsToCsv,
  sample,
  sequence,
  splitting,
  suggestedSampleSize,
  type Cell,
  type ColumnInfo,
  type Sample,
  type SampleMethod,
  type TestKind,
  type TestLevel,
  type TestResult,
} from "@/lib/audit-tests";

const LEVEL: Record<TestLevel, { label: string; tone: Tone; icon: LucideIcon; ring: string; chip: string }> = {
  high: { label: "Kivizsgálandó", tone: "error", icon: Siren, ring: "border-red-400/30 bg-red-500/6", chip: "bg-red-500/15 text-red-300" },
  medium: { label: "Figyelmet érdemel", tone: "warning", icon: TriangleAlert, ring: "border-amber-300/25 bg-amber-300/5", chip: "bg-amber-400/12 text-amber-300" },
  low: { label: "Tájékoztató", tone: "info", icon: Info, ring: "border-violet-bright/20 bg-violet/6", chip: "bg-violet/20 text-violet-bright" },
  ok: { label: "Rendben", tone: "ok", icon: CircleCheck, ring: "border-white/8 bg-white/3", chip: "bg-mint/12 text-mint" },
  na: { label: "Nem alkalmazható", tone: "muted", icon: SearchX, ring: "border-white/8 bg-white/2", chip: "bg-white/6 text-white/45" },
};

const SEVERITY_FOR: Record<TestLevel, string> = { high: "magas", medium: "kozepes", low: "alacsony", ok: "alacsony", na: "alacsony" };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const slug = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 50) || "adat";

/** A kijelölt sorok táblázata; az első 40 sor látszik, a többi CSV-ben tölthető le. */
function RowTable({ headers, rows, indexes, mark }: { headers: string[]; rows: Cell[][]; indexes: number[]; mark?: number[] }) {
  const visible = indexes.slice(0, 40);
  return (
    <div>
      <div className="max-h-80 overflow-auto rounded-xl border border-white/8">
        <table className="w-full min-w-max text-[0.8rem]">
          <thead className="sticky top-0 bg-ink-800 text-left text-[0.65rem] tracking-wide text-white/55 uppercase">
            <tr>
              <th className="px-2.5 py-2 font-semibold text-white/35">Sor</th>
              {headers.map((header, index) => (
                <th key={index} className={`px-2.5 py-2 font-semibold whitespace-nowrap ${mark?.includes(index) ? "text-mint" : ""}`}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/6">
            {visible.map((index) => (
              <tr key={index} className="hover:bg-white/4">
                <td className="px-2.5 py-1.5 text-xs text-white/35 tabular-nums">{index + 1}</td>
                {headers.map((_, column) => {
                  const cell = rows[index]?.[column];
                  return (
                    <td key={column} className={`max-w-[16rem] truncate px-2.5 py-1.5 ${mark?.includes(column) ? "font-semibold text-white" : "text-white/70"} ${typeof cell === "number" ? "text-right tabular-nums" : ""}`}>
                      {cell === null || cell === undefined ? <span className="text-white/20">–</span> : typeof cell === "number" ? fmt(cell) : cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {indexes.length > visible.length && <p className="mt-1.5 text-xs text-white/40">Még {indexes.length - visible.length} sor – a teljes lista CSV-ben tölthető le.</p>}
    </div>
  );
}

function BenfordChart({ chart }: { chart: NonNullable<TestResult["chart"]> }) {
  const max = Math.max(...chart.map((item) => Math.max(item.observed, item.expected)), 0.01);
  const W = 420;
  const H = 150;
  const band = W / 9;
  const y = (value: number) => 12 + (1 - value / max) * (H - 36);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Az első számjegyek megfigyelt és várt gyakorisága" className="h-auto w-full max-w-md">
      {chart.map((item, index) => (
        <g key={item.digit}>
          <rect x={index * band + band * 0.2} y={y(item.observed)} width={band * 0.6} height={Math.max(1, H - 24 - y(item.observed))} rx="3" fill={item.flagged ? "#f87171" : "#34d399"} opacity="0.85">
            <title>{`${item.digit}: megfigyelt ${(item.observed * 100).toFixed(1)}%, várt ${(item.expected * 100).toFixed(1)}%`}</title>
          </rect>
          <line x1={index * band + band * 0.1} x2={index * band + band * 0.9} y1={y(item.expected)} y2={y(item.expected)} stroke="#c4b5fd" strokeWidth="2" strokeDasharray="4 3" />
          <text x={index * band + band / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="rgba(255,255,255,0.6)">
            {item.digit}
          </text>
        </g>
      ))}
    </svg>
  );
}

function ResultCard({ result, headers, rows, datasetId, datasetName }: { result: TestResult; headers: string[]; rows: Cell[][]; datasetId: string; datasetName: string }) {
  const level = LEVEL[result.level];
  const Icon = level.icon;
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState<{ id?: string; error?: string }>({});
  const actionable = result.level === "high" || result.level === "medium" || result.level === "low";

  const evidence = [
    `Adatkészlet: ${datasetName} (${rows.length} sor)`,
    `Próba: ${result.title}`,
    ...(result.facts ?? []).map(([name, value]) => `${name}: ${value}`),
    result.rows.length ? `Érintett sorok (${result.rows.length} db): ${result.rows.slice(0, 25).map((index) => index + 1).join(", ")}${result.rows.length > 25 ? " …" : ""}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <li className={`rounded-2xl border p-4 ${level.ring}`}>
      <div className="flex flex-wrap items-start gap-3">
        <span className={`mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl ${level.chip}`}>
          <Icon size={17} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold [overflow-wrap:anywhere]">{result.title}</p>
            <Pill tone={level.tone}>{level.label}</Pill>
          </div>
          <p className="mt-1 text-sm text-white/75">{result.summary}</p>
          {result.advice && <p className="mt-1.5 text-[0.8rem] leading-relaxed text-white/50">{result.advice}</p>}
        </div>
      </div>

      {(result.chart || result.facts) && (
        <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-3 pl-12">
          {result.chart && (
            <div className="min-w-0 flex-1">
              <BenfordChart chart={result.chart} />
              <p className="mt-1 text-[0.7rem] text-white/40">Oszlop: megfigyelt arány (piros: a vártnál szignifikánsan több) · szaggatott vonal: Benford szerint várt arány</p>
            </div>
          )}
          {result.facts && (
            <dl className="grid shrink-0 grid-cols-[auto_auto] gap-x-4 gap-y-1 text-[0.8rem]">
              {result.facts.map(([name, value]) => (
                <div key={name} className="contents">
                  <dt className="text-white/45">{name}</dt>
                  <dd className="font-medium text-white/85 tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {result.rows.length > 0 && (
        <div className="mt-3 pl-12">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className={buttonClass("secondary", "sm")}>
              <ChevronDown size={15} aria-hidden className={`transition ${open ? "rotate-180" : ""}`} /> Érintett sorok ({result.rows.length})
            </button>
            <button type="button" onClick={() => download(`${slug(datasetName)}-${slug(result.title)}.csv`, rowsToCsv(headers, rows, result.rows))} className={buttonClass("ghost", "sm")}>
              <Download size={15} aria-hidden /> CSV
            </button>
            {actionable &&
              (saved.id ? (
                <Link href={`/hianyossagok/${saved.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-mint/12 px-3 text-sm font-semibold text-mint hover:bg-mint/20">
                  <CircleCheck size={15} aria-hidden /> Megállapítás felvéve – megnyitás <ArrowRight size={14} aria-hidden />
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      setSaved(await createFindingFromTest({ datasetId, title: `${result.title} (${datasetName})`, description: `${result.summary}${result.advice ? `\n\n${result.advice}` : ""}`, evidence, severity: SEVERITY_FOR[result.level] }));
                    })
                  }
                  className={buttonClass("ghost", "sm")}
                >
                  {pending ? <LoaderCircle size={15} aria-hidden className="animate-spin" /> : <ShieldAlert size={15} aria-hidden />} Megállapítás rögzítése
                </button>
              ))}
            {saved.error && <span role="alert" className="text-xs text-red-300">{saved.error}</span>}
          </div>
          {open && (
            <div className="mt-3 space-y-3">
              {result.groups?.length ? (
                <>
                  {result.groups.slice(0, 12).map((group, index) => (
                    <div key={index}>
                      <p className="mb-1.5 flex flex-wrap items-center gap-2 text-[0.8rem] font-medium text-white/80">
                        <span className="[overflow-wrap:anywhere]">{group.label}</span>
                        {group.note && <span className="rounded-full bg-white/8 px-2 py-0.5 text-[0.68rem] text-white/55">{group.note}</span>}
                      </p>
                      <RowTable headers={headers} rows={rows} indexes={group.rows} />
                    </div>
                  ))}
                  {result.groups.length > 12 && <p className="text-xs text-white/40">Még {result.groups.length - 12} csoport – a teljes lista CSV-ben tölthető le.</p>}
                </>
              ) : (
                <RowTable headers={headers} rows={rows} indexes={result.rows} />
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

const CUSTOM_TESTS: TestKind[] = ["duplicates", "splitting", "benford", "outliers", "round", "sequence", "dates"];
const LIMITS = [100_000, 200_000, 500_000, 1_000_000, 5_000_000, 15_000_000];

function CustomTest({ columns, rows, today, onResult }: { columns: ColumnInfo[]; rows: Cell[][]; today: string; onResult: (result: TestResult) => void }) {
  const numeric = columns.filter((column) => column.kind === "number");
  const dateColumns = columns.filter((column) => column.kind === "date");
  const usable = columns.filter((column) => column.kind !== "empty");
  const [kind, setKind] = useState<TestKind>("duplicates");
  const [column, setColumn] = useState<number>(numeric.find((item) => item.amount)?.index ?? numeric[0]?.index ?? usable[0]?.index ?? 0);
  const [keys, setKeys] = useState<number[]>([]);
  const [limit, setLimit] = useState("1000000");
  const [groupBy, setGroupBy] = useState<number[]>([]);

  const needsNumber = kind === "benford" || kind === "outliers" || kind === "round" || kind === "splitting";
  const options = kind === "dates" ? dateColumns : needsNumber ? numeric : usable;
  const selected = options.find((item) => item.index === column) ?? options[0];
  const toggle = (list: number[], index: number) => (list.includes(index) ? list.filter((item) => item !== index) : [...list, index]);

  function run() {
    if (kind === "duplicates") return onResult(duplicates(rows, columns, keys.length ? keys : usable.map((item) => item.index)));
    if (!selected) return;
    if (kind === "benford") onResult(benford(rows, selected));
    else if (kind === "outliers") onResult(outliers(rows, selected));
    else if (kind === "round") onResult(roundNumbers(rows, selected));
    else if (kind === "sequence") onResult(sequence(rows, selected));
    else if (kind === "dates") onResult(dates(rows, selected, today));
    else if (kind === "splitting") onResult(splitting(rows, selected, Number(limit.replace(/\s/g, "").replace(",", ".")), columns.filter((item) => groupBy.includes(item.index))));
  }

  const chips = (list: number[], set: (next: number[]) => void, source: ColumnInfo[]) => (
    <div className="flex flex-wrap gap-1.5">
      {source.map((item) => (
        <button
          key={item.index}
          type="button"
          onClick={() => set(toggle(list, item.index))}
          aria-pressed={list.includes(item.index)}
          className={`max-w-[14rem] truncate rounded-full border px-3 py-1 text-xs transition ${list.includes(item.index) ? "border-mint/50 bg-mint/15 text-mint-bright" : "border-white/10 bg-white/4 text-white/65 hover:border-white/25"}`}
        >
          {item.name}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Label label="Próba">
          <Select value={kind} onChange={(event) => setKind(event.target.value as TestKind)}>
            {CUSTOM_TESTS.map((test) => (
              <option key={test} value={test}>
                {TEST_LABEL[test]}
              </option>
            ))}
          </Select>
        </Label>
        {kind !== "duplicates" && (
          <Label label={kind === "dates" ? "Dátumoszlop" : needsNumber ? "Összegoszlop" : "Oszlop"}>
            <Select value={selected?.index ?? ""} onChange={(event) => setColumn(Number(event.target.value))} disabled={!options.length}>
              {options.length === 0 && <option value="">Nincs megfelelő oszlop</option>}
              {options.map((item) => (
                <option key={item.index} value={item.index}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Label>
        )}
      </div>

      {kind === "duplicates" && (
        <div>
          <p className="mb-1.5 text-sm font-medium text-white/70">Mely oszlopok egyezése számít ismétlődésnek?</p>
          {chips(keys, setKeys, usable)}
          <p className="mt-1.5 text-xs text-white/40">Ha egyet sem jelölsz ki, a teljesen azonos sorokat keressük. Tipp: partner + összeg + dátum a kétszeres kifizetéshez.</p>
        </div>
      )}

      {kind === "splitting" && (
        <>
          <Label label="Értékhatár" hint="Pl. jóváhagyási vagy beszerzési értékhatár; a közvetlenül alatta lévő tételeket keressük.">
            <Input value={limit} onChange={(event) => setLimit(event.target.value)} inputMode="decimal" />
          </Label>
          <div className="flex flex-wrap gap-1.5">
            {LIMITS.map((value) => (
              <button key={value} type="button" onClick={() => setLimit(String(value))} className="rounded-full border border-white/10 bg-white/4 px-3 py-1 text-xs text-white/65 hover:border-mint/40 hover:text-white">
                {fmt(value)}
              </button>
            ))}
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-white/70">Csoportosítás (összetartozó tételek)</p>
            {chips(groupBy, setGroupBy, usable.filter((item) => item.index !== selected?.index && item.kind !== "number"))}
            <p className="mt-1.5 text-xs text-white/40">Pl. partner, vagy partner + dátum: azokat a csoportokat mutatjuk, ahol a határ alatti tételek együtt átlépik az értékhatárt.</p>
          </div>
        </>
      )}

      <button type="button" onClick={run} disabled={kind !== "duplicates" && !selected} className={buttonClass("primary")}>
        <Play size={16} aria-hidden /> Próba futtatása
      </button>
    </div>
  );
}

function Sampling({ headers, columns, rows, datasetName }: { headers: string[]; columns: ColumnInfo[]; rows: Cell[][]; datasetName: string }) {
  const amounts = columns.filter((column) => column.kind === "number");
  const [method, setMethod] = useState<SampleMethod>("random");
  const [size, setSize] = useState(String(Math.min(rows.length, suggestedSampleSize(rows.length, 0.95, 0.05))));
  const [seed, setSeed] = useState("20260101");
  const [amount, setAmount] = useState<number>(amounts.find((column) => column.amount)?.index ?? amounts[0]?.index ?? -1);
  const [confidence, setConfidence] = useState("0.95");
  const [tolerable, setTolerable] = useState("0.05");
  const [result, setResult] = useState<(Sample & { method: SampleMethod; seed: number; size: number }) | null>(null);
  const suggestion = suggestedSampleSize(rows.length, Number(confidence), Number(tolerable));

  function draw() {
    const seedNumber = Math.abs(Math.floor(Number(seed) || 0)) || 1;
    const wanted = Math.max(1, Math.floor(Number(size) || 0));
    setResult({ ...sample(rows, wanted, method, seedNumber, method === "mus" && amount >= 0 ? amount : undefined), method, seed: seedNumber, size: wanted });
  }

  const worksheet = result
    ? `Mintavételi munkalap – ${datasetName}\nMódszer: ${SAMPLE_METHODS[result.method].label}\nAlapsokaság: ${result.population} tétel\nKért elemszám: ${result.size}; kiválasztott: ${result.rows.length}\nVéletlenmag: ${result.seed} (azonos maggal a minta újra előállítható)\n${result.note}`
    : "";

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Label label="Módszer" hint={SAMPLE_METHODS[method].hint} className="lg:col-span-2">
          <Select value={method} onChange={(event) => setMethod(event.target.value as SampleMethod)}>
            {(Object.keys(SAMPLE_METHODS) as SampleMethod[]).map((key) => (
              <option key={key} value={key} disabled={key === "mus" && !amounts.length}>
                {SAMPLE_METHODS[key].label}
              </option>
            ))}
          </Select>
        </Label>
        <Label label="Mintaelemszám">
          <Input value={size} onChange={(event) => setSize(event.target.value)} inputMode="numeric" />
        </Label>
        <Label label="Véletlenmag" hint="Jegyezd fel: ezzel reprodukálható.">
          <Input value={seed} onChange={(event) => setSeed(event.target.value)} inputMode="numeric" />
        </Label>
        {method === "mus" && (
          <Label label="Összegoszlop" className="sm:col-span-2">
            <Select value={amount} onChange={(event) => setAmount(Number(event.target.value))}>
              {amounts.map((column) => (
                <option key={column.index} value={column.index}>
                  {column.name}
                </option>
              ))}
            </Select>
          </Label>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-white/8 bg-white/3 p-3.5">
        <label className="text-xs text-white/55">
          <span className="mb-1 block">Megbízhatóság</span>
          <Select value={confidence} onChange={(event) => setConfidence(event.target.value)} className="h-9 text-sm">
            <option value="0.9">90%</option>
            <option value="0.95">95%</option>
            <option value="0.99">99%</option>
          </Select>
        </label>
        <label className="text-xs text-white/55">
          <span className="mb-1 block">Tolerálható hibaarány</span>
          <Select value={tolerable} onChange={(event) => setTolerable(event.target.value)} className="h-9 text-sm">
            <option value="0.02">2%</option>
            <option value="0.05">5%</option>
            <option value="0.1">10%</option>
          </Select>
        </label>
        <p className="min-w-0 flex-1 text-sm text-white/65">
          Javasolt elemszám: <strong className="text-mint-bright tabular-nums">{suggestion}</strong> <span className="text-white/40">({rows.length} tételből, nulla várt hibával)</span>
        </p>
        <button type="button" onClick={() => setSize(String(suggestion))} className={buttonClass("ghost", "sm")}>
          Átvétel
        </button>
      </div>

      <button type="button" onClick={draw} className={buttonClass("primary")}>
        <Dices size={16} aria-hidden /> Minta kiválasztása
      </button>

      {result && (
        <div className="space-y-3">
          <pre className="rounded-2xl border border-mint/20 bg-mint/5 p-3.5 font-sans text-[0.8rem] leading-relaxed whitespace-pre-wrap text-white/75">{worksheet}</pre>
          {result.rows.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => download(`${slug(datasetName)}-minta-${result.seed}.csv`, rowsToCsv(headers, rows, result.rows))} className={buttonClass("secondary", "sm")}>
                  <Download size={15} aria-hidden /> Minta letöltése (CSV)
                </button>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(worksheet)} className={buttonClass("ghost", "sm")}>
                  Munkalap másolása
                </button>
              </div>
              <RowTable headers={headers} rows={rows} indexes={result.rows} mark={result.method === "mus" && amount >= 0 ? [amount] : undefined} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Ellenőri próbák: a feltöltés után azonnal lefutó gyorsvizsgálat, egyedi próbák és mintavétel. Minden számítás a
 * böngészőben történik – az adatok nem kerülnek AI-hoz.
 */
export function AuditTestsPanel({ datasetId, datasetName, headers, rows, today }: { datasetId: string; datasetName: string; headers: string[]; rows: Cell[][]; today: string }) {
  const scan = useMemo(() => quickScan(headers, rows, today), [headers, rows, today]);
  const [extra, setExtra] = useState<TestResult[]>([]);
  const [section, setSection] = useState<"custom" | "sample" | null>(null);
  const [showRest, setShowRest] = useState(false);

  const results = useMemo(() => {
    const keys = new Set(extra.map((result) => result.key));
    return [...extra, ...scan.results.filter((result) => !keys.has(result.key))];
  }, [extra, scan.results]);
  const flagged = results.filter((result) => result.level === "high" || result.level === "medium" || result.level === "low").sort(byLevel);
  const fine = results.filter((result) => result.level === "ok");
  const skipped = results.filter((result) => result.level === "na");
  const high = flagged.filter((result) => result.level === "high").length;
  const medium = flagged.filter((result) => result.level === "medium").length;

  return (
    <Panel
      title="Ellenőri próbák"
      icon={Radar}
      action={
        <span className="flex flex-wrap gap-1.5">
          {high > 0 && <Pill tone="error">{high} kivizsgálandó</Pill>}
          {medium > 0 && <Pill tone="warning">{medium} figyelmet érdemel</Pill>}
          {high + medium === 0 && <Pill tone="ok">Nincs erős jelzés</Pill>}
        </span>
      }
    >
      <p className="max-w-3xl text-sm leading-relaxed text-white/60">
        A betöltött adatokon automatikusan lefutottak a belső ellenőrzés klasszikus próbái: Benford-elemzés, duplikátumok, kerek összegek, kiugró értékek, sorszámhiány
        és dátumpróba. A jelzések kiválasztási szempontok, nem megállapítások – a kivizsgálás a te döntésed. A számítás a böngésződben fut, az adat nem kerül AI-hoz.
      </p>

      {flagged.length === 0 ? (
        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-mint/20 bg-mint/6 p-4">
          <CircleCheck size={22} aria-hidden className="shrink-0 text-mint" />
          <p className="text-sm text-white/75">A gyorsvizsgálat nem talált figyelmet érdemlő mintázatot ({fine.length} próba rendben). Egyedi próbát vagy mintát lent indíthatsz.</p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {flagged.map((result) => (
            <ResultCard key={result.key} result={result} headers={headers} rows={rows} datasetId={datasetId} datasetName={datasetName} />
          ))}
        </ul>
      )}

      {(fine.length > 0 || skipped.length > 0) && (
        <div className="mt-4">
          <button type="button" onClick={() => setShowRest((value) => !value)} aria-expanded={showRest} className="inline-flex items-center gap-1.5 text-sm font-medium text-white/55 hover:text-white">
            <ChevronDown size={15} aria-hidden className={`transition ${showRest ? "rotate-180" : ""}`} />
            {fine.length} próba rendben{skipped.length ? ` · ${skipped.length} nem alkalmazható` : ""}
          </button>
          {showRest && (
            <ul className="mt-3 space-y-1.5">
              {[...fine, ...skipped].map((result) => (
                <li key={result.key} className="flex items-start gap-2.5 text-sm">
                  {result.level === "ok" ? <CircleCheck size={15} aria-hidden className="mt-0.5 shrink-0 text-mint" /> : <SearchX size={15} aria-hidden className="mt-0.5 shrink-0 text-white/30" />}
                  <span className="min-w-0">
                    <span className="font-medium text-white/80">{result.title}</span> <span className="text-white/50">– {result.summary}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-5 grid gap-3 border-t border-white/8 pt-5 sm:grid-cols-2">
        {(
          [
            { key: "custom", icon: FlaskConical, title: "Egyedi próba", text: "Válaszd ki a próbát és az oszlopokat: duplikátum saját kulccsal, értékhatár alatti darabolás, Benford, sorszám…" },
            { key: "sample", icon: Dices, title: "Mintavétel", text: "Reprodukálható minta véletlen, szisztematikus vagy pénzegység-alapú (MUS) módszerrel, javasolt elemszámmal." },
          ] as const
        ).map(({ key, icon: Icon, title, text }) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection((value) => (value === key ? null : key))}
            aria-expanded={section === key}
            className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${section === key ? "border-mint/40 bg-mint/8" : "border-white/8 bg-white/3 hover:border-mint/30"}`}
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet/20 text-violet-bright">
              <Icon size={18} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{title}</span>
              <span className="mt-0.5 block text-[0.8rem] leading-snug text-white/50">{text}</span>
            </span>
          </button>
        ))}
      </div>
      {section === "custom" && (
        <div className="mt-4 rounded-2xl border border-white/8 bg-white/2 p-4">
          <CustomTest
            columns={scan.columns}
            rows={rows}
            today={today}
            onResult={(result) => {
              setExtra((current) => [result, ...current.filter((item) => item.key !== result.key)]);
              if (result.level === "ok" || result.level === "na") setShowRest(true);
            }}
          />
        </div>
      )}
      {section === "sample" && (
        <div className="mt-4 rounded-2xl border border-white/8 bg-white/2 p-4">
          <Sampling headers={headers} columns={scan.columns} rows={rows} datasetName={datasetName} />
        </div>
      )}
    </Panel>
  );
}
