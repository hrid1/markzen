# Markzen repository guidance

Read [PROJECT_SPEC.md](PROJECT_SPEC.md), [the roadmap](docs/ROADMAP.md), and [progress](docs/PROGRESS.md) before changing code. Inspect the current checkout and present a concise plan. Follow the requested phase boundary and record the commands actually run and their results in the progress report.

Use pnpm and Turborepo for JavaScript tasks, strict TypeScript, and the root lockfile. Keep applications independently buildable. Add shared packages when their approved phase needs them. The Python API will use uv and its own lockfile.

For the extension, use Manifest V3, least privilege, and explicit user activation when page access is introduced. Keep credentials out of version control and browser bundles.

After changes, run `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and `pnpm test` where relevant. Update docs and report manual checks and limitations. Stop at the end of the requested phase.
