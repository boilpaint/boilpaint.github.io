package com.boilpaint.app

import org.junit.Assert.assertEquals
import org.junit.Test

class FilesTest {
  @Test fun keepsDotsButNotSlashes() = assertEquals(".._.._evil.boil", safeFileName("../../evil.boil"))
  @Test fun replacesOtherLetters() = assertEquals("Caf_ loop.boil", safeFileName("Café loop.boil"))
  @Test fun emptyBecomesFile() = assertEquals("file", safeFileName(""))
  @Test fun capsTheLength() = assertEquals(100, safeFileName("a".repeat(300)).length)
}
