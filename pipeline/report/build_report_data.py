#!/usr/bin/env python3
"""
Build the data payload for the RareDiseaseArb explorer (pipeline/report/).

Reads the pipeline's own summary.json and a compact, manually maintained PRV
transaction table (filings and seller disclosures; see sources/18-prv-transaction-market.md) and writes
data.js — a single `window.BIO = {...}` object the page draws from.

Everything on the page is real: drugs come from the pipeline, their therapeutic
area from atc.json (pipeline/atc.py), and voucher prices from the table below.

Run:  python3 pipeline/report/build_report_data.py
"""
import json, os, re, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
SUMMARY = os.path.join(HERE, "..", "data", "out", "summary.json")
ATC = os.path.join(HERE, "..", "data", "out", "atc.json")
OUT = os.path.join(HERE, "data.js")

# Approx lon/lat centroids for the regulators/countries Article 57 + the other
# loaders can surface. Only used to place bubbles on the world map.
CENTROIDS = {
    "Germany": (10.4, 51.2), "Italy": (12.6, 42.8), "France": (2.3, 46.8),
    "Portugal": (-8.2, 39.6), "Poland": (19.1, 52.1), "Spain": (-3.7, 40.2),
    "Austria": (14.5, 47.6), "Luxembourg": (6.1, 49.8), "Czech Republic": (15.5, 49.8),
    "Belgium": (4.5, 50.6), "Hungary": (19.5, 47.2), "Greece": (22.0, 39.1),
    "Netherlands": (5.3, 52.2), "Ireland": (-8.2, 53.4), "Denmark": (9.5, 56.0),
    "Sweden": (15.3, 62.0), "Finland": (25.7, 64.0), "Norway": (8.5, 61.0),
    "Slovakia": (19.7, 48.7), "Romania": (24.9, 45.9), "Bulgaria": (25.2, 42.7),
    "Croatia": (15.5, 45.1), "Slovenia": (14.8, 46.1), "Lithuania": (23.9, 55.2),
    "Latvia": (24.6, 56.9), "Estonia": (25.0, 58.6), "Cyprus": (33.4, 35.1),
    "Malta": (14.4, 35.9), "Iceland": (-18.6, 64.9), "Liechtenstein": (9.5, 47.2),
    "United Kingdom (Northern Ireland)": (-6.5, 54.6),
    "Canada": (-106.0, 56.0), "Switzerland": (8.2, 46.8), "Norway ": (8.5, 61.0),
}

