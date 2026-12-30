# Changelog

## v0.6.1 — 2026-12-30

- Support live Drupal 7 multichoice checkboxes that omit the HTML `value` attribute (identifying options uniquely via `question[QID][answer][user_answer][OPTION_ID]`).
- Support per-question feedback pages (`/node/<id>/take/<n>/feedback` with `#quiz-take-question-feedback-form` and `#edit-next` `Next question`): keep automatic answering running across feedback pages, automatically click `Next question`, and capture per-question feedback scores into Quiz Snapshot.

## v0.6.0 — 2026-12-30

- Move API configuration out of the sidebar into a native-styled **Settings** tab on `/user` pages, keeping the sidebar focused on **解题助手** (current model link inline with the heading, Solve, Auto, Stop, Hosted mode).
- Add unlimited multi-provider support with three protocol adapters: OpenAI Chat Completions (`/chat/completions`), OpenAI Responses (`/responses`), and Anthropic Messages (`/messages`), plus DeepSeek and custom compatible templates.
- Support fetching `/models` from configured providers, manual model entry, per-model visibility checkboxes, and an independent active answering model selector; automatically migrate legacy DeepSeek keys.
- Allow Hosted mode to automatically click Finish and submit on the final question; non-hosted automatic answering continues to stop before Finish.
- Add a native-styled **Quiz Snapshot** tab on `/user` pages (placed before Settings) that automatically records attempted questions, same-origin question diagrams, user answers, AI suggestions/confidence, and result scores.
- Support single and batch Quiz Snapshot export as embedded-image Markdown (`.md`) or structured ZIP archives (`.zip` with `quiz.md` and `images/`).

## v0.5.2 — 2026-11-09

- Add an opt-in Hosted mode checkbox with an information tooltip and persist its setting in Tampermonkey storage.
- In Hosted mode, continue automatic answering with available model suggestions below the normal confidence threshold; below 30%, randomly choose one option for choice questions.
- For short-answer questions, continue only with non-empty model text; never generate random fill-in text. Keep pausing when no usable answer is available or the question is unsupported.
- Preserve manual mode behavior and the stop-before-Finish boundary.

## v0.5.1 — 2026-11-09

- Show the last saved Upcoming Quizzes list immediately and check for new quizzes in the background.
- Persist quiz list data in Tampermonkey storage; append and redraw only when a previously unseen quiz is found, and report partial scan failures without replacing the cached list.
- Place the DeepSeek Assistant at the top of the main left sidebar, above the site's existing modules.

## v0.5.0 — 2026-11-03

- Recognize observed Drupal short-answer containers with one single-line answer field, including several blanks sharing that field.
- Add a dedicated short_answer Provider schema, strict answer-text validation and input-length constraints without sending existing answers or DOM identifiers.
- Single-question solving shows a text suggestion and highlights the empty/current field; users still enter answers themselves.
- Automatic answering fills plain text, emits input/change events, verifies the resulting value and continues across mixed question types, stopping before Finish.
- Preserve user edits during requests; pause on uncertainty, invalid/overlong/multiline answers and unsupported controls.
- Add five test groups and synthetic browser scenarios; 13 unit test groups pass.

## v0.4.4 — 2026-11-03

- Remove the Apply suggestion button and its review checkbox. Single-question solving only highlights recommendations; users select answers in the original quiz controls.
- Preserve manual-review notices and the separate automatic answering flow, including the Finish boundary.
- Refresh usage instructions and the synthetic UI preview.

## v0.4.3 — 2026-11-03

- Join checkbox/radio and option-text highlights by removing cell spacing in the suggested answer table and matching internal border colors.
- Restore native table layout when suggestions are cleared, without changing checked answers.
- Publish the separate automatic answering controls and yellow suggestions from local builds v0.4.1/v0.4.2.

## v0.4.2 — 2026-11-03 (local build, included in v0.4.3)

- Highlight every suggested option row in yellow after single-question solving, without selecting or navigating.
- Clear old highlights when solving again or when the question changes or disappears; preserve native backgrounds by removing only the script's class.
- Keep manual review for uncertain suggestions and leave all rows unhighlighted when the model abstains.

## v0.4.1 — 2026-11-03 (local build, included in v0.4.3)

- Expose a prominent, separate 自动答题 button alongside 解答当前题目; explain their different behavior.
- Lock solve/apply/restart controls while automatic answering or navigation is active; keep Stop available.
- Show automatic progress and wait through temporary form removal during AJAX navigation, with the existing timeout and Finish boundary preserved.
- Add local AJAX and failed-navigation scenarios and verify full-page continuation, mixed choice types, pause and stop behavior.

## v0.4.0 — 2026-10-27

- Added Drupal multi-select checkbox recognition, including distinct option names within one question.
- Added explicit single/multiple choice instructions and validated multi-answer JSON arrays.
- Apply the complete selected set, clearing incorrect preselected boxes and verifying all options before Next.
- Support mixed single/multiple choice quizzes; pause on malformed groups, duplicate or out-of-range answer IDs.
- Added regression coverage for subsets, all options, one correct checkbox, stale suggestions and single-choice behavior.

## v0.3.1 — 2026-10-23

- Standardized the userscript name to CDUTOBU VLE Evolved.
- Adopted native block typography, heading styles and link colors instead of hardcoded fonts and blue links.
- Synchronized the isolated AI panel with the native sidebar typography.
- Replaced the refresh button with an All modules-style, right-aligned text link.
- Renamed the install asset and kept the legacy update path for existing installations.

## v0.3.0 — 2026-10-23

- Added a preset DeepSeek Provider, API Key settings and text/image question input.
- Added single-question suggestions, answer adoption and opt-in continuous filling.
- Pause on uncertainty, unsupported questions, malformed responses and request failures.
- Stop before final submission and retain per-tab state across ordinary page navigation.
- Added Provider tests, local simulation fixtures and installation documentation.

## v0.2.0 — 2026-10-23

- Added current-course and Home pagination discovery, deduplication and expiry filtering.
- Adapted the independent Upcoming Quizzes panel to the observed Drupal sidebar.
