# #301 — CareerConnect beta visual evidence

Baseline: `5dbf728bf4fef07ee271faf5a2615a6aae25fb1f` · After: `54d5751f5147090ede91904edac54cc771e53050`.

Newly captured before/after pairs from beta `5dbf728` and revised PR head `54d5751`, at **1160 px desktop** and **390 px emulated phone** in Chromium. The primitive index is also shown in **1160 px dark**. Both sides use identical temporary React showcase source and the same disposable fixtures. Flyout crops include the popup edge; modal captures include the backdrop. The inline phone application comparison is cropped; full screenshots are linked below. The recruiter résumé scene intentionally shows the no-inline-PDF fallback. No fixture route ships; no physical-device or other-browser visual sign-off.

## All 21 primitives

| Scene | Desktop | Phone | Dark desktop |
|---|---|---|---|
| Actions and status — Button, Badge, Alert, Spinner | [Before](./before-desktop-primitives-actions.png) / [After](./after-desktop-primitives-actions.png) | [Before](./before-mobile-primitives-actions.png) / [After](./after-mobile-primitives-actions.png) | [Before](./before-dark-primitives-actions.png) / [After](./after-dark-primitives-actions.png) |
| Form fields — Input, Input Group, Textarea, Field, Label | [Before](./before-desktop-primitives-fields.png) / [After](./after-desktop-primitives-fields.png) | [Before](./before-mobile-primitives-fields.png) / [After](./after-mobile-primitives-fields.png) | [Before](./before-dark-primitives-fields.png) / [After](./after-dark-primitives-fields.png) |
| Choice controls — Checkbox, Radio Group, Slider | [Before](./before-desktop-primitives-choices.png) / [After](./after-desktop-primitives-choices.png) | [Before](./before-mobile-primitives-choices.png) / [After](./after-mobile-primitives-choices.png) | [Before](./before-dark-primitives-choices.png) / [After](./after-dark-primitives-choices.png) |
| Surfaces and feedback — Card, Empty, Separator, Skeleton | [Before](./before-desktop-primitives-surfaces.png) / [After](./after-desktop-primitives-surfaces.png) | [Before](./before-mobile-primitives-surfaces.png) / [After](./after-mobile-primitives-surfaces.png) | [Before](./before-dark-primitives-surfaces.png) / [After](./after-dark-primitives-surfaces.png) |
| Layered controls — closed — Select, Combobox, Dropdown Menu, Dialog, Alert Dialog | [Before](./before-desktop-primitives-overlays.png) / [After](./after-desktop-primitives-overlays.png) | [Before](./before-mobile-primitives-overlays.png) / [After](./after-mobile-primitives-overlays.png) | [Before](./before-dark-primitives-overlays.png) / [After](./after-dark-primitives-overlays.png) |
| Select — open | [Before](./before-desktop-primitives-select-open.png) / [After](./after-desktop-primitives-select-open.png) | [Before](./before-mobile-primitives-select-open.png) / [After](./after-mobile-primitives-select-open.png) | [Before](./before-dark-primitives-select-open.png) / [After](./after-dark-primitives-select-open.png) |
| Combobox — open | [Before](./before-desktop-primitives-combobox-open.png) / [After](./after-desktop-primitives-combobox-open.png) | [Before](./before-mobile-primitives-combobox-open.png) / [After](./after-mobile-primitives-combobox-open.png) | [Before](./before-dark-primitives-combobox-open.png) / [After](./after-dark-primitives-combobox-open.png) |
| Dropdown Menu — open | [Before](./before-desktop-primitives-menu-open.png) / [After](./after-desktop-primitives-menu-open.png) | [Before](./before-mobile-primitives-menu-open.png) / [After](./after-mobile-primitives-menu-open.png) | [Before](./before-dark-primitives-menu-open.png) / [After](./after-dark-primitives-menu-open.png) |
| Dialog — open | [Before](./before-desktop-primitives-dialog-open.png) / [After](./after-desktop-primitives-dialog-open.png) | [Before](./before-mobile-primitives-dialog-open.png) / [After](./after-mobile-primitives-dialog-open.png) | [Before](./before-dark-primitives-dialog-open.png) / [After](./after-dark-primitives-dialog-open.png) |
| Alert Dialog — open | [Before](./before-desktop-primitives-alert-dialog-open.png) / [After](./after-desktop-primitives-alert-dialog-open.png) | [Before](./before-mobile-primitives-alert-dialog-open.png) / [After](./after-mobile-primitives-alert-dialog-open.png) | [Before](./before-dark-primitives-alert-dialog-open.png) / [After](./after-dark-primitives-alert-dialog-open.png) |

## App routes and overlays