# RPD/TD/MCM voucher deals, 2014–2026 (sources/18). Prices from filings or
# seller disclosures. Optional
# 6th element = status; "agreement" marks a signed deal not yet confirmed closed.
PRV_DEALS = [
    (2014, 67.5, "RPD", "VIMIZIM", "MPS IVA"),
    (2014, 125.0, "TD", "Miltefosine", "leishmaniasis"),
    (2015, 245.0, "RPD", "CHOLBAM", "bile acid synthesis disorder"),
    (2015, 350.0, "RPD", "UNITUXIN", "neuroblastoma"),
    (2017, 125.0, "RPD", "EXONDYS 51", "Duchenne muscular dystrophy"),
    (2017, 125.0, "RPD", "BRINEURA", "CLN2 / Batten disease"),
    (2017, 130.0, "RPD", "MEPSEVII", "MPS VII / Sly syndrome"),
    (2018, 110.0, "RPD", "LUXTURNA", "RPE65 retinal dystrophy"),
    (2018, 80.0, "MCM", "TPOXX", "smallpox"),
    (2019, 105.0, "RPD", "EPIDIOLEX", "Dravet / LGS"),
    (2020, 100.0, "TD", "ERVEBO", "Ebola virus disease"),
    (2020, 95.0, "RPD", "ZOKINVY", "Hutchinson-Gilford progeria"),
    (2020, 105.0, "RPD", "DANYELZA", "refractory neuroblastoma"),
    (2021, 100.0, "RPD", "IMCIVREE", "POMC / LEPR obesity"),
    (2021, 105.0, "RPD", "RYPLAZIM", "plasminogen deficiency type 1"),
    (2021, 105.0, "RPD", "BYLVAY", "progressive familial intrahepatic cholestasis"),
    (2021, 110.0, "RPD", "LIVMARLI", "Alagille syndrome"),
    (2022, 110.0, "RPD", "VOXZOGO", "achondroplasia"),
    (2022, 110.0, "RPD", "NULIBRY", "molybdenum cofactor deficiency type A"),
    (2022, 110.0, "RPD", "ZTALMY", "CDKL5 deficiency"),
    (2022, 102.0, "RPD", "SKYSONA", "cerebral adrenoleukodystrophy"),
    (2023, 95.0, "RPD", "ZYNTEGLO", "beta-thalassemia"),
    (2023, 102.0, "RPD", "ELEVIDYS", "Duchenne muscular dystrophy"),
    (2023, 100.0, "RPD", "VYJUVEK", "dystrophic epidermolysis bullosa"),
    (2023, 103.0, "RPD", "LYFGENIA", "sickle cell disease"),
    (2024, 103.0, "TD", "IXCHIQ", "chikungunya"),
    (2024, 105.0, "RPD", "XOLREMDI", "WHIM syndrome"),
    (2024, 108.0, "RPD", "OJEMDA", "pediatric low-grade glioma"),
    (2024, 158.0, "RPD", "SOHONOS", "fibrodysplasia ossificans progressiva"),
    (2024, 150.0, "RPD", "DAYBUE", "Rett syndrome"),
    (2024, 150.0, "RPD", "KEBILIDI", "AADC deficiency"),
    (2025, 150.0, "RPD", "MIPLYFFA", "Niemann-Pick type C"),
    (2025, 155.0, "RPD", "ZEVASKYN", "recessive dystrophic EB"),
    (2025, 160.0, "TD", "VIMKUNYA", "chikungunya"),
    (2026, 200.0, "RPD", "MODEYSO", "H3 K27M diffuse glioma"),
    (2026, 205.0, "RPD", "ZYCUBO", "Menkes disease"),
    (2026, 180.0, "RPD", "KRESLADI", "leukocyte adhesion deficiency-I"),
    (2026, 195.0, "RPD", "SEZABY", "neonatal seizures", "closed"),
    (2026, 187.5, "RPD", "YUVIWEL", "achondroplasia", "closed"),
    (2026, 200.0, "RPD", "LOARGYS", "arginase 1 deficiency", "closed"),
    (2026, 195.0, "RPD", "AVLAYAH", "MPS II / Hunter syndrome"),
    # One voucher sold twice; neither its original drug nor its seller is disclosed.
    (2026, 215.0, "RPD", "Undisclosed (Arrowhead bought)", "original drug not disclosed", "closed"),
    (2026, 210.0, "RPD", "GENGLYCOS", "glycogen storage disease Ia", "closed"),
    (2026, 203.0, "RPD", "FAYUVI", "Sanfilippo syndrome type A", "closed"),
    (2026, 190.0, "RPD", "EMCITATE", "MCT8 deficiency", "closed"),
    (2026, 205.0, "RPD", "ISEMBYLD", "spinal muscular atrophy", "closed"),
    (2026, 210.0, "RPD", "Undisclosed (Arrowhead resold)", "original drug not disclosed", "agreement"),
]


# Short names for the 14 WHO ATC main groups (the official ones are paragraphs).
ATC_MAIN = {
    "A": "Digestive & metabolic", "B": "Blood", "C": "Cardiovascular", "D": "Skin",
    "G": "Genitourinary & sex hormones", "H": "Hormones", "J": "Anti-infectives",
    "L": "Cancer & immune", "M": "Musculoskeletal", "N": "Nervous system",
    "P": "Antiparasitic", "R": "Respiratory", "S": "Eyes & ears", "V": "Various",
}
# Tie-break for drugs with codes in several main groups: systemic use before topical.
ATC_ORDER = "LJHNBCMRPGASDV"


