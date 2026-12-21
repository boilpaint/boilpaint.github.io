import java.util.Properties

plugins {
  id("com.android.application")
}

// Version lives in android/version.properties so tools/publish-android.mjs can bump it.
val ver = Properties().apply { rootProject.file("version.properties").inputStream().use { load(it) } }

// The release key lives outside the (public) repo, in ~/.boilpaint/. Android only installs an update
// signed with the same key, so back that folder up. A release build without it stops: an APK signed with
// any other key could never be updated, and the only way out (uninstalling) would wipe every drawing.
val signingFile = (project.findProperty("boilpaint.signingFile") as String?)?.let { File(it) }
  ?: File(System.getProperty("user.home"), ".boilpaint/signing.properties")
val signing = if (signingFile.exists()) Properties().apply { signingFile.inputStream().use { load(it) } } else null

android {
  namespace = "com.boilpaint.app"
  compileSdk = 37

  defaultConfig {
    applicationId = "com.boilpaint.app"
    minSdk = 26
    targetSdk = 36
    versionCode = ver.getProperty("versionCode").toInt()
    versionName = ver.getProperty("versionName")
    buildConfigField("String", "UPDATE_BASE", "\"" + (project.findProperty("boilpaint.updateBase")
      ?: "https://github.com/boilpaint/boilpaint.github.io/releases/latest/download/") + "\"")
  }

  signingConfigs {
    if (signing != null) create("boilpaint") {
      storeFile = file(signing.getProperty("storeFile"))
      storePassword = signing.getProperty("storePassword")
      keyAlias = signing.getProperty("keyAlias")
      keyPassword = signing.getProperty("keyPassword")
    }
  }
  buildFeatures { buildConfig = true }

  buildTypes {
    release {
      isMinifyEnabled = false
      if (signing != null) signingConfig = signingConfigs.getByName("boilpaint")
    }
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
}

dependencies {
  implementation("androidx.core:core-ktx:1.19.1")
  implementation("androidx.webkit:webkit:1.12.1")
  implementation("androidx.documentfile:documentfile:1.1.0")
  testImplementation("junit:junit:4.13.2")
  testImplementation("org.json:json:20240303")
}

// No key, no release APK (debug builds are fine: they are never published).
tasks.matching { it.name.startsWith("assembleRelease") || it.name.startsWith("packageRelease") || it.name == "bundleRelease" }.configureEach {
  doFirst {
    if (signing == null) throw GradleException("No release key at $signingFile. Restore ~/.boilpaint from your backup; never make a new key.")
  }
}
