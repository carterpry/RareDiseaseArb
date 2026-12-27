# The explorer (site home page)

A zoomable treemap of every "Funnel A" candidate, after Paradigm's prediction
market explorer: WHO ATC main group, then subgroup, then drug. Each box's area is
the number named in the title.

- **Data set:** Drugs, Assets, FDA programs or Vouchers (disclosed Priority Review Voucher deals)
- **Size by:** EEA countries, drug count, trials or papers (PubMed, rare or
  pediatric context only); for vouchers, value or deals
- **Group:** therapeutic area, disease, strongest signal, checks passed, country
  reach, regulator, trials or nothing; for vouchers, type, year, price or nothing.
  The tint always shows the therapeutic area
- **Sort:** box size, name, countries, trials or papers (year or value for
  vouchers), either way round
- **Filter:** the strip (multi-regulator, EU orphan, US refused, licence pulled,
  rare) adds up, so a drug must match every choice. In each list of the Filters
  menu a drug must match any one choice. Search, a country (picked on the map)
  and the range brush narrow further
- **View:** tree, bar, map or raw data
- **Pick** a group to zoom in, or a drug for its §529 checklist and sources

The URL holds the whole view, so any of it can be linked. `index.html`,
`style.css` and `app.js` are written by hand; `data.js` is generated.

## What the numbers are

Everything is real; nothing is illustrative.

- **Drugs** come from `data/out/summary.json`.
- **Therapeutic areas** come from `data/out/atc.json`, written by `pipeline/atc.py`
  (Wikidata by UNII, then RxNav by name). A drug with codes in several groups gets
  one box: the group most of its codes share, ties going to systemic use. Drugs
  with no code found are Unclassified.
- **Voucher deals** are a manually maintained, incomplete sample in
  `build_report_data.py`, including some unclosed agreements (hatched). Sources
  and corrections are in `sources/18-prv-transaction-market.md`. The monthly
  refresh does not fetch or verify them.

## Asset leads and FDA programs

- `?data=assets` counts one docket per listing, one decision per company
  disclosure and one NCT ID per remaining study. The colors distinguish these
  evidence types. A study can include several drugs, and different studies can
  involve the same drug. The alternate size counts captured patent references,
  not patent families or value. Raw data includes records with no references.
- `opportunities.json` is a small, manually reviewed sample of licensing-office
  listings and company disclosures, plus program rules and dated sources. Keep
  `reviewed` tied to source review. `broad` excludes nonspecific listings from
  the named-condition orphan screen. Studies linked to an issuer decision stay
  searchable under the decision, not as additional leads.
- `pipeline/lead_watch.py` queries ClinicalTrials.gov v2 for industry-led drug
  or biologic trials marked terminated or withdrawn. See `CONDITIONS` and `STOP`
  for the limited condition and business, portfolio or funding vocabulary.
  It checks condition text locally, excludes placebo-like controls and keeps the
  registry reason and posted update date (not the date work ended). It does not
  establish why a whole program ended or whether there are rights to license.
- `?data=programs` is a directory. Select a count for a filtered list, or a
  program for criteria, sources and caveats. The screens in `build_report_data.py`
  are research shortcuts, not changes to the drug pipeline's §529 assessment.
  The closed Expedited IND watchlist uses only listings reporting preclinical
  work. Neither that label nor a zero registry count establishes first human use.
  The highest ChEMBL phase can describe a different indication. Published RDEA
  cutoffs advance by Eastern calendar date; the PRV date is an award cutoff.
- The monthly job refreshes `data/out/lead_watch.json` before building. A failed,
  incomplete, empty or unexpectedly small registry result retains the dated
  snapshot with a stale warning. Source markers and page dates flag programs
  for review; they do not update criteria, reopen applications or advance the
  catalog review date. The licensing and issuer sample is not auto-expanded.

## Rebuilding

```
python3 pipeline/atc.py     # only when the candidate list changes
make watch                  # optional online refresh of the study feed and program checks
make report                 # offline: data.js, then _site/
make test                   # offline matcher + watch and generated data checks
```
