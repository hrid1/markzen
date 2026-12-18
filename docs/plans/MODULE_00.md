# Phase 0 implementation plan

Scope and acceptance criteria come from [Phase 0 and the current task in PROJECT_SPEC.md](../../PROJECT_SPEC.md#19-implementation-phases).

| Order | Deliverables                                                                                                 | Acceptance                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Root package, pnpm workspace and lockfile, Turbo tasks, ESLint, Prettier, Git settings, environment template | Frozen installation and workspace commands work. Local environment and generated files are ignored.                                          |
| 2     | WXT React and strict TypeScript extension under `apps/extension`                                             | Chrome MV3 build produces the Markzen popup with the tagline and two disabled actions.                                                       |
| 3     | GitHub Actions verification, README, AGENTS.md, and project documentation                                    | CI runs format, lint, type checks, build, and smoke test. README identifies the unpacked extension directory and explains local development. |

Verification is recorded in [progress](../PROGRESS.md).
