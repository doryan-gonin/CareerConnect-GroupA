# Sprint 3 Contribution & Activity Log

* **Team Member**: Doryan Gonin
* **Role**: ScrumMaster - Documentation - Acceptance & Unit Testing - Backend - Deployment
* **Project**: CareerConnect (SOEN 341 - Fall 2026)
* **Sprint**: Sprint 4
* **Time Spent**: ~18.5 hours

---

## Detailed Breakdown
| **#**  |                     **Activity**                      |  **Time**  | **Commit Number** | **PR Number** | **Issues** | **Date Done** |
| :----: | :---------------------------------------------------- | :--------- | :---------------: | :-----------: | :--------: | :-----------: |
| **1**  | Sprint 4 board setup                                  | 45 min     | Project           |               |            | 16/11/26      |
| **2**  | PR Review & comments                                  | 15 min     |                   | #240        |            | 22/11/26      |
| **3**  | Requirements analysis                                 | 1 hr       |                   |               |            | 23/11/26      |
| **5**  | **Enhanced User Profile** <br> - Added new DB tables and schema <br> - Added relevant backend endpoints for modification and retrieval <br> - Modified job application endpoint <br> - Refactored frontend for user profile and job application <br> - Enhanced test cases to cover new functionality | 2 hr | [`e97e5d5`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/e97e5d5) <br> to <br> [`3451c9c`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/3451c9c) | #244 | #241 | 25/11/26 |
| **6**  | Review Demo Guidelines                                | 15 min     |                   |               |            | 28/11/26      |
| **7**  | Project Board alignment (with demo guidelines)        | 30 min     | Project           |               |            | 28/11/26      |
| **8**  | **Applicant Filtering** <br> - Added filtering helper function <br> - Modified endpoints to return the full data <br> - Enhanced test cases to cover new functionality <br> - Added an applicant seeding script <br> - Adapted frontend to display a search bar and filtering options <br> - Manual E2E testing | 2 hr | [`85a75c4`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/85a75c4) <br> to <br> [`b1f3af6`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/b1f3af6) | #245 | #242 | 28/11/26
| **9**  | PR Review (#251)                                      | 10 min     |                   | #251        |            | 28/11/26      |
| **10** | PR Review (#256) + `About` section link change        | 15 min     |                   | #256        |            | 28/11/26      |
| **11** | PR Review (#257)                                      | 10 min     |                   | #257        |            | 28/11/26      |
| **12** | PR Review (#261)                                      | 10 min     |                   | #261        |            | 28/11/26      |
| **13** | **PR Review & comments** (#263) <br> - Reviewed PR <br> - Identified seeding script decrepancies <br> - Idendified demo DB discrepancy <br> | 45 min |  | #263 |  | 28/11/26 |
| **14** | **DB rollover & SQL `pg_dump`** (See PR #263 issues) <br> - `pg_dump`ed the legacy prod database <br> - Consistency check on the dump logs <br> - Sent `.sql` dump to team members for correct re-deploy <br> - Pre-emptive merge of #242 to `main` to unblock PR #263 with up-to-date seeding scripts | 1 hr | | #273 |  | 28/11/26 |
| **15** | PR Review (#274)                                      | 10 min     |                   | #274        |            | 28/11/26      |
| **16** | **PR Review & comments** (#277) <br> - Reviewed PR <br> - Identified potential test DB discrepancy (between dedicated db and legacy in memory db) | 30 min |  | #277 |  | 29/11/26 |
| **17** | Added meeting minutes for sprint 4                    | 30 min     |  [`d4af26c`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/d4af26c)         |               |            | 29/11/26 |
| **18** | Sprint4 report drafting                               | 2 hr       |                  |               |            | 29/11/26      |
| **19** | PR Review (#279)                                      | 10 min     |                  | #279        |            | 29/11/26      |
| **20** | PR Review (#290)                                      | 10 min     |                  | #290        |            | 29/11/26      |
| **21** | Manual database upgrade to keep legacy database       | 1 hr       |                  |               |            | 29/11/26      |
| **22** | PR Review (#294)                                      | 10 min     |                  | #294        |            | 29/11/26      |
| **23** | **Deployment error investigation & fixing** <br> - Deployment would fail du to newly added DB tables <br> - Deployment would keep hold UI cached and would only serve the old version <br> - Wrote manual SQL scripts to fix it <br> - Oriented teammate for smoke-test additions to avoid future issues <br> - Researched on caching issues | 3 hr |  | |  | 29/11/26 |
| **24** | PR Review (#296)                                      | 10 min     |                  | #296        |            | 29/11/26      |
| **25** | PR Review (#298)                                      | 10 min     |                  | #298        |            | 29/11/26      | 
| **26** | Addressed deploy cache issue (closed)                 | 1 hr       |                  |               |            | 30/11/26      |
| **27** | PR Review (#316)                                      | 10 min     |                  | #316        |            | 30/11/26      |
| **28** | Local Postgres dump for demo db & versioning issues   | 1.5 hr     |                  |               |            | 30/11/26      |
| **29** | Sprint 4 report finalization                          | 1 hr       |                  |               |            | 30/11/26      |
| **30** | Project board cleanup                                 | 10 min     |                  |               |            | 30/11/26      |
| **31** | PR Review (#322)                                      | 10 min     |                  | #322        |            | 30/11/26      |
| **32** | PR Review (#323-#325)                                 | 15 min     |                  | #323 to #325     |            | 30/11/26      |
