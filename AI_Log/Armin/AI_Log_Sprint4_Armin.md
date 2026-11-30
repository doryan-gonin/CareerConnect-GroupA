# AI Usage & Validation Log — Sprint 4

* **Student Name**: Armin Mohebbipour
* **Course**: SOEN 341 — Software Process (Fall 2026)
* **Project**: CareerConnect — Job Search and Application Tracking Platform
* **Sprint**: Sprint 4 (final)
* **Focus**: GitHub issue management, Impeccable-assisted beta UI refinement, and end-to-end testing and recordings
* **Directory**: `AI_Log/Armin/`

## Logged AI Interactions

### Entry 1: Creating and updating GitHub issues

* **Task ID / Title**: Document acceptance criteria, organize sprint work, and update issue status. Examples: [#269](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/269), [#281](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/281), and [#282](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/282).
* **Purpose of AI Use**: Documentation / Project Management.
* **Chat Link or Prompt/Response**: Local coding-agent session. I asked for issues to follow the team's format and use the existing labels and sprint milestones.
* **AI-Suggested Content**: Drafted issue descriptions and acceptance criteria, linked related pull requests and test evidence, and updated labels, milestones, and completion checklists.
* **Validation**: Checked the updated issues against GitHub's PR and CI status. Closed completed issues only after their acceptance criteria were met; left deferred work outside the sprint.
* **Decision**: Accepted with modifications to match team conventions.
* **Reflection**: Linking the actual PRs and test evidence made the status updates useful without overstating what had shipped.
* **Responsible Person**: Armin Mohebbipour

### Entry 2: Impeccable-assisted beta job-search refinement

* **Task ID / Title**: Improve the beta search and posting-preview workflow ([#282](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/282), [#283](https://github.com/doryan-gonin/CareerConnect-GroupA/pull/283)).
* **Purpose of AI Use**: UI/UX Design / Accessibility Review.
* **Chat Link or Prompt/Response**: Local coding-agent session. I asked one agent to use Impeccable and provide matched before-and-after visuals for the changed UI states.
* **AI-Suggested Content**: Using the official Impeccable skill (4.12.0), the agent refined the `/jobs` search and filters, mobile posting preview, and loading and error states. A separate review identified keyboard focus loss during retries and when new results replaced old ones.
* **Validation**: Compared desktop and mobile screenshots using the same synthetic fixtures. The follow-up fixed both focus regressions and added browser checks. The final PR passed **58 frontend unit tests and 40 Chromium E2E tests**; the before-and-after images are linked in the PR.
* **Decision**: Accepted with the keyboard fixes. PR #283 merged into beta as `8d6b8d7`.
* **Reflection**: Screenshots made the layout changes easy to compare, but keyboard tests were needed to catch focus problems while requests were in progress.
* **Responsible Person**: Armin Mohebbipour

### Entry 3: End-to-end testing and Playwright recordings

* **Task ID / Title**: Run the live browser suites and publish scenario evidence ([#269](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/269), [#281](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/281)).
* **Purpose of AI Use**: Test Execution / Documentation / Recording and Playback Editing.
* **Chat Link or Prompt/Response**: Local coding-agent session. I requested live tests with synthetic data, recordings for each beta scenario, and clearer pacing after blank openings were reported.
* **AI-Suggested Content**: Helped run the Playwright suites, document the acceptance criteria and results, and match recordings to scenarios. Removed long blank openings and added numbered captions and pauses to viewing copies, without replacing the original footage.
* **Validation**: The recorded beta run passed **37/37** scenarios. Verified all **38 paced recordings**, including separate candidate and recruiter views of one scenario. The later live reruns passed **33/33 on production** and **37/37 on beta**, with real AI responses where applicable. Verified the cleanup of synthetic fixtures on both sites.
* **Decision**: Accepted after playback verification. The recordings show captured UI steps, not every API assertion, and edited pauses are not performance measurements.
* **Reflection**: Passing tests are not enough to make a recording useful. Viewers need to see the relevant screen and have enough time to read it.
* **Responsible Person**: Armin Mohebbipour
