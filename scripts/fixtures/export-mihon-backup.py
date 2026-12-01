"""Create a real Mihon export on a disposable Android runner."""

import argparse
from collections import defaultdict
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import time
from urllib.request import urlretrieve
from xml.etree import ElementTree


VERSION = "v0.21.3"
COMMIT = "feadad5e1e2bf638be6e2ca317d11657b09d4596"
APK_HASH = "ec762db5e17d334a2dc0adf6c6ae9aec400499217e7625e8b7fbd40a86887671"
LOCAL_TITLE = "Mihon Migration Story"
MISSING_TITLE = "Mihon Missing Source Story"
MISSING_CATALOG = "Yomikura Fixture Catalog"
MISSING_ID = 4176279093936321841
SEED_NAME = "yomikura-fixture-seed.tachibk"
FOLDER = "YomikuraMihonFixture"
CATEGORIES = {"Migration Reading": 1, "Migration Keep": 2}
HISTORY = {
    LOCAL_TITLE: {"Chapter 1": 1700180000000, "Chapter 2": 1700000000000},
    MISSING_TITLE: {"Chapter 1": 1700090000000},
}
TRACKER = {
    "trackerId": 1,
    "name": "MyAnimeList",
    "remoteId": "424242",
    "libraryId": "112233445566",
    "title": "Mihon Fixture Tracker Title",
    "remoteUrl": "https://example.invalid/mihon-fixture-tracker",
    "lastChapterRead": 8.5,
    "totalChapters": 30,
    "status": 1,
}


def varint(value):
    result = bytearray()
    while value > 127:
        result.append((value & 127) | 128)
        value >>= 7
    result.append(value)
    return bytes(result)


def field(number, value):
    if isinstance(value, int):
        return varint(number << 3) + varint(value)
    if isinstance(value, float):
        return varint((number << 3) | 5) + struct.pack("<f", value)
    data = value.encode() if isinstance(value, str) else value
    return varint((number << 3) | 2) + varint(len(data)) + data


def make_seed():
    # The seed populates Mihon's test database through its Restore screen.
    # Only the file subsequently written by Mihon's Create Backup is passed downstream.
    def chapter(url, number, position, bookmarked, read, order):
        return b"".join(field(key, value) for key, value in (
            (1, url), (2, f"Chapter {number}"), (4, read), (5, bookmarked),
            (6, position), (7, 1700000000000), (9, float(number)), (10, order),
        ))

    def manga(title, source, url, chapters, categories):
        chapter_urls = {item[2][0].decode(): item[1][0].decode() for item in map(backup_fields, chapters)}
        history = [field(1, chapter_urls[name]) + field(2, read_at) for name, read_at in HISTORY[title].items()]
        tracking = []
        if title == LOCAL_TITLE:
            tracking.append(b"".join(field(index, value) for index, value in (
                (1, TRACKER["trackerId"]), (2, int(TRACKER["libraryId"])), (4, TRACKER["remoteUrl"]),
                (5, TRACKER["title"]), (6, TRACKER["lastChapterRead"]), (7, TRACKER["totalChapters"]),
                (9, TRACKER["status"]), (100, int(TRACKER["remoteId"])),
            )))
        return b"".join([
            field(1, source), field(2, url), field(3, title), field(13, 1700000000000),
            *(field(16, item) for item in chapters),
            *(field(17, CATEGORIES[category]) for category in categories),
            *(field(18, item) for item in tracking),
            *(field(104, item) for item in history),
        ])

    return gzip.compress(b"".join([
        field(1, manga(LOCAL_TITLE, 0, LOCAL_TITLE, [
            chapter(f"{LOCAL_TITLE}/Chapter 2", 2, 0, False, True, 0),
            chapter(f"{LOCAL_TITLE}/Chapter 1", 1, 2, True, False, 1),
        ], CATEGORIES)),
        field(1, manga(MISSING_TITLE, MISSING_ID, "/missing-catalog/story", [
            chapter("/missing-catalog/chapter-1", 1, 1, True, False, 0),
        ], ["Migration Keep"])),
        *(field(2, field(1, name) + field(2, order) + field(3, order)) for name, order in CATEGORIES.items()),
        field(101, field(1, MISSING_CATALOG) + field(2, MISSING_ID)),
    ]), mtime=0)


def backup_fields(blob):
    def number():
        nonlocal offset
        value = 0
        for shift in range(0, 70, 7):
            octet = blob[offset]
            offset += 1
            value |= (octet & 127) << shift
            if octet < 128:
                return value
        raise ValueError("Invalid Protobuf varint")

    offset = 0
    result = defaultdict(list)
    while offset < len(blob):
        tag = number()
        wire = tag & 7
        if wire == 0:
            value = number()
        else:
            size = number() if wire == 2 else {1: 8, 5: 4}[wire]
            value = blob[offset:offset + size]
            offset += size
            assert offset <= len(blob), "Truncated Mihon export"
        result[tag >> 3].append(value)
    return result


