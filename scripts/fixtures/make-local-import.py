"""Build ordinary stored comic archives from the project's demo page images."""
from pathlib import Path
from struct import pack
import sys
from zipfile import ZIP_STORED, ZipFile
from zlib import crc32


def rar4_block(kind, flags, body):
    header = pack("<BHH", kind, flags, 7 + len(body)) + body
    return pack("<H", crc32(header) & 0xFFFF) + header


def write_rar4(output, pages):
    with output.open("wb") as archive:
        archive.write(b"Rar!\x1a\x07\x00" + rar4_block(0x73, 0, bytes(6)))
        for name, content in pages.items():
            filename = name.encode("ascii")
            header = pack(
                "<IIBIIBBHI", len(content), len(content), 3, crc32(content),
                0x58210000, 20, 0x30, len(filename), 0o100644,
            )
            archive.write(rar4_block(0x74, 0x8000, header + filename) + content)
        archive.write(rar4_block(0x7B, 0x4000, b""))


def vint(value):
    result = bytearray()
    while value >= 128:
        result.append((value & 127) | 128)
        value >>= 7
    result.append(value)
    return bytes(result)


def rar5_block(body):
    # RARLAB specifies CRC32 over the encoded header length and header.
    header = vint(len(body)) + body
    return pack("<I", crc32(header)) + header


def write_rar5(output, pages):
    with output.open("wb") as archive:
        archive.write(b"Rar!\x1a\x07\x01\x00" + rar5_block(b"\x01\x00\x00"))
        for name, content in pages.items():
            filename = name.encode("utf8")
            # One ordinary file block with data, CRC32 and store compression.
            header = (
                b"\x02\x02" + vint(len(content)) + b"\x04" + vint(len(content))
                + b"\x20" + pack("<I", crc32(content)) + b"\x00\x00"
                + vint(len(filename)) + filename
            )
            archive.write(rar5_block(header) + content)
        archive.write(rar5_block(b"\x05\x00\x00"))


def write_epub(output, pages):
    with ZipFile(output, "w", ZIP_STORED) as archive:
        archive.writestr("mimetype", "application/epub+zip")
        archive.writestr("META-INF/container.xml", """<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"></rootfile>
</rootfiles></container>""")
        archive.writestr("OEBPS/content.opf", """<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:yomikura:local-import</dc:identifier><dc:title>Chapter 03</dc:title>
<dc:creator>Local Fixture Author</dc:creator><dc:description>Metadata from the packaged EPUB.</dc:description>
<dc:language>en</dc:language><meta property="dcterms:modified">2025-01-01T00:00:00Z</meta>
</metadata><manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"></item>
<item id="page" href="page.xhtml" media-type="application/xhtml+xml"></item>
<item id="art1" href="001.webp" media-type="image/webp"></item>
<item id="art2" href="002.webp" media-type="image/webp"></item>
</manifest><spine><itemref idref="page"></itemref></spine></package>""")
        archive.writestr("OEBPS/nav.xhtml", """<html xmlns="http://www.w3.org/1999/xhtml"
xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body>
<nav epub:type="toc"><ol><li><a href="page.xhtml">Chapter 03</a></li></ol></nav></body></html>""")
        archive.writestr("OEBPS/page.xhtml", """<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Chapter 03</title></head><body><img src="001.webp" alt="First page"/>
<img src="002.webp" alt="Second page"/></body></html>""")
        for name, content in pages.items():
            archive.writestr(f"OEBPS/{name}", content)


if __name__ == "__main__":
    output = Path(sys.argv[1])
    demo = Path(sys.argv[2])
    pages = {"001.webp": (demo / "paper-garden-page.webp").read_bytes(),
             "002.webp": (demo / "moonlit-courier-page.webp").read_bytes()}
    output.mkdir(parents=True, exist_ok=True)
    with ZipFile(output / "Chapter 01.cbz", "w", ZIP_STORED) as archive:
        for name, content in pages.items():
            archive.writestr(name, content)
    (output / "Chapter 02.zip").write_bytes((output / "Chapter 01.cbz").read_bytes())
    write_rar4(output / "Chapter 02.cbr", pages)
    write_epub(output / "Chapter 03.epub", pages)
    extracted = output / "epub-pages"
    extracted.mkdir(exist_ok=True)
    with ZipFile(output / "Chapter 03.epub") as archive:
        for name in pages:
            (extracted / name).write_bytes(archive.read(f"OEBPS/{name}"))
    write_rar5(output / "Chapter 05.rar", pages)
