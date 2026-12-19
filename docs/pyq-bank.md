# Publishing PYQ papers

The PYQ Bank includes a searchable index of references from
[Vedantu](https://www.vedantu.com/jee-main/previous-year-question-paper).
Publisher references open externally. Runnable papers require question content
and assets that you have permission to publish.

## Hosted files

1. Place the question JSON under `public/papers/`, the solution JSON under
   `public/solutions/`, and diagrams under `public/diagrams/<paper>/`.
2. Add an entry to `src/data/hostedPyq.json` with a unique `paperId`, title,
   year, root-relative `questionPath`, optional `solutionPath` and
   `diagramBasePath`, question count, duration and maximum marks.
3. Run the tests and production build. The bank and test route use the same
   registry.

The question file contains `title`, `durationMinutes`, `marking` and a
`questions` array. Each question supplies an id, number, subject, section,
type (`mcq` or `numerical`), statement, correct answer and optional
diagram reference. Options use `key` or `id` and `text`, with an optional
`diagramRef`. Diagram references may be root-relative or relative to the
paper's diagram folder. Use `$...$` and `$$...$$` for LaTeX.

The solution file contains a `solutions` object keyed by question id. Each
entry can contain `solution`, `keyConcept` and `solutionDiagrams` paths.
Use images for tables or complex layouts when text and LaTeX cannot preserve
the original layout. Include accessible text in the statement or solution.

## Exam rules

An optional `sections` array defines each section's id, subject, section
(`A` or `B`), type, optional label and question count. Questions can specify
`sectionId` when multiple sections share a subject and type. A section may
also specify `attemptLimit` and a `marking` object with `correct`,
`incorrect` and `unattempted` values.

For JEE Main 2021–2024 Paper 1, a 90-question paper with 20 MCQs and 10
numerical questions per subject receives a limit of five numerical answers
per subject. Supply the exam and year in the question JSON for this
recognition. Explicit section limits take precedence. The 2025 pattern
contains five numerical questions per subject and needs no selection limit.
For other patterns, author the section rules explicitly.

The 2021 numerical section has no negative marking. The mapper applies this
when no explicit numerical marking scheme is supplied. See the
[2021 NTA bulletin](https://www.nta.ac.in/Download/Notice/Notice_20201216000000.pdf).

The runner permits changing or clearing selected answers at the limit.
If an imported session exceeds a limit, scoring counts the earliest saved
responses, using paper order to break timestamp ties.

## Images and source material

For PDFs you are permitted to use, the PDF to CBT workflow can preserve
question and option crops. Review the extracted content and answer keys
before publishing. Solution screenshots can be added to the solution sidecar
and stored in the same diagram folder. Publisher downloads can contain
memory-based reconstructions, so verify them against the intended paper.

NTA describes the 2025 change in its
[public notice](https://www.nta.ac.in/Download/Notice/Notice_20241017210007.pdf).
