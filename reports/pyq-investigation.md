# PYQ bank investigation

## Coverage and method

- The bank registry has 67 papers and 5,805 questions. It contains 52 papers with 90 questions and 15 papers with 75.
- A headless browser opened all 67 registered test routes on the local Vite app and on https://www.protests.in. The check looked for the test runner and answer controls. It did not submit tests, inspect every question visually, or check analysis for a signed-in account.
- The asset audit fetched every registered paper and solution JSON on both hosts. It checked one representative image per paper over HTTP and checked all referenced image paths against the local filesystem.
- Local question assets included 5,770 distinct referenced images. The local filesystem check found no missing image paths. Question screenshots are used as the sole question text for 5,730 questions.

## Findings

1. **Live solutions are behind the workspace.** The production solution JSON differs from the local version for 64 of 67 papers. A basic text check found 5,365 non-bonus production questions across 64 papers with absent, placeholder or answer-only solution text. Examples include 89 questions on 30 January 2024 shift 2 and 90 on 31 January 2024 shift 1. The local check found solution text for all non-bonus questions, but it does not establish correctness or sufficient detail. The earlier solution inventory records 25 key or wording flags and 30 bonus questions.
2. **Cached paper and solution files could remain stale.** The client requested these assets using force-cache. Fetches now revalidate, while successful data remains cached in memory for the current page session.
3. **Paper loading errors were misleading.** Network failures led to the same missing-paper screen as an unknown ID. A route change after a failure could leave the loading indicator visible. The route now resets per paper and offers a retry when fetching fails.
4. **Cloud-only attempts lacked question-wise review.** Analysis previously displayed only the cloud summary even for registered hosted papers. The local fix loads the hosted paper and solutions for a question-by-question review. Detailed attempt telemetry and reattempt state still depend on the data saved for the attempt.
5. **The answer was hard to see for screenshot-based options.** The analysis view highlighted an option letter without explicitly stating the correct letter. The fix displays the correct answer above the options.
6. **A failed question image left the question unreadable.** A failure message and retry action now appear in the test runner, analysis and reattempt views. This is especially relevant for screenshot-only questions.
7. **Some screenshots may be clipped or incomplete.** File existence and browser loading do not confirm that all content is visible. The previous solution audit identified possible transcription and key discrepancies that need question-by-question review.
8. **Solution accuracy and depth are unverified.** Some local entries are concise, AI-assisted drafts and some flag a conflict with the stored key. Presence of text is not evidence of a correct, detailed worked solution.
9. **The bare domain timed out during the check.** The www host responded and was used for the live audit. This result does not establish the cause or how consistently the bare domain fails.

## Verification

- Production build succeeded.
- Full existing test suite passed 517 tests before the added retry regression test. The focused suite passed 39 tests afterwards.
- No deployment was made. Production still serves the older assets and client code.
- Machine-readable details are in `pyq-served-production.json`, `pyq-served-dev.json`, `pyq-browser-production.json` and `pyq-browser-dev.json`.
