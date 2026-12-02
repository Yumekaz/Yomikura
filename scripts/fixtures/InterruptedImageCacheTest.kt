package suwayomi.tachidesk

import suwayomi.tachidesk.manga.impl.util.storage.ImageResponse
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InterruptedImageCacheTest {
    @Test
    fun onlyCompletedPagesCanBeReused() {
        val folder = createTempDirectory().toFile()
        try {
            val pending = File(folder, "001.tmp").apply { writeText("interrupted transfer") }
            val sibling = File(folder, "002.webp").apply { writeText("other page") }
            assertNull(ImageResponse.findFileNameStartingWith(folder.path, "001"))

            val complete = File(folder, "001.webp").apply { writeText("complete page") }
            val selected = ImageResponse.findFileNameStartingWith(folder.path, "001")
            assertEquals(complete, selected?.let(::File))

            ImageResponse.clearCachedImage(folder.path, "001")
            assertFalse(pending.exists())
            assertFalse(complete.exists())
            assertTrue(sibling.exists())
        } finally {
            folder.deleteRecursively()
        }
    }
}
