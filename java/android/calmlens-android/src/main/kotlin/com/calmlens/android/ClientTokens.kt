package com.calmlens.android

import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.UrlConnectionTransport
import com.calmlens.exception.CalmLensException
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.IOException
import java.net.URI
import java.nio.charset.StandardCharsets
import java.time.Duration
import java.util.Base64

internal fun decodeClientTokenProjectId(token: String?): String? {
  if (token == null || !token.startsWith("clct_")) return null
  val rest = token.substring("clct_".length)
  val dot = rest.indexOf('.')
  if (dot <= 0 || dot == rest.length - 1 || rest.indexOf('.', dot + 1) >= 0) return null
  return runCatching {
    val json = String(Base64.getUrlDecoder().decode(rest.substring(0, dot)), StandardCharsets.UTF_8)
    val parsed = JsonParser.parseString(json)
    if (!parsed.isJsonObject) return@runCatching null
    val p = parsed.asJsonObject.get("p")
    if (p != null && p.isJsonPrimitive && p.asJsonPrimitive.isString) p.asString.takeIf { it.isNotBlank() } else null
  }.getOrNull()
}

internal fun fetchClientTokenFromUrl(transport: Transport?, tokenUrl: String, projectId: String?): String {
  val client = transport ?: UrlConnectionTransport()
  val payload = JsonObject().apply { if (!projectId.isNullOrBlank()) addProperty("projectId", projectId) }
  val headers = mapOf("Accept" to "application/json", "Content-Type" to "application/json")
  val response = try {
    client.send(
      Transport.Request(
        "POST",
        URI.create(tokenUrl),
        headers,
        Transport.Body.ofBytes(payload.toString().toByteArray(StandardCharsets.UTF_8)),
        Duration.ofSeconds(30),
      ),
    )
  } catch (e: InterruptedException) {
    Thread.currentThread().interrupt()
    throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "The token request was interrupted", e)
  } catch (e: IOException) {
    throw CalmLensException.of("client-token/refused", "Your token endpoint failed: ${e.message}", e)
  }
  val text = response.use { it.body().readBytes().toString(StandardCharsets.UTF_8) }
  if (response.status() < 200 || response.status() >= 300) {
    throw CalmLensException.of("client-token/refused", "Your token endpoint answered ${response.status()}")
  }
  val token = runCatching {
    val parsed = JsonParser.parseString(text)
    if (!parsed.isJsonObject) null
    else parsed.asJsonObject.get("token")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString
  }.getOrNull()
  if (token.isNullOrBlank()) {
    throw CalmLensException.of("client-token/refused", "Your token endpoint answered without a token")
  }
  return token
}
