package com.calmlens.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Sends the waiting uploads, a few at a time, for as long as a job lends the process its time. Jobs
 * [join] and [leave]; when the uploads are done each job hears whether to come back for the rest.
 */
internal class UploadRunner(private val store: UploadStore, private val engine: UploadEngine) {
  private val lock = Any()
  private val jobs = LinkedHashSet<(retry: Boolean) -> Unit>()
  private val taken = HashSet<String>()
  private var threads = 0
  private var retry = false
  private var signal = StopSignal()

  val running: Boolean get() = synchronized(lock) { threads > 0 }

  fun join(finished: (retry: Boolean) -> Unit) {
    val idle = synchronized(lock) {
      jobs += finished
      if (!signal.stopped) spawn()
      if (threads == 0) end() else emptyList()
    }
    idle.forEach { it(false) }
  }

  /** A job's time is up. The last one to leave stops the uploads where they are. */
  fun leave(finished: (retry: Boolean) -> Unit) {
    synchronized(lock) {
      if (jobs.remove(finished) && jobs.isEmpty()) halt()
    }
  }

  fun stop() = synchronized(lock) {
    jobs.clear()
    halt()
  }

  /** Has the run in progress take new uploads, and [id] again; false when nothing is running. */
  fun wake(id: String?): Boolean = synchronized(lock) {
    if (threads == 0 || signal.stopped) return false
    if (id != null) taken -= id
    spawn()
    true
  }

  private fun halt() {
    if (threads == 0) return
    signal.stop()
    engine.abortAll()
  }

  private fun next(): String? = store.all().firstOrNull { it.status == BackgroundUploadStatus.WAITING && it.id !in taken }?.id

  private fun spawn() {
    val waiting = store.all().count { it.status == BackgroundUploadStatus.WAITING && it.id !in taken }
    repeat(minOf(waiting, CONCURRENCY - threads)) {
      threads++
      Thread(::work, "calmlens-upload").start()
    }
  }

  private fun work() {
    while (true) {
      val current: StopSignal
      val id = synchronized(lock) {
        current = signal
        if (current.stopped) null else next()?.also { taken += it }
      } ?: break
      val outcome = engine.run(id, current)
      if (outcome == UploadEngine.Outcome.LATER) synchronized(lock) { retry = true }
    }
    var again = false
    val done = synchronized(lock) {
      threads--
      if (threads > 0) return
      again = retry
      // A job that joined while the last run was stopping, or an upload queued as this one ended.
      val rejoined = jobs.isNotEmpty() && (signal.stopped || next() != null)
      if (signal.stopped) taken.clear()
      signal = StopSignal()
      if (rejoined) spawn()
      if (threads == 0) end() else emptyList()
    }
    done.forEach { it(again) }
  }

  private fun end(): List<(Boolean) -> Unit> {
    val finished = jobs.toList()
    jobs.clear()
    taken.clear()
    retry = false
    return finished
  }

  private companion object {
    const val CONCURRENCY = 3
  }
}

/** Asks Android for time to upload: as the person's own data transfer where it can be, else WorkManager. */
internal class UploadScheduler(private val context: Context) {
  /**
   * @param replace start now, in place of a job that's waiting out its delay after a failure
   */
  fun schedule(bytes: Long, replace: Boolean) {
    if (Build.VERSION.SDK_INT >= 34 && scheduleTransfer(bytes, replace)) return
    val request = OneTimeWorkRequest.Builder(CalmLensUploadWorker::class.java)
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
    // Before Android 12, WorkManager runs expedited work in a foreground service.
    if (Build.VERSION.SDK_INT >= 31) request.setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
    WorkManager.getInstance(context)
      .enqueueUniqueWork(WORK_NAME, if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, request.build())
  }

  @RequiresApi(34)
  private fun scheduleTransfer(bytes: Long, replace: Boolean): Boolean {
    val jobs = jobs()
    if (!replace && jobs.getPendingJob(JOB_ID) != null) return true
    return try {
      val job = JobInfo.Builder(JOB_ID, ComponentName(context, CalmLensUploadJobService::class.java))
        .setUserInitiated(true)
        .setRequiredNetwork(NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build())
        .setEstimatedNetworkBytes(0, bytes)
        .setPersisted(true)
        .build()
      jobs.schedule(job) == JobScheduler.RESULT_SUCCESS
    } catch (_: IllegalArgumentException) {
      false
    } catch (_: IllegalStateException) {
      // The app isn't on screen, so Android refuses a user-initiated job.
      false
    } catch (_: SecurityException) {
      false
    }
  }

