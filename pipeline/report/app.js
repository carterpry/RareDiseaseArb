/* RareDiseaseArb explorer.
   One state object drives everything: change it with set(), which redraws and
   keeps the URL in step, so any view can be shared or reached with Back.
   Data: window.BIO, written by build_report_data.py. */
"use strict";

const BIO = window.BIO;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);
const num = n => Math.round(n).toLocaleString("en-US");
const usd = m => m >= 1000 ? `$${(m / 1000).toFixed(2)}B` : `$${+m.toFixed(1)}M`;
const pct = x => x >= .1 || x === 0 ? `${Math.round(x * 100)}%` : x >= .001 ? `${(x * 100).toFixed(1)}%` : "<0.1%";
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- data sets ---------- */
const NONE = "X";                                   // drugs with no ATC code found
const VERDICT = { LIKELY_ELIGIBLE_PENDING_REVIEW: "passes first screen, needs review" };
const COLORS = {
  N: "#ebdcf3", C: "#f9daca", A: "#f2f7bf", D: "#f8e1c4", R: "#cfeed7", M: "#d4e1f4",
  G: "#f8d9e3", J: "#b2d4bc", L: "#e2d2be", B: "#f1c2be", H: "#d5d6d6", P: "#f9eddc",
  S: "#cfefef", V: "#e9e5d8", [NONE]: "#f1eee4",
  RPD: "#93dce6", TD: "#bec4ed", MCM: "#f2cc94",
  listing: "#cfefef", disclosure: "#f2f7bf", study: "#e9e5d8",
};
const GROUPS = { ...BIO.groups, [NONE]: "Unclassified",
  RPD: "Rare pediatric disease", TD: "Tropical disease", MCM: "Medical countermeasure",
  listing: "Licensing listings", disclosure: "Programs ended", study: "Stopped studies" };

// Keep cutoffs separate from an agency's decision to take new applications.
const eastern = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" });
function timing(p, day = eastern.format(new Date())) {
  if (p.id === "expedited-ind") return `Closed · ${p.dates[0]}`;
  if (p.id === "prv") return `${day > p.dates[0] ? "Award cutoff passed" : "Award cutoff"} · ${p.dates[0]}`;
  if (p.id === "rdea") {
    const next = p.dates.find(d => d >= day);
    return next ? `Proposal due · ${next}` : "Published dates passed";
  }
  return "No fixed date listed";
}
const programs = BIO.programs.map(p => ({ ...p,
  drugs: BIO.candidates.filter(d => d.screens.includes(p.id)).length,
  assets: BIO.assets.filter(a => a.screens.includes(p.id)).length,
}));
const screenName = p => ({ "expedited-ind": "Expedited IND · closed watchlist", prv: "PRV · prior US approval check" })[p.id] || p.name;
const linked = i => programs.filter(p => i.d.screens.includes(p.id));
const stamp = a => a.kind === "study" ? "Registry updated" : a.kind === "listing" ? "Listing reviewed" : "Decision announced";
const recordDate = a => a.date || BIO.reviewed;
const ref = a => a.kind === "listing" ? a.id.toUpperCase() : a.studies.join(", ");
const sourceLabel = a => ({ listing: "Licensing listing", disclosure: "Program ended", study: "Study stopped" })[a.kind];
const stageLabel = a => a.kind === "study" ? `Study ${a.stage.toLowerCase()}` : a.stage;

const flags = c => [c.orphan && "orphan", c.orpha?.rarity === "rare" && "rare disease", c.orpha?.onset === "pediatric" && "pediatric onset",
  c.eu_orphan && "EU orphan designation", c.crl && "US filed & refused", c.sources?.length > 1 && "multi-regulator",
  c.fs === "previously_authorised" && "licence pulled"].filter(Boolean);
const disease = c => c.orpha?.disease || c.area || c.disease || (c.ind || "").replace(/\.$/, "") || "";
const cut = (s, n) => s.length > n ? s.slice(0, n).trimEnd() + "…" : s;
const COLS = {
  drugs: [["name", "Drug", i => i.name], ["area", "Therapeutic area", i => GROUPS[i.home.at(-1)]], ["disease", "Disease", i => disease(i.d)],
    ["reach", "EEA countries", i => i.d.nc || 0, 1], ["trials", "Trials", i => i.d.trials ?? null, 1], ["papers", "Rare/ped. papers", i => i.d.pubmed ?? null, 1], ["flags", "Flags", i => flags(i.d).join(", ")]],
  assets: [["name", "Listing or intervention", i => i.name], ["kind", "Evidence", i => sourceLabel(i.d)],
    ["org", "Organization", i => i.d.org], ["disease", "Condition", i => i.d.disease], ["stage", "Reported status", i => stageLabel(i.d)],
    ["ref", "Docket or study", i => ref(i.d)], ["ip", "IP refs", i => i.d.ip?.length || 0, 1]],
  programs: [["name", "Program", i => i.name], ["stage", "Stage", i => i.d.stage], ["benefit", "What it offers", i => i.d.benefit],
    ["timing", "Timing", i => timing(i.d)], ["assets", "Assets", i => i.d.assets, 1], ["drugs", "Drugs", i => i.d.drugs, 1]],
  vouchers: [["name", "Drug", i => i.name], ["type", "Type", i => GROUPS[i.home[0]]], ["disease", "Disease", i => i.d.disease], ["year", "Year", i => i.d.year, 1],
    ["price", "Value ($M)", i => i.d.price, 1], ["status", "Status", i => i.pending ? "signed, not closed" : "closed"]],
};

/* A band is [key, label, lowest value]; bands run high to low. */
const bands = (of, rows) => rows.map(([key, label], n) => {
  const lo = rows[n][2], hi = n ? rows[n - 1][2] : Infinity;
  return { key, label, test: i => of(i) >= lo && of(i) < hi };
});
const options = (...rows) => rows.map(([key, label, test]) => ({ key, label, test }));
/* Turns options into a way to group: the first option an item matches is its group. */
const split = opts => {
  for (const o of opts) GROUPS[o.key] = o.label;
  return i => [opts.find(o => o.test(i)).key, i.home[0]];
};
const passed = i => (i.d.elig?.criteria || []).filter(r => r.status === "PASS").length;
const REACH = bands(i => i.d.nc || 0, [["r20", "20+ countries", 20], ["r10", "10–19 countries", 10], ["r5", "5–9 countries", 5],
  ["r2", "2–4 countries", 2], ["r1", "1 country", 1], ["r0", "No EEA country", 0]]);
const TRIALS = bands(i => i.d.trials || 0, [["t100", "100+ trials", 100], ["t10", "10–99 trials", 10], ["t1", "1–9 trials", 1], ["t0", "No trials found", 0]]);
const PAPERS = bands(i => i.d.pubmed || 0, [["p10", "10+ papers", 10], ["p1", "1–9 papers", 1], ["p0", "No papers", 0]]);
const CHECKS = bands(passed, [["k3", "3+ of 11 checks passed", 3], ["k2", "2 of 11 checks passed", 2], ["k1", "1 of 11 checks passed", 1], ["k0", "No checks passed", 0]]);
const REGULATOR = options(["ema", "EMA", i => i.d.sources.includes("EMA")], ["hc", "Health Canada", i => i.d.sources.includes("Health Canada")],
  ["sm", "Swissmedic", i => i.d.sources.some(s => s.startsWith("Swissmedic"))], ["pmda", "PMDA", i => i.d.sources.some(s => s.startsWith("PMDA"))],
  ["eea", "EEA national", i => i.d.sources.some(s => s.startsWith("EU national"))]);
const SIGNAL = options(["s-rare", "Rare disease", i => i.d.orpha?.rarity === "rare"], ["s-refused", "US filed & refused", i => i.d.crl],
  ["s-orphan", "EU orphan", i => i.d.eu_orphan], ["s-pulled", "Licence pulled", i => i.d.fs === "previously_authorised"],
  ["s-multi", "Multi-regulator only", i => i.d.sources.length > 1], ["s-none", "No signal yet", () => true]);
const PRICE = bands(i => i.d.price, [["v200", "$200M and up", 200], ["v150", "$150M to $200M", 150], ["v100", "$100M to $150M", 100], ["v0", "Under $100M", 0]]);
const usListed = i => i.d.flags.some(f => f.startsWith("US_NON_APPLICATION_MARKETING"));
const areas = codes => codes.map(k => ({ key: k, label: GROUPS[k], test: i => i.home[0] === k }));
const byDisease = i => {
  const name = disease(i.d).split(";")[0].trim(), key = name ? `dz-${slug(name)}` : "dz";
  GROUPS[key] ||= name ? cut(name, 60) : "No disease on record";
  return [key];
};

