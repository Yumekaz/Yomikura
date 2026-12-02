package suwayomi.tachidesk.queuefixture

import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import rx.Observable
import suwayomi.tachidesk.main as startSuwayomi
import suwayomi.tachidesk.manga.impl.util.source.GetSource.registerSource
import java.net.URI

/** The test launcher lives in its own JAR and uses a disposable loopback image server. */
private class QueueFixtureSource(override val baseUrl: String) : HttpSource() {
    override val id = 4000987L
    override val lang = "en"
    override val name = "Queue fixture"
    override val supportsLatest = false

    override fun fetchPopularManga(page: Int): Observable<MangasPage> =
        Observable.just(
            MangasPage(
                listOf(SManga.create().apply {
                    title = "Held Queue Fixture"
                    url = "/fixture"
                }),
                false,
            ),
        )

    override fun fetchMangaDetails(manga: SManga): Observable<SManga> = Observable.just(manga)

    override fun fetchChapterList(manga: SManga): Observable<List<SChapter>> =
        Observable.just(
            (24 downTo 1).map { number ->
                SChapter.create().apply {
                    name = "Queue Chapter $number"
                    url = "/chapter/$number"
                    chapter_number = number.toFloat()
                }
            },
        )

    override fun fetchPageList(chapter: SChapter): Observable<List<Page>> =
        Observable.just((0..1).map { index -> Page(index, imageUrl = baseUrl + chapter.url + "/page/$index") })

    override fun getChapterUrl(chapter: SChapter): String {
        if (chapter.url == "/chapter/1") {
            URI.create("$baseUrl/refresh-checkpoint").toURL().openConnection().apply {
                connectTimeout = 5_000
                readTimeout = 15_000
            }.getInputStream().use { it.read() }
        }
        return super.getChapterUrl(chapter)
    }
}

fun main() {
    val origin = URI.create(requireNotNull(System.getProperty("yomikura.queue.fixture.origin")))
    require(origin.scheme == "http" && origin.host == "127.0.0.1" && origin.port > 0 && origin.path.isEmpty())
    val source = QueueFixtureSource(origin.toString())
    registerSource(source.id to source)
    startSuwayomi()
    registerSource(source.id to source)
}
