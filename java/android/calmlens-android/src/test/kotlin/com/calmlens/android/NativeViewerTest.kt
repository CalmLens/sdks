package com.calmlens.android

import org.junit.Assert.assertEquals
import org.junit.Test

class NativeViewerTest {
  @Test fun readsSparseSheetsAndPreservesTheCellText() {
    val sheets = readSheets("# Sheet \"Sales\"\nRow 4: B=one | two | AA=42\nNote\n# Sheet \"Stock\"\nRow 1: A=3")
    assertEquals(listOf("Sales", "Stock"), sheets.map { it.name })
    assertEquals("4" to mapOf("B" to "one | two", "AA" to "42"), sheets.first().rows.single())
    assertEquals(listOf("Note"), sheets.first().notes)
    assertEquals("3", sheets.last().rows.single().second["A"])
  }
}