def home_code(codes):
    """The one ATC code that decides which box a drug sits in: the main group
    most of its codes share, then ATC_ORDER."""
    if not codes:
        return ""
    mains = [c[0] for c in codes]
    main = min(set(mains), key=lambda m: (-mains.count(m), ATC_ORDER.index(m)))
    return next(c for c in codes if c[0] == main)


def subgroup_label(name):
    """'ANTIOBESITY PREPARATIONS, EXCL. DIET PRODUCTS' -> 'Antiobesity preparations'"""
    name = re.split(r", (?:EXCL|INCL)\.", name)[0]
    return name[:1] + name[1:].lower()


def drug_screens(c):
    """Loose leads for manual review. Do not modify the separate §529 verdict."""
    screens = []
    if c['orphan'] or c['eu_orphan'] or (c['orpha'] or {}).get('rarity') == 'rare':
        screens.append('orphan')
        if c['trials']:
            screens.append('rdea')
        if c['trials'] or c['pubmed'] or c['max_phase']:
            screens.append('fast-track')
        if (c['max_phase'] or 0) >= 2:
            screens.append('breakthrough')
        if (c['max_phase'] or 0) >= 3:
            screens.append('priority-review')
    if any(r['key'] == 'no_prior_us_active_moiety' and r['status'] == 'PASS'
           for r in (c['elig'] or {}).get('criteria', [])):
        screens.append('prv')
    return screens


def opportunities(catalog, watch):
    """Count dockets, issuer decisions and remaining studies, not unique molecules."""
    registry = watch['registry']
    assets, covered = [], set()
    for row in catalog['listings']:
        screens = [] if row.get('broad') else ['orphan']
        if row['stage'] == 'Preclinical':
            screens += ['expedited-ind', 'fast-track']
        assets.append(dict(row, kind='listing', screens=screens))
    for row in catalog['disclosures']:
        covered.update(row['studies'])
        assets.append(dict(row, kind='disclosure', stage='Program ended', screens=['orphan', 'rdea']))
    for row in registry['rows']:
        nct = row['id'].upper()
        if nct not in covered:
            assets.append(dict(row, kind='study', stage=row['status'], studies=[nct], screens=['orphan', 'rdea']))
    programs = [dict(p, check=watch['checks'].get(p['id'])) for p in catalog['programs']]
    return {'assets': assets, 'programs': programs, 'reviewed': catalog['reviewed'],
            'registry': {'as_of': registry['as_of'], 'stale': registry['stale']}}


