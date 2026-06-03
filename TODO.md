# TODO

## High Priority
- [x] Add JSON schema validation for Import State functionality.
- [x] Implement more robust stemming in `simpleStem` (e.g., handle irregular verbs/nouns).

## Medium Priority
- [x] Develop a dedicated testing suite (e.g., Jasmine or Mocha) to verify `RulesEngine` classification and `stableHash` consistency.
- [x] Expand `CONTENT_BANK`:
  - [x] Add more `loreSnippets`.
  - [x] Add more `openLoops`.
  - [x] Enrich `wordBanks`, optionally downloading word bank packages and running a branching semantic system with word relation based off frequency.
  - [x] Ensure the model can save checkpoints for the user to download and upload to save training progress.

## Low Priority / Exploration
- [ ] Investigate implementing a basic visual graph representation for the "Decision Trace".
- [ ] Explore persistence (e.g., localStorage) for automatically saving conversation state across sessions.
