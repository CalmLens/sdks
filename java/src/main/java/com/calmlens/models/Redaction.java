package com.calmlens.models;

/**
 * Regions detected on upload to blur before transforming an image.
 *
 * @param text blur all detected text lines
 * @param personalInformation blur lines containing personal information
 * @param faces blur detected faces
 */
public record Redaction(Boolean text, Boolean personalInformation, Boolean faces) {}
