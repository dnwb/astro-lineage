# Split fast PR CI gate from full offline suite

On pull requests and branch pushes, the required check `Offline V0.1 verification` must run `npm run verify:fast`. This fast gate keeps date-sensitive delivery fixtures and heavy PDF tests from blocking pull requests. Per ADR 0056, `npm run verify` remains the complete local V0.1 proof. On a daily schedule or manual dispatch, `.github/workflows/verify-full.yml` must run `npm run verify` in a clean environment.
