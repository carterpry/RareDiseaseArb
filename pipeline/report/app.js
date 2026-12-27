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

/* ---------- the two data sets ---------- */
const NONE = "X";                                   // drugs with no ATC code found
const VERDICT = { LIKELY_ELIGIBLE_PENDING_REVIEW: "passes first screen, needs review" };
const COLORS = {
  N: "#ebdcf3", C: "#f9daca", A: "#f2f7bf", D: "#f8e1c4", R: "#cfeed7", M: "#d4e1f4",
  G: "#f8d9e3", J: "#b2d4bc", L: "#e2d2be", B: "#f1c2be", H: "#d5d6d6", P: "#f9eddc",
  S: "#cfefef", V: "#e9e5d8", [NONE]: "#f1eee4",
  RPD: "#93dce6", TD: "#bec4ed", MCM: "#f2cc94",
};
const GROUPS = { ...BIO.groups, [NONE]: "Unclassified",
  RPD: "Rare pediatric disease", TD: "Tropical disease", MCM: "Medical countermeasure" };

const SETS = {
  drugs: {
    tab: "Drugs", title: "Rare Disease Optionality by", root: "All candidates", noun: ["drug", "drugs"],
    items: BIO.candidates.map(c => ({
      id: slug(c.name), name: c.name, path: c.cat ? [c.cat, c.sub] : [NONE], bin: c.nc || 0, d: c,
      text: [c.name, c.moiety, c.area, c.ind, c.disease, c.orpha?.disease, ...c.codes, ...c.chembl, ...c.countries,
        ...c.sources, GROUPS[c.cat], GROUPS[c.sub]].join(" ").toLowerCase(),
    })),
    metrics: {
      reach: { tab: "Countries", title: "EEA Reach", of: i => i.d.nc || 0, fmt: num, unit: "country approvals", one: ["EEA country", "EEA countries"], none: "no EEA country" },
      count: { tab: "Drugs", title: "Drug Count", of: () => 1, fmt: num, unit: "drugs", one: ["drug", "drugs"] },
      trials: { tab: "Trials", title: "Registered Trials", of: i => i.d.trials || 0, fmt: num, unit: "trials", one: ["trial", "trials"], none: "no trials found" },
      papers: { tab: "Papers", title: "Rare & Pediatric Papers", of: i => i.d.pubmed || 0, fmt: num, unit: "papers", one: ["rare/pediatric paper", "rare/pediatric papers"], none: "no rare or pediatric papers" },
    },
    filters: {
      all: { tab: "All", test: () => true },
      multi: { tab: "Multi-regulator", test: i => i.d.sources.length > 1 },
      orphan: { tab: "EU orphan", test: i => i.d.eu_orphan },
      refused: { tab: "US refused", test: i => i.d.crl },
      pulled: { tab: "Licence pulled", test: i => i.d.fs === "previously_authorised" },
      rare: { tab: "Rare", test: i => i.d.orpha?.rarity === "rare" },
    },
    views: ["tree", "bar", "map", "list"],
    range: { name: "EEA countries", min: 0, max: 30, stack: [["all", "var(--bars)"]], group: () => "all", of: () => 1,
      say: (a, b) => a === b ? `${a} ${a === 1 ? "country" : "countries"}` : `${a}–${b} countries`,
      tip: n => `${num(n)} ${n === 1 ? "drug" : "drugs"}`,
      presets: [["Any", 0, 30], ["1", 1, 1], ["2+", 2, 30], ["5+", 5, 30], ["10+", 10, 30], ["20+", 20, 30]] },
  },
  vouchers: {
    tab: "Vouchers", title: "Priority Review Voucher Deals by", root: "All tracked deals", noun: ["deal", "deals"],
    items: BIO.prvDeals.map((p, n) => ({
      id: `${slug(p.drug || p.disease || "deal")}-${p.year}-${n + 1}`, name: p.drug || p.disease, path: [p.type], bin: p.year, d: p,
      pending: p.status !== "closed", text: [p.drug, p.disease, p.year, GROUPS[p.type]].join(" ").toLowerCase(),
    })),
    metrics: {
      value: { tab: "Value", title: "Disclosed Value", of: i => i.d.price, fmt: usd, unit: "" },
      count: { tab: "Deals", title: "Deal Count", of: () => 1, fmt: num, unit: "deals", one: ["deal", "deals"] },
    },
    filters: {
      all: { tab: "All", test: () => true },
      closed: { tab: "Closed", test: i => !i.pending },
      signed: { tab: "Signed, not closed", test: i => i.pending },
    },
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
const fresh = set => ({ set, metric: firstMetric(set), filter: "all", view: "tree", path: [], q: "", country: "",
  lo: SETS[set].range.min, hi: SETS[set].range.max, open: "", sort: "" });

function readURL() {
  const p = new URLSearchParams(location.search);
  const s = fresh(SETS[p.get("data")] ? p.get("data") : location.hash === "#ecosystem" ? "vouchers" : "drugs");
  const S = SETS[s.set], r = S.range;
  if (S.metrics[p.get("size")]) s.metric = p.get("size");
  if (S.filters[p.get("only")]) s.filter = p.get("only");
  if (S.views.includes(p.get("view"))) s.view = p.get("view");
  if (location.hash === "#shortlist") s.view = "list";          // old links to the list
  s.path = (p.get("path") || "").split(".").filter(k => GROUPS[k]);
  if (!S.items.some(i => s.path.every((k, n) => i.path[n] === k))) s.path = [];
  s.q = p.get("q") || "";
  s.country = S.items.some(i => i.d.countries?.includes(p.get("in"))) ? p.get("in") : "";
  const m = /^(\d+)-(\d+)$/.exec(p.get("range") || "");
  if (m) { s.lo = clamp(+m[1], r.min, r.max); s.hi = clamp(+m[2], s.lo, r.max); }
  if (S.items.some(i => i.id === p.get("open"))) s.open = p.get("open");
  return s;
}
function toURL(s) {
  const d = fresh(s.set), p = new URLSearchParams();
  const put = (k, v, def) => v !== def && p.set(k, v);
  put("data", s.set, "drugs"); put("size", s.metric, d.metric); put("only", s.filter, "all"); put("view", s.view, "tree");
  put("path", s.path.join("."), ""); put("q", s.q.trim(), ""); put("in", s.country, "");
  put("range", `${s.lo}-${s.hi}`, `${d.lo}-${d.hi}`); put("open", s.open, "");
  return location.pathname + (p.size ? `?${p}` : "");
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let st = readURL();
/* how: "push" adds a Back step, "replace" doesn't, "none" leaves the URL for later */
function set(change, how = "push") {
  st = { ...st, ...change };
  if (how !== "none") {
    const url = toURL(st);
    if (url !== location.pathname + location.search) history[how === "push" ? "pushState" : "replaceState"](null, "", url);
  }
  draw(true);
}
addEventListener("popstate", () => { st = readURL(); $("search").value = st.q; draw(true); });

/* ---------- selection ---------- */
const S = () => SETS[st.set];
const M = () => S().metrics[st.metric];
const inRange = i => i.bin >= st.lo && i.bin <= st.hi;
const inPath = i => st.path.every((k, n) => i.path[n] === k);
function matching() {                                // everything but the range and the zoom
  const words = st.q.toLowerCase().split(/\s+/).filter(Boolean), test = S().filters[st.filter].test;
  return S().items.filter(i => test(i) && (!st.country || i.d.countries.includes(st.country)) && words.every(w => i.text.includes(w)));
}
const plural = (n, [one, many]) => `${num(n)} ${n === 1 ? one : many}`;
const amount = (v, metric = M()) => metric.unit ? `${metric.fmt(v)} ${metric.unit}` : metric.fmt(v);

/* nested groups: {key, path, label, color, value, n, kids:[group|{item,value}]} */
function build(items) {
  const m = M(), root = { path: [], label: S().root, value: 0, n: 0, kids: [], map: {} };
  for (const item of items) {
    const value = m.of(item);
    let at = root; at.value += value; at.n++;
    item.path.forEach((key, depth) => {
      if (!at.map[key]) at.kids.push(at.map[key] = { key, path: item.path.slice(0, depth + 1), label: GROUPS[key],
        color: COLORS[item.path[0]], value: 0, n: 0, kids: [], map: {} });
      at = at.map[key]; at.value += value; at.n++;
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
  const root = d3.hierarchy(data, d => d.kids).sum(d => d.kids ? 0 : d.value)
    .sort((a, b) => !!a.data.others - !!b.data.others || b.value - a.value);
  const roomy = d => !d.depth || (d.x1 - d.x0 > 44 && d.y1 - d.y0 > 44);
  d3.treemap().size([W, H]).round(true).paddingInner(0)
    .paddingTop(d => roomy(d) ? HEAD : 3).paddingRight(d => roomy(d) ? PAD : 3)
    .paddingBottom(d => roomy(d) ? PAD : 3).paddingLeft(d => roomy(d) ? PAD : 3)(root);
  return root.descendants().map(n => {
    const d = n.data, w = n.x1 - n.x0 + 1, h = n.y1 - n.y0 + 1;    // +1: neighbours share a border
    const group = !!d.kids, id = d.item ? d.item.id : `${group ? "g" : "o"}:${d.path.join(".")}`;
    const color = d.item ? COLORS[d.item.path[0]] : d.color;
    const c = { id, x: n.x0, y: n.y0, w, h, d, group, base: !n.depth, color, parent: n.parent?.data };
    if (group) {
      const total = d.path.length < 2 ? `${d.label} ${M().fmt(d.value)}` : d.label;
      c.font = w > 150 ? 13 : w > 90 ? 11 : 9;
      c.label = !roomy(n) ? "" : total.length * c.font * .6 > w - 10 ? d.label : total;
    } else {
      const text = d.others ? (d.all ? `${d.others} ${S().noun[+(d.others > 1)]}` : `+${d.others} others`) : d.item.name;
      Object.assign(c, fit(text, w - 11.5, h - 8, d.others ? 11 : 14));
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
  const place = st.set + st.path + st.metric + st.filter;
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
    .each(function (c) { this.firstChild.textContent = c.label; this.firstChild.style.lineHeight = c.group ? `${HEAD - 1}px` : ""; });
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
  const stage = $("stage"), kids = node.kids.filter(k => k.value > 0).sort((a, b) => b.value - a.value);
  const max = kids[0].value;
  cells = new Map();
  const seg = (k, whole, color) => {
    const id = k.item ? k.item.id : `g:${k.path.join(".")}`;
    if (!cells.has(id)) cells.set(id, { id, d: k, group: !k.item, parent: whole });
    return `<button data-id="${esc(id)}" tabindex="-1" aria-label="${esc(k.item ? k.item.name : k.label)}" style="--c:${color};flex:${k.value} 1 0"></button>`;
  };
  stage.innerHTML = `<div class="bars">${kids.map(k => {
    const id = k.item ? k.item.id : `g:${k.path.join(".")}`, color = k.color || COLORS[k.item.path[0]];
    cells.set(id, { id, d: k, group: !k.item, parent: node });
    const parts = k.item ? [k] : k.kids.filter(x => x.value > 0).sort((a, b) => b.value - a.value);
    return `<div class="bar"><button data-id="${esc(id)}">${esc(k.item ? k.item.name : k.label)}</button>
      <div class="track"><div class="fill" style="width:calc((100% - 80px) * ${k.value / max})">${parts.map(x => seg(x, k.item ? node : k, color)).join("")}</div><b>${M().fmt(k.value)}</b></div></div>`;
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
const flags = c => [c.orphan && "orphan", c.orpha?.rarity === "rare" && "rare disease", c.orpha?.onset === "pediatric" && "pediatric onset",
  c.eu_orphan && "EU orphan designation", c.crl && "US filed & refused", c.sources?.length > 1 && "multi-regulator",
  c.fs === "previously_authorised" && "licence pulled"].filter(Boolean);
const disease = c => c.orpha?.disease || c.area || c.disease || (c.ind || "").replace(/\.$/, "") || "";
const cut = (s, n) => s.length > n ? s.slice(0, n).trimEnd() + "…" : s;
const COLS = {
  drugs: [["Drug", i => i.name], ["Therapeutic area", i => GROUPS[i.path.at(-1)]], ["Disease", i => disease(i.d)],
    ["EEA countries", i => i.d.nc || 0, 1], ["Trials", i => i.d.trials ?? null, 1], ["Rare/ped. papers", i => i.d.pubmed ?? null, 1], ["Flags", i => flags(i.d).join(", ")]],
  vouchers: [["Drug", i => i.name], ["Type", i => GROUPS[i.path[0]]], ["Disease", i => i.d.disease], ["Year", i => i.d.year, 1],
    ["Value ($M)", i => i.d.price, 1], ["Status", i => i.pending ? "signed, not closed" : "closed"]],
};
function sorted(items) {
  const cols = COLS[st.set], [n, dir] = st.sort ? st.sort.split(":").map(Number) : [st.set === "drugs" ? 3 : 3, -1];
  const [, of] = cols[n], miss = v => v == null || v === "";
  return [...items].sort((a, b) => {
    const x = of(a), y = of(b);
    if (miss(x) || miss(y)) return miss(x) - miss(y) || a.name.localeCompare(b.name);
    return dir * (typeof x === "number" ? x - y : x.localeCompare(y)) || a.name.localeCompare(b.name);
  });
}
function drawList(items) {
  const cols = COLS[st.set], [n, dir] = st.sort ? st.sort.split(":").map(Number) : [3, -1];
  $("listHead").innerHTML = `<tr>${cols.map(([label, , right], k) => `<th class="${right ? "n" : ""}" aria-sort="${k !== n ? "none" : dir > 0 ? "ascending" : "descending"}"><button data-sort="${k}">${label}</button>${k === n ? (dir > 0 ? " ↑" : " ↓") : ""}</th>`).join("")}</tr>`;
  $("listRows").innerHTML = sorted(items).map(i => `<tr data-id="${esc(i.id)}" tabindex="0">${cols.map(([, of, right]) =>
    `<td class="${right ? "n" : ""}">${esc(right ? (of(i) == null ? "—" : of(i).toLocaleString("en-US", { useGrouping: st.set === "drugs" })) : cut(of(i) || "—", 90))}</td>`).join("")}</tr>`).join("");
}
$("listHead").addEventListener("click", e => {
  const k = e.target.dataset.sort; if (k == null) return;
  const [n, dir] = (st.sort || "3:-1").split(":").map(Number);
  set({ sort: `${k}:${+k === n ? -dir : COLS[st.set][k][2] ? -1 : 1}` }, "none");
  $("listHead").querySelector(`[data-sort="${k}"]`).focus();
});

/* ---------- toolbar, breadcrumb, note ---------- */
function drawTools() {
  const seg = (host, rows, now) => {
    const html = rows.map(([k, label, icon]) => `<button data-k="${k}" aria-pressed="${k === now}">${icon ? `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${icon}"/></svg>` : ""}${esc(label)}</button>`).join("");
    const keep = host.contains(document.activeElement);
    host.innerHTML = html;
    if (keep) host.querySelector('[aria-pressed="true"]')?.focus();
  };
  seg($("sets"), Object.entries(SETS).map(([k, s]) => [k, s.tab]), st.set);
  seg($("metrics"), Object.entries(S().metrics).map(([k, m]) => [k, m.tab]), st.metric);
  seg($("filters"), Object.entries(S().filters).map(([k, f]) => [k, f.tab]), st.filter);
  seg($("views"), S().views.map(k => [k, ...VIEWS[k]]), st.view);
  $("title").innerHTML = `${S().title} <u>${esc(M().title)}</u>`;
}
const choose = (id, change) => $(id).addEventListener("click", e => { const k = e.target.closest("button")?.dataset.k; if (k) change(k); });
choose("sets", k => { $("search").value = ""; set({ ...fresh(k), view: SETS[k].views.includes(st.view) ? st.view : "tree" }); });
choose("metrics", metric => set({ metric }));
choose("filters", filter => set({ filter }));
choose("views", view => set({ view }));

function drawLine(items, node) {
  const crumbs = [[S().root, []], ...st.path.map((k, n) => [GROUPS[k], st.path.slice(0, n + 1)])];
  const chip = st.country ? `<button class="chip" id="uncountry" aria-label="Clear country">Approved in ${esc(st.country)} ✕</button>` : "";
  const shown = `${plural(items.length, S().noun)}${st.set === "drugs" ? " approved abroad, never in the US" : ", from filings and seller disclosures"}`;
  $("crumbs").innerHTML = (st.path.length
    ? crumbs.map(([label, p], n) => n < crumbs.length - 1 ? `<button data-path="${p.join(".")}">${esc(label)}</button><span class="sep">›</span>` : `<span aria-current="true">${esc(label)}</span>`).join("")
    : esc(shown)) + chip;
  const notes = [];
  if (st.view === "tree" || st.view === "bar") {
    const zero = items.filter(i => !M().of(i)).length;
    if (zero) notes.push(`${plural(zero, S().noun)} not drawn: ${M().none}`);
    const top = d3.greatest(items, i => M().of(i));
    if (top && node && items.length > 9 && M().of(top) > .3 * node.value) notes.push(`${top.name} alone is ${pct(M().of(top) / node.value)}`);
  }
  if (st.view === "map") notes.push("Pick a country to see its drugs");
  $("note").textContent = notes.join(". ");
}
$("crumbs").addEventListener("click", e => {
  if (e.target.id === "uncountry") return set({ country: "" });
  const p = e.target.dataset.path; if (p != null) set({ path: p ? p.split(".") : [] });
});

/* ---------- range brush ---------- */
function drawRange(items) {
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
  const up = item ? item.path : d.others ? d.path : d.path.slice(0, -1);
  up.forEach((_, n) => { const g = at(whole, up.slice(0, n + 1)); if (g?.value && g.value !== shown.value) rows.push([pct(d.value / g.value), `of ${g.label}`]); });
  if (d.kids) rows.push([num(d.n), S().noun[+(d.n !== 1)]]);
  const more = !item ? "" : st.set === "drugs" ? [cut(disease(item.d), 110), flags(item.d).join(", ")].filter(Boolean).map(esc).join("<br>")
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
const rowPick = e => { const id = e.target.closest("tr")?.dataset.id; if (id) set({ open: id }); };
$("listRows").addEventListener("click", rowPick);
$("listRows").addEventListener("keydown", e => { if (e.key === "Enter") rowPick(e); });
addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (document.querySelector(".menu[open]")) return document.querySelector(".menu").removeAttribute("open");
  if (st.open) return set({ open: "" });
  if (st.path.length && !e.target.closest?.("input")) set({ path: st.path.slice(0, -1) });
});
document.addEventListener("click", e => { const m = document.querySelector(".menu[open]"); if (m && !e.target.closest(".menu > summary")) m.removeAttribute("open"); });

function reset() { $("search").value = ""; set({ ...fresh(st.set), view: st.view }); }

/* ---------- detail panel ---------- */
const STATUS = { PASS: "Pass", FAIL: "Fail", HUMAN: "Review", UNKNOWN: "Unknown" };
let opener = null;
function drawPanel() {
  const panel = $("panel"), item = S().items.find(i => i.id === st.open), was = panel.dataset.id || "";
  if ((item?.id || "") === was) return;
  panel.dataset.id = item?.id || "";
  panel.classList.toggle("open", !!item);
  panel.inert = !item;
  if (!item) { if (opener?.isConnected) opener.focus({ preventScroll: true }); opener = null; return; }
  if (!was) opener = document.activeElement;
  panel.innerHTML = `<button class="close" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14"/></svg></button>${st.set === "drugs" ? drugHTML(item) : dealHTML(item)}`;
  panel.scrollTop = 0;
  panel.querySelector(".close").focus({ preventScroll: true });
}
$("panel").addEventListener("click", e => { if (e.target.closest(".close")) set({ open: "" }); });

const facts = rows => rows.filter(([, v]) => v).map(([k, v]) => `<div class="fact"><span>${k}</span><div>${esc(v)}</div></div>`).join("");
function drugHTML(item) {
  const c = item.d, q = encodeURIComponent(c.name), tags = flags(c), crl = c.crl;
  const say = s => s.charAt(0).toUpperCase() + s.slice(1);
  return `<h2 id="panelName">${esc(c.name)}</h2><p class="where">${esc(item.path.map(k => GROUPS[k]).join(" › "))}</p>
    ${tags.length ? `<div class="tags">${tags.map(t => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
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
  const csv = [COLS[st.set].map(c => c[0]), ...items.map(i => COLS[st.set].map(c => c[1](i)))].map(r => r.map(cell).join(",")).join("\n");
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
  drawTools(); drawLine(here, node); drawRange(base);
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
$("fresh").textContent = `Drug data built ${BIO.generated}. Voucher deals reviewed through ${BIO.market_as_of}.`;
draw(false);
let size = "";
new ResizeObserver(([e]) => {
  const now = `${Math.round(e.contentRect.width)}x${Math.round(e.contentRect.height)}`;
  if (size && now !== size && st.view !== "list") draw(false);
  size = now;
}).observe($("stage"));