  /** The library's own namespace, so that its job's ID can't be one of the app's. */
  @RequiresApi(34)
  @Synchronized internal fun jobs(): JobScheduler =
    namespaced ?: context.getSystemService(JobScheduler::class.java).forNamespace(NAMESPACE).also { namespaced = it }

  private var namespaced: JobScheduler? = null

  fun cancel() {
    if (Build.VERSION.SDK_INT >= 34) jobs().cancel(JOB_ID)
    WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
  }

  companion object {
    const val WORK_NAME = "calmlens-uploads"
    const val NAMESPACE = "calmlens-uploads"
    const val JOB_ID = 1
  }
}

/** Runs the uploads on versions, or at times, without user-initiated jobs. Android stops it after 10 minutes and runs it again. */
internal class CalmLensUploadWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
  private val done = CountDownLatch(1)
  @Volatile private var retry = false
  private val finished: (Boolean) -> Unit = {
    retry = it
    done.countDown()
  }

  override fun doWork(): Result {
    val runner = CalmLensBackgroundUploads.uploads(applicationContext).runner
    runner.join(finished)
    while (!done.await(500, TimeUnit.MILLISECONDS)) {
      if (isStopped) {
        runner.leave(finished)
        return Result.retry()
      }
    }
    return if (retry) Result.retry() else Result.success()
  }

  override fun onStopped() {
    CalmLensBackgroundUploads.uploads(applicationContext).runner.leave(finished)
  }
}

/** Runs the uploads as a user-initiated data transfer, with its notification. */
@RequiresApi(34)
internal class CalmLensUploadJobService : JobService() {
  private var finished: ((Boolean) -> Unit)? = null
  private var listening: AutoCloseable? = null
  private var shownAt = 0L

  override fun onStartJob(params: JobParameters): Boolean {
    val uploads = CalmLensBackgroundUploads.uploads(this)
    // Android ends a user-initiated job that doesn't show its notification promptly.
    show(params, uploads.config, null)
    val finish: (Boolean) -> Unit = { retry ->
      mainExecutor.execute {
        if (finished != null) {
          end()
          jobFinished(params, retry)
        }
      }
    }
    finished = finish
    listening = CalmLensBackgroundUploads.addListener(this) {
      val now = System.currentTimeMillis()
      if (finished != null && now - shownAt >= SHOW_EVERY_MS) {
        shownAt = now
        show(params, uploads.config, uploads.store.all().filter { upload -> !upload.finished })
      }
    }
    uploads.io.execute { uploads.runner.join(finish) }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    val finish = finished ?: return false
    end()
    val uploads = CalmLensBackgroundUploads.uploads(this)
    uploads.io.execute { uploads.runner.leave(finish) }
    return true
  }

  private fun end() {
    finished = null
    listening?.close()
    listening = null
  }

  private fun show(params: JobParameters, config: BackgroundUploadConfig, uploads: List<UploadRecord>?) {
    val title = config.notificationTitle ?: getString(R.string.calmlens_background_uploads_title)
    getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW))
    val total = uploads?.sumOf { it.size } ?: 0
    val sent = uploads?.sumOf { it.bytesSent } ?: 0
    val notification = Notification.Builder(this, CHANNEL)
      .setSmallIcon(config.notificationIcon)
      .setContentTitle(title)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setProgress(100, if (total > 0) (sent * 100 / total).toInt() else 0, total == 0L)
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      notification.setContentIntent(PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE))
    }
    setNotification(params, NOTIFICATION_ID, notification.build(), JOB_END_NOTIFICATION_POLICY_REMOVE)
  }

  private companion object {
    const val CHANNEL = "calmlens-uploads"
    const val NOTIFICATION_ID = 0x0ca1
    const val SHOW_EVERY_MS = 1_000L
  }
}
