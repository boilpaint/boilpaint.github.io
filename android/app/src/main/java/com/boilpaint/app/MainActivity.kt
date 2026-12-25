package com.boilpaint.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedDispatcher
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.File
import kotlin.concurrent.thread

/**
 * Boilpaint's web build (assets/web) in a WebView, served from a fixed https origin. That origin owns
 * IndexedDB, where every drawing lives, so it must never change.
 */
class MainActivity : Activity() {
  lateinit var web: WebView
  private var fileCallback: ValueCallback<Array<Uri>>? = null
  private var pageReady = false
  private val waitingEvents = mutableListOf<String>()
  private val results = mutableMapOf<Int, (Int, Intent?) -> Unit>()
  private var nextRequest = 100

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val opened = File(cacheDir, "opened").apply { mkdirs() }
    val loader = WebViewAssetLoader.Builder()
      .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
      .addPathHandler("/opened/", WebViewAssetLoader.InternalStoragePathHandler(this, opened))
      .build()
    // (No layer of its own: the window is accelerated already, so that would only copy the whole screen once more each frame.)
    web = WebView(this).apply {
      setBackgroundColor(Color.parseColor("#E2D8F3"))
      settings.javaScriptEnabled = true
      settings.domStorageEnabled = true
      settings.allowFileAccess = false
      settings.allowContentAccess = false
      settings.mediaPlaybackRequiresUserGesture = false
      webViewClient = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
          loader.shouldInterceptRequest(request.url)
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
          if (request.url.host == HOST) return false
          try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) } catch (e: Exception) { /* nothing opens it */ }
          return true
        }
        // Android may stop the page's renderer (most often for memory). Start a fresh page instead of
        // letting the whole app crash; the drawings are in IndexedDB and come back with it.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
          (view.parent as? android.view.ViewGroup)?.removeView(view)
          view.destroy()
          recreate()
          return true
        }
        override fun onPageFinished(view: WebView, url: String) {
          pageReady = true
          val queued = waitingEvents.toList()
          waitingEvents.clear()
          queued.forEach { sendJs(it) }
        }
      }
      webChromeClient = object : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
          fileCallback?.onReceiveValue(null)
          fileCallback = cb
          return try {
            forResult(pickIntent(params)) { code, data ->
              fileCallback?.onReceiveValue(pickedUris(code, data))
              fileCallback = null
            }
            true
          } catch (e: Exception) { fileCallback = null; false }
        }
      }
      addJavascriptInterface(Bridge(this@MainActivity), "BoilpaintAndroid")
    }
    setContentView(web)
    immersive()
    web.loadUrl(START)

    if (Build.VERSION.SDK_INT >= 33) {
      onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { handleBack() }
      // For the "Boilpaint x.y.z is ready" notification.
      if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 3)
      }
    }
    Updater.schedule(this)
    Updater.checkSoon(this)
    handleIncoming(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleIncoming(intent)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) immersive()
  }

  /** Full screen for drawing; a swipe from the edge shows the bars for a moment. */
  private fun immersive() {
    if (Build.VERSION.SDK_INT >= 30) {
      window.insetsController?.let {
        it.hide(WindowInsets.Type.systemBars())
        it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      }
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN
        or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
    }
  }

  /** Back goes back in the page if it can; otherwise Boilpaint just goes behind (an open drawing stays open). */
  private fun handleBack() {
    if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
  }

  @Deprecated("Used below Android 13")
  override fun onBackPressed() { handleBack() }

  /** Start a screen and get its answer back in `cb`. Main thread. */
  fun forResult(intent: Intent, cb: (Int, Intent?) -> Unit) {
    val code = nextRequest++
    results[code] = cb
    try {
      @Suppress("DEPRECATION")
      startActivityForResult(intent, code)
    } catch (e: Exception) {
      results.remove(code)
      throw e
    }
  }

  @Deprecated("Activity results")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    results.remove(requestCode)?.invoke(resultCode, data)
  }

  /** Fire `boilpaint-native` on the page (waits for the page if it is still loading). Any thread. */
  fun send(event: JSONObject) {
    val js = "dispatchEvent(new CustomEvent('boilpaint-native',{detail:$event}))"
    runOnUiThread { if (pageReady) sendJs(js) else waitingEvents.add(js) }
  }

  private fun sendJs(js: String) = web.evaluateJavascript(js, null)

  /** A file opened with Boilpaint, or shared to it: copy it where the page can fetch it, then tell the page. */
  private fun handleIncoming(intent: Intent?) {
    if (intent == null) return
    if (intent.action == Updater.ACTION_UPDATE) { Updater.startInstall(this); return }
    val uri: Uri = when (intent.action) {
      Intent.ACTION_VIEW -> intent.data
      Intent.ACTION_SEND -> {
        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else intent.getParcelableExtra(Intent.EXTRA_STREAM)
      }
      else -> null
    } ?: return
    intent.action = null // a rotation or relaunch must not open it twice
    thread {
      try {
        val name = safeFileName(displayName(uri) ?: uri.lastPathSegment ?: "file")
        val dir = File(cacheDir, "opened").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() } // only the newest is ever needed
        val out = File(dir, name)
        contentResolver.openInputStream(uri)!!.use { input -> out.outputStream().use { input.copyTo(it) } }
        send(JSONObject().put("type", "opened").put("url", "https://$HOST/opened/" + Uri.encode(name)).put("name", name))
      } catch (e: Exception) {
        runOnUiThread { android.widget.Toast.makeText(this, "That file didn't open", android.widget.Toast.LENGTH_LONG).show() }
      }
    }
  }

  private fun displayName(uri: Uri): String? = try {
    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
      if (c.moveToFirst()) c.getString(0) else null
    }
  } catch (e: Exception) { null }

  companion object {
    const val HOST = "appassets.androidplatform.net"
    const val START = "https://$HOST/assets/web/index.html"

    /**
     * The page's <input type=file> picker. Its accept list mixes extensions (.boil) and types (image, video);
     * Android only filters by type, so extensions mean "any file" (the page checks what it gets).
     */
    fun pickIntent(params: WebChromeClient.FileChooserParams): Intent {
      val types = params.acceptTypes.flatMap { it.split(',') }.map { it.trim() }.filter { it.isNotEmpty() }
      val i = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
      if (types.isNotEmpty() && types.all { it.contains('/') }) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
      if (params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
      return i
    }

    fun pickedUris(code: Int, data: Intent?): Array<Uri>? {
      if (code != RESULT_OK || data == null) return null
      val clip = data.clipData
      if (clip != null && clip.itemCount > 0) return Array(clip.itemCount) { clip.getItemAt(it).uri }
      return data.data?.let { arrayOf(it) }
    }
  }
}
