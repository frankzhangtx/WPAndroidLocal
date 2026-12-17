package org.wordpress.android.fluxc.utils

import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.Modifier
import kotlin.test.assertEquals

class WhatsNewAppVersionUtilsTest {
    @Test
    fun `versionNameToInt converts major dot minor dot patch into major minor int`() {
        val inputVersion = "14.1.2"
        val expectedOutputVersion = 141

        val result = WhatsNewAppVersionUtils.versionNameToInt(inputVersion)

        assertEquals(expectedOutputVersion, result)
    }

    @Test
    fun `versionNameToInt returns -1 from malformed version name`() {
        val inputVersion = "alpha-222"
        val expectedOutputVersion = -1

        val result = WhatsNewAppVersionUtils.versionNameToInt(inputVersion)

        assertEquals(expectedOutputVersion, result)
    }

    @Test
    fun `versionNameToInt handles consecutive valid and malformed calls`() {
        val validResult = WhatsNewAppVersionUtils.versionNameToInt("14.1.2")
        val malformedResult = WhatsNewAppVersionUtils.versionNameToInt("alpha-222")

        assertEquals(141, validResult)
        assertEquals(-1, malformedResult)
    }

    @Test
    fun `versionNameToInt uses an object-private precompiled regex`() {
        val regexFields = WhatsNewAppVersionUtils::class.java.declaredFields
            .filter { Regex::class.java.isAssignableFrom(it.type) }

        assertEquals(1, regexFields.size)
        val regexField = regexFields.single()
        assertTrue(Modifier.isPrivate(regexField.modifiers))
        regexField.isAccessible = true
        val regex = regexField.get(WhatsNewAppVersionUtils) as Regex

        assertEquals("^(\\d+)\\.(\\d+)", regex.pattern)
    }

    @Test
    fun `versionNameToInt returns Int MAX_VALUE at upper boundary and -1 on overflow`() {
        assertEquals(Int.MAX_VALUE, WhatsNewAppVersionUtils.versionNameToInt("214748364.7"))
        assertEquals(-1, WhatsNewAppVersionUtils.versionNameToInt("214748364.8"))
    }
}
