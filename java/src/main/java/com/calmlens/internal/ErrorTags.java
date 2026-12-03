package com.calmlens.internal;

import com.calmlens.exception.CalmLensException;
import java.lang.reflect.Field;
import org.jspecify.annotations.Nullable;

/**
 * Records what a failed call was sent with on the exception it raised: the write's {@code
 * Idempotency-Key} and the upload's {@code externalId}. The first one recorded stays. Internal: not
 * part of the public API.
 */
public final class ErrorTags {
  private static final Field IDEMPOTENCY_KEY = field("idempotencyKey");
  private static final Field EXTERNAL_ID = field("externalId");

  private ErrorTags() {}

  private static Field field(String name) {
    try {
      Field field = CalmLensException.class.getDeclaredField(name);
      field.setAccessible(true);
      return field;
    } catch (NoSuchFieldException missing) {
      throw new IllegalStateException(missing);
    }
  }

  /**
   * @param failure the exception the call raised
   * @param key the call's {@code Idempotency-Key}, or null for a call without one
   */
  public static void idempotencyKey(CalmLensException failure, @Nullable String key) { set(IDEMPOTENCY_KEY, failure, key); }

  /**
   * @param failure the exception the upload raised
   * @param externalId the upload's external ID, or null
   */
  public static void externalId(CalmLensException failure, @Nullable String externalId) { set(EXTERNAL_ID, failure, externalId); }

  private static void set(Field field, CalmLensException failure, @Nullable String value) {
    if (value == null || value.isEmpty()) return;
    try {
      if (field.get(failure) == null) field.set(failure, value);
    } catch (IllegalAccessException unreachable) {
      throw new IllegalStateException(unreachable);
    }
  }
}