const screenFacet = key => ({ label: "FDA screens · review only", options: programs.filter(p => p[key]).map(p => ({
  key: `for-${p.id}`, label: screenName(p), test: i => i.d.screens.includes(p.id),
})) });
const assetOptions = key => [...new Set(BIO.assets.map(a => a[key]))].sort().map(label => ({
  key: `${key}-${slug(label)}`, label, test: i => i.d[key] === label,
}));
const assetAreas = assetOptions("area"), assetStages = assetOptions("stage"), orgs = assetOptions("org");
for (const o of orgs) GROUPS[o.key] = o.label;
const screenText = d => programs.filter(p => d.screens.includes(p.id)).map(p => `${p.id} ${p.name}`).join(" ");
const SETS = {
  drugs: {
    tab: "Drugs", title: "Rare Disease Optionality by", root: "All candidates", noun: ["drug", "drugs"],
    items: BIO.candidates.map(c => ({
      id: slug(c.name), name: c.name, home: c.cat ? [c.cat, c.sub] : [NONE], bin: c.nc || 0, d: c,
      text: [c.name, c.moiety, c.area, c.ind, c.disease, c.orpha?.disease, ...c.codes, ...c.chembl, ...c.countries,
        ...c.sources, GROUPS[c.cat], GROUPS[c.sub]].join(" ").toLowerCase(),
    })),
    metrics: {
      reach: { tab: "Countries", title: "EEA Reach", of: i => i.d.nc || 0, fmt: num, unit: "country approvals", one: ["EEA country", "EEA countries"], none: "no EEA country" },
      count: { tab: "Drugs", title: "Drug Count", of: () => 1, fmt: num, unit: "drugs", one: ["drug", "drugs"] },
      trials: { tab: "Trials", title: "Registered Trials", of: i => i.d.trials || 0, fmt: num, unit: "trials", one: ["trial", "trials"], none: "no trials found" },
      papers: { tab: "Papers", title: "Rare & Pediatric Papers", of: i => i.d.pubmed || 0, fmt: num, unit: "papers", one: ["rare/pediatric paper", "rare/pediatric papers"], none: "no rare or pediatric papers" },
    },
    groups: {
      area: { tab: "Therapeutic area", path: i => i.home },
      disease: { tab: "Disease", path: byDisease },
      signal: { tab: "Strongest signal", path: split(SIGNAL) },
      checks: { tab: "Checks passed", path: split(CHECKS) },
      reach: { tab: "Country reach", path: split(REACH) },
      regulator: { tab: "Regulator", path: split(REGULATOR) },
      trials: { tab: "Trials", path: split(TRIALS) },
      none: { tab: "Nothing", path: () => [] },
    },
    sorts: { size: ["Box size", -1], name: ["Name", 1], reach: ["EEA countries", -1, i => i.d.nc || 0],
      trials: ["Trials", -1, i => i.d.trials || 0], papers: ["Papers", -1, i => i.d.pubmed || 0] },
    /* The first facet is the toolbar strip and its choices add up (a drug must match all of them).
       In the others a drug must match any one of the choices. */
    facets: [
      { every: true, options: options(["multi", "Multi-regulator", i => i.d.sources.length > 1], ["orphan", "EU orphan", i => i.d.eu_orphan],
        ["refused", "US refused", i => i.d.crl], ["pulled", "Licence pulled", i => i.d.fs === "previously_authorised"],
        ["rare", "Rare", i => i.d.orpha?.rarity === "rare"]) },
      screenFacet("drugs"),
      { label: "ChEMBL · highest phase across all uses", options: options(["phase2", "Phase 2+", i => i.d.max_phase >= 2],
        ["phase3", "Phase 3+", i => i.d.max_phase >= 3], ["no-phase", "Not recorded", i => !i.d.max_phase]) },
      { label: "Therapeutic area", options: areas([...new Set(BIO.candidates.map(c => c.cat || NONE))].sort((a, b) => (a === NONE) - (b === NONE) || GROUPS[a].localeCompare(GROUPS[b]))) },
      { label: "Approved by", options: REGULATOR.filter(o => BIO.candidates.some(c => o.test({ d: c }))) },
      { label: "Trials", options: TRIALS }, { label: "Rare or pediatric papers", options: PAPERS },
      { label: "§529 checks passed", options: CHECKS.slice(0, 3) },
      { label: "On the US market", options: options(["us-no", "No unapproved US listing", i => !usListed(i)], ["us-yes", "Sold without an approval", usListed]) },
    ],
    views: ["tree", "bar", "map", "list"],
    range: { name: "EEA countries", min: 0, max: 30, stack: [["all", "var(--bars)"]], group: () => "all", of: () => 1,
      say: (a, b) => a === b ? `${a} ${a === 1 ? "country" : "countries"}` : `${a}–${b} countries`,
      tip: n => `${num(n)} ${n === 1 ? "drug" : "drugs"}`,
      presets: [["Any", 0, 30], ["1", 1, 1], ["2+", 2, 30], ["5+", 5, 30], ["10+", 10, 30], ["20+", 20, 30]] },
  },
  assets: {
    tab: "Assets", title: "Asset leads by", root: "All asset leads", noun: ["record", "records"],
    items: BIO.assets.map(a => ({
      id: a.id, name: a.name, home: [a.kind], d: a,
      text: [a.id, a.name, a.org, a.disease, a.area, stageLabel(a), sourceLabel(a), a.evidence, ref(a),
        ...(a.ip || []), screenText(a)].join(" ").toLowerCase(),
    })),
    metrics: {
      count: { tab: "Records", title: "Record count", of: () => 1, fmt: num, unit: "records", one: ["record", "records"] },
      ip: { tab: "Patent references", title: "Patent references", of: i => i.d.ip?.length || 0, fmt: num,
        unit: "references", one: ["reference", "references"], none: "no patent number captured" },
    },
    groups: {
      source: { tab: "Evidence", path: i => i.home },
      area: { tab: "Disease area", path: split(assetAreas) },
      stage: { tab: "Reported status", path: split(assetStages) },
      org: { tab: "Organization", path: i => [`org-${slug(i.d.org)}`] },
      none: { tab: "Nothing", path: () => [] },
    },
    sorts: { size: ["Box size", -1], name: ["Name", 1], ip: ["Patent references", -1, i => i.d.ip?.length || 0] },
    facets: [
      { options: options(["listing", "Licensing", i => i.d.kind === "listing"], ["preclinical", "Preclinical", i => i.d.stage === "Preclinical"],
        ["disclosure", "Programs ended", i => i.d.kind === "disclosure"], ["study", "Stopped studies", i => i.d.kind === "study"]) },
      screenFacet("assets"),
      { label: "Evidence", options: options(["patent", "Patent number listed", i => i.d.ip?.length],
        ["sec", "SEC filing", i => i.d.kind === "disclosure"], ["nct", "Study ID", i => i.d.studies?.length]) },
      { label: "Reported status", options: assetStages }, { label: "Disease area", options: assetAreas },
      { label: "Organization", options: orgs },
    ],
    views: ["tree", "bar", "list"],
  },
  programs: {
    tab: "FDA programs", title: "FDA programs", root: "All programs", noun: ["program", "programs"],
    items: programs.map((p, order) => ({ id: p.id, name: p.name, home: [], d: p, order,
      text: [p.id, p.name, p.type, p.stage, p.benefit, p.gate, p.limit, p.screen, timing(p), ...(p.dates || [])].join(" ").toLowerCase(),
    })),
    metrics: { count: { title: "Stage order", of: () => 1, fmt: num } },
    groups: { none: { tab: "Nothing", path: () => [] } },
    sorts: { size: ["Stage order", 1], name: ["Program", 1], assets: ["Assets", -1], drugs: ["Drugs", -1] },
    facets: [
      { options: options(["pilot", "Pilots", i => i.d.type === "Pilot"], ["designation", "Designations", i => i.d.type === "Designation"],
        ["incentive", "Incentives", i => i.d.type === "Incentive"]) },
      { label: "Related records", options: options(["has-assets", "Asset leads", i => i.d.assets], ["has-drugs", "Drug screens", i => i.d.drugs]) },
      { label: "Timing", options: options(["dated", "Published dates", i => i.d.dates], ["undated", "No fixed date listed", i => !i.d.dates]) },
    ],
    views: ["list"],
  },
  vouchers: {
    tab: "Vouchers", title: "Priority Review Voucher Deals by", root: "All tracked deals", noun: ["deal", "deals"],
    items: BIO.prvDeals.map((p, n) => ({
      id: `${slug(p.drug || p.disease || "deal")}-${p.year}-${n + 1}`, name: p.drug || p.disease, home: [p.type], bin: p.year, d: p,
      pending: p.status !== "closed", text: [p.drug, p.disease, p.year, GROUPS[p.type]].join(" ").toLowerCase(),
    })),
    metrics: {
      value: { tab: "Value", title: "Disclosed Value", of: i => i.d.price, fmt: usd, unit: "" },
      count: { tab: "Deals", title: "Deal Count", of: () => 1, fmt: num, unit: "deals", one: ["deal", "deals"] },
    },
    groups: {
      type: { tab: "Voucher type", path: i => i.home },
      year: { tab: "Year", path: i => { const key = `y${i.d.year}`; GROUPS[key] = `${i.d.year}`; return [key, i.home[0]]; } },
      price: { tab: "Price", path: split(PRICE) },
      none: { tab: "Nothing", path: () => [] },
    },
    sorts: { size: ["Box size", -1], name: ["Name", 1], year: ["Year", -1, i => i.d.year, d3.max], price: ["Value", -1, i => i.d.price] },
    facets: [
      { options: options(["closed", "Closed", i => !i.pending], ["signed", "Signed, not closed", i => i.pending]) },
      { label: "Voucher type", options: areas(["RPD", "TD", "MCM"]) },
      { label: "Price", options: PRICE },
    ],
    views: ["tree", "bar", "list"],
    range: { name: "Year", min: d3.min(BIO.prvDeals, p => p.year), max: d3.max(BIO.prvDeals, p => p.year),
      stack: [["RPD", COLORS.RPD], ["TD", COLORS.TD], ["MCM", COLORS.MCM]], group: i => i.d.type, of: i => i.d.price,
      say: (a, b) => a === b ? `${a}` : `${a}–${b}`, tip: n => usd(n),
      presets: [["All", 0, 9999], ["Since 2020", 2020, 9999], ["Since 2024", 2024, 9999]] },
  },
};
for (const s of Object.values(SETS)) {              // two names may share a slug
  const seen = {};
  for (const i of s.items) { const n = seen[i.id] = (seen[i.id] || 0) + 1; if (n > 1) i.id += `-${n}`; }
}

