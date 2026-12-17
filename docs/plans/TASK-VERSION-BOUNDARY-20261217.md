# TASK-VERSION-BOUNDARY-20261217

## Title
Simplify WhatsNewAppVersionUtils.versionNameToInt into a safe call chain with an Elvis fallback and add an Int-boundary regression test in WhatsNewAppVersionUtilsTest.

## Fixed planning inputs
- Planning HEAD: dc14a1083cfaffdb2d3c1b5cdb10c5c037d13005
- Target branch: trial/wp176-1217
- Verification entry: :libs:fluxc:testDebugUnitTest, Debug variant, filter org.wordpress.android.fluxc.utils.WhatsNewAppVersionUtilsTest
- Delegated grant: wp176-20261217-TASK-VERSION-BOUNDARY-20261217

## Current and desired observable behavior
Committed code evidence: WhatsNewAppVersionUtils is an object whose private precompiled regex has pattern ^(\d+)\.(\d+). versionNameToInt(appVersion) finds the first match at index 0, takes its value, removes the dot, converts to Int with toIntOrNull(), and falls back to -1 via an Elvis operator in the match branch and a final -1 return when there is no match.

Desired behavior: versionNameToInt is simplified to one safe-call expression ending in an Elvis fallback to -1, preserving the precompiled regex, the regex pattern, the first-match-at-0 rule, dot removal, toIntOrNull conversion, the public signature, and the -1 failure result. A new boundary regression test in WhatsNewAppVersionUtilsTest asserts in one test method that versionNameToInt("214748364.7") returns Int.MAX_VALUE and versionNameToInt("214748364.8") returns -1. Existing tests remain present and unchanged.

## Acceptance criteria
1. Existing behavior and signature remain: versionNameToInt("14.1.2") returns 141, versionNameToInt("alpha-222") returns -1, consecutive valid and malformed calls return 141 then -1, and WhatsNewAppVersionUtils retains one object-private precompiled Regex field with pattern ^(\d+)\.(\d+).
2. A new independent test method in WhatsNewAppVersionUtilsTest asserts versionNameToInt("214748364.7") == Int.MAX_VALUE and versionNameToInt("214748364.8") == -1 in the same test method.
3. The :libs:fluxc Debug variant compiles and :libs:fluxc:testDebugUnitTest filtered to org.wordpress.android.fluxc.utils.WhatsNewAppVersionUtilsTest passes with versionNameToInt implemented as a safe call chain ending in an Elvis fallback to -1.

## Edge cases
- "214748364.7" matches "214748364.7", dot removal yields "2147483647", which equals Int.MAX_VALUE (2147483647).
- "214748364.8" matches "214748364.8", dot removal yields "2147483648", toIntOrNull returns null on Int overflow, and the Elvis fallback returns -1.
- Malformed input with no regex match still returns -1 through the Elvis fallback; no exception or logging is introduced.
- Existing dot-removal and first-match-at-index-0 semantics are unchanged, including minor or major digit overflow returning -1 via toIntOrNull.

## Exact files (estimate: 2 changed files)
- Modify libs/fluxc/src/main/java/org/wordpress/android/fluxc/utils/WhatsNewAppVersionUtils.kt
- Modify libs/fluxc/src/test/java/org/wordpress/android/fluxc/utils/WhatsNewAppVersionUtilsTest.kt

## Implementation sequence
1. Keep the existing object-private property private val versionNameRegex = Regex("^(\\d+)\\.(\\d+)") unchanged.
2. Replace only the body of versionNameToInt with a safe call chain:
   fun versionNameToInt(appVersion: String): Int =
       versionNameRegex.find(appVersion, 0)?.value
           ?.replace(".", "")
           ?.toIntOrNull()
           ?: -1
3. In WhatsNewAppVersionUtilsTest, add one new @Test method that calls WhatsNewAppVersionUtils.versionNameToInt("214748364.7") and WhatsNewAppVersionUtils.versionNameToInt("214748364.8") and asserts Int.MAX_VALUE and -1 respectively. Do not modify or remove existing tests.
4. Run the approved focused verification and confirm product compilation and actual execution of every test in the target class, including the new boundary test and existing tests.

## Core test coverage mapping
- Acceptance criterion 1: existing tests in WhatsNewAppVersionUtilsTest for valid, malformed, consecutive calls, and the object-private precompiled regex field (advisory preservation check).
- Acceptance criterion 2: new boundary regression test method in WhatsNewAppVersionUtilsTest asserting both 214748364.7 and 214748364.8 results.
- Acceptance criterion 3: successful Debug compilation and actual passing execution of :libs:fluxc:testDebugUnitTest filtered to the target class.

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
- Non-goals: no regex semantic changes, no conversion-rule changes, no failure-contract changes, no signature changes, no existing test weakening or deletion, no dependency/build/resource changes, no unrelated refactors, no documentation changes beyond the sealed plan, and no git push.
- Residual risk: the simplification preserves existing logic; tests cover normal, malformed, consecutive, regex-field, and Int-boundary behavior.
