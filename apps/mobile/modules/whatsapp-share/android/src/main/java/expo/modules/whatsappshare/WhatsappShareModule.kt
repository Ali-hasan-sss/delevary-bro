package expo.modules.whatsappshare

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class WhatsappShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WhatsappShare")

    Function("installedTargets") {
      val manager = appContext.reactContext?.packageManager
        ?: return@Function emptyList<String>()
      WHATSAPP_PACKAGES.filter { (_, packageName) ->
        isInstalled(manager, packageName)
      }.map { (target, _) -> target }
    }

    AsyncFunction("shareImage") { fileUri: String, phone: String, target: String ->
      val activity = appContext.throwingActivity
      val file = fileFromUri(fileUri)
      if (!file.isFile || file.length() <= 0L) {
        throw IllegalArgumentException("invoice file is missing")
      }
      val uri = shareUri(activity, file)
      val digits = phone.filter { it.isDigit() }
      val packageName = packageNameOf(target)
      onMain(activity) {
        startShare(activity, uri, digits, packageName)
      }
    }

    AsyncFunction("shareText") { phone: String, message: String, target: String ->
      val activity = appContext.throwingActivity
      val digits = phone.filter { it.isDigit() }
      val packageName = packageNameOf(target)
      onMain(activity) {
        val intent = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_TEXT, message)
          if (digits.isNotEmpty()) {
            putExtra("jid", "$digits@s.whatsapp.net")
          }
          setPackage(packageName)
        }
        activity.startActivity(intent)
      }
    }
  }
}

private val WHATSAPP_PACKAGES = listOf(
  "personal" to "com.whatsapp",
  "business" to "com.whatsapp.w4b",
)

private fun packageNameOf(target: String): String {
  return WHATSAPP_PACKAGES.firstOrNull { it.first == target }?.second
    ?: "com.whatsapp"
}

private fun isInstalled(manager: PackageManager, packageName: String): Boolean {
  return try {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      manager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
    } else {
      @Suppress("DEPRECATION")
      manager.getPackageInfo(packageName, 0)
    }
    true
  } catch (_: PackageManager.NameNotFoundException) {
    false
  }
}

private fun shareUri(activity: Activity, file: File): Uri {
  try {
    return FileProvider.getUriForFile(
      activity,
      "${activity.packageName}.FileSystemFileProvider",
      file,
    )
  } catch (_: IllegalArgumentException) {
    return mediaStoreUri(activity, file)
      ?: throw IllegalArgumentException("invoice file is not shareable")
  }
}

private fun mediaStoreUri(activity: Activity, file: File): Uri? {
  return try {
    val resolver = activity.contentResolver
    val values = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, file.name)
      put(MediaStore.Images.Media.MIME_TYPE, "image/png")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        put(
          MediaStore.Images.Media.RELATIVE_PATH,
          Environment.DIRECTORY_PICTURES + "/DeliveryBro",
        )
        put(MediaStore.Images.Media.IS_PENDING, 1)
      }
    }
    val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
      ?: return null
    resolver.openOutputStream(uri)?.use { output ->
      FileInputStream(file).use { input -> input.copyTo(output) }
    } ?: return null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      resolver.update(
        uri,
        ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) },
        null,
        null,
      )
    }
    uri
  } catch (_: Throwable) {
    null
  }
}

private fun fileFromUri(raw: String): File {
  val parsed = Uri.parse(raw)
  val path = when (parsed.scheme) {
    "file" -> parsed.path
    null, "" -> raw
    else -> parsed.path
  } ?: raw.removePrefix("file://")
  return File(Uri.decode(path))
}

private fun shareIntent(activity: Activity, uri: Uri, digits: String): Intent {
  return Intent(Intent.ACTION_SEND).apply {
    type = "image/png"
    putExtra(Intent.EXTRA_STREAM, uri)
    if (digits.isNotEmpty()) {
      putExtra("jid", "$digits@s.whatsapp.net")
    }
    clipData = ClipData.newUri(activity.contentResolver, "invoice", uri)
    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
  }
}

private fun startShare(
  activity: Activity,
  uri: Uri,
  digits: String,
  packageName: String,
) {
  val intent = shareIntent(activity, uri, digits).apply {
    setPackage(packageName)
  }
  try {
    activity.grantUriPermission(
      packageName,
      uri,
      Intent.FLAG_GRANT_READ_URI_PERMISSION,
    )
  } catch (_: SecurityException) {
    // The clip-data flag still grants WhatsApp a temporary read.
  }
  activity.startActivity(intent)
}

private fun onMain(activity: Activity, block: () -> Unit) {
  if (Looper.myLooper() == Looper.getMainLooper()) {
    block()
    return
  }
  val failure = AtomicReference<Throwable?>(null)
  val done = CountDownLatch(1)
  activity.runOnUiThread {
    try {
      block()
    } catch (error: Throwable) {
      failure.set(error)
    } finally {
      done.countDown()
    }
  }
  if (!done.await(8, TimeUnit.SECONDS)) {
    throw IllegalStateException("whatsapp share timed out")
  }
  failure.get()?.let { throw it }
}
