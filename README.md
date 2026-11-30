# Beta Lucide icon evidence

For [#309](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/309).

All screenshots compare the current beta base to this PR head ([`a8f7b24`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/a8f7b24baaa893d91822c07c93f5b681bd22931a) → [`1bd9873`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/1bd9873a8f4231fef8e45c3e5088b6adaf9d54aa)). Captured from the real app in Chromium at **1280×900 desktop** and **390×844 emulated phone**, with **320×720** also shown for recruiter status feedback. Every run starts with the same synthetic data in a fresh loopback SQLite database and mock AI. Both error scenes use the same intercepted messages on both sides. No real account data or live services were used. Inline comparisons are crops; the full-size links are unedited screenshots.

| Scene | 1280 px desktop | 390 px phone | 320 px phone |
|---|---|---|---|
| Sign-up password requirements: met and unmet | [Before](before-desktop-signup.png) / [After](after-desktop-signup.png) | [Before](before-mobile-signup.png) / [After](after-mobile-signup.png) | — |
| Browse Jobs location suggestions and clear action | [Before](before-desktop-search-location.png) / [After](after-desktop-search-location.png) | [Before](before-mobile-search-location.png) / [After](after-mobile-search-location.png) | — |
| Job posting back link | [Before](before-desktop-job-detail.png) / [After](after-desktop-job-detail.png) | [Before](before-mobile-job-detail.png) / [After](after-mobile-job-detail.png) | — |
| Analytics back button | [Before](before-desktop-analytics.png) / [After](after-desktop-analytics.png) | [Before](before-mobile-analytics.png) / [After](after-mobile-analytics.png) | — |
| New interview session back button | [Before](before-desktop-interview-new.png) / [After](after-desktop-interview-new.png) | [Before](before-mobile-interview-new.png) / [After](after-mobile-interview-new.png) | — |
| Interview conversation back button | [Before](before-desktop-interview-chat.png) / [After](after-desktop-interview-chat.png) | [Before](before-mobile-interview-chat.png) / [After](after-mobile-interview-chat.png) | — |
| Candidate profile work experience formatting toolbar | [Before](before-desktop-profile-markdown.png) / [After](after-desktop-profile-markdown.png) | [Before](before-mobile-profile-markdown.png) / [After](after-mobile-profile-markdown.png) | — |
| Application work experience formatting toolbar | [Before](before-desktop-application-markdown.png) / [After](after-desktop-application-markdown.png) | [Before](before-mobile-application-markdown.png) / [After](after-mobile-application-markdown.png) | — |
| Recruiter dashboard Create Job action | [Before](before-desktop-recruiter-create.png) / [After](after-desktop-recruiter-create.png) | [Before](before-mobile-recruiter-create.png) / [After](after-mobile-recruiter-create.png) | — |
| Create job location suggestions and clear action | [Before](before-desktop-create-location.png) / [After](after-desktop-create-location.png) | [Before](before-mobile-create-location.png) / [After](after-mobile-create-location.png) | — |
| Create job description formatting toolbar | [Before](before-desktop-markdown-toolbar.png) / [After](after-desktop-markdown-toolbar.png) | [Before](before-mobile-markdown-toolbar.png) / [After](after-mobile-markdown-toolbar.png) | — |
| Create job numeric slider clear action | [Before](before-desktop-slider-clear.png) / [After](after-desktop-slider-clear.png) | [Before](before-mobile-slider-clear.png) / [After](after-mobile-slider-clear.png) | — |
| Edit job location suggestions and clear action | [Before](before-desktop-edit-location.png) / [After](after-desktop-edit-location.png) | [Before](before-mobile-edit-location.png) / [After](after-mobile-edit-location.png) | — |
| Edit job description formatting toolbar | [Before](before-desktop-edit-markdown.png) / [After](after-desktop-edit-markdown.png) | [Before](before-mobile-edit-markdown.png) / [After](after-mobile-edit-markdown.png) | — |
| Edit job numeric slider clear action | [Before](before-desktop-edit-slider-clear.png) / [After](after-desktop-edit-slider-clear.png) | [Before](before-mobile-edit-slider-clear.png) / [After](after-mobile-edit-slider-clear.png) | — |
| Recruiter application status success | [Before](before-desktop-status-success.png) / [After](after-desktop-status-success.png) | [Before](before-mobile-status-success.png) / [After](after-mobile-status-success.png) | [Before](before-narrow-status-success.png) / [After](after-narrow-status-success.png) |
| Recruiter application status warning | [Before](before-desktop-status-error.png) / [After](after-desktop-status-error.png) | [Before](before-mobile-status-error.png) / [After](after-mobile-status-error.png) | [Before](before-narrow-status-error.png) / [After](after-narrow-status-error.png) |
| Recruiter application status warning with a wrapped message | [Before](before-desktop-status-error-wrapped.png) / [After](after-desktop-status-error-wrapped.png) | [Before](before-mobile-status-error-wrapped.png) / [After](after-mobile-status-error-wrapped.png) | [Before](before-narrow-status-error-wrapped.png) / [After](after-narrow-status-error-wrapped.png) |

`compare-*.png` files are side-by-side crops at the original pixel scale.
