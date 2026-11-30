# #301 — CareerConnect beta visual evidence

Baseline: `5dbf728bf4fef07ee271faf5a2615a6aae25fb1f` · After: `b5a89b0797467e4c09f853b9cf716e4d83fa0ec0`.

Matched Chromium captures at **1160 px desktop** and **390 px emulated phone**; the entire primitive index is also shown in **1160 px dark**. Before and after use the same temporary React showcase, locally installed primitives, and synthetic fixtures. No fixture route ships. Open flyouts are cropped to the popup; modals show the viewport and backdrop. The real résumé scene uses the intentional no-inline-PDF fallback. No physical-device or other-browser visual sign-off.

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
| dark-primitives-actions | 864×401 | 864×401 | 1.11% |
| dark-primitives-alert-dialog-open | 1160×800 | 1160×800 | 0.21% |
| dark-primitives-choices | 864×408 | 864×411 | 1.53% |
| dark-primitives-combobox-open | 387×132 | 387×132 | 0.89% |
| dark-primitives-dialog-open | 1160×800 | 1160×800 | 0.22% |
| dark-primitives-fields | 864×447 | 864×463 | 3.78% |
| dark-primitives-menu-open | 128×137 | 128×137 | 0.99% |
| dark-primitives-overlays | 864×276 | 864×284 | 2.50% |
| dark-primitives-select-open | 388×128 | 388×128 | 4.61% |
| dark-primitives-surfaces | 864×605 | 864×605 | 0.87% |
| desktop-app-application | 1160×1201 | 1160×1209 | 2.67% |
| desktop-app-delete-dialog | 1160×800 | 1160×800 | 0.35% |
| desktop-app-login | 1160×800 | 1160×800 | 0.60% |
| desktop-app-resume-dialog | 1160×800 | 1160×800 | 0.06% |
| desktop-app-search-preview | 1160×826 | 1160×826 | 0.32% |
| desktop-primitives-actions | 864×401 | 864×401 | 0.98% |
| desktop-primitives-alert-dialog-open | 1160×800 | 1160×800 | 0.27% |
| desktop-primitives-choices | 864×408 | 864×411 | 1.83% |
| desktop-primitives-combobox-open | 387×132 | 387×132 | 0.60% |
| desktop-primitives-dialog-open | 1160×800 | 1160×800 | 0.28% |
| desktop-primitives-fields | 864×447 | 864×463 | 5.54% |
| desktop-primitives-menu-open | 128×137 | 128×137 | 2.92% |
| desktop-primitives-overlays | 864×276 | 864×284 | 4.17% |
| desktop-primitives-select-open | 388×128 | 388×128 | 0.60% |
| desktop-primitives-surfaces | 864×605 | 864×605 | 0.41% |
| mobile-app-application | 390×1306 | 390×1314 | 4.91% |
| mobile-app-delete-dialog | 390×820 | 390×820 | 4.36% |
| mobile-app-login | 390×820 | 390×820 | 1.49% |
| mobile-app-resume-dialog | 390×820 | 390×820 | 0.15% |
| mobile-app-search-preview | 390×1209 | 390×1209 | 0.45% |
| mobile-primitives-actions | 390×577 | 390×577 | 1.38% |
| mobile-primitives-alert-dialog-open | 390×820 | 390×820 | 2.06% |
| mobile-primitives-choices | 390×515 | 390×521 | 3.02% |
| mobile-primitives-combobox-open | 349×132 | 349×156 | 17.20% |
| mobile-primitives-dialog-open | 390×820 | 390×820 | 0.60% |
| mobile-primitives-fields | 390×610 | 390×642 | 8.57% |
| mobile-primitives-menu-open | 128×137 | 128×161 | 18.91% |
| mobile-primitives-overlays | 390×351 | 390×367 | 7.42% |
| mobile-primitives-select-open | 350×128 | 350×152 | 17.82% |
| mobile-primitives-surfaces | 390×736 | 390×736 | 0.49% |