def verify_export(archive):
    fields = backup_fields(gzip.decompress(archive))
    books = {entry[3][0].decode(): entry for entry in map(backup_fields, fields[1])}
    assert set(books) == {LOCAL_TITLE, MISSING_TITLE}, "Mihon export must contain both fixture books"
    categories = {entry[1][0].decode(): entry.get(2, [0])[0] for entry in map(backup_fields, fields[2])}
    assert set(categories) == set(CATEGORIES), "Mihon export lost the fixture categories"
    sources = {entry[2][0]: entry.get(1, [b""])[0].decode() for entry in map(backup_fields, fields[101])}
    assert sources[MISSING_ID] == MISSING_CATALOG, "Mihon export lost the missing source label"
    for title, expected_categories, source in (
        (LOCAL_TITLE, set(categories.values()), 0),
        (MISSING_TITLE, {categories["Migration Keep"]}, MISSING_ID),
    ):
        book = books[title]
        assert book[1] == [source] and set(book[17]) == expected_categories
        chapters = {chapter[2][0].decode(): chapter for chapter in map(backup_fields, book[16])}
        chapter = chapters["Chapter 1"]
        assert chapter[5] == [1] and chapter[6] == [2 if source == 0 else 1] and chapter[4] in ([], [0])
        last_reads = {item[1][0]: item[2][0] for item in map(backup_fields, book[104])}
        assert last_reads == {chapters[name][1][0]: value for name, value in HISTORY[title].items()}, "Mihon dropped or changed the fixture history"
        if source == 0:
            assert chapters["Chapter 2"][4] == [1], "Mihon export lost the completed chapter"
            assert len(book[18]) == 1, "Mihon export must contain the supported synthetic tracker"
            track = backup_fields(book[18][0])
            assert track[1] == [TRACKER["trackerId"]]
            assert track[2] == [int(TRACKER["libraryId"])]
            assert track[4] == [TRACKER["remoteUrl"].encode()]
            assert track[5] == [TRACKER["title"].encode()]
            assert struct.unpack("<f", track[6][0])[0] == TRACKER["lastChapterRead"]
            assert track[7] == [TRACKER["totalChapters"]] and track[9] == [TRACKER["status"]]
            assert track[100] == [int(TRACKER["remoteId"])]


def adb(*args, timeout=25, binary=False):
    result = subprocess.run(["adb", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            check=True, timeout=timeout, text=not binary)
    return result.stdout if binary else result.stdout.strip()


def wait_for(description, check, seconds=40):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        value = check()
        if value:
            return value
        time.sleep(0.5)
    raise TimeoutError(f"Timed out waiting for {description}")


def hierarchy():
    try:
        response = adb("shell", "uiautomator", "dump", "/sdcard/yomikura-ui.xml")
        if "dumped to" in response:
            return ElementTree.fromstring(adb("shell", "cat", "/sdcard/yomikura-ui.xml"))
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ElementTree.ParseError):
        pass
    # The accessibility root can briefly disappear while an activity opens.
    return ElementTree.Element("hierarchy")


