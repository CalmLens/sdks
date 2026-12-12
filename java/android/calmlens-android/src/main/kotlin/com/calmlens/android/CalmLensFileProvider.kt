package com.calmlens.android

import androidx.core.content.FileProvider

/**
 * Shares the files the camera writes for the uploader and media picker, under the authority
 * `<applicationId>.calmlens.files`. A class of the library's own, so an app's own
 * `androidx.core.content.FileProvider` entry merges beside it in the manifest.
 */
internal class CalmLensFileProvider : FileProvider()
