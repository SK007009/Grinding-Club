# NTA paper imports

The PYQ bank registers runnable papers in `src/data/hostedPyq.json`.
Each imported paper has a question JSON in `public/papers`, an answer-key
sidecar in `public/solutions`, and full-question WebP crops in
`public/diagrams/<paper-id>`. The crops retain mathematical notation,
tables, diagrams and option content from the source PDF. The runner provides
separate interactive answer controls.

`sources.json` records the source PDF, published answer key and session for
each of the 66 imported papers. The pre-existing featured paper is maintained
separately. The source links and NTA attribution are included in the bank.
NTA's [copyright policy](https://examination.nta.gov.in/policies/copyright/)
describes conditions for study reproduction and exclusions for third-party
material. Verify rights for any additional material before importing it.

## Rebuild

Install Node dependencies with `npm install`, Python with Pillow, and Poppler
with `pdftoppm` on PATH. From the repository root run

```sh
python scripts/nta/build_batch.py --prepare --year 2024
node scripts/nta/verify.mjs
npm test
npm run build
```

Omit `--year` to rebuild the manifest. Use `--only 27-01-2024-Shift1` to
rebuild one paper. `--prepare` downloads and extracts PDFs into `tmp/pdfs`.
Use `--reuse-images` to retain existing complete crop sets. The importer
updates the registry after successful builds and reports rejected papers.

The imported sidecars contain published answers and dropped-question notices.
Worked solution drafts are available for the 2025-04-02 Shift 2 and
2024-01-27 Shift 1 papers. Other imports contain answer keys only. The 2022 keys are the
published NTA keys used during import. The bank currently covers a subset of
2021–2026 and does not include every shift listed by Vedantu.

## Worked solution pilot

The two pilot papers have solution sidecars in `public/solutions`.
The generation checkpoints, manual corrections and cost report are in
`reports`. Run `python scripts/nta/finalize_solutions.py` to rebuild the
sidecars from those saved records without making API calls.

AI drafts are labelled for independent review. Agreement with the answer
key does not verify the derivation. Guided drafts were given the answer
key and cannot be counted as independent solves. The report estimates
API cost from successful responses at the recorded standard rates.