const VIEWS = {
  tree: ["Tree", "M1.5 1.5h13v13h-13zM8 1.5v13M8 7h6.5M11 7v7.5"],
  bar: ["Bar", "M2 1v14M2 3.5h11M2 8h8M2 12.5h5"],
  map: ["Map", "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM1.5 8h13M8 1.5c-4 4-4 9 0 13M8 1.5c4 4 4 9 0 13"],
  list: ["Raw data", "M1 3h14M1 6.5h14M1 10h14M1 13.5h14"],
};

/* ---------- state and URL ---------- */
const firstMetric = set => Object.keys(SETS[set].metrics)[0];
const firstGroup = set => Object.keys(SETS[set].groups)[0];
const fresh = set => ({ set, metric: firstMetric(set), by: firstGroup(set), on: [], view: SETS[set].views[0], path: [], q: "", country: "",
  lo: SETS[set].range?.min, hi: SETS[set].range?.max, open: "", sort: "size", flip: false });

function readURL() {
  const p = new URLSearchParams(location.search);
  const s = fresh(Object.hasOwn(SETS, p.get("data")) ? p.get("data") : location.hash === "#ecosystem" ? "vouchers" : "drugs");
  const S = SETS[s.set], r = S.range;
  if (Object.hasOwn(S.metrics, p.get("size"))) s.metric = p.get("size");
  if (Object.hasOwn(S.groups, p.get("by"))) s.by = p.get("by");
  const known = S.facets.flatMap(f => f.options.map(o => o.key));
  s.on = known.filter(k => (p.get("only") || "").split(".").includes(k));
  const [, minus, sort] = /^(-?)(.*)$/.exec(p.get("sort") || "");
  if (sort === "size" || COLS[s.set].some(c => c[0] === sort)) { s.sort = sort; s.flip = !!minus; }
  if (S.views.includes(p.get("view"))) s.view = p.get("view");
  if (location.hash === "#shortlist") s.view = "list";          // old links to the list
  regroup(s);
  s.path = (p.get("path") || "").split(".").filter(k => GROUPS[k]);
  if (!S.items.some(i => s.path.every((k, n) => i.path[n] === k))) s.path = [];
  s.q = p.get("q") || "";
  s.country = S.items.some(i => i.d.countries?.includes(p.get("in"))) ? p.get("in") : "";
  const m = /^(\d+)-(\d+)$/.exec(p.get("range") || "");
  if (m && r) { s.lo = clamp(+m[1], r.min, r.max); s.hi = clamp(+m[2], s.lo, r.max); }
  if (S.items.some(i => i.id === p.get("open"))) s.open = p.get("open");
  return s;
}
function toURL(s) {
  const d = fresh(s.set), p = new URLSearchParams();
  const put = (k, v, def) => v !== def && p.set(k, v);
  put("data", s.set, "drugs"); put("size", s.metric, d.metric); put("by", s.by, d.by); put("only", s.on.join("."), ""); put("view", s.view, d.view);
  put("sort", (s.flip ? "-" : "") + s.sort, "size");
  put("path", s.path.join("."), ""); put("q", s.q.trim(), ""); put("in", s.country, "");
  put("range", `${s.lo}-${s.hi}`, `${d.lo}-${d.hi}`); put("open", s.open, "");
  return location.pathname + (p.size ? `?${p}` : "");
}
/* item.path is where an item sits under the grouping in use */
function regroup(s) { const { path } = SETS[s.set].groups[s.by]; for (const i of SETS[s.set].items) i.path = path(i); }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let st = readURL();
/* how: "push" adds a Back step, "replace" doesn't, "none" leaves the URL for later */
function set(change, how = "push") {
  if (change.set) { clearTimeout(typing); $("search").value = change.q || ""; $("list").scrollTop = 0; }
  st = { ...st, open: "", ...change };
  if (change.by || change.set) regroup(st);
  if (how !== "none") {
    const url = toURL(st);
    if (url !== location.pathname + location.search) history[how === "push" ? "pushState" : "replaceState"](null, "", url);
  }
  if (Object.keys(change).length === 1 && "open" in change) { hideTip(); drawPanel(); }
  else draw(true);
}
addEventListener("popstate", () => set(readURL(), "none"));
document.addEventListener("click", e => {
  const link = e.target.closest("a[data-browse]");
  if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  history.pushState(null, "", link.href);
  set(readURL(), "none");
  if (!st.open) $("sets").querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
});

/* ---------- selection ---------- */
const S = () => SETS[st.set];
const M = () => S().metrics[st.metric];
const inRange = i => !S().range || (i.bin >= st.lo && i.bin <= st.hi);
const inPath = i => st.path.every((k, n) => i.path[n] === k);
/* does an item pass a facet, given the choices switched on? */
const passes = (i, f, on = st.on) => {
  const picked = f.options.filter(o => on.includes(o.key));
  return !picked.length || (f.every ? picked.every(o => o.test(i)) : picked.some(o => o.test(i)));
};
function matching(skip) {                            // everything but the range and the zoom
  const query = st.q.trim().toLowerCase(), words = query.split(/\s+/).filter(Boolean);
  const facets = S().facets.filter(f => f !== skip);
  const screen = programs.find(p => query === p.name.toLowerCase() || query === p.id);
  return S().items.filter(i => facets.every(f => passes(i, f)) && (!st.country || i.d.countries.includes(st.country)) &&
    (words.every(w => i.text.includes(w)) || (screen && i.d.screens?.includes(screen.id))));
}
const plural = (n, [one, many]) => `${num(n)} ${n === 1 ? one : many}`;
const amount = (v, metric = M()) => metric.unit ? `${metric.fmt(v)} ${metric.unit}` : metric.fmt(v);

/* ---------- order ---------- */
/* Some list columns have no meaning for groups; the other views then fall back to box size. */
const sortKey = () => st.view === "list" || S().sorts[st.sort] ? st.sort : "size";
const column = key => COLS[st.set].find(c => c[0] === key);
const sortDir = key => (S().sorts[key]?.[1] ?? 1) * (st.flip ? -1 : 1);
const byName = (a, b) => a.localeCompare(b, "en", { numeric: true });
function inOrder(kids) {                             // groups and drugs side by side
  const key = sortKey(), dir = sortDir(key), [, , of, sum = d3.sum] = S().sorts[key];
  const name = k => k.item ? k.item.name : k.label;
  const val = key === "size" ? k => k.value : of && (k => k.item ? of(k.item) : sum(k.items, of));
  return [...kids].sort((a, b) => (val ? dir * (val(a) - val(b)) || b.value - a.value : dir * byName(name(a), name(b))) || byName(name(a), name(b)));
}

/* nested groups: {key, path, label, color, value, n, kids:[group|{item,value}]} */
function build(items) {
  const m = M(), root = { path: [], label: S().root, value: 0, n: 0, kids: [], items: [], map: {} };
  for (const item of items) {
    const value = m.of(item);
    let at = root; at.value += value; at.n++; at.items.push(item);
    item.path.forEach((key, depth) => {
      if (!at.map[key]) at.kids.push(at.map[key] = { key, path: item.path.slice(0, depth + 1), label: GROUPS[key],
        color: COLORS[key] || at.color || "var(--cream)", value: 0, n: 0, kids: [], items: [], map: {} });
      at = at.map[key]; at.value += value; at.n++; at.items.push(item);
    });
    at.kids.push({ item, value });
  }
  return root;
}
const at = (root, path) => path.reduce((g, k) => g?.map[k], root);

/* ---------- treemap ---------- */
const HEAD = 25, PAD = 5;
let cells = new Map();                               // id -> cell on screen, for hover, click and arrow keys

/* Boxes too small to use are gathered into one grey "+N others" box. */
function gather(g, perUnit, depth) {
  const min = g.kids[0]?.item ? 560 : 2100;
  const kids = g.kids.filter(k => k.value > 0).sort((a, b) => b.value - a.value);
  const small = depth ? kids.filter(k => k.value * perUnit < min) : [];
  const keep = small.length > 1 ? kids.filter(k => !small.includes(k)) : kids;
  const out = keep.map(k => k.item ? k : { ...k, kids: gather(k, perUnit, 1) });
  if (small.length > 1) out.push({ others: small.reduce((n, k) => n + (k.item ? 1 : k.n), 0), all: !keep.length,
    path: g.path, value: d3.sum(small, k => k.value) });
  return out;
}

