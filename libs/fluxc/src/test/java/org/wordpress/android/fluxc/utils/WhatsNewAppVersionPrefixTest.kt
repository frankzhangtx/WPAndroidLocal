package org.wordpress.android.fluxc.utils

import org.junit.Test
import kotlin.test.assertEquals

class WhatsNewAppVersionPrefixTest {
    @Test
    fun `versionNameToInt returns -1 when the major minor digits are preceded by a non-digit prefix`() {
        assertEquals(-1, WhatsNewAppVersionUtils.versionNameToInt("prefix14.1"))
    }

    @Test
    fun `versionNameToInt preserves normal conversion and overflow handling`() {
        assertEquals(141, WhatsNewAppVersionUtils.versionNameToInt("14.1.2"))
        assertEquals(-1, WhatsNewAppVersionUtils.versionNameToInt("2147483648.1"))
        assertEquals(-1, WhatsNewAppVersionUtils.versionNameToInt("1.2147483648"))
    }
}