def find_ui(nodes, *labels):
    expected = {label.casefold() for label in labels}
    for node in nodes.iter("node"):
        if node.get("enabled") != "true":
            continue
        values = (node.get("text", ""), node.get("content-desc", ""), node.get("resource-id", ""))
        if not expected.intersection(value.casefold() for value in values):
            continue
        left, top, right, bottom = map(int, re.findall(r"\d+", node.attrib["bounds"]))
        if right > left and bottom > top:
            return str((left + right) // 2), str((top + bottom) // 2)
    return None


def tap(*labels, scroll=False):
    def locate():
        bounds = find_ui(hierarchy(), *labels)
        if not bounds and scroll:
            adb("shell", "input", "swipe", "520", "1380", "520", "575", "350")
        return bounds

    print("Android UI: " + labels[0], flush=True)
    adb("shell", "input", "tap", *wait_for(" or ".join(labels), locate))


def advance_onboarding(current, following):
    def advance():
        nodes = hierarchy()
        if find_ui(nodes, following):
            return True
        if find_ui(nodes, current):
            next_button = find_ui(nodes, "Next")
            if next_button:
                adb("shell", "input", "tap", *next_button)
        return False

    print(f"Android UI: {current} → {following}", flush=True)
    wait_for(following, advance)


def downloads():
    def picker():
        nodes = hierarchy()
        return nodes if any(node.get("package", "").endswith(".documentsui") for node in nodes.iter("node")) else None

    nodes = wait_for("Android file picker", picker)
    if find_ui(nodes, SEED_NAME) or any(node.get("text", "").casefold() in ("download", "downloads")
                                       and node.get("resource-id", "").endswith("/breadcrumb_text")
                                       for node in nodes.iter("node")):
        return
    directory = find_ui(nodes, "Download")
    if directory:
        adb("shell", "input", "tap", *directory)
        return
    tap("Show roots", "Open navigation drawer", "Open from", "com.google.android.documentsui:id/toolbar_nav")
    tap("Downloads", "Download")


def export(output):
    apk_name = f"mihon-x86_64-{VERSION}.apk"
    apk = output.parent / apk_name
    urlretrieve(f"https://github.com/mihonapp/mihon/releases/download/{VERSION}/{apk_name}", apk)
    assert sha256(apk.read_bytes()).hexdigest() == APK_HASH, "Official Mihon APK SHA-256 mismatch"
    devices = [line.split() for line in adb("devices").splitlines()[1:] if line.strip()]
    assert len(devices) == 1 and re.fullmatch(r"emulator-\d+", devices[0][0]) and devices[0][-1] == "device"
    wait_for("Android boot completion", lambda: adb("shell", "getprop", "sys.boot_completed") == "1", 150)
    adb("shell", "wm", "size", "1080x1920")
    adb("shell", "wm", "density", "360")
    adb("shell", "wm", "dismiss-keyguard")
    for setting in ("window_animation_scale", "transition_animation_scale", "animator_duration_scale"):
        adb("shell", "settings", "put", "global", setting, "0")
    adb("install", "-g", str(apk), timeout=75)
    storage = f"/sdcard/Documents/{FOLDER}"
    adb("shell", "mkdir", "-p", storage)
    seed = output.parent / SEED_NAME
    seed.write_bytes(make_seed())
    adb("push", str(seed), f"{storage}/{SEED_NAME}")
    adb("push", str(seed), f"/sdcard/Download/{SEED_NAME}")
    adb("shell", "monkey", "-p", "app.mihon", "-c", "android.intent.category.LAUNCHER", "1")
    print("Selecting the fixture storage folder in Mihon", flush=True)
    advance_onboarding("Light", "Select a folder")
    tap("Select a folder")
    tap("Documents")
    tap(FOLDER)
    tap("Use this folder")
    tap("Allow")
    advance_onboarding("Select a folder", "Install apps permission")
    advance_onboarding("Install apps permission", "Get started")
    tap("Restore backup")
    wait_for("Data and storage settings", lambda: find_ui(hierarchy(), "Data and storage"))
    tap("Restore backup", scroll=True)
    if not find_ui(hierarchy(), SEED_NAME):
        downloads()
    tap(SEED_NAME)
    tap("Restore")
    wait_for("Mihon's fixture restore notification",
             lambda: "Restore completed" in adb("shell", "dumpsys", "notification", "--noredact"))

    print("Exporting through Mihon's Create backup screen", flush=True)
    tap("Create backup", scroll=True)
    tap("Create")
    tap("Save")
    archive_path = wait_for("an archive written by Mihon", lambda: adb(
        "shell", "find", storage, "/sdcard/Download", "/sdcard/Documents", "-maxdepth", "1", "-name", "app.mihon_*.tachibk",
    ))
    assert re.fullmatch(rf"/sdcard/(?:Download|Documents(?:/{FOLDER})?)/app\.mihon_[\d_-]+\.tachibk", archive_path)
    wait_for("Mihon's completed archive", lambda: len(adb("exec-out", "cat", archive_path, binary=True)) > 40)
    archive = adb("exec-out", "cat", archive_path, binary=True)
    verify_export(archive)
    (output / "mihon-migration.tachibk").write_bytes(archive)
    digest = sha256(archive).hexdigest()
    (output / "manifest.json").write_text(json.dumps({
        "version": VERSION, "commit": COMMIT, "apkSha256": APK_HASH, "backupSha256": digest,
        "export": "Mihon Create backup screen", "localTitle": LOCAL_TITLE,
        "missingTitle": MISSING_TITLE, "missingCatalog": MISSING_CATALOG,
        "missingSourceId": str(MISSING_ID), "categories": list(CATEGORIES),
        "history": HISTORY, "tracker": TRACKER,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"Mihon {VERSION} exported and verified fixture SHA-256 {digest}", flush=True)


if __name__ == "__main__":
    assert os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_OS") == "Linux"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    work = parser.parse_args().output
    work.mkdir(parents=True, exist_ok=True)
    try:
        export(work)
    except Exception:
        # The runner contains only fixture data. Keep the failed screen out of the fixture artifact.
        try:
            (work / "failed-ui.xml").write_text(ElementTree.tostring(hierarchy(), encoding="unicode"), encoding="utf-8")
            (work / "failed-ui.png").write_bytes(adb("exec-out", "screencap", "-p", binary=True))
        except Exception as capture_error:
            print(f"Android diagnostics could not be captured: {capture_error}")
        raise
