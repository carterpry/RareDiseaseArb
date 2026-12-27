"""Update public business-stop signals and recheck the FDA sources. No eligibility decisions.

Run independently of the drug matcher. No API keys, patient data or third-party
HTML go into the build. A failed refresh preserves the dated registry snapshot.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from html import unescape
from http.client import HTTPException
import json
from pathlib import Path
import re
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
CATALOG = HERE / 'report' / 'opportunities.json'
OUT = HERE / 'data' / 'out' / 'lead_watch.json'
API = 'https://clinicaltrials.gov/api/v2/studies'
# Broad registry retrieval, then a strict local condition match. The registry
# also returns synonyms and unrelated studies (including healthy volunteers).
CONDITIONS = {
    'Neurology': ['muscular dystrophy', 'Friedreich', 'Huntington', 'Rett syndrome',
                  'spinal muscular atrophy', 'Angelman', 'neurofibromatosis', 'Timothy syndrome'],
    'Blood disorders': ['hemophilia', 'haemophilia', 'sickle cell', 'thalassemia', 'polycythemia vera'],
    'Metabolic & other': ['Pompe disease', 'Gaucher', 'Fabry', 'phenylketonuria', 'galactosemia',
                          'lysosomal storage', 'epidermolysis bullosa', 'cystic fibrosis', 'retinitis pigmentosa'],
    'Bone disorders': ['achondroplasia', 'osteogenesis imperfecta', 'osteopetrosis'],
}
STOP = re.compile(r'\b(portfolio|strateg\w*|business|(?:re|de)prioriti\w*|funding|company (?:decision|closure))\b', re.I)


def get(url):
    if urlsplit(url).hostname not in {'clinicaltrials.gov', 'www.fda.gov', 'uscode.house.gov'}:
        raise ValueError('unexpected feed host')
    req = Request(url, headers={'User-Agent': 'PublicCatalogReader/1.0'})
    with urlopen(req, timeout=14) as r:
        return r.read().decode('utf-8')


def study_row(record):
    p = record['protocolSection']
    s = p['statusModule']
    stop = ' '.join((s.get('whyStopped') or '').split())
    status = s['overallStatus']
    sponsor = p['sponsorCollaboratorsModule']['leadSponsor']
    if (sponsor['class'] != 'INDUSTRY' or status not in {'TERMINATED', 'WITHDRAWN'}
            or not STOP.search(stop)):
        return None
    matches = []
    for condition in p['conditionsModule']['conditions']:
        label = re.sub(r'[\s‐‑–-]+', ' ', condition.lower())
        if re.search(r'\b(?:non ?|without )cystic fibrosis\b', label):
            continue
        for area, terms in CONDITIONS.items():
            if any(re.search(r'\b' + re.escape(t.lower()) + r'\b', label) for t in terms):
                matches.append((condition, area))
                break
    drugs = {}
    for i in p['armsInterventionsModule']['interventions']:
        name = ' '.join(i['name'].split())
        if not name or i['type'] not in {'DRUG', 'BIOLOGICAL'}:
            continue
        if not re.search(r'\b(placebo|sham|saline|vehicle)\b', name, re.I):
            drugs.setdefault(name.casefold(), name)
    if not matches or not drugs:
        return None
    nct = p['identificationModule']['nctId']
    if not re.fullmatch(r'NCT\d{8}', nct):
        raise ValueError('unexpected registry ID')
    updated = date.fromisoformat(s['lastUpdatePostDateStruct']['date']).isoformat()
    return {'id': nct.lower(), 'name': ' / '.join(drugs.values()), 'org': sponsor['name'],
            'area': matches[0][1], 'disease': '; '.join(dict.fromkeys(m[0] for m in matches)),
            'status': status.title(), 'evidence': stop, 'date': updated,
            'url': 'https://clinicaltrials.gov/study/' + nct}


def registry(fetch=get):
    params = {
        'filter.overallStatus': 'TERMINATED,WITHDRAWN',
        'filter.advanced': ('AREA[LeadSponsorClass]INDUSTRY AND AREA[InterventionType](DRUG OR BIOLOGICAL) '
                            'AND AREA[WhyStopped](portfolio OR strategic OR business OR reprioritization '
                            'OR deprioritization OR funding OR "company decision" OR "company closure")'),
        'query.cond': ' OR '.join('"' + t + '"' for terms in CONDITIONS.values() for t in terms),
        'fields': ('NCTId,LeadSponsorName,LeadSponsorClass,InterventionName,InterventionType,'
                   'Condition,LastUpdatePostDate,WhyStopped,OverallStatus'),
        'pageSize': 200, 'countTotal': 'true', 'sort': 'LastUpdatePostDate:desc',
    }
    rows, seen, total = [], set(), None
    while True:
        data = json.loads(fetch(API + '?' + urlencode(params)))
        if total is None:
            total = data['totalCount']
        for study in data['studies']:
            nct = study['protocolSection']['identificationModule']['nctId']
            if nct in seen:
                raise ValueError('duplicate registry ID')
            seen.add(nct)
            row = study_row(study)
            if row:
                rows.append(row)
        if not data.get('nextPageToken'):
            break
        if not data['studies'] or len(seen) >= total:
            raise ValueError('inconsistent registry pagination')
        params['pageToken'] = data['nextPageToken']
    if len(seen) != total or not rows:
        raise ValueError('incomplete or empty registry snapshot')
    return sorted(rows, key=lambda r: (r['date'], r['id']), reverse=True)


def read_text(url):
    text = unescape(re.sub('<[^>]*>', ' ', get(url)))
    return ' '.join(text.split())


def check_program(program, reviewed, today, read=read_text):
    """Check markers, not substantive truth. Never auto-promote a changed or closed program."""
    try:
        pages = [(program['url'], program['marker'])]
        if 'schedule' in program:
            pages.append((program['schedule'], 'through June 30, 2027'))
        status = 'Found'
        for url, marker in pages:
            text = read(url)
            current = re.search(r'Content current as of:\s*(\d+/\d+/\d{4})', text)
            if (marker.lower() not in text.lower() or
                    (current and datetime.strptime(current[1], '%m/%d/%Y').date().isoformat() > reviewed)):
                status = 'Review change'
    except (HTTPException, OSError, ValueError) as exc:
        print(f"::warning::{program['id']} check failed: {exc}")
        status = 'Check failed'
    if status == 'Review change':
        print(f"::warning::{program['id']} source needs review")
    return {'status': status, 'attempted': today}


def refresh(catalog, old, today, load=registry, check=check_program):
    previous = old.get('registry', {})
    try:
        rows = load()
        if not rows or len(rows) < .75 * len(previous.get('rows', [])):
            raise ValueError('unexpected registry shrinkage')
        snapshot = {'as_of': today, 'rows': rows, 'stale': False}
    except (HTTPException, OSError, KeyError, TypeError, ValueError) as exc:
        if not previous.get('rows'):
            raise
        print(f'::warning::Keeping previous study records: {exc}')
        snapshot = {**previous, 'stale': True}
    programs = catalog['programs']
    with ThreadPoolExecutor(max_workers=3) as pool:
        checks = list(pool.map(lambda p: check(p, catalog['reviewed'], today), programs))
    return {'registry': snapshot, 'checks': {p['id']: c for p, c in zip(programs, checks)}}


if __name__ == '__main__':
    prior = json.loads(OUT.read_text()) if OUT.exists() else {}
    result = refresh(json.loads(CATALOG.read_text()), prior, date.today().isoformat())
    temp = OUT.with_suffix('.tmp')
    temp.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    temp.replace(OUT)
    print(f"{len(result['registry']['rows'])} registry signals, {len(result['checks'])} program checks")
