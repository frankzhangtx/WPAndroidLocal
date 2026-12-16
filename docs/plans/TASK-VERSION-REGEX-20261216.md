# TASK-VERSION-REGEX-20261216

## Title
Precompile the WhatsNewAppVersionUtils.versionNameToInt regex and add consecutive-call coverage in WhatsNewAppVersionUtilsTest.

## Fixed planning inputs
- Planning HEAD: 38e17cfca3b322db0d4a59da40f860ec51fc394f
- Target branch: feature-0602-cases-opencode-test
- Verification entry: :libs:fluxc:testDebugUnitTest, Debug variant, filter org.wordpress.android.fluxc.utils.WhatsNewAppVersionUtilsTest

## Current and desired observable behavior
Committed code evidence: WhatsNewAppVersionUtils is an object whose versionNameToInt(appVersion) constructs Regex("^(\\d+)\\.(\\d+)") on every call, finds the first match at index 0, removes the dot from the matched text, returns toIntOrNull() ?: -1, and returns -1 when there is no match.

Desired behavior: the same regex is stored once as an object-private property and reused by versionNameToInt, preserving all existing outputs and the public signature. A new independent test in WhatsNewAppVersionUtilsTest calls versionNameToInt("14.1.2") immediately followed by versionNameToInt("alpha-222") and observes 141 then -1. The existing two tests remain unchanged and continue to pass.

## Acceptance criteria
1. A new independent test in WhatsNewAppVersionUtilsTest calls WhatsNewAppVersionUtils.versionNameToInt("14.1.2") immediately followed by WhatsNewAppVersionUtils.versionNameToInt("alpha-222") and observes 141 followed by -1.
2. The existing WhatsNewAppVersionUtilsTest tests remain present and pass: versionNameToInt("14.1.2") returns 141 and versionNameToInt("alpha-222") returns -1, with the same public signature versionNameToInt(appVersion: String): Int.
3. The :libs:fluxc debug variant compiles and :libs:fluxc:testDebugUnitTest filtered to org.wordpress.android.fluxc.utils.WhatsNewAppVersionUtilsTest passes with the object-private precompiled regex used by versionNameToInt instead of constructing Regex on each call.

## Edge cases
- Repeated calls in one test method are independent and reuse the same object-private regex without sharing mutable per-match state.
- "14.1.2" still returns 141 because the first major.minor match is "14.1" and removing the dot yields "141".
- "alpha-222" still returns -1 because no match is found.
- Other inputs matching the same regex retain the existing dot-removal and toIntOrNull overflow behavior returning -1 on overflow; no regex rule changes.
- Missing or non-matching input still returns -1; no exception type or logging changes.

## Exact files (estimate: 2 changed files)
- Modify libs/fluxc/src/main/java/org/wordpress/android/fluxc/utils/WhatsNewAppVersionUtils.kt
- Modify libs/fluxc/src/test/java/org/wordpress/android/fluxc/utils/WhatsNewAppVersionUtilsTest.kt

## Implementation sequence
1. In the WhatsNewAppVersionUtils object, add a private precompiled regex property initialized once with Regex("^(\\d+)\\.(\\d+)") (exact property name is advisory).
2. Replace only the inline Regex(...) construction inside versionNameToInt with the private property, keeping find(appVersion, 0), dot removal, toIntOrNull() ?: -1, the no-match return path, and the function signature unchanged.
3. In WhatsNewAppVersionUtilsTest, add one independent @Test method that stores the result of versionNameToInt("14.1.2") and then the result of versionNameToInt("alpha-222") from consecutive calls, and asserts 141 and -1 respectively. Do not alter or remove the existing two tests.
4. Run the approved focused verification and confirm the new test and both existing tests execute and pass.

## Core test coverage mapping
- Acceptance criterion 1: new independent consecutive-call test in WhatsNewAppVersionUtilsTest.
- Acceptance criterion 2: existing two tests in WhatsNewAppVersionUtilsTest, preserved unchanged.
- Acceptance criterion 3: actual compilation of the :libs:fluxc Debug variant and passing execution of :libs:fluxc:testDebugUnitTest filtered to the target class.

## Final verification
- Command entry: :libs:fluxc:testDebugUnitTest with filter org.wordpress.android.fluxc.utils.WhatsNewAppVersionUtilsTest.
- Selected module and variant: :libs:fluxc, Debug.
- Required dependency compilation: :libs:fluxc, :libs:fluxc-annotations, :libs:fluxc-processor.
- Baseline mode: snapshot metadata only; no baseline Gradle execution authorized.
- Build mode: incremental with existing outputs and caches retained.
- No regression tests, assemble tasks, lint tasks, or device tasks are selected.
- Core acceptance requires successful product compilation for the Debug variant and actual passing execution of every mapped core test in the target class.

## Scope guardrails
- Maximum changed-file estimate: 2.
- Allowed paths are exactly the two Kotlin files above.
- Forbidden paths cover automation and orchestration infrastructure, build and Gradle files, protected paths, the sealed plan path, and every non-allowed path.
- Device/emulator policy: no device or instrumentation tests required.
- Non-goals: no regex semantic changes, no return-contract changes, no signature changes, no existing test weakening or deletion, no dependency/build/resource changes, no unrelated refactors, no documentation changes beyond the sealed plan, and no git push.
- Residual risk: the refactor is behavior-preserving and has no direct timing assertion; tests verify repeated-call behavior and existing semantics, and Regex reuse is safe for repeated calls.
