# CITYMarket dependency security repair

This repair is limited to development tooling:

- `cross-spawn` is pinned to `7.1.1`, which includes the Windows command-injection fixes.
- Only the `minimatch` dependency beneath `@typescript-eslint/typescript-estree` is overridden to `11.0.31`; other minimatch major versions remain unchanged.
- The baseline npm audit reported zero production dependency vulnerabilities.
- No application features, production runtime dependencies, database migrations, production data, or deployments are changed.

CI must regenerate the lockfile using npm and pass the complete npm audit, TypeScript check, ESLint, and production build before this repair is considered complete.
