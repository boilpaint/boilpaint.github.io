package com.boilpaint.app

import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/**
 * `window.BoilpaintAndroid` in the page (see src/platform/native.ts). Every method runs on a WebView
 * background thread and takes and returns only strings; answers come back as `boilpaint-native` events.
 */
class Bridge(private val activity: MainActivity) {
  private val ctx = activity.applicationContext
  private val prefs = ctx.getSharedPreferences("backup", 0)

  private class Save(val file: File, val name: String, val mime: String, val target: String)
  private val saves = ConcurrentHashMap<String, Save>()
  private val ids = AtomicLong(System.currentTimeMillis())

  private fun saved(id: String, ok: Boolean) =
    activity.send(JSONObject().put("type", "saved").put("id", id).put("ok", ok))

  // ---- saving: the page streams a file in base64 chunks into the cache, then it goes where it belongs ----

  @JavascriptInterface fun beginSave(name: String, mime: String, target: String): String {
    val id = ids.incrementAndGet().toString()
    val dir = File(ctx.cacheDir, "saves").apply { mkdirs() }
    val file = File(dir, "save-$id").apply { delete() }
    saves[id] = Save(file, name, mime.ifBlank { "application/octet-stream" }, target)
    return id
  }

  @JavascriptInterface fun appendSave(id: String, base64: String) {
    val s = saves[id] ?: throw IllegalStateException("No such save")
    FileOutputStream(s.file, true).use { it.write(Base64.decode(base64, Base64.DEFAULT)) }
  }

  @JavascriptInterface fun cancelSave(id: String) {
    saves.remove(id)?.file?.delete()
  }

  @JavascriptInterface fun finishSave(id: String) {
    val s = saves.remove(id) ?: return saved(id, false)
    if (s.target == "folder") {
      thread {
        val ok = try { saveToFolder(s) } catch (e: Exception) { false }
        s.file.delete()
        saved(id, ok)
      }
      return
    }
    // "pick": Android's own Save screen chooses where it goes.
    activity.runOnUiThread {
      val create = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType(s.mime).putExtra(Intent.EXTRA_TITLE, s.name)
      try {
        activity.forResult(create) { code, data ->
          val uri = data?.data
          if (code != android.app.Activity.RESULT_OK || uri == null) { s.file.delete(); saved(id, false); return@forResult }
          thread {
            val ok = try { copyTo(s.file, uri); true } catch (e: Exception) { false }
            s.file.delete()
            saved(id, ok)
          }
        }
      } catch (e: Exception) { s.file.delete(); saved(id, false) }
    }
  }

  private fun copyTo(file: File, uri: Uri) {
    // "wt": replace what was there (a plain "w" may leave the old file's tail behind).
    val out = ctx.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("Can't write")
    out.use { o -> file.inputStream().use { it.copyTo(o) } }
  }

  // ---- the backup folder ----

  private fun tree(): DocumentFile? {
    val uri = prefs.getString("tree", null)?.let { Uri.parse(it) } ?: return null
    val granted = ctx.contentResolver.persistedUriPermissions.any { it.uri == uri && it.isWritePermission }
    if (!granted) return null
    return DocumentFile.fromTreeUri(ctx, uri)?.takeIf { it.exists() && it.canWrite() }
  }

  private fun saveToFolder(s: Save): Boolean {
    val dir = tree() ?: return false
    val doc = dir.findFile(s.name) ?: dir.createFile(s.mime, s.name) ?: return false
    copyTo(s.file, doc.uri)
    return true
  }

  @JavascriptInterface fun chooseBackupFolder() {
    activity.runOnUiThread {
      val pick = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
      val answer = { name: String? -> activity.send(JSONObject().put("type", "folder").put("name", name ?: JSONObject.NULL)) }
      try {
        activity.forResult(pick) { code, data ->
          val uri = data?.data
          if (code != android.app.Activity.RESULT_OK || uri == null) return@forResult answer(null)
          try {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            ctx.contentResolver.takePersistableUriPermission(uri, flags)
            val old = prefs.getString("tree", null)
            if (old != null && old != uri.toString()) {
              try { ctx.contentResolver.releasePersistableUriPermission(Uri.parse(old), flags) } catch (e: Exception) { /* already gone */ }
            }
            prefs.edit().putString("tree", uri.toString()).apply()
            answer(folderName())
          } catch (e: Exception) { answer(null) }
        }
      } catch (e: Exception) { answer(null) }
    }
  }

  private fun folderName(): String = try {
    tree()?.let { it.name?.takeIf { n -> n.isNotBlank() } ?: "your folder" } ?: ""
  } catch (e: Exception) { "" }

  @JavascriptInterface fun backupFolderName(): String = folderName()

  @JavascriptInterface fun listBackups(): String = try {
    JSONArray((tree()?.listFiles() ?: emptyArray()).mapNotNull { it.name }).toString()
  } catch (e: Exception) { "[]" }

  /** Only ever Boilpaint's own automatic backups; other files in the folder are never touched. */
  @JavascriptInterface fun deleteBackup(name: String): Boolean = try {
    AUTO_NAME.matches(name) && (tree()?.findFile(name)?.delete() ?: false)
  } catch (e: Exception) { false }

  // ---- version and updates ----

  @JavascriptInterface fun appVersion(): String = Updater.installedName(ctx)

  @JavascriptInterface fun checkForUpdates() {
    thread {
      val ev = JSONObject().put("type", "update")
      try {
        val r = Updater.fetch()
        if (r == null) ev.put("state", "failed")
        else if (r.code > Updater.installedCode(ctx)) ev.put("state", "ready").put("version", r.name)
        else ev.put("state", "none")
      } catch (e: Exception) { ev.put("state", "failed") }
      activity.send(ev)
    }
  }

  @JavascriptInterface fun installUpdate() {
    activity.runOnUiThread { Updater.startInstall(activity) }
  }

  companion object {
    private val AUTO_NAME = Regex("^boilpaint-auto-\\d{4}-\\d{2}-\\d{2}\\.zip$")
  }
}
