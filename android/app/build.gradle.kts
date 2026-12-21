import java.util.Properties

plugins {
  id("com.android.application")
}

// Version lives in android/version.properties so tools/publish-android.mjs can bump it.
val ver = Properties().apply { rootProject.file("version.properties").inputStream().use { load(it) } }

// The release key lives outside the (public) repo, in ~/.boilpaint/. Android only installs an update
// signed with the same key, so back that folder up. Without it, release builds use the debug key.
val signingFile = File(System.getProperty("user.home"), ".boilpaint/signing.properties")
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
      signingConfig = if (signing != null) signingConfigs.getByName("boilpaint") else signingConfigs.getByName("debug")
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
