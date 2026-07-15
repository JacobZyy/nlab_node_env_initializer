# Standalone / curl bootstrap research

Date: 2026-07-15

## Question

Can current root CLI start on macOS/Linux without preinstalled Node/npm/pnpm/Bun, while preserving one root command, TTY behavior, flags, and exit codes?

## Repository evidence

- npm entry remains `dist/index.mjs`; `src/index.ts` is sole citty root entry.
- Repository has no tracked GitLab CI/release/upload configuration. Only internal GitLab remote and `buildversion.online` exist, so artifact host, upload mechanism, and signing credentials cannot be inferred locally.
- Runtime uses Node built-ins but no native addon. `docs/toolchain-intro.html` is copied during tsdown build but is not read by runtime.
- Existing Docker fake E2E already covers Bash/Zsh/Fish, rerun idempotence, legacy positional rejection, blocked-network zero mutation, and full conservative execution.

## Current upstream facts

### Bun 1.3.14

Official docs state `bun build --compile` bundles imported packages plus Bun runtime, supports Node built-ins, and cross-compiles these relevant targets:

- `bun-darwin-arm64`
- `bun-darwin-x64` / `bun-darwin-x64-baseline`
- `bun-linux-arm64` (glibc)
- `bun-linux-x64` / `bun-linux-x64-baseline` (glibc)
- separate Linux musl targets

Use `--no-compile-autoload-dotenv --no-compile-autoload-bunfig`; compiled executables otherwise load user `.env` and `bunfig.toml`. Bootstrap should also clear `BUN_BE_BUN` because Bun documents that this variable bypasses bundled entry and exposes Bun CLI.

Official macOS guidance requires re-signing compiled executable. Local Bun output had embedded linker/ad-hoc signature, but strict verification failed until:

```bash
codesign --deep --force --sign - <binary>
codesign --verify --deep --strict <binary>
```

Release checksum must be computed after final signing. Two identical local compile commands produced different SHA-256 values, so release flow must treat generated assets as immutable outputs and never rebuild after generating embedded digests.

References:

- <https://bun.com/docs/bundler/executables>
- <https://curl.se/docs/manpage.html>

### Node SEA

- Node 22.23 SEA still accepts only CommonJS embedded main script.
- Current Node 26 docs record ESM `mainFormat: "module"` and built-in `--build-sea`, added in Node 25.5.0.
- Node SEA is therefore viable future fallback; old claim that SEA inherently conflicts with ESM-only repository is no longer generally true.
- Bun remains simpler first choice because current four-target cross-compile and repository compatibility already passed. Do not ship runtime fallback that downloads temporary Node/npm; release should fail closed if standalone build validation fails.

References:

- <https://nodejs.org/download/release/latest-jod/docs/api/single-executable-applications.html>
- <https://nodejs.org/api/single-executable-applications.html>

## Local compatibility spike

Environment:

```text
Bun 1.3.14
Node 24.15.0
pnpm 10.12.4
macOS Darwin arm64
Docker 29.6.1 linux/arm64
```

Source entry was compiled directly, without modifying product code:

```bash
bun build --compile \
  --target=<target> \
  --no-compile-autoload-dotenv \
  --no-compile-autoload-bunfig \
  src/index.ts \
  --outfile <temporary-output>
```

Observed unsigned sizes before release signing:

| Asset | Size |
|---|---:|
| darwin-arm64 | 63,825,890 bytes |
| darwin-x64 baseline | 69,550,160 bytes |
| linux-arm64 glibc | 94,021,776 bytes |
| linux-x64 baseline glibc | 94,009,472 bytes |

Results:

- all four outputs had expected Mach-O/ELF architecture;
- macOS arm64, macOS x64 under Rosetta, and Linux arm64 container returned version `2.0.2`;
- compiled CLI preserved `--help`, `--version`, positional usage failure `2`, and missing non-interactive mode failure `2`;
- existing Linux arm64 fake conservative E2E fixture ran standalone binary directly and passed Bash/Zsh/Fish, rerun, old-route rejection, and blocked-network zero mutation;
- `curl | bash` prototype restored stdin from `/dev/tty`; actual compiled CLI displayed Clack mode selector, proving `process.stdin.isTTY` becomes true after redirection;
- temporary spike outputs were removed; no product source changed.

## Bootstrap security conclusions

- Generate one immutable, versioned `run.sh` per release with version, asset names, and four post-signing SHA-256 digests embedded. Downloading a checksum file from same unauthenticated origin adds no trust anchor.
- Keep bootstrap POSIX `sh`: `umask 077`, private `mktemp -d`, OS/arch whitelist, HTTPS-only URLs, bounded curl retry/resume, digest verification, `chmod`, `exec`, and signal/exit cleanup.
- `curl --continue-at -` and `--remove-on-error` are mutually exclusive. Resume design must use a private `.partial` file and explicit trap cleanup after final failure.
- Prefer `sha256sum`, then `shasum -a 256`, then `openssl dgst -sha256`; fail when no verifier exists.
- Interactive path executes binary with `</dev/tty`; non-TTY path uses `</dev/null` and relies on existing explicit non-interactive flags.
- Forward arguments only through `"$@"`; no `eval`.
- Bootstrap first download cannot use CLI `--proxy`; standard proxy environment variables remain first-hop mechanism.

## Recommended design decisions

1. Bun standalone is accepted implementation path; Node SEA remains documented build-time fallback, not shipped runtime fallback.
2. Keep npm/tsdown output unchanged; compile standalone from same `src/index.ts` root.
3. Default Linux x64 target is baseline glibc for CPU reach. Add musl only with explicit product need.
4. Publish versioned `run.sh` plus four binaries and audit `SHA256SUMS`; `run.sh` verifies against its own embedded digests.
5. Require macOS re-sign plus verification before checksums. Developer ID/notarization depends on internal distribution policy.

## Remaining product decisions

- anonymous-readable internal HTTPS artifact base URL and upload mechanism;
- glibc-only versus glibc+musl first release;
- ad-hoc versus Developer ID signing/notarization;
- versioned-only URL versus additional mutable `latest` convenience URL.
