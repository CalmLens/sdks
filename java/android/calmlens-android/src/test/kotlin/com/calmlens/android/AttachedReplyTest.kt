package com.calmlens.android

import com.calmlens.Transport
import com.calmlens.app.AppUpload
import com.calmlens.app.CalmLensCommentsClient
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Test

class AttachedReplyTest {
  @Test fun usesOneTokenPerFileBeforePostingAnAttachedReply() {
    val requests = mutableListOf<Transport.Request>()
    val transport = Transport { request ->
      requests.add(request)
      val response = when (request.uri().path.substringAfterLast('/')) {
        "post-attachments" -> """{"bundleId":"b_1","uploaderId":"upl_attach","tokens":["first","second"]}"""
        "assets" -> """{"id":"ast_1","name":"file","upload":{"status":"completed"},"classification":{"status":"pending"}}"""
        else -> """{"id":"post_1","author":{"authorId":"user_1","name":"Reader"},"body":"Look","status":"published","createdAt":1}"""
      }
      Transport.Response(201, mapOf("content-type" to listOf("application/json")), response.toByteArray())
    }
    val client = CalmLensCommentsClient.builder("proj_1").session("reader").transport(transport).build()
    val reply = client.post("news", "post_parent", "Look", listOf(
      AppUpload.ofBytes("cat.jpg", "image/jpeg", byteArrayOf(1)),
      AppUpload.ofBytes("dog.mp4", "video/mp4", byteArrayOf(2)),
    ))
    assertEquals("post_1", reply.id())
    assertEquals(listOf("post-attachments", "assets", "assets", "posts"), requests.map { it.uri().path.substringAfterLast('/') })
    assertEquals(listOf("Bearer reader", "Bearer first", "Bearer second", "Bearer reader"), requests.map { it.headers()["Authorization"] })
    val posted = JsonParser.parseString(String(requests.last().body().bytes())).asJsonObject
    assertEquals("b_1", posted["bundleId"].asString)
    assertEquals("post_parent", posted["parentId"].asString)
  }
}
