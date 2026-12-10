# TASK-PREFIX-VERSION-171-20261210

## Title
Reject non-digit-prefixed version names in WhatsNewAppVersionUtils.versionNameToInt.

## Current and desired observable behavior
Committed code at planning HEAD 460e788cd15d231bd5cc40e0f846295b0a5d4292:
`WhatsNewAppVersionUtils.versionNameToInt(appVersion)` calls `Regex("(\\d+\\.)(\\d+)").find(appVersion, 0)` and returns the matched major.minor digits with the dot removed. Because the match is unanchored, `"prefix14.1"` yields the embedded `"14.1"` and returns 141. Desired behavior: `"prefix14.1"` returns -1 because the version text does not begin with major.minor digits. `"14.1.2"` still returns 141, trailing suffixes still work, and Int-overflowing digits still return -1 without an escaping exception.

## Acceptance criteria
1. `versionNameToInt("prefix14.1")` returns -1. RED proof: the new test's `assertEquals(-1, ...)` fails with `java.lang.AssertionError` because the current implementation returns 141.
2. `versionNameToInt("14.1.2")` returns 141; `versionNameToInt("2147483648.1")` and `versionNameToInt("1.2147483648")` return -1 without throwing.
3. The focused filter, both configured regression filters and independent Review pass.

## Exact files
- Modify only `libs/fluxc/src/main/java/org/wordpress/android/fluxc/utils/WhatsNewAppVersionUtils.kt`.
- Create only `libs/fluxc/src/test/java/org/wordpress/android/fluxc/utils/WhatsNewAppVersionPrefixTest.kt` with JUnit4 `org.junit.Test` and `kotlin.test.assertEquals`.
- Maximum changed files: 2.

## Edge cases
- Non-digit prefix at the start: `"prefix14.1"` returns -1.
- Normal leading version with suffix: `"14.1.2"` returns 141.
- Major or minor digit overflow: returns -1; no `NumberFormatException` escapes.
- Existing malformed input such as `"alpha-222"` continues to return -1.

## Implementation sequence
1. Create `WhatsNewAppVersionPrefixTest` with test method `versionNameToInt returns -1 when the major minor digits are preceded by a non-digit prefix`, asserting `assertEquals(-1, WhatsNewAppVersionUtils.versionNameToInt("prefix14.1"))`.
2. Add test method `versionNameToInt preserves normal conversion and overflow handling` asserting 141 for `"14.1.2"` and -1 for `"2147483648.1"` and `"1.2147483648"`.
3. Run the focused filter and confirm RED only on the prefix test with `java.lang.AssertionError` at that test method; the preserved test must already pass.
4. In `versionNameToInt`, change only the regex to `Regex("^(\\d+)\\.(\\d+)")`. Keep the existing `find(appVersion, 0)`, dot removal, `toIntOrNull() ?: -1` and null return path unchanged. Do not change the signature.
5. Re-run the focused filter and confirm GREEN, then run both configured regression filters. Do not modify the existing regression test files.

## Verification
- Target: `:libs:fluxc:testDebugUnitTest --tests org.wordpress.android.fluxc.utils.WhatsNewAppVersionPrefixTest`.
- Regression: `:libs:fluxc:testDebugUnitTest --tests org.wordpress.android.fluxc.utils.WhatsNewAppVersionUtilsTest` and `--tests org.wordpress.android.fluxc.utils.WhatsNewAppVersionOverflowTest`.
- Baseline is metadata snapshot only; no baseline Gradle execution is authorized. Build mode is incremental. No assemble, lint or device task is required because no acceptance criterion needs an assembled artifact.

## Scope guardrails
Allowed paths are exactly the two files above. Forbidden: automation infrastructure, build files, existing tests, dependencies, resources, documentation beyond this plan, and every path not listed. No refactors, no new logging, no exception-type changes. Device tests are not required. Residual risk: intentionally rejects any leading whitespace or sign because a non-digit prefix must return -1.