| Scene | Desktop | Phone |
|---|---|---|
| Log in | [Before](./before-desktop-app-login.png) / [After](./after-desktop-app-login.png) | [Before](./before-mobile-app-login.png) / [After](./after-mobile-app-login.png) |
| Job search with a selected posting | [Before](./before-desktop-app-search-preview.png) / [After](./after-desktop-app-search-preview.png) | [Before](./before-mobile-app-search-preview.png) / [After](./after-mobile-app-search-preview.png) |
| Candidate application form | [Before](./before-desktop-app-application.png) / [After](./after-desktop-app-application.png) | [Before](./before-mobile-app-application.png) / [After](./after-mobile-app-application.png) |
| Candidate deletes a résumé — confirmation | [Before](./before-desktop-app-delete-dialog.png) / [After](./after-desktop-app-delete-dialog.png) | [Before](./before-mobile-app-delete-dialog.png) / [After](./after-mobile-app-delete-dialog.png) |
| Recruiter opens a résumé — fallback | [Before](./before-desktop-app-resume-dialog.png) / [After](./after-desktop-app-resume-dialog.png) | [Before](./before-mobile-app-resume-dialog.png) / [After](./after-mobile-app-resume-dialog.png) |

## Measured pixel differences

Each pair is top-left aligned on a canvas large enough for both PNGs. ImageMagick AE measured a nonzero normalized difference in all 40 pairs; differing dimensions may also contribute. This is a visual-change check, not an accessibility or correctness metric.

| Scene | Before | After | Changed pixels (normalized AE) |
|---|---|---|---:|
| dark-primitives-actions | 864×401 | 864×401 | 0.78% |
| dark-primitives-alert-dialog-open | 1160×800 | 1160×800 | 0.20% |
| dark-primitives-choices | 864×408 | 864×411 | 1.53% |
| dark-primitives-combobox-open | 411×156 | 411×156 | 1.19% |
| dark-primitives-dialog-open | 1160×800 | 1160×800 | 0.22% |
| dark-primitives-fields | 864×447 | 864×463 | 3.77% |
| dark-primitives-menu-open | 152×161 | 152×161 | 0.66% |
| dark-primitives-overlays | 864×276 | 864×284 | 2.50% |
| dark-primitives-select-open | 412×152 | 412×152 | 0.57% |
| dark-primitives-surfaces | 864×605 | 864×605 | 0.22% |
| desktop-app-application | 1160×1201 | 1160×1144 | 7.56% |
| desktop-app-delete-dialog | 1160×800 | 1160×800 | 0.33% |
| desktop-app-login | 1160×800 | 1160×800 | 0.60% |
| desktop-app-resume-dialog | 1160×800 | 1160×800 | 0.05% |
| desktop-app-search-preview | 1160×826 | 1160×826 | 0.30% |
| desktop-primitives-actions | 864×401 | 864×401 | 0.65% |
| desktop-primitives-alert-dialog-open | 1160×800 | 1160×800 | 0.26% |
| desktop-primitives-choices | 864×408 | 864×411 | 1.83% |
| desktop-primitives-combobox-open | 411×156 | 411×156 | 0.85% |
| desktop-primitives-dialog-open | 1160×800 | 1160×800 | 0.27% |
| desktop-primitives-fields | 864×447 | 864×463 | 5.53% |
| desktop-primitives-menu-open | 152×161 | 152×161 | 2.03% |
| desktop-primitives-overlays | 864×276 | 864×284 | 4.17% |
| desktop-primitives-select-open | 412×152 | 412×152 | 0.32% |
| desktop-primitives-surfaces | 864×605 | 864×605 | 0.16% |
| mobile-app-application | 390×1306 | 390×1200 | 12.43% |
| mobile-app-delete-dialog | 390×820 | 390×820 | 4.30% |
| mobile-app-login | 390×820 | 390×820 | 1.49% |
| mobile-app-resume-dialog | 390×820 | 390×820 | 0.13% |
| mobile-app-search-preview | 390×1209 | 390×1209 | 0.41% |
| mobile-primitives-actions | 390×577 | 390×577 | 0.88% |
| mobile-primitives-alert-dialog-open | 390×820 | 390×820 | 2.08% |
| mobile-primitives-choices | 390×515 | 390×521 | 3.02% |
| mobile-primitives-combobox-open | 373×156 | 373×180 | 15.31% |
| mobile-primitives-dialog-open | 390×820 | 390×820 | 0.57% |
| mobile-primitives-fields | 390×610 | 390×642 | 8.56% |
| mobile-primitives-menu-open | 152×161 | 152×185 | 17.12% |
| mobile-primitives-overlays | 390×351 | 390×367 | 7.42% |
| mobile-primitives-select-open | 374×152 | 374×176 | 15.27% |
| mobile-primitives-surfaces | 390×736 | 390×736 | 0.28% |
