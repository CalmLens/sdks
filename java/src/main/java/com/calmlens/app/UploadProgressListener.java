package com.calmlens.app;

/**
 * Receives byte-level upload progress updates while {@link CalmLensAppClient} sends an upload.
 * Invoked on the thread sending the upload body, so keep implementations fast and non-blocking.
 */
@FunctionalInterface
public interface UploadProgressListener {
  /**
   * Called as upload payload bytes are sent. On a retry, {@code bytesSent} resets to the start of
   * the retried part (or {@code 0} for a single-request upload).
   *
   * @param bytesSent payload bytes sent so far, clamped to {@code [0, totalBytes]}
   * @param totalBytes total payload size of the upload in bytes
   */
  void onProgress(long bytesSent, long totalBytes);
}
