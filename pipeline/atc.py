#!/usr/bin/env python3
"""
Attach WHO ATC codes to every Funnel-A candidate, for the site's treemap.

summary.json only carries an ATC code for EMA-centralised rows (~25 of 342), so
the code is looked up, in this order:
  1. the EMA code already in summary.json
  2. Wikidata, joined on UNII (the exact substance ID, so no name matching)
  3. RxNav (NLM), by drug name
Level names come from RxClass, never typed in by hand. A drug with no ATC code
found stays unclassified.

Output (committed, so building the site needs no network): data/out/atc.json
  {"levels": {"N": "NERVOUS SYSTEM", "N06": "PSYCHOANALEPTICS", ...},
   "drugs":  {"<unii>": {"codes": ["N06BX13"], "via": "wikidata"}}}

Run:  python3 pipeline/atc.py      (a few seconds)
Deps: stdlib only.
"""
import json, os, re, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SUMMARY = os.path.join(HERE, "data", "out", "summary.json")
OUT = os.path.join(HERE, "data", "out", "atc.json")
WIKIDATA = "https://query.wikidata.org/sparql"
RXCLASS = "https://rxnav.nlm.nih.gov/REST/rxclass/"
UA = {"User-Agent": "python-client/1.0", "Accept": "application/json"}


def get(url, data=None, tries=3, **params):
    body = urllib.parse.urlencode(data).encode() if data else None
    if params:
        url += "?" + urllib.parse.urlencode(params)
    for _ in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, body, UA), timeout=30) as r:
                return json.load(r)
        except Exception as e:
            err = e
    raise err


def key(name):
    return re.sub(r"[^a-z0-9]", "", (name or "").lower())


def from_wikidata(uniis):
    """unii -> set of ATC codes, from items carrying both identifiers."""
    values = " ".join(json.dumps(u) for u in uniis)
    rows = get(WIKIDATA, data={"format": "json", "query":
               "SELECT ?unii ?atc WHERE { VALUES ?unii { %s } ?d wdt:P652 ?unii; wdt:P267 ?atc }" % values})
    out = {}
    for r in rows["results"]["bindings"]:
        out.setdefault(r["unii"]["value"], set()).add(r["atc"]["value"].strip())
    return out


def from_rxnav(c):
    for name in dict.fromkeys(x for x in (c["name"], c.get("moiety")) if x):
        page = get(RXCLASS + "class/byDrugName.json", drugName=name, relaSource="ATC")
        hits = page.get("rxclassDrugInfoList", {}).get("rxclassDrugInfo", [])
        codes = {h["rxclassMinConceptItem"]["classId"] for h in hits
                 if key(h["minConcept"]["name"]) == key(name)}
        if codes:
            return codes
    return set()


def main():
    cands = json.load(open(SUMMARY, encoding="utf-8"))["candidates"]
    classes = get(RXCLASS + "allClasses.json", classTypes="ATC1-4")
    names = {c["classId"]: c["className"] for c in classes["rxclassMinConceptList"]["rxclassMinConcept"]}
    wiki = from_wikidata([c["unii"] for c in cands if c.get("unii")])
    # human-medicine codes only (Wikidata also lists veterinary QA.. ones)
    human = lambda codes: sorted(x for x in codes if x[:1] in names and x[:3] in names)

    drugs, left = {}, []
    for c in cands:
        ema, wd = human({c.get("atc") or ""}), human(wiki.get(c["unii"], ()))
        if ema:
            drugs[c["unii"]] = {"codes": ema + [x for x in wd if x not in ema], "via": "ema"}
        elif wd:
            drugs[c["unii"]] = {"codes": wd, "via": "wikidata"}
        else:
            left.append(c)
    with ThreadPoolExecutor(4) as pool:
        for c, codes in zip(left, pool.map(from_rxnav, left)):
            if human(codes):
                drugs[c["unii"]] = {"codes": human(codes), "via": "rxnav"}

    used = {code[:k] for d in drugs.values() for code in d["codes"] for k in (1, 3, 4)}
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"levels": {k: names[k] for k in sorted(used) if k in names},
                   "drugs": dict(sorted(drugs.items()))}, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    print(f"wrote {OUT}: {len(drugs)}/{len(cands)} classified")


if __name__ == "__main__":
    main()
