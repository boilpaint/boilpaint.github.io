package com.boilpaint.app

import org.json.JSONObject
import java.security.MessageDigest

/** version.json from the latest GitHub Release (tools/publish-android.mjs writes it). */
data class Release(val code: Long, val name: String, val notes: String, val apk: String, val sha256: String)

/** The release, or null for anything else: bad JSON, an HTML error page, or no versionCode / apk. */
fun parseRelease(json: String): Release? = try {
  val j = JSONObject(json)
  if (!j.has("versionCode") || j.optString("apk").isBlank()) null
  else Release(j.getLong("versionCode"), j.optString("versionName"), j.optString("notes"), j.getString("apk"), j.optString("sha256"))
} catch (e: Exception) { null }

fun sha256Hex(bytes: ByteArray): String = hex(MessageDigest.getInstance("SHA-256").digest(bytes))

fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

/** A download only counts when the release names its hash and the file matches it. */
fun hashMatches(actual: String, expected: String): Boolean = expected.isNotBlank() && actual.equals(expected, ignoreCase = true)
