"""Offline registry, catalog and explorer-data checks. No live calls."""
from contextlib import redirect_stdout
from datetime import date
from io import StringIO
import json
from pathlib import Path
import unittest
from urllib.parse import urlsplit

import lead_watch as feed
from report.build_report_data import OUT, SUMMARY, drug_screens, opportunities


def study(nct='NCT12345678', condition='Cystic fibrosis', reason='Business decision'):
    return {'protocolSection': {
        'identificationModule': {'nctId': nct},
        'conditionsModule': {'conditions': [condition]},
        'statusModule': {'overallStatus': 'WITHDRAWN', 'whyStopped': reason,
                         'lastUpdatePostDateStruct': {'date': '2026-11-10'}},
        'sponsorCollaboratorsModule': {'leadSponsor': {'class': 'INDUSTRY', 'name': 'Sponsor'}},
        'armsInterventionsModule': {'interventions': [
            {'type': 'DRUG', 'name': 'Example'}, {'type': 'DRUG', 'name': ' example '},
            {'type': 'BIOLOGICAL', 'name': 'Placebo'}, {'type': 'DEVICE', 'name': 'Device'}]},
    }}


class FeedTests(unittest.TestCase):
    def test_unit_is_one_study(self):
        record = study(reason='Business decision. Program will continue.')
        row = feed.study_row(record)
        self.assertEqual(row['name'], 'Example')
        self.assertEqual(row['status'], 'Withdrawn')
        self.assertIn('Program will continue', row['evidence'])
        self.assertEqual(row['date'], '2026-11-10')
        self.assertEqual(row['url'], 'https://clinicaltrials.gov/study/NCT12345678')

    def test_strict_local_screen(self):
        for condition in ['Breast cancer', 'Non-Cystic Fibrosis Bronchiectasis', 'Noncystic fibrosis', 'Healthy']:
            self.assertIsNone(feed.study_row(study(condition=condition)))
        for reason in [None, 'Safety', 'Recruitment ended']:
            self.assertIsNone(feed.study_row(study(reason=reason)))
        for field, key, value in [('statusModule', 'overallStatus', 'COMPLETED'),
                                  ('armsInterventionsModule', 'interventions', [{'type': 'DRUG', 'name': 'Sham'}]),
                                  ('sponsorCollaboratorsModule', 'leadSponsor', {'class': 'OTHER'})]:
            s = study()
            s['protocolSection'][field][key] = value
            self.assertIsNone(feed.study_row(s))

    def test_all_pages_or_no_update(self):
        def pages(url):
            if 'pageToken=two' in url:
                return json.dumps({'studies': [study('NCT12345679')]})
            return json.dumps({'totalCount': 2, 'studies': [study()], 'nextPageToken': 'two'})
        self.assertEqual(len(feed.registry(pages)), 2)
        for rows in [[study()], [study(), study()]]:
            with self.assertRaises(ValueError):
                feed.registry(lambda _: json.dumps({'totalCount': 2, 'studies': rows}))

    def test_preserve_dated_snapshot(self):
        old = {'registry': {'as_of': '2026-10-04', 'rows': [1, 2, 3, 4], 'stale': False}}
        def error():
            raise TimeoutError()
        with redirect_stdout(StringIO()):
            for load in [error, lambda: [], lambda: [1, 2]]:
                result = feed.refresh({'programs': []}, old, '2026-12-01', load)
                self.assertEqual(result['registry'], dict(old['registry'], stale=True))
            with self.assertRaises(TimeoutError):
                feed.refresh({'programs': []}, {}, '2026-12-01', error)
        self.assertFalse(old['registry']['stale'])

    def test_review_marker_is_not_a_new_review(self):
        p = {'id': 'pilot', 'url': 'page', 'marker': 'intake closed'}
        def status(text):
            with redirect_stdout(StringIO()):
                return feed.check_program(p, '2026-12-01', '2026-12-20', lambda _: text)['status']
        self.assertEqual(status('Intake closed'), 'Found')
        self.assertEqual(status('New round'), 'Review change')
        self.assertEqual(status('Intake closed. Content current as of: 12/18/2026'), 'Review change')

    def test_no_prior_exposure_inference(self):
        drug = dict(orphan=False, eu_orphan=None, orpha=None, trials=0, pubmed=None, max_phase=None, elig=None)
        self.assertEqual(drug_screens(drug), [])
        self.assertEqual(drug_screens(dict(drug, orphan=True, max_phase=2)), ['orphan', 'fast-track', 'breakthrough'])
        drug['elig'] = {'criteria': [{'key': 'no_prior_us_active_moiety', 'status': 'UNKNOWN'}]}
        self.assertNotIn('prv', drug_screens(drug))


class BuiltDataTests(unittest.TestCase):
    def test_published_catalog(self):
        catalog = json.loads(feed.CATALOG.read_text())
        watch = json.loads(feed.OUT.read_text())
        payload = json.loads(Path(OUT).read_text().split('window.BIO = ', 1)[1].strip().removesuffix(';'))
        for key, expected in opportunities(catalog, watch).items():
            self.assertEqual(payload[key], expected, 'Run make report to update data.js')
        programs = {p['id'] for p in payload['programs']}
        self.assertEqual(len(programs), len(payload['programs']))
        self.assertTrue({'expedited-ind', 'rdea', 'prv'} <= programs)
        self.assertEqual(set(watch['checks']), programs)
        for p in payload['programs']:
            dates = [date.fromisoformat(d) for d in p.get('dates', [])]
            self.assertEqual(dates, sorted(set(dates)))
            self.assertIn(urlsplit(p['url']).hostname, ['www.fda.gov', 'uscode.house.gov'])
        ids, studies = set(), set()
        for a in payload['assets']:
            self.assertNotIn(a['id'], ids)
            ids.add(a['id'])
            self.assertRegex(a['id'], '^[a-z0-9-]+$')
            self.assertTrue(a['url'].startswith('https://'))
            self.assertTrue(set(a['screens']) <= programs)
            self.assertNotIn('prv', a['screens'])
            self.assertEqual('expedited-ind' in a['screens'], a['kind'] == 'listing' and a['stage'] == 'Preclinical')
            for nct in a.get('studies', []):
                self.assertNotIn(nct, studies)
                studies.add(nct)
        self.assertTrue({r['id'].upper() for r in watch['registry']['rows']} <= studies)
        source = json.loads(Path(SUMMARY).read_text())['candidates']
        self.assertEqual(len(payload['candidates']), len(source))
        for drug, raw in zip(payload['candidates'], source):
            self.assertNotIn('expedited-ind', drug['screens'])
            self.assertEqual(drug['screens'], drug_screens(drug))
            self.assertTrue(set(drug['screens']) <= programs)
            self.assertEqual(drug['max_phase'] or 0, max([0] + [c.get('phase') or 0 for c in raw.get('chembl') or []]))


if __name__ == '__main__':
    unittest.main()
