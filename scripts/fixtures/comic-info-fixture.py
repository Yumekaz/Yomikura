"""Write independent Local CBZs, or inspect a CBZ saved by the reader."""
import hashlib
import json
from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import ZIP_STORED, ZipFile


def write_local_fixtures(folder, demo):
    folder.mkdir(parents=True)
    # Keep the series XML independent from the deliberately conflicting chapter XML.
    (folder / "ComicInfo.xml").write_text(
        "<ComicInfo><Series>Local Metadata Story</Series><Writer>Fixture Author</Writer></ComicInfo>",
        encoding="utf8",
    )
    pages = [
        (demo / "paper-garden-page.webp").read_bytes(),
        (demo / "moonlit-courier-page.webp").read_bytes(),
    ]
    metadata = {
        "Chapter 02.cbz": None,
        "Chapter 02.5.cbz": """<ComicInfo><Title>Embedded subtitle</Title><Series>Local Metadata Story</Series>
<Number>7.25</Number><Year>2024</Year><Month>2</Month><Day>29</Day>
<Translator>Embedded translator</Translator></ComicInfo>""",
        "Chapter 10.cbz": """<ComicInfo><Title>Embedded chapter ten</Title><Number>unrated</Number>
<Year>2024</Year><Month>2</Month><Day>30</Day></ComicInfo>""",
        "Interlude.cbz": None,
    }
    for name, xml in metadata.items():
        with ZipFile(folder / name, "w", ZIP_STORED) as archive:
            for number, data in enumerate(pages, 1):
                archive.writestr(f"{number:04}.webp", data)
            if xml:
                archive.writestr("ComicInfo.xml", xml)


def inspect_archive(path):
    with ZipFile(path) as archive:
        names = archive.namelist()
        assert len(names) == len(set(names)), "Archive entry names must be unique"
        assert archive.testzip() is None, "Archive CRC verification failed"
        metadata = None
        if "ComicInfo.xml" in names:
            root = ElementTree.fromstring(archive.read("ComicInfo.xml"))
            assert root.tag == "ComicInfo"
            metadata = {child.tag: child.text for child in root}
            assert len(metadata) == len(root), "ComicInfo fields must be unique"
        return {
            "entries": names,
            "metadata": metadata,
            "pageHashes": [hashlib.sha256(archive.read(name)).hexdigest() for name in names if name != "ComicInfo.xml"],
        }


if __name__ == "__main__":
    if sys.argv[1] == "inspect":
        print(json.dumps(inspect_archive(Path(sys.argv[2]))))
    else:
        write_local_fixtures(Path(sys.argv[1]), Path(sys.argv[2]))
