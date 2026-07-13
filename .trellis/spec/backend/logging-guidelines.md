# Logging Guidelines

- Use `consola` for progress, warnings, failures, and final reports; prompts own interactive UI.
- Print the environment snapshot and plan preview before authorization, then a per-step result and final complete/partial/failed status.
- `--verbose` may show commands and diagnostics but never raw proxy credentials, tokens, URL queries, or unredacted child environments.
- Distinguish `ready`, `cached`, `degraded`, and `blocked`; do not turn a curl-only success into a consumer success.
- Reports must identify skipped conflicts, manual-reference findings, rollback conflicts, and retained old directories.
- Keep command output actionable: name the failed operation and retry boundary without dumping secrets.