function layout(node, W, H) {
  const perUnit = W * H * .72 / node.value;
  const last = !node.kids.some(k => !k.item);        // zoomed all the way in: show every box
  const data = { ...node, kids: gather(node, perUnit, last ? 0 : 1) };
  const root = d3.hierarchy(data, d => d.kids).sum(d => d.kids ? 0 : d.value);
  root.each(n => {                                   // the "+N others" box always goes last
    if (!n.children) return;
    const place = new Map(inOrder(n.children.map(k => k.data).filter(d => !d.others)).map((d, i) => [d, i]));
    n.children.sort((a, b) => (place.get(a.data) ?? Infinity) - (place.get(b.data) ?? Infinity));
  });
  // squarified boxes look best but only read in order from large to small
  const tile = sortKey() === "size" && !st.flip ? d3.treemapSquarify : d3.treemapBinary;
  const roomy = d => !d.depth || (d.x1 - d.x0 > 44 && d.y1 - d.y0 > 44);
  d3.treemap().tile(tile).size([W, H]).round(true).paddingInner(0)
    .paddingTop(d => roomy(d) ? HEAD : 3).paddingRight(d => roomy(d) ? PAD : 3)
    .paddingBottom(d => roomy(d) ? PAD : 3).paddingLeft(d => roomy(d) ? PAD : 3)(root);
  return root.descendants().map(n => {
    const d = n.data, w = n.x1 - n.x0 + 1, h = n.y1 - n.y0 + 1;    // +1: neighbours share a border
    const group = !!d.kids, id = d.item ? d.item.id : `${group ? "g" : "o"}:${d.path.join(".")}`;
    const color = d.item ? COLORS[d.item.home[0]] : d.color;
    const c = { id, x: n.x0, y: n.y0, w, h, d, group, base: !n.depth, color, parent: n.parent?.data };
    if (group) {
      const total = d.path.length < 2 ? `${d.label} ${M().fmt(d.value)}` : d.label;
      c.font = w > 150 ? 13 : w > 90 ? 11 : 9;
      c.label = !roomy(n) ? "" : total.length * c.font * .6 > w - 10 ? d.label : total;
    } else {
      const asset = st.set === "assets" && d.item?.d;
      let text = d.others ? (d.all ? `${d.others} ${S().noun[+(d.others > 1)]}` : `+${d.others} others`) : d.item.name;
      if (asset && w < 125 && text.includes(" / ")) {
        const parts = text.split(" / ");
        text = `${parts[0]} +${parts.length - 1}`;
      }
      Object.assign(c, fit(text, w - 11.5, h - 8, d.others ? 11 : 14));
      if (asset && w >= 140 && h >= 95) {
        const max = Math.floor((w - 14) / 7.5), label = fit(text, w - 14, h - 52, 16);
        if (label.font >= 12 && label.label === text) {
          Object.assign(c, label);
          c.detail = [cut(asset.org, max), cut(asset.disease, max)];
        }
      }
    }
    return c;
  });
}

/* Largest type that fits; whole words first, then broken words, then cut short. */
function fit(text, w, h, max) {
  const cw = .605, lh = 1.16;
  const lines = (f, wrap, words = text.split(/\s+/)) => {
    const per = Math.floor(w / (f * cw));
    if (per < 1) return Infinity;
    let n = 1, used = 0;
    for (const word of words) {
      if (word.length > per && !wrap) return Infinity;
      if (used && used + 1 + word.length <= per) { used += 1 + word.length; continue; }
      if (used) n++;
      n += Math.ceil(word.length / per) - 1;
      used = word.length % per || per;
    }
    return n;
  };
  for (const wrap of [false, true])
    for (let f = max; f >= (wrap ? 8 : 9); f--) if (lines(f, wrap) * f * lh <= h) return { label: text, font: f };
  for (let n = text.length - 1; n > 3; n--) {
    const label = text.slice(0, n).trimEnd() + "…";
    if (lines(8, true, label.split(/\s+/)) * 8 * lh <= h) return { label, font: 8 };
  }
  return { label: "", font: 8 };
}

let lastPlace = "";
function drawTree(node, animate) {
  const stage = $("stage"), W = stage.clientWidth, H = stage.clientHeight;
  const list = layout(node, W - 1, H - 1);
  const refocus = stage.contains(document.activeElement);
  const place = [st.set, st.path, st.metric, st.by, st.on, st.sort, st.flip].join();
  stage.classList.toggle("move", animate && !calm.matches && place !== lastPlace);
  lastPlace = place;
  cells = new Map(list.map(c => [c.id, c]));
  d3.select(stage).selectAll(".bars,.map,.empty").remove();
  d3.select(stage).selectAll("button.cell").data(list, c => c.id)
    .join(enter => enter.append("button").attr("class", "cell new").call(b => b.append("span")),
      keep => keep.classed("new", false))
    .order()
    .attr("data-id", c => c.id).attr("tabindex", -1)
    .classed("group", c => c.group).classed("base", c => c.base).classed("others", c => !!c.d.others)
    .classed("pending", c => !!c.d.item?.pending)
    .attr("aria-disabled", c => c.base ? "true" : null)
    .attr("aria-label", c => c.d.item ? `${c.d.item.name}, ${say(c.d.item)}` : c.d.others ? `${c.d.others} more in ${c.parent.label}, zoom in`
      : `${c.d.label}, ${plural(c.d.n, S().noun)}, ${amount(c.d.value)}${c.base ? "" : ", zoom in"}`)
    .style("--c", c => c.color || null)
    .style("left", c => `${c.x}px`).style("top", c => `${c.y}px`)
    .style("width", c => `${c.w}px`).style("height", c => `${c.h}px`)
    .style("font-size", c => `${c.font}px`)
    .each(function (c) {
      const label = this.firstChild;
      // fit() measures whitespace breaks. An extra break after a hyphen can add a line.
      label.textContent = st.set === "assets" ? c.label.replaceAll("-", "‑") : c.label;
      label.style.lineHeight = c.group ? `${HEAD - 1}px` : "";
      if (c.detail) {
        const detail = document.createElement("small");
        detail.textContent = c.detail.join("\n");
        label.append(detail);
      }
    });
  const first = stage.querySelector(".cell:not(.base)");
  if (first) { first.tabIndex = 0; if (refocus && !stage.contains(document.activeElement)) first.focus({ preventScroll: true }); }
}
/* "12 EEA countries", "no trials found", "$150M" */
function say(item, metric = M()) {
  const v = metric.of(item);
  return !v && metric.none ? metric.none : metric.one ? plural(v, metric.one) : metric.fmt(v);
}

/* ---------- bars ---------- */
function drawBars(node) {
  const stage = $("stage"), kids = inOrder(node.kids.filter(k => k.value > 0));
  const max = d3.max(kids, k => k.value);
  cells = new Map();
  const seg = (k, whole, color) => {
    const id = k.item ? k.item.id : `g:${k.path.join(".")}`;
    if (!cells.has(id)) cells.set(id, { id, d: k, group: !k.item, parent: whole });
    return `<button data-id="${esc(id)}" tabindex="-1" aria-label="${esc(k.item ? k.item.name : k.label)}" style="--c:${color};flex:${k.value} 1 0"></button>`;
  };
  stage.innerHTML = `<div class="bars">${kids.map(k => {
    const id = k.item ? k.item.id : `g:${k.path.join(".")}`, color = k.color || COLORS[k.item.home[0]];
    cells.set(id, { id, d: k, group: !k.item, parent: node });
    const parts = k.item ? [k] : inOrder(k.kids.filter(x => x.value > 0));
    return `<div class="bar"><button data-id="${esc(id)}">${esc(k.item ? k.item.name : k.label)}</button>
      <div class="track"><div class="fill" style="width:calc((100% - 80px) * ${k.value / max})">${parts.map(x => seg(x, k.item ? node : k, x.color || (x.item ? COLORS[x.item.home[0]] : color))).join("")}</div><b>${M().fmt(k.value)}</b></div></div>`;
  }).join("")}</div>`;
}

