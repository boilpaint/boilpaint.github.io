package com.boilpaint.app

import android.app.Activity
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/**
 * Self-updates from GitHub Releases (tools/publish-android.mjs makes them): UPDATE_BASE serves the latest
 * release's version.json and APK. Checks when the app opens (at most every 3 hours) and twice a day.
 * A newer build posts a notification; tapping it downloads the APK, checks its SHA-256, and hands it to
 * Android's installer, which asks you to confirm. Android also refuses an update signed with another key.
 */
object Updater {
  const val ACTION_UPDATE = "com.boilpaint.app.UPDATE"
  private const val CHANNEL = "updates"
  private const val NOTE_ID = 9
  private const val PREFS = "updater"

  fun installedCode(ctx: Context): Long {
    val pi = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
    return if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
  }
  fun installedName(ctx: Context): String = ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "?"

  /** GitHub answers releases/latest/download/… with a redirect to its file host; follow it (both https). */
  private fun open(url: String, timeout: Int): HttpURLConnection {
    var u = URL(url)
    repeat(5) {
      val c = u.openConnection() as HttpURLConnection
      c.instanceFollowRedirects = true
      c.connectTimeout = 15_000; c.readTimeout = timeout; c.useCaches = false
      val code = c.responseCode
      if (code !in 300..399) return c
      val next = c.getHeaderField("Location") ?: return c
      c.disconnect()
      u = URL(u, next)
      if (u.protocol != "https") throw IllegalStateException("Insecure redirect")
    }
    throw IllegalStateException("Too many redirects")
  }

  /** Network call: run off the main thread. The published release, or null if it can't be read. */
  fun fetch(): Release? {
    if (BuildConfig.UPDATE_BASE.isEmpty()) return null
    val c = open(BuildConfig.UPDATE_BASE + "version.json?t=" + System.currentTimeMillis(), 10_000)
    try {
      if (c.responseCode != 200) return null
      return parseRelease(c.inputStream.bufferedReader().readText())
    } finally { c.disconnect() }
  }

  /** The newer release, if any. With notify, posts the "is ready" notification once per version. */
  fun check(ctx: Context, notify: Boolean): Release? {
    val r = try { fetch() } catch (e: Exception) { null } ?: return null
    val prefs = ctx.getSharedPreferences(PREFS, 0)
    prefs.edit().putLong("checkedAt", System.currentTimeMillis()).apply()
    if (r.code <= installedCode(ctx)) return null
    if (notify && prefs.getLong("notified", 0) != r.code) {
      prefs.edit().putLong("notified", r.code).apply()
      postNotice(ctx, r)
    }
    return r
  }

  /** On app open: check if the last check was a while ago. */
  fun checkSoon(ctx: Context) {
    val last = ctx.getSharedPreferences(PREFS, 0).getLong("checkedAt", 0)
    if (System.currentTimeMillis() - last > 3 * 3600_000L) thread { check(ctx.applicationContext, true) }
  }

  fun schedule(ctx: Context) {
    val am = ctx.getSystemService(AlarmManager::class.java)
    val pi = PendingIntent.getBroadcast(ctx, 41, Intent(ctx, UpdateReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    am.setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + AlarmManager.INTERVAL_HOUR, AlarmManager.INTERVAL_HALF_DAY, pi)
  }

  private fun channel(ctx: Context): NotificationManager {
    val nm = ctx.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT))
    return nm
  }

  private fun postNotice(ctx: Context, r: Release) {
    val open = Intent(ctx, MainActivity::class.java).setAction(ACTION_UPDATE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val pi = PendingIntent.getActivity(ctx, 42, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val n = Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_brush)
      .setContentTitle("Boilpaint " + r.name + " is ready")
      .setContentText(if (r.notes.isNotBlank()) r.notes else "Tap to update.")
      .setStyle(Notification.BigTextStyle().bigText((if (r.notes.isNotBlank()) r.notes + "\n" else "") + "Tap to update."))
      .setContentIntent(pi).setAutoCancel(true).build()
    try { channel(ctx).notify(NOTE_ID, n) } catch (e: SecurityException) { /* notifications are off */ }
  }

  private fun fail(ctx: Context, msg: String) {
    android.os.Handler(ctx.mainLooper).post { Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show() }
  }

  /** Download and install the newest release. Call from a visible activity (the notification tap opens one). */
  fun startInstall(activity: Activity) {
    val ctx = activity.applicationContext
    if (!ctx.packageManager.canRequestPackageInstalls()) {
      Toast.makeText(activity, "Allow Boilpaint to install updates, then tap the update again.", Toast.LENGTH_LONG).show()
      activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName)))
      return
    }
    Toast.makeText(activity, "Downloading the update…", Toast.LENGTH_SHORT).show()
    thread {
      val file = File(ctx.cacheDir, "update.apk")
      try {
        val r = fetch() ?: return@thread fail(ctx, "Couldn't reach the update. Try again later.")
        if (r.code <= installedCode(ctx)) return@thread fail(ctx, "Boilpaint is up to date.")
        val c = open(BuildConfig.UPDATE_BASE + r.apk, 60_000)
        if (c.responseCode != 200) { c.disconnect(); return@thread fail(ctx, "Download failed (" + c.responseCode + ").") }
        val md = MessageDigest.getInstance("SHA-256")
        c.inputStream.use { input -> file.outputStream().use { out ->
          val buf = ByteArray(64 * 1024)
          while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n); out.write(buf, 0, n) }
        } }
        c.disconnect()
        if (!hashMatches(hex(md.digest()), r.sha256)) { file.delete(); return@thread fail(ctx, "The download was damaged. Nothing changed; try again.") }

        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(ctx.packageName) }
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
          s.openWrite("boilpaint.apk", 0, file.length()).use { out -> file.inputStream().use { it.copyTo(out) }; s.fsync(out) }
          val status = PendingIntent.getBroadcast(ctx, id, Intent(ctx, InstallReceiver::class.java).setPackage(ctx.packageName),
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
          s.commit(status.intentSender)
        }
      } catch (e: Exception) {
        fail(ctx, "Update failed: " + (e.message ?: e.javaClass.simpleName))
      } finally {
        file.delete()
      }
    }
  }
}

/** Twice-a-day background check, and re-arming the alarm after a restart or an update. */
class UpdateReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
      Updater.schedule(ctx)
      if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) return
    }
    val done = goAsync()
    thread { try { Updater.check(ctx.applicationContext, true) } finally { done.finish() } }
  }
}

/** Android's installer reports back here: show its confirm screen, or say what went wrong (data is kept either way). */
class InstallReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        @Suppress("DEPRECATION")
        val confirm = (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else intent.getParcelableExtra(Intent.EXTRA_INTENT)) ?: return
        ctx.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      PackageInstaller.STATUS_SUCCESS -> {}
      PackageInstaller.STATUS_FAILURE_ABORTED -> {}
      PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
        Toast.makeText(ctx, "This update doesn't match the installed Boilpaint, so it wasn't installed. Your drawings are safe. Don't uninstall Boilpaint: tap Back up all first.", Toast.LENGTH_LONG).show()
      else -> Toast.makeText(ctx, "Update failed: " + (intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "unknown error"), Toast.LENGTH_LONG).show()
    }
  }
}
