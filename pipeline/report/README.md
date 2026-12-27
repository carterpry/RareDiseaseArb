# The explorer (site home page)

A zoomable treemap of every "Funnel A" candidate, after Paradigm's prediction
market explorer: WHO ATC main group, then subgroup, then drug. Each box's area is
the number named in the title.

- **Data set:** Drugs, or Vouchers (disclosed Priority Review Voucher deals)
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

## Rebuilding

```
python3 pipeline/atc.py     # only when the candidate list changes
make report                 # data.js, then _site/
```
