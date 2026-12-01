package app.mirror.nativemod

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Matrix
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.util.concurrent.Executors

/**
 * A short automatic look through the front camera, for WatchService: pose landmarks about every 400 ms and face
 * landmarks as fast as the phone manages, for a few seconds. Frames stay in memory and are dropped at once; only
 * landmark points and expression scores leave this class, as the same looks the live camera view sends.
 * Never takes the camera from another app: if the front camera is in use, the check is skipped.
 */
class CameraCheck(private val c: Context) : LifecycleOwner {
  private val registry = LifecycleRegistry(this)
  override val lifecycle: Lifecycle get() = registry
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  private var pose: PoseLandmarker? = null
  private var face: FaceLandmarker? = null
  @Volatile var busy = false
    private set
  @Volatile private var frontFree = true
  private val cams = c.getSystemService(CameraManager::class.java)
  private val front: String? = try {
    cams.cameraIdList.firstOrNull { cams.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT }
  } catch (e: Exception) { null }
  private val availability = object : CameraManager.AvailabilityCallback() {
    override fun onCameraAvailable(id: String) { if (id == front) frontFree = true }
    override fun onCameraUnavailable(id: String) { if (id == front && !busy) frontFree = false }
  }

  init {
    main.post { registry.currentState = Lifecycle.State.CREATED }
    cams.registerAvailabilityCallback(availability, main)
  }

  fun allowed() = ContextCompat.checkSelfPermission(c, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

  /** Looks for `seconds`, then calls `done` (on a background thread) with {looks, faces, seconds} as JSON. */
  fun run(seconds: Int, done: (String) -> Unit) {
    if (busy || !frontFree || front == null || !allowed()) return
    busy = true
    worker.execute {
      try { load() } catch (e: Throwable) { Log.w("Mirror", "Camera check models failed", e); busy = false; return@execute }
      main.post { open(seconds, done) }
    }
  }

  private fun load() {
    fun buffer(name: String): ByteBuffer { val b = c.assets.open(name).use { it.readBytes() }; return ByteBuffer.allocateDirect(b.size).apply { put(b); rewind() } }
    if (pose == null) pose = PoseLandmarker.createFromOptions(c, PoseLandmarker.PoseLandmarkerOptions.builder()
      .setBaseOptions(BaseOptions.builder().setModelAssetBuffer(buffer("pose_landmarker_full.task")).build()).setRunningMode(RunningMode.IMAGE).setNumPoses(2).build())
    if (face == null) face = FaceLandmarker.createFromOptions(c, FaceLandmarker.FaceLandmarkerOptions.builder()
      .setBaseOptions(BaseOptions.builder().setModelAssetBuffer(buffer("face_landmarker.task")).build()).setRunningMode(RunningMode.IMAGE).setNumFaces(2).setOutputFaceBlendshapes(true).build())
  }

  private fun open(seconds: Int, done: (String) -> Unit) {
    val looks = JSONArray()
    val faces = JSONArray()
    var lastPose = 0L
    val future = ProcessCameraProvider.getInstance(c)
    future.addListener({
      val analysis = ImageAnalysis.Builder().setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888).setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
      try {
        val provider = future.get()
        analysis.setAnalyzer(worker) { image ->
          image.use {
            val now = System.currentTimeMillis()
            val b = upright(it)
            face?.let { f -> faces.put(faceLook(f, b, now)) }
            if (now - lastPose >= 400) { lastPose = now; pose?.let { p -> looks.put(poseLook(p, b)) } }
          }
        }
        registry.currentState = Lifecycle.State.STARTED
        provider.bindToLifecycle(this, CameraSelector.DEFAULT_FRONT_CAMERA, analysis)
        main.postDelayed({
          try { provider.unbind(analysis) } catch (_: Exception) {}
          registry.currentState = Lifecycle.State.CREATED
          // Queued after any frames still being read, so the lists are complete.
          worker.execute { busy = false; done(JSONObject().put("looks", looks).put("faces", faces).put("seconds", seconds).toString()) }
        }, seconds * 1000L)
      } catch (e: Exception) {
        Log.w("Mirror", "Camera check could not open the camera", e)
        registry.currentState = Lifecycle.State.CREATED
        busy = false
      }
    }, ContextCompat.getMainExecutor(c))
  }

  private fun upright(image: ImageProxy): Bitmap {
    val raw = image.toBitmap()
    val turn = Matrix().apply { postRotate(image.imageInfo.rotationDegrees.toFloat()) }
    return Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, turn, true).copy(Bitmap.Config.ARGB_8888, false)
  }

  private val keep = setOf("eyeBlinkLeft", "eyeBlinkRight", "jawOpen", "mouthSmileLeft", "mouthSmileRight", "browDownLeft", "browDownRight", "mouthFrownLeft", "mouthFrownRight")

  /** The same shape as PostureView's onFace event. */
  private fun faceLook(f: FaceLandmarker, b: Bitmap, now: Long): JSONObject {
    val r = f.detect(BitmapImageBuilder(b).build())
    val one = r.faceLandmarks().size == 1
    val shapes = JSONObject()
    if (one) r.faceBlendshapes().orElse(null)?.firstOrNull()?.filter { it.categoryName() in keep }?.forEach { shapes.put(it.categoryName(), it.score().toDouble()) }
    val points = JSONObject()
    if (one) for (i in listOf(1, 33, 263, 152, 234, 454)) r.faceLandmarks()[0][i].let { points.put(i.toString(), JSONObject().put("x", it.x().toDouble()).put("y", it.y().toDouble())) }
    return JSONObject().put("t", now.toDouble()).put("faces", r.faceLandmarks().size).put("aspect", b.width.toDouble() / b.height).put("shapes", shapes).put("points", points)
  }

  /** The same shape as PostureView's onLook event. */
  private fun poseLook(p: PoseLandmarker, b: Bitmap): JSONObject {
    val people = p.detect(BitmapImageBuilder(b).build()).landmarks()
    val points = JSONArray()
    if (people.size == 1) for (l in people[0].take(13)) points.put(JSONObject().put("x", l.x().toDouble()).put("y", l.y().toDouble()).put("visibility", l.visibility().orElse(0f).toDouble()))
    return JSONObject().put("aspect", b.width.toDouble() / b.height).put("people", people.size).put("points", points)
  }

  fun close() {
    cams.unregisterAvailabilityCallback(availability)
    worker.execute { pose?.close(); pose = null; face?.close(); face = null }
    worker.shutdown()
  }
}
