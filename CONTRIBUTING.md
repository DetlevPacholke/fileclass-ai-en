# Contributing

Please report bugs and suggestions as an issue, vulnerabilities only as described in [SECURITY.md](SECURITY.md).

```powershell
npm ci --ignore-scripts
npm run typecheck
npm run build
npm test
```

- Every change to the rules needs a match and a harmless counterpart in `tests/rules.test.mjs`.
- **No real documents**, file lists, keys or screenshots with real paths in issues, tests or commits. `npm run sample` creates sample data.
- Contributions are licensed under the Apache License 2.0.
