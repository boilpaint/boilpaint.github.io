package com.boilpaint.app

/** A name that is safe as one file in the app's cache: no folders, no odd letters, not too long. */
fun safeFileName(name: String): String {
  val clean = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").take(100)
  return clean.ifEmpty { "file" }
}
