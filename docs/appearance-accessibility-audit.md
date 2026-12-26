# Appearance and accessibility audit

This is a source-code review of the appearance and accessibility suggestions in the supplied screenshots. It is not a substitute for testing the rendered site with a keyboard, screen reader, contrast tooling, and real mobile devices. Estimates are rough developer time and include focused verification.

## Implemented in this pass

- Shared header and reading pages: a keyboard-visible skip link targets the main landmark. The landing page now has a main landmark too.
- Shared styles: a visible keyboard focus outline and broader reduced-motion handling cover controls and transitions across the app. Existing reduced-motion handling for the landing showcase remains in place.
- PYQ bank: users can clear filters from the no-results state. A cloud-history failure is now visible and retryable, with a warning that attempted papers may not be marked. Local paper access remains available.
- Auth and paywall dialogs: focus enters the dialog, is contained while it is open, and returns to the opener where possible. Escape applies to the topmost dialog. The sign-in dialog scrolls on short screens, and success messages are announced.
- Exam: the current-question and question-navigation landmarks and answer group have descriptive labels. Keyboard focus uses a blue outline suited to the light exam surface.

## Second pass — visual features from the screenshots

- Toasts: app-wide toast region (`src/components/feedback/ToastProvider.tsx`) with info, success and error tones, auto-dismiss, a dismiss button and optional action. Used for mistake undo and notebook changes in Mistakes Hub and for deleting a saved PDF paper.
- Skeletons and layout shifts: shared skeleton components (`src/components/feedback/Skeleton.tsx`) mirror the final layout for page loading, Mistake summary and list, Analytics history, Analysis loading, paper loading and saved custom papers, so content replaces placeholders without a jump.
- Optimistic UI: deleting a mistake removes the row and shows Undo before storage replies; a failed delete rolls back the row and shows an error.
- Clear form errors: the auth dialog validates each field, marks the input with `aria-invalid`, links the message with `aria-describedby` and moves focus to the first invalid field.
- Button feedback: app buttons press down slightly on click; the movement is disabled for reduced motion.
- Scroll position: new pages open at the top and Back/Forward restores the previous offset per history entry. Exam routes are excluded.
- Page transitions: route entrance adds a short fade and rise, only when reduced motion is not requested.

## Findings and suggested next work

| Area | Current state and proposed work | Priority / rough effort |
| --- | --- | --- |
| Dialogs | Focus handling has been implemented and tested for auth and paywall, including a dialog replacement. Verify with a keyboard and screen reader on real browsers and review any other dialogs. | High, 0.5–1 day |
| Test and reattempt | The exam palette and current question now have clearer labels and focus styling. Continue auditing keyboard access, focus order and reattempt mode with assistive technology. Preserve in-progress answers during all changes. | High, 1–3 days |
| Contrast | Shared light and dark tokens exist, but small muted text, placeholder opacity, status colors, charts and the separate exam theme need measured contrast checks. | High, 1–3 days |
| Forms | Auth and PDF upload expose some errors. Audit field-level associations, focus after validation, instructions, and success feedback. | High, 1–2 days |
| Responsive layouts | Many responsive classes already exist. Check landing, PYQ cards, upload editor, charts and test runner at narrow widths and zoom levels. | High, 1–3 days |
| Error and retry states | Images, paper loading and solutions already have retries; this pass adds cloud-history retry to the PYQ bank. Review other data flows and ensure errors are never confused with empty data. | High, 1–2 days |
| Empty states | Mistakes, custom papers and PYQ search have examples. Check analytics, notebooks and filtered views for useful next actions. | Medium, 0.5–1.5 days |
| Feedback and toasts | Several workflows have inline status, but there is no common toast system. Audit save and delete actions first; use persistent, accessible messages for important errors. | Medium, 1–3 days |
| Undo | Consider for deleting mistakes, notebooks or drafts after identifying existing persistence and sync behavior. Clearly define the recovery window and cross-device behavior. | Medium, 1–3 days per workflow |
| Loading and layout shifts | Loading text exists. Measure slow pages and reserve space for images and charts; add skeletons where they represent the eventual layout accurately. | Medium, 1–3 days |
| Scroll position | Define behavior for returning from a paper or analysis to a filtered list before implementing restoration. Protect exam navigation and browser Back behavior. | Medium, 0.5–2 days |
| Theme and tokens | Dark and light themes and shared tokens are present. Audit hard-coded colors and chart palettes in both themes; the exam surface deliberately has its own palette. | Medium, 1–3 days |
| Page transitions and optimistic UI | Existing component transitions are present. Use route animation only where helpful and respect reduced motion; use optimistic feedback only for reversible, safe actions with rollback. | Low, 1–3 days per workflow |

No end-to-end accessibility certification, production visual inspection, or live performance measurement was performed as part of this source audit. Verify the deployed build and test with assistive technology before treating any area as fully accessible.
