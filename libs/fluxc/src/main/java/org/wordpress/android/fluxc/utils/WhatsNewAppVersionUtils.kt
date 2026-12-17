package org.wordpress.android.fluxc.utils

object WhatsNewAppVersionUtils {
    private val versionNameRegex = Regex("^(\\d+)\\.(\\d+)")

    fun versionNameToInt(appVersion: String): Int =
        versionNameRegex.find(appVersion, 0)?.value
            ?.replace(".", "")
            ?.toIntOrNull()
            ?: -1
}
