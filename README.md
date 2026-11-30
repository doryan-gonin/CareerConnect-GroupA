# Beta native confirmation evidence (issue #318)

- Before: `dec6c0caabece13fe2cb90e729662af68b323e6c` (beta, including #317 as already merged).
- After: `327b9dd5f96741065f20e120f4194f870d955e02` (`fix/beta-native-dialogs`).
- Same synthetic application/posting within each before/after pair. No real accounts, browser profile, live deployment, or API. Production frontend builds served on separate loopback ports against a shared disposable SQLite API with mock AI and disposable uploads.
- Headed Linux Chromium, captured at the Xvfb root window with `xwd` while the dialog was open. Lossless WebP conversion only. Desktop app viewport: 1280 × 800 CSS px. Mobile app viewport: 390 × 844 CSS px, emulated touch; the surrounding desktop Chromium chrome needs a 500 px minimum window. These are not mobile OS dialog screenshots.
- `native-dialog-events.jsonl` records the actual `dialog` event type and copy before, and the in-app `alertdialog`, focused Cancel, and absence of native dialog events after.
- `capture.mjs`, `capture.sh`, and `convert-xwd.py` are evidence-only capture scripts; none is part of the product PR.

| Flow | Desktop before / after | Mobile before / after |
| --- | --- | --- |
| Dashboard → My Applications → Withdraw | [Before](desktop-withdraw-before.webp) / [After](desktop-withdraw-after.webp) | [Before](mobile-withdraw-before.webp) / [After](mobile-withdraw-after.webp) |
| Analytics → My Applications → Withdraw | [Before](desktop-withdraw-analytics-before.webp) / [After](desktop-withdraw-analytics-after.webp) | [Before](mobile-withdraw-analytics-before.webp) / [After](mobile-withdraw-analytics-after.webp) |
| Recruiter → Close Job | [Before](desktop-close-before.webp) / [After](desktop-close-after.webp) | [Before](mobile-close-before.webp) / [After](mobile-close-after.webp) |
| Recruiter → Reopen Job | [Before](desktop-reopen-before.webp) / [After](desktop-reopen-after.webp) | [Before](mobile-reopen-before.webp) / [After](mobile-reopen-after.webp) |
