package com.calmlens.internal;

import com.calmlens.exception.CalmLensException;
import java.lang.reflect.Field;
import java.time.Duration;

/** Records an attempt's duration on the exception it raised. Internal: not part of the public API. */
public final class Attempts {
  private static final Field DURATION;

  static {
    try {
      DURATION = CalmLensException.class.getDeclaredField("attemptDurationMs");
      DURATION.setAccessible(true);
    } catch (NoSuchFieldException missing) {
      throw new IllegalStateException(missing);
    }
  }

  private Attempts() {}

  /**
   * @param failure the exception the attempt raised
   * @param duration how long the attempt took
   */
  public static void recordDuration(CalmLensException failure, Duration duration) {
    try {
      DURATION.set(failure, duration.toNanos() / 1e6);
    } catch (IllegalAccessException unreachable) {
      throw new IllegalStateException(unreachable);
    }
  }
}
