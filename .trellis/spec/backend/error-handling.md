# Error Handling

- User cancellation exits `0` before mutation.
- Missing required choices or invalid CLI input exits `2`; `--yes` confirms actions but never invents mode/provider/cleanup choices.
- Startup network blockage exits `3` in non-interactive mode.
- Operational/verification failure exits non-zero and triggers rollback for reversible steps.
- A partially mutated failing step must run its own rollback, not only previously completed steps.
- Cleanup failures report partial completion; never claim an irreversible deletion was rolled back.
- Command errors retain operation context but proxy credentials and URL query data must be redacted.
- Exceptions caught during required-consumer staging retain the underlying operation cause together with the blocked asset IDs; never collapse them into an unexplained gate-wide failure list.
- Do not swallow exceptions, throw strings, or continue from a failed required gate.