def main():
    d = json.load(open(SUMMARY))
    with open(os.path.join(HERE, 'opportunities.json')) as f:
        catalog = json.load(f)
    with open(os.path.join(HERE, '..', 'data', 'out', 'lead_watch.json')) as f:
        watch = json.load(f)
    cands = d["candidates"]
    atc = json.load(open(ATC))
    f = d["funnel"]

    # --- per-country candidate counts (real, Article 57 + Canada/Swiss) --------
    ctry = {}
    for c in cands:
        for k in c.get("countries") or []:
            ctry[k] = ctry.get(k, 0) + 1
    countries = []
    for name, n in sorted(ctry.items(), key=lambda kv: -kv[1]):
        lon, lat = CENTROIDS.get(name, CENTROIDS.get(name.strip(), (None, None)))
        if lon is None:
            continue
        countries.append({"name": name.replace(" (Northern Ireland)", " (NI)"),
                          "n": n, "lon": lon, "lat": lat})

    # The table is in announcement order; use the latest six RPD deals.
    recent = [d for d in reversed(PRV_DEALS) if d[2] == "RPD"][:6]
    recent_prices = sorted(p for _, p, *_ in recent)
    top_deal = max(recent, key=lambda x: x[1])
    top_status = top_deal[5] if len(top_deal) > 5 else "closed"

    today = datetime.date.today()   # was hardcoded 2026-08-31; the countdown drifted
    sunset = datetime.date(2029, 9, 30)
    months_to_sunset = max(0, (sunset.year - today.year) * 12 + (sunset.month - today.month))

    # --- full candidate list for the searchable shortlist --------------------
    def pack(c):
        o = c.get("orpha") or None
        eo = c.get("eu_orphan_designation") or None
        chembl = [x["disease"] for x in (c.get("chembl") or [])][:6]
        # one clean disease line, best available source
        disease = ((o or {}).get("name") or c.get("area") or c.get("disease_terms")
                   or c.get("indication") or "")
        codes = atc["drugs"].get(c.get("unii"), {}).get("codes", [])
        code = home_code(codes)
        return {
            "name": c["name"].title(), "moiety": c.get("moiety", ""),
            "sources": c.get("sources", []), "nc": c.get("n_countries", 0),
            "orphan": c.get("orphan", False), "fs": c.get("foreign_status", ""),
            "area": c.get("area", ""), "ind": c.get("indication", ""),
            "disease": disease, "chembl": chembl,
            "max_phase": max((x.get('phase') or 0 for x in c.get('chembl') or []), default=0) or None,
            "atc": code, "codes": codes, "cat": code[:1], "sub": code[:3],
            "countries": [k.replace(" (Northern Ireland)", " (NI)") for k in c.get("countries") or []],
            "pubmed": c.get("pubmed"), "trials": c.get("trials"),
            "flags": c.get("flags", []),
            "orpha": ({"disease": o["name"], "rarity": o["rarity"],
                       "onset": o["onset"], "prev": o.get("us_prevalence_est")} if o else None),
            "eu_orphan": ({"use": eo["use"], "status": eo["status"]} if eo else None),
            "crl": c.get("us_crl") or None,
            "elig": c.get("eligibility") or None,
            "unii": c.get("unii", ""),
        }
    shortlist = [pack(c) for c in cands]
    for c in shortlist:
        c['screens'] = drug_screens(c)

    payload = {
        **opportunities(catalog, watch),
        "generated": d.get("generated", ""),
        "snapshot": d.get("snapshot", ""),
        "market_as_of": "2026-12-27",
        "candidates": shortlist,
        "groups": {**ATC_MAIN, **{k: subgroup_label(v) for k, v in atc["levels"].items()
                                  if len(k) == 3}},
        "headline": {
            "candidates": d["counts"]["named"],
            "orphan": d["counts"]["orphan"],
            "multi_regulator": d["counts"]["multi_regulator"],
            "dossier_only": d["counts"]["dossier_only"],
            "review": d["counts"]["review"],
            "foreign_rows": f["foreign_rows"],
            "in_us": f["in_us"],
            "months_to_sunset": months_to_sunset,
            "prv_low": recent_prices[0], "prv_high": recent_prices[-1],
            "prv_high_status": top_status, "prv_high_drug": top_deal[3],
            "deals": len(PRV_DEALS),
            "peak": max(p for _, p, *_ in PRV_DEALS),
        },
        "countries": countries,
        "prvDeals": [{"year": y, "price": p, "type": t, "drug": dr, "disease": dz,
                      "status": (st[0] if st else "closed")}
                     for y, p, t, dr, dz, *st in PRV_DEALS],
    }

    with open(OUT, "w") as fh:
        fh.write("/* Generated by build_report_data.py — do not edit by hand. */\n")
        fh.write("window.BIO = " + json.dumps(payload, indent=1) + ";\n")
    print(f"wrote {OUT}  ({len(countries)} countries, "
          f"{len(PRV_DEALS)} PRV deals, {d['counts']['named']} candidates)")


if __name__ == "__main__":
    main()
