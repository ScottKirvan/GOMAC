# `agy 1.5.18` Test Fixtures

## Raw Recorded Captures
These files are **raw, unedited stdout captures** from `agy` version `1.5.18` on Windows 11 (`x64`):

- `normal-turn.jsonl`:
  ```powershell
  '{"event":"user","message":{"role":"user","content":"Reply with just the word OK"}}' | agy --input-format stream-json --output-format stream-json --mode plan > normal-turn.jsonl 2>$null
  ```
- `tool-call.jsonl`:
  ```powershell
  '{"event":"user","message":{"role":"user","content":"Call run_command to run `echo hi`. Do not ask, just call run_command."}}' | agy --input-format stream-json --output-format stream-json --mode plan > tool-call.jsonl 2>$null
  ```
- `invalid-model-error.jsonl`:
  ```powershell
  '{"event":"user","message":{"role":"user","content":"hi"}}' | agy --input-format stream-json --output-format stream-json --model invalid-model-xyz > invalid-model-error.jsonl 2>$null
  ```

## Synthetic Fixtures
- `synthetic-denial.jsonl` is **synthetic** (hand-written from `BojuBot`'s stream parser schema, **not** captured from live `agy 1.5.18` because local `settings.json` on the capture machine has `always-proceed`).
