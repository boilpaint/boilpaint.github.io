package com.boilpaint.app

import android.app.Activity
import android.content.Context
import android.os.Build

/** Placeholder until self-updates land: reports no release. */
object Updater {
  const val ACTION_UPDATE = "com.boilpaint.app.UPDATE"
  data class Release(val code: Long, val name: String)

  fun installedCode(ctx: Context): Long {
    val pi = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
    return if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
  }
  fun installedName(ctx: Context): String = ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "?"
  fun fetch(): Release? = null
  fun startInstall(activity: Activity) {}
}
