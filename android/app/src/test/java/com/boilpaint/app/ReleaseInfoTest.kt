package com.boilpaint.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ReleaseInfoTest {
  @Test fun readsARelease() = assertEquals(
    Release(2, "1.0.1", "x", "boilpaint-1.0.1.apk", "ab"),
    parseRelease("""{"versionCode":2,"versionName":"1.0.1","notes":"x","apk":"boilpaint-1.0.1.apk","sha256":"ab"}"""),
  )
  @Test fun anErrorPageIsNoRelease() = assertNull(parseRelease("<html>Not Found</html>"))
  @Test fun missingFieldsAreNoRelease() = assertNull(parseRelease("""{"versionName":"1"}"""))
  @Test fun noApkIsNoRelease() = assertNull(parseRelease("""{"versionCode":3}"""))
  @Test fun sha256OfAbc() = assertEquals(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", sha256Hex("abc".toByteArray()))
  @Test fun hashesMatchIgnoringCaseAndNeverWhenMissing() {
    assertEquals(true, hashMatches("AB12", "ab12"))
    assertEquals(false, hashMatches("ab12", "ab13"))
    assertEquals(false, hashMatches("ab12", ""))
  }
}
