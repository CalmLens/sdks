package com.calmlens.app;

/**
 * A folder the media picker can open.
 *
 * @param path its path from the top, such as {@code /Photos/2026}
 * @param name its name
 */
public record PickerFolder(String path, String name) {}
