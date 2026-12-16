package org.wordpress.android.fluxc.utils

object WhatsNewAppVersionUtils {
    private val versionNameRegex = Regex("^(\\d+)\\.(\\d+)")

    fun versionNameToInt(appVersion: String): Int {
        val majorMinor = versionNameRegex.find(appVersion, 0)?.value

        majorMinor?.let {
            return it.replace(".", "").toIntOrNull() ?: -1
        }
        return -1
    }
}
