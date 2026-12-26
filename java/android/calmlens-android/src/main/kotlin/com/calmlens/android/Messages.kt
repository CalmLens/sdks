package com.calmlens.android

import com.google.gson.JsonObject
import com.google.gson.JsonParser

/**
 * The text a CalmLens view shows, by key: the same keys and defaults as the JavaScript components,
 * from the SDK contract's `ui-messages.json`. Keys other than the named ones are error codes, so any
 * `CalmLensException` code can have its own message. Pass overrides to translate or reword:
 *
 * ```
 * CalmLensComments(..., messages = CalmLensMessages.comments.with(mapOf("post" to "Send")))
 * ```
 */
public class CalmLensMessages private constructor(private val values: Map<String, String>) {
  /** The message for [key], or the key itself when there is none. */
  public operator fun get(key: String): String = values[key] ?: key

  /** Whether there is a message for [key], such as an error code. */
  public fun has(key: String): Boolean = values.containsKey(key)

  /** The message for [key] with each `{name}` replaced by its value. */
  public fun format(key: String, vararg values: Pair<String, Any>): String = fill(get(key), values.toMap())

  /** The message for an error code, or the generic failure message. */
  public fun error(code: String?): String = if (code != null && has(code)) get(code) else get("failed")

  /** These messages with [overrides] replacing some of them. */
  public fun with(overrides: Map<String, String>): CalmLensMessages = CalmLensMessages(values + overrides)

  public companion object {
    private val defaults: JsonObject by lazy {
      // The whole path, since minifying an app moves this class to another package.
      val stream = CalmLensMessages::class.java.getResourceAsStream("/com/calmlens/android/ui-messages.json")
        ?: error("CalmLens: ui-messages.json is missing from the library")
      stream.reader(Charsets.UTF_8).use { JsonParser.parseReader(it).asJsonObject }
    }

    private fun load(view: String): CalmLensMessages =
      CalmLensMessages(defaults.getAsJsonObject(view).entrySet().associate { (key, value) -> key to value.asString })

    /** The comments view's defaults. */
    public val comments: CalmLensMessages by lazy { load("comments") }

    /** The reviews view's defaults. */
    public val reviews: CalmLensMessages by lazy { load("reviews") }

    /** The uploader's and asset view's defaults. */
    public val uploader: CalmLensMessages by lazy { load("uploader") }

    /** The standalone composer's defaults. */
    public val composer: CalmLensMessages by lazy { load("composer") }

    /** The standalone document, spreadsheet and video viewers' defaults. */
    public val viewer: CalmLensMessages by lazy { load("viewer") }

    /** The chat's defaults. */
    public val chat: CalmLensMessages by lazy { load("chat") }

    /** The report dialog's defaults. */
    public val report: CalmLensMessages by lazy { load("report") }

    /** The photo editor's defaults. Its uploads show the uploader's. */
    public val photos: CalmLensMessages by lazy { load("photos") }

    /** The review queue's defaults. */
    public val queue: CalmLensMessages by lazy { load("queue") }

    /** The page strip's defaults. */
    public val pages: CalmLensMessages by lazy { load("pages") }

    internal fun fill(message: String, values: Map<String, Any>): String =
      Regex("\\{(\\w+)\\}").replace(message) { match -> values[match.groupValues[1]]?.toString() ?: match.value }
  }
}