/* ---------- map ---------- */
let world = null;
async function drawMap(items) {
  const stage = $("stage"), W = stage.clientWidth, H = stage.clientHeight, token = stage.token = {};
  try { world ||= await d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json"); } catch { /* bubbles still work */ }
  if (stage.token !== token || st.view !== "map") return;
  const tally = d3.rollup(items.flatMap(i => i.d.countries), v => v.length, c => c);
  const spots = BIO.countries.filter(c => tally.get(c.name)).map(c => ({ ...c, n: tally.get(c.name) })).sort((a, b) => b.n - a.n);
  const europe = { type: "MultiPoint", coordinates: [[-20, 65], [33, 35], [26, 68], [-9, 37], [14, 35]] };
  const proj = d3.geoConicConformal().rotate([-12, 0]).center([0, 52]).parallels([40, 64]).fitExtent([[24, 24], [W - 24, H - 24]], europe);
  const r = d3.scaleSqrt([0, d3.max(BIO.countries, c => c.n)], [0, Math.min(W, H) / 19]);
  cells = new Map();
  stage.innerHTML = `<div class="map"><svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Approvals by country"></svg></div>`;
  const svg = d3.select(stage).select("svg"), path = d3.geoPath(proj.clipExtent([[-5, -5], [W + 5, H + 5]]));
  if (world) svg.append("g").selectAll("path").data(topojson.feature(world, world.objects.countries).features).join("path").attr("class", "land").attr("d", path);
  // countries off this part of the world sit along the bottom edge
  let off = 0;
  for (const s of spots) {
    [s.x, s.y] = proj([s.lon, s.lat]) || [NaN, NaN];
    if (!(s.x > 0 && s.x < W && s.y > 0 && s.y < H)) { s.x = 50 + off++ * 90; s.y = H - 46; s.away = true; }
  }
  // nudge crowded bubbles apart, each as near its country as it can sit
  for (const s of spots) { s.r = Math.max(4, r(s.n)); s.x0 = s.x; s.y0 = s.y; if (s.away) { s.fx = s.x; s.fy = s.y; } }
  d3.forceSimulation(spots).force("x", d3.forceX(s => s.x0).strength(.3)).force("y", d3.forceY(s => s.y0).strength(.3))
    .force("apart", d3.forceCollide(s => s.r + 1).iterations(4)).stop().tick(160);
  const g = svg.append("g").selectAll("g").data(spots).join("g").attr("transform", s => `translate(${s.x},${s.y})`)
    .attr("tabindex", 0).attr("role", "button").attr("data-id", s => `c:${s.name}`)
    .attr("aria-label", s => `${s.name}, ${plural(s.n, S().noun)}`);
  g.append("circle").attr("r", s => s.r);
  g.filter(s => r(s.n) > 9 || s.away).append("text").attr("dy", ".35em").text(s => s.away && r(s.n) < 10 ? "" : s.n);
  g.filter(s => s.away).append("text").attr("dy", s => s.r + 15).text(s => s.name);
  spots.forEach(s => cells.set(`c:${s.name}`, { id: `c:${s.name}`, country: s, total: items.length }));
}

/* ---------- list ---------- */
function sorted(items) {
  const key = sortKey(), dir = sortDir(key), miss = v => v == null || v === "";
  const of = key !== "size" ? column(key)[2] : st.set === "programs" ? i => i.order : M().of;
  return [...items].sort((a, b) => {
    const x = of(a), y = of(b);
    if (miss(x) || miss(y)) return miss(x) - miss(y) || a.name.localeCompare(b.name);
    return dir * (typeof x === "number" ? x - y : byName(x, y)) || a.name.localeCompare(b.name);
  });
}
function browse(key, p, text) {
  const url = toURL({ ...fresh(key), view: "list", on: [`for-${p.id}`] });
  return `<a data-browse href="${esc(url)}" aria-label="Review ${p[key]} ${key} for ${esc(p.name)}">${esc(text)}</a>`;
}
function listValue(i, [key, , of, right]) {
  const v = of(i);
  if (st.set === "programs") {
    if (right) return v ? browse(key, i.d, num(v)) : "—";
    if (key === "name") {
      const warning = i.d.check?.status === "Found" ? "" : " · Recheck source";
      return `<strong>${esc(v)}</strong><small>${esc(i.d.type)}${warning}</small>`;
    }
    if (key === "timing" && i.d.dates) {
      const [label, date] = v.split(" · ");
      return `<b>${esc(label)}</b>${date ? `<time>${esc(date)}</time>` : ""}`;
    }
    return esc(v);
  }
  if (st.set === "assets" && key === "kind") return `<span class="kind ${i.d.kind}">${esc(v)}</span>`;
  return esc(right ? (v == null ? "—" : v.toLocaleString("en-US", { useGrouping: st.set === "drugs" })) : cut(v || "—", 90));
}
function drawList(items) {
  const cols = COLS[st.set], now = sortKey() === "size" ? { value: "price", count: "" }[st.metric] ?? st.metric : sortKey(), dir = sortDir(sortKey());
  $("listHead").innerHTML = `<tr>${cols.map(([k, label, , right]) => `<th class="${right ? "n" : ""}" aria-sort="${k !== now ? "none" : dir > 0 ? "ascending" : "descending"}"><button data-sort="${k}">${label}</button>${k === now ? (dir > 0 ? " ↑" : " ↓") : ""}</th>`).join("")}</tr>`;
  $("list").setAttribute("aria-label", S().root);
  $("listRows").innerHTML = sorted(items).map(i => `<tr data-id="${esc(i.id)}" tabindex="0">${cols.map(col =>
    `<td class="${col[3] ? "n" : ""}" data-field="${col[0]}" data-label="${esc(col[1])}">${listValue(i, col)}</td>`).join("")}</tr>`).join("") ||
    `<tr><td colspan="${cols.length}">No matches. <button id="clearList">Clear filters</button></td></tr>`;
}
$("listHead").addEventListener("click", e => {
  const k = e.target.dataset.sort; if (k == null) return;
  const now = e.target.closest("th").getAttribute("aria-sort") !== "none";
  set({ sort: k, flip: now && !st.flip }, "replace");
  $("listHead").querySelector(`[data-sort="${k}"]`).focus();
});

/* ---------- toolbar, breadcrumb, note ---------- */
function drawTools() {
  const seg = (host, rows, now) => {
    const html = rows.map(([k, label, icon]) => `<button data-k="${k}" aria-pressed="${[].concat(now).includes(k)}"${icon ? ` title="${esc(label)}" aria-label="${esc(label)}"` : ""}>${icon ? `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${icon}"/></svg>` : ""}<span>${esc(label)}</span></button>`).join("");
    const keep = host.contains(document.activeElement) && document.activeElement.dataset.k;
    host.innerHTML = html;
    if (keep) host.querySelector(`[data-k="${keep}"]`)?.focus();
  };
  seg($("sets"), Object.entries(SETS).map(([k, s]) => [k, s.tab]), st.set);
  seg($("metrics"), Object.entries(S().metrics).map(([k, m]) => [k, m.tab]), st.metric);
  const quick = S().facets[0].options;
  seg($("filters"), [["all", "All"], ...quick.map(o => [o.key, o.label])], quick.some(o => st.on.includes(o.key)) ? st.on : "all");
  seg($("views"), S().views.map(k => [k, ...VIEWS[k]]), st.view);
  const pick = (host, rows, now) => { $(host).innerHTML = rows.map(([k, label]) => `<option value="${k}"${k === now ? " selected" : ""}>${esc(label)}</option>`).join(""); };
  pick("by", Object.entries(S().groups).map(([k, g]) => [k, g.tab]), st.by);
  const sorts = Object.entries(S().sorts).map(([k, s]) => [k, k === "size" && st.view !== "tree" ? M().title : s[0]]);
  const extra = st.view === "list" ? COLS[st.set].filter(c => !S().sorts[c[0]]).map(c => [c[0], c[1]]) : [];
  pick("sort", [...sorts, ...extra], sortKey());
  const up = sortDir(sortKey()) > 0;
  $("flip").textContent = up ? "↑" : "↓";
  $("flip").setAttribute("aria-label", up ? "Lowest or A first. Reverse the order" : "Highest or Z first. Reverse the order");
  const directory = st.set === "programs";
  $("metrics").hidden = Object.keys(S().metrics).length === 1;
  $("views").hidden = S().views.length === 1;
  $("search").setAttribute("aria-label", `Search ${S().tab}`);
  $("search").placeholder = st.set === "programs" ? "Search programs" : "Search";
  $("search").title = st.set === "assets" ? "Search names, conditions, institutions, patents or NCT IDs" : `Search ${S().tab}`;
  $("title").innerHTML = `${S().title} <u>${directory ? "and deadlines" : esc(M().title)}</u>`;
}
const choose = (id, change) => $(id).addEventListener("click", e => { const k = e.target.closest("button")?.dataset.k; if (k) change(k); });
choose("sets", k => {
  const next = fresh(k);
  if (st.set !== "programs" && SETS[k].views.includes(st.view)) next.view = st.view;
  set(next);
});
choose("metrics", metric => set({ metric }));
choose("filters", k => { const quick = S().facets[0]; k === "all" ? set({ on: st.on.filter(x => !quick.options.some(o => o.key === x)) }) : toggle(k); });
/* switch one choice on or off, keeping the order the facets list them in */
function toggle(key) {
  const f = S().facets.find(f => f.options.some(o => o.key === key)), only = f === S().facets[0] && !f.every;   // Closed or Signed, never both
  const on = st.on.includes(key) ? st.on.filter(k => k !== key) : [...st.on.filter(k => !only || !f.options.some(o => o.key === k)), key];
  set({ on: S().facets.flatMap(f => f.options.map(o => o.key)).filter(k => on.includes(k)) });
}
$("by").addEventListener("change", e => set({ by: e.target.value, path: [] }));
$("sort").addEventListener("change", e => set({ sort: e.target.value, flip: false }));
$("flip").addEventListener("click", () => set({ sort: sortKey(), flip: !st.flip }));

/* ---------- filter sheet ---------- */
function drawFacets() {
  const extra = S().facets.slice(1), n = st.on.filter(k => extra.some(f => f.options.some(o => o.key === k))).length + !!st.country;
  $("moreCount").textContent = n ? ` ${n}` : "";
  const keep = $("facets").contains(document.activeElement) && (document.activeElement.dataset.k || document.activeElement.id);
  // each count is what you would see with that choice on its own, next to the other filters
  const row = f => {
    const pool = matching(f).filter(i => inRange(i) && inPath(i));
    return `<fieldset><legend>${f.label}</legend><div class="pills">${f.options.map(o => {
      const count = pool.filter(o.test).length, on = st.on.includes(o.key);
      return `<button data-k="${o.key}" aria-pressed="${on}"${count || on ? "" : " disabled"}>${esc(o.label)} <small>${count}</small></button>`;
    }).join("")}</div></fieldset>`;
  };
  const where = st.set !== "drugs" ? "" : `<fieldset><legend>Approved in</legend><select id="country" aria-label="Approved in"><option value="">Any country</option>${
    BIO.countries.map(c => c.name).sort().map(c => `<option${c === st.country ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></fieldset>`;
  $("facets").innerHTML = extra.map(row).join("") + where + `<button class="wipe" id="wipe">Clear all filters</button>`;
  if (keep) ($("facets").querySelector(`[data-k="${keep}"]`) || $(keep))?.focus({ preventScroll: true });
}
$("facets").addEventListener("click", e => {
  if (e.target.id === "wipe") return reset();
  const k = e.target.closest("button")?.dataset.k; if (k) toggle(k);
});
$("facets").addEventListener("change", e => { if (e.target.id === "country") set({ country: e.target.value }); });
choose("views", view => set({ view }));

function drawLine(items, node) {
  const crumbs = [[S().root, []], ...st.path.map((k, n) => [GROUPS[k], st.path.slice(0, n + 1)])];
  const chip = st.country ? `<button class="chip" id="uncountry" aria-label="Clear country">Approved in ${esc(st.country)} ✕</button>` : "";
  const extra = S().facets.slice(1).flatMap(f => f.options).filter(o => st.on.includes(o.key))
    .map(o => `<button class="chip" data-off="${o.key}" aria-label="Remove filter: ${esc(o.label)}">${esc(o.label)} ✕</button>`).join("");
  const shown = plural(items.length, S().noun) + {
    drugs: " approved abroad, never in the US", vouchers: ", from filings and seller disclosures",
    assets: " · rights unverified", programs: " · select a program for criteria or a count for records",
  }[st.set];
  $("crumbs").innerHTML = (st.path.length
    ? crumbs.map(([label, p], n) => n < crumbs.length - 1 ? `<button data-path="${p.join(".")}">${esc(label)}</button><span class="sep">›</span>` : `<span aria-current="true">${esc(label)}</span>`).join("")
    : esc(shown)) + extra + chip;
  const activeScreens = programs.filter(p => st.on.includes(`for-${p.id}`));
  $("screenInfo").hidden = !activeScreens.length;
  $("screenInfo").innerHTML = activeScreens.map(p => `<div>${programLink(p)} ${esc(p.screen)}</div>`).join("");
  const notes = [];
  if (st.view === "tree" || st.view === "bar") {
    const zero = items.filter(i => !M().of(i)).length;
    if (zero) notes.push(`${plural(zero, S().noun)} not drawn: ${M().none}`);
    const top = d3.greatest(items, i => M().of(i));
    if (top && node && items.length > 9 && M().of(top) > .3 * node.value) notes.push(`${top.name} alone is ${pct(M().of(top) / node.value)}`);
  }
  if (st.set === "programs") notes.push("Counts are for review, not eligibility");
  if (st.set === "assets" && BIO.registry.stale) notes.push(`Study refresh failed. Showing ${BIO.registry.as_of} data`);
  if (st.view === "map") notes.push("Pick a country to see its drugs");
  $("note").textContent = notes.join(". ");
  const context = $("context");
  context.hidden = !["assets", "programs"].includes(st.set);
  if (st.set === "assets") {
    const legend = ["listing", "disclosure", "study"].map(kind => {
      const n = items.filter(i => i.d.kind === kind).length;
      return `<span class="kind ${kind}">${GROUPS[kind]} · ${n}</span>`;
    }).join("");
    context.innerHTML = legend + `<span>${st.metric === "ip" ? "References are not patent families or proof of rights." : "A stopped study does not mean development ended."}</span>`;
  } else if (st.set === "programs") {
    context.textContent = `Reviewed ${BIO.reviewed}. Searches may overlap. Check the official sources for changes.`;
  }
}
$("crumbs").addEventListener("click", e => {
  if (e.target.id === "uncountry") return set({ country: "" });
  if (e.target.dataset.off) return toggle(e.target.dataset.off);
  const p = e.target.dataset.path; if (p != null) set({ path: p ? p.split(".") : [] });
});

/* ---------- range brush ---------- */
function drawRange(items) {
  $("range").hidden = !S().range;
  if (!S().range) return;
  const r = S().range, bins = d3.range(r.min, r.max + 1), w = 100 / bins.length;
  const sums = new Map(bins.map(b => [b, Object.fromEntries(r.stack.map(([k]) => [k, 0]))]));
  for (const i of items) if (sums.has(i.bin)) sums.get(i.bin)[r.group(i)] += r.of(i);
  const total = b => d3.sum(Object.values(sums.get(b))), max = d3.max(bins, total) || 1;
  $("rangeName").textContent = r.name;
  $("presets").innerHTML = r.presets.map(([label, a, b], n) => {
    const lo = clamp(a, r.min, r.max), hi = clamp(b, r.min, r.max);
    return `<button data-n="${n}" aria-pressed="${lo === st.lo && hi === st.hi}">${label}</button>`;
  }).join("");
  $("legend").innerHTML = r.stack.length > 1 ? r.stack.map(([k, c]) => `<span><i style="--c:${c}"></i>${GROUPS[k]}</span>`).join("") : "Bar height: number of drugs";
  $("brush").innerHTML = bins.map((b, n) => `<div class="bin ${b < st.lo || b > st.hi ? "off" : ""} ${bins.length > 15 && b % 5 ? "thin" : ""}" style="left:${n * w}%;width:${w}%" title="${r.say(b, b)}: ${r.tip(total(b))}">
      <div class="stack" style="height:${total(b) / max * 100}%">${r.stack.map(([k, c]) => `<i style="--c:${c};flex:${sums.get(b)[k]} 0 0"></i>`).join("")}</div><small>${b}</small></div>`).join("")
    + `<div class="sel ${(st.lo + st.hi) / 2 < (r.min + r.max) / 2 && st.hi < r.min + bins.length / 4 ? "low" : ""}" style="left:${(st.lo - r.min) * w}%;width:${(st.hi - st.lo + 1) * w}%"><output>${r.say(st.lo, st.hi)}</output></div>`
    + [["lo", st.lo - r.min], ["hi", st.hi - r.min + 1]].map(([k, n]) => `<div class="handle" data-h="${k}" role="slider" tabindex="0" aria-label="${k === "lo" ? "Lowest" : "Highest"} ${r.name}" aria-valuemin="${r.min}" aria-valuemax="${r.max}" aria-valuenow="${st[k]}" style="left:${n * w}%"></div>`).join("");
}
$("presets").addEventListener("click", e => {
  const n = e.target.dataset.n; if (n == null) return;
  const r = S().range, [, a, b] = r.presets[n];
  set({ lo: clamp(a, r.min, r.max), hi: clamp(b, r.min, r.max) });
  $("presets").children[n].focus();
});
{
  const brush = $("brush");
  let drag = null, frame = 0;
  const bin = e => { const b = brush.getBoundingClientRect(), r = S().range; return clamp(r.min + Math.floor((e.clientX - b.left) / b.width * (r.max - r.min + 1)), r.min, r.max); };
  brush.addEventListener("pointerdown", e => {
    if (e.button) return;
    const h = e.target.dataset.h;
    drag = { from: h === "lo" ? st.hi : h === "hi" ? st.lo : bin(e), moved: !h };
    brush.setPointerCapture(e.pointerId);
    if (!h) move(e);
  });
  const move = e => {
    if (!drag) return;
    const b = bin(e), lo = Math.min(drag.from, b), hi = Math.max(drag.from, b);
    if (lo === st.lo && hi === st.hi) return;
    st = { ...st, lo, hi };
    cancelAnimationFrame(frame); frame = requestAnimationFrame(() => draw(false));
  };
  brush.addEventListener("pointermove", move);
  const end = () => { if (drag) { drag = null; cancelAnimationFrame(frame); set({}, "push"); } };
  brush.addEventListener("pointerup", end);
  brush.addEventListener("pointercancel", end);
  brush.addEventListener("keydown", e => {
    const h = e.target.dataset.h, step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key], r = S().range;
    if (!h || !step) return;
    e.preventDefault();
    set(h === "lo" ? { lo: clamp(st.lo + step, r.min, st.hi) } : { hi: clamp(st.hi + step, st.lo, r.max) }, "replace");
    brush.querySelector(`[data-h="${h}"]`).focus();
  });
}

/* ---------- hover card ---------- */
const tip = $("tip");
function tipHTML(c) {
  if (c.country) return `<strong>${esc(c.country.name)}</strong><em>${num(c.country.n)}<small>${S().noun[+(c.country.n !== 1)]}</small></em><div><span>${pct(c.country.n / c.total)}</span><span>of this selection</span></div>`;
  const d = c.d, m = M(), item = d.item;
  const big = m.fmt(d.value), unit = item && m.one ? m.one[+(d.value !== 1)] : m.unit;
  const name = item ? item.name : d.others ? (d.all ? c.parent.label : `${d.others} others`) : d.label;
  const rows = [[pct(d.value / shown.value), "of Total"]];
  // every enclosing group, from the outside in
  const inside = item ? item.path : d.others ? d.path : d.path.slice(0, -1);
  inside.forEach((_, n) => { const g = at(whole, inside.slice(0, n + 1)); if (g?.value && g.value !== shown.value) rows.push([pct(d.value / g.value), `of ${g.label}`]); });
  if (d.kids) rows.push([num(d.n), S().noun[+(d.n !== 1)]]);
  const more = !item ? "" : st.set === "drugs" ? [item.path.includes(item.home[0]) ? "" : GROUPS[item.home[0]], cut(disease(item.d), 110), flags(item.d).join(", ")].filter(Boolean).map(esc).join("<br>")
    : st.set === "assets" ? [sourceLabel(item.d), item.d.org, item.d.disease, stageLabel(item.d)].map(esc).join("<br>")
    : [item.d.disease, `${item.d.year}, ${item.pending ? "signed, not closed" : "closed"}`].filter(Boolean).map(esc).join("<br>");
  return `<strong>${esc(name)}</strong><em>${big}${unit ? `<small>${unit}</small>` : ""}</em>${rows.map(([a, b]) => `<div><span>${a}</span><span>${esc(b)}</span></div>`).join("")}${more ? `<p>${more}</p>` : ""}`;
}
let tipFor = null;
function showTip(c, x, y) {
  if (tipFor !== c) { tip.innerHTML = tipHTML(c); tipFor = c; }
  tip.classList.add("show");
  const w = tip.offsetWidth, h = tip.offsetHeight;
  const left = x + 18 + w > innerWidth - 8 ? x - w - 18 : x + 18, top = y + 18 + h > innerHeight - 8 ? y - h - 14 : y + 18;
  tip.style.transform = `translate(${Math.max(8, left)}px, ${Math.max(8, top)}px)`;
}
function hideTip() { tip.classList.remove("show"); tipFor = null; }
const cellOf = el => cells.get(el.closest?.("[data-id]")?.dataset.id);
$("stage").addEventListener("pointermove", e => {
  if (e.pointerType === "touch") return;
  const c = cellOf(e.target);
  c && !c.base ? showTip(c, e.clientX, e.clientY) : hideTip();
});
$("stage").addEventListener("pointerleave", hideTip);
$("stage").addEventListener("focusin", e => {
  const c = cellOf(e.target); if (!c || !e.target.matches(":focus-visible")) return;
  const b = e.target.getBoundingClientRect(); showTip(c, b.left + b.width / 2, b.top + b.height / 2);
});
$("stage").addEventListener("focusout", hideTip);

/* ---------- picking ---------- */
function pick(c) {
  if (!c || c.base) return;
  hideTip();
  if (c.country) set({ country: c.country.name, view: "tree" });
  else if (c.d.item) set({ open: c.d.item.id });
  else set({ path: c.d.path });
}
$("stage").addEventListener("click", e => { if (e.target.id === "clear") return reset(); pick(cellOf(e.target)); });
$("stage").addEventListener("keydown", e => {
  if (e.target.closest("[role=button]") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); return pick(cellOf(e.target)); }
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], from = cellOf(e.target);
  if (!dir || !from || !e.target.classList.contains("cell")) return;
  e.preventDefault();
  // nearest box that way, by the middle of each one's top edge
  const mid = c => [c.x + c.w / 2, c.y + 8], [x, y] = mid(from);
  const next = d3.least([...cells.values()].filter(c => c !== from && !c.base), c => {
    const [a, b] = mid(c), along = (a - x) * dir[0] + (b - y) * dir[1], across = Math.abs(dir[0] ? b - y : a - x);
    return along > 2 ? along + across * 3 : Infinity;
  });
  const el = next && $("stage").querySelector(`[data-id="${CSS.escape(next.id)}"]`);
  if (el) { e.target.tabIndex = -1; el.tabIndex = 0; el.focus(); }
});
const rowPick = e => {
  if (e.target.id === "clearList") return reset();
  if (e.target.closest("a")) return;
  const id = e.target.closest("tr")?.dataset.id;
  if (id) set({ open: id });
};
$("listRows").addEventListener("click", rowPick);
$("listRows").addEventListener("keydown", e => { if (e.key === "Enter") rowPick(e); });
addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const pop = document.querySelector("details[open]");
  if (pop) { pop.removeAttribute("open"); return pop.querySelector("summary").focus(); }
  if (st.open) return set({ open: "" });
  if (st.path.length && !e.target.closest?.("input")) set({ path: st.path.slice(0, -1) });
});
document.addEventListener("click", e => {
  const inside = e.composedPath();                   // the sheet redraws itself, so the clicked button may be gone
  for (const d of document.querySelectorAll("details[open]"))
    if (!inside.includes(d) || (d.matches(".menu") && !inside.includes(d.querySelector("summary")))) d.removeAttribute("open");
});

function reset() { $("search").value = ""; set({ ...fresh(st.set), view: st.view, by: st.by, sort: st.sort, flip: st.flip }); }

/* ---------- detail panel ---------- */
const STATUS = { PASS: "Pass", FAIL: "Fail", HUMAN: "Review", UNKNOWN: "Unknown" };
let opener = null;
function drawPanel() {
  const panel = $("panel"), item = S().items.find(i => i.id === st.open), was = panel.dataset.id || "";
  const key = item ? `${st.set}:${item.id}` : "";
  if (key === was) return;
  panel.dataset.id = key;
  panel.classList.toggle("open", !!item);
  panel.inert = !item;
  if (!item) { if (opener?.isConnected) opener.focus({ preventScroll: true }); opener = null; return; }
  if (!was) opener = document.activeElement;
  panel.innerHTML = `<button class="close" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14"/></svg></button>${({ drugs: drugHTML, vouchers: dealHTML, assets: assetHTML, programs: programHTML })[st.set](item)}`;
  panel.scrollTop = 0;
  panel.querySelector(".close").focus({ preventScroll: true });
}
$("panel").addEventListener("click", e => { if (e.target.closest(".close")) set({ open: "" }); });

const facts = rows => rows.filter(([, v]) => v).map(([k, v]) => `<div class="fact"><span>${k}</span><div>${esc(v)}</div></div>`).join("");
const sourceLink = (label, url) => `<a target="_blank" rel="noopener noreferrer" href="${esc(url)}">${esc(label)} ↗</a>`;
const programLink = (p, label) => `<a data-browse href="${esc(toURL({ ...fresh('programs'), open: p.id }))}">${esc(label || screenName(p))}</a>`;
function screensHTML(item) {
  const matches = linked(item);
  return matches.length ? `<h3>FDA screens to review</h3><div class="links">${matches.map(p => programLink(p)).join("")}</div>
    <p class="fine">These links explain why this record surfaced. They do not establish eligibility.</p>` : "";
}
function assetHTML(item) {
  const a = item.d, study = a.kind === "study", listing = a.kind === "listing";
  const caution = listing ? "The stage is what the listing reports. Verify later human use, patent status, ownership and licensing terms with the office. No §529 check has been run."
    : study ? "This is the sponsor’s registry explanation, not an independent finding. Other factors may apply. A stopped study does not establish a failed or discontinued program. Interventions may include comparators."
    : "The company disclosed an end to development at that time. Check subsequent activity, rights and the underlying evidence before drawing conclusions.";
  const sources = [sourceLink(listing ? "Licensing office" : study ? a.id.toUpperCase() : "SEC filing", a.url)];
  if (!study) for (const id of a.studies || []) sources.push(sourceLink(id, `https://clinicaltrials.gov/study/${id}`));
  for (const id of a.ip || []) sources.push(sourceLink(id, `https://patents.google.com/?q=${encodeURIComponent(id)}`));
  return `<h2 id="panelName">${esc(a.name)}</h2><p class="where">${esc(sourceLabel(a))} · ${esc(a.org)}</p>
    <h3>${study ? "Why the study stopped" : listing ? "What the listing reports" : "Company decision"}</h3>
    <p>${study ? `“${esc(a.evidence)}”` : esc(a.evidence)}</p>
    ${facts([["Condition", a.disease], ["Status", stageLabel(a)], [stamp(a), recordDate(a)],
      [listing ? "Docket" : "Study ID", ref(a)], ["Patent references", listing && !a.ip.length ? "None captured" : ""]])}
    <div class="links">${sources.join("")}</div>
    <p class="fine">${caution} Rights availability is unknown.</p>
    ${screensHTML(item)}
    <p class="fine">${study ? `ClinicalTrials.gov snapshot ${esc(BIO.registry.as_of)}. The update date is not the stop date.` : `Source reviewed ${esc(BIO.reviewed)}.`}</p>`;
}
function programHTML(item) {
  const p = item.d, check = p.check;
  const status = check?.status === "Found" ? "Source text found" : check?.status || "Not checked";
  const when = p.id === "rdea" ? `Proposal cutoffs: ${p.dates.join(", ")}.` : "";
  const searches = ["assets", "drugs"].filter(k => p[k]).map(k => browse(k, p, plural(p[k], SETS[k].noun) + (k === "assets" ? " in Assets" : "") + " →"));
  return `<h2 id="panelName">${esc(p.name)}</h2><p class="where">${esc(p.type)} · ${esc(p.stage)}</p>
    <p class="deadline">${esc(timing(p))}</p>
    <p>${esc(p.benefit)}</p>
    <h3>${p.id === "expedited-ind" ? "Watchlist only · intake closed" : "Related searches"}</h3>
    <div class="links browse">${searches.join("") || "No records in this sample"}</div><p>${esc(p.screen)}</p>
    <h3>What FDA looks for</h3><p>${esc(p.gate)}</p>
    <h3>Limits and timing</h3><p>${esc(when)} ${esc(p.limit)}</p>
    <div class="links">${sourceLink(p.id === "prv" ? "US Code §360ff" : "FDA program", p.url)}${p.schedule ? sourceLink("FDA schedule", p.schedule) : ""}
      ${p.id === "prv" ? `<a data-browse href="${esc(toURL({ ...fresh('vouchers'), on: ['RPD'] }))}">Rare pediatric voucher deals →</a>` : ""}</div>
    <p class="fine">Reviewed ${esc(BIO.reviewed)}. ${esc(status)}${check ? ` · ${esc(check.attempted)}` : ""}. Automated checks look for text, not rule changes. Confirm with the source.</p>`;
}
function drugHTML(item) {
  const c = item.d, q = encodeURIComponent(c.name), tags = flags(c), crl = c.crl;
  const say = s => s.charAt(0).toUpperCase() + s.slice(1);
  return `<h2 id="panelName">${esc(c.name)}</h2><p class="where">${esc(item.home.map(k => GROUPS[k]).join(" › "))}</p>
    ${tags.length ? `<div class="tags">${tags.map(t => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
    ${screensHTML(item)}
    <h3>§529 screen${c.elig ? `: ${esc(VERDICT[c.elig.verdict] || c.elig.verdict.replace(/_/g, " ").toLowerCase())}` : ""}</h3>
    ${(c.elig?.criteria || []).map(r => `<div class="crit"><span class="${esc(r.status)}">${STATUS[r.status] || esc(r.status)}</span><div>${esc(say(r.key.replace(/_/g, " ").replace(/\bus\b/, "US")))}<p>${esc(r.note)} <cite>${esc(r.citation)}</cite></p></div></div>`).join("") || "<p>No assessment.</p>"}
    <h3>Facts and signals</h3>
    ${facts([
      ["Disease", disease(c)],
      ["Indication", c.ind],
      ["Approved by", c.sources.map(s => s.replace("EU national (Art57)", "EEA national").replace(" (Art57)", "")).join(", ")],
      ["EEA countries", c.nc ? `${c.nc}: ${c.countries.join(", ")}` : "none listed"],
      ["Standing", (c.fs || "").replace(/_/g, " ")],
      ["Orphanet", c.orpha ? c.orpha.rarity + (c.orpha.prev ? `, about ${num(c.orpha.prev)} people in the US` : "") : "no match"],
      ["EU orphan", c.eu_orphan && `${c.eu_orphan.status}: ${c.eu_orphan.use}`],
      ["US filing", crl ? [crl.kind, crl.application, crl.date].filter(Boolean).join(", ") : "no refusal found (letters since 2024; older ones added by hand)"],
      ["Studied for", c.chembl.join("; ")],
      ["ChEMBL peak", c.max_phase ? `Phase ${c.max_phase} across all recorded indications` : "Not recorded"],
      ["ATC codes", c.codes.join(", ")],
      ["Research", `${c.pubmed == null ? "unknown" : num(c.pubmed)} papers in a rare or pediatric context, ${c.trials == null ? "unknown" : num(c.trials)} trials`],
      ["Notes", c.flags.join(" ")],
    ])}
    <h3>Look it up</h3><div class="links">${[["ChEMBL", `https://www.ebi.ac.uk/chembl/g/#search_results/all/query=${q}`], ["Orphanet", `https://www.orpha.net/en/disease/search?query=${q}`],
      ["PubMed", `https://pubmed.ncbi.nlm.nih.gov/?term=${q}`], ["ClinicalTrials.gov", `https://clinicaltrials.gov/search?intr=${q}`]].map(([t, u]) => `<a target="_blank" rel="noopener" href="${u}">${t}</a>`).join("")}</div>
    <p class="fine">A screening record, not a clearance. Anything marked Review or Unknown still needs a person and, in the end, the FDA.</p>`;
}
function dealHTML(item) {
  const p = item.d;
  return `<h2 id="panelName">${esc(item.name)}</h2><p class="where">${esc(GROUPS[p.type])} voucher</p>
    <h3>Deal</h3>${facts([["Disclosed value", usd(p.price)], ["Year", p.year], ["Status", item.pending ? "signed, not closed" : "closed"], ["Voucher earned for", p.disease]])}
    ${p.type === "RPD" ? `<div class="links">${programLink(programs.find(p => p.id === "prv"), "PRV rules and award cutoff")}</div>` : ""}
    <p class="fine">From filings and seller disclosures, kept by hand and incomplete. Reviewed through ${esc(BIO.market_as_of)}.</p>`;
}

/* ---------- search, share, download ---------- */
let typing;
$("search").value = st.q;
$("search").addEventListener("input", e => { clearTimeout(typing); typing = setTimeout(() => set({ q: e.target.value }, "replace"), 110); });
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2200); }
$("share").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(location.href); toast("Link copied"); }
  catch { toast("Couldn’t copy. The address bar has the link."); }
});
$("download").addEventListener("click", () => {
  const items = sorted(current()), cell = v => { v = String(v ?? ""); if (/^[=+@-]/.test(v)) v = `'${v}`; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const screens = ["FDA screens (review only)", i => linked(i).map(screenName).join("; ")];
  const extra = {
    drugs: [["Highest ChEMBL phase (any use)", i => i.d.max_phase], screens],
    assets: [["Date type", i => stamp(i.d)], ["Date", i => recordDate(i.d)], ["Patent numbers", i => i.d.ip?.join("; ")],
      ["Source evidence", i => i.d.evidence], ["Source URL", i => i.d.url], ["Rights", () => "Unverified"], screens],
    programs: [["Type", i => i.d.type], ["Published dates", i => i.d.dates?.join("; ")], ["Criteria", i => i.d.gate],
      ["Limits", i => i.d.limit], ["Screen (not eligibility)", i => i.d.screen], ["Source URL", i => i.d.url], ["Schedule", i => i.d.schedule], ["Reviewed", () => BIO.reviewed]],
  };
  const cols = [...COLS[st.set].map(([, title, get]) => [title, get]), ...(extra[st.set] || [])];
  const csv = [cols.map(c => c[0]), ...items.map(i => cols.map(c => c[1](i)))].map(r => r.map(cell).join(",")).join("\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `raredisease-${st.set}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`${plural(items.length, S().noun)} downloaded`);
});

/* ---------- draw ---------- */
const current = () => matching().filter(i => inRange(i) && inPath(i));
let whole, shown;                                    // the filtered tree, and the group zoomed into
function draw(animate) {
  hideTip();
  const base = matching(), items = base.filter(inRange);
  whole = build(items);
  const node = at(whole, st.path), here = items.filter(inPath);
  shown = whole;
  document.body.className = `v-${st.view} ${st.set}`;
  drawTools(); drawFacets(); drawLine(here, node); drawRange(base);
  const stage = $("stage");
  if (st.view === "list") drawList(here);
  else if (!node?.value && st.view !== "map" || !here.length) {
    cells = new Map();
    stage.innerHTML = `<div class="empty"><b>Nothing to draw here</b><span>${here.length ? `${plural(here.length, S().noun)}, but ${M().none}` : "No match for this search and filters"}</span><button id="clear">Clear filters</button></div>`;
  } else if (st.view === "map") drawMap(here);
  else if (st.view === "bar") drawBars(node);
  else drawTree(node, animate);
  drawPanel();
}
$("fresh").textContent = `Drug data built ${BIO.generated}. Voucher deals reviewed through ${BIO.market_as_of}. Listings, filings and FDA programs reviewed ${BIO.reviewed}. Study snapshot ${BIO.registry.as_of}${BIO.registry.stale ? " (refresh failed)" : ""}.`;
draw(false);
let size = "";
new ResizeObserver(([e]) => {
  const now = `${Math.round(e.contentRect.width)}x${Math.round(e.contentRect.height)}`;
  if (size && now !== size && st.view !== "list") draw(false);
  size = now;
}).observe($("stage"));
