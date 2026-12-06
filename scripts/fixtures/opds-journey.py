"""Follow a disposable catalog through the independent opds-client package."""

import argparse
import hashlib
import importlib.metadata
import json
import os
from urllib.parse import urljoin, urlsplit

import requests
from opds_client import OPDS12Client
from opds_client.opds12.exceptions import OPDSClientError


PSE_STREAM = "http://vaemendis.net/opds-pse/stream"


def unique(items, predicate, label):
    matches = [item for item in items or [] if predicate(item)]
    if len(matches) != 1:
        raise AssertionError(f"Expected exactly one {label}, got {len(matches)}")
    return matches[0]


def subsection(entry):
    return unique(entry.links, lambda link: link.rel == "subsection", "subsection link")


def scope(address):
    url = urlsplit(address)
    return url.scheme, url.hostname, url.port


def navigate(args):
    if importlib.metadata.version("opds-client") != "1.1.1":
        raise AssertionError("This fixture requires opds-client 1.1.1")
    if scope(args.catalog)[:2] != ("http", "127.0.0.1"):
        raise AssertionError("The OPDS fixture can only access a disposable loopback server")

    with requests.Session() as session:
        session.trust_env = False

        def restrict_response(response, *_, **__):
            if response.is_redirect:
                raise AssertionError("The disposable OPDS journey should not follow redirects")
            return response

        session.hooks["response"].append(restrict_response)
        signed_in = bool(args.username)
        if signed_in:
            anonymous = session.get(args.catalog, timeout=8)
            challenge = anonymous.headers.get("WWW-Authenticate", "")
            # Stock Suwayomi's final API filter can replace the auth challenge with 404.
            if anonymous.status_code not in (401, 404):
                raise AssertionError(f"The catalog returned {anonymous.status_code} to an unauthenticated reader")
        else:
            challenge = ""
        client = OPDS12Client(
            username=args.username, password=os.environ.get("YOMIKURA_OPDS_FIXTURE_PASSWORD"),
            timeout=12, max_retries=0, session=session,
        )

        def scoped_href(document, href):
            address = urljoin(document, str(href))
            url = urlsplit(address)
            if scope(address) != scope(args.catalog) or url.username or url.password:
                raise AssertionError("An emitted OPDS link left the fixture's origin")
            return address

        catalog = client.fetch_feed(args.catalog)
        library_entry = unique(
            catalog.entries, lambda entry: entry.id == "urn:suwayomi:navigation:root:library/series",
            "catalog library entry",
        )
        library_url = scoped_href(args.catalog, subsection(library_entry).href)
        if args.prefix and not urlsplit(library_url).path.startswith(args.prefix + "/"):
            # Follow the address the server emitted. This does not add the missing prefix or create aliases.
            response = session.get(library_url, timeout=8, allow_redirects=False)
            media_type = response.headers.get("Content-Type", "").split(";", 1)[0].lower()
            if response.status_code == 404 or (response.ok and media_type == "text/html"):
                return {
                    "outcome": "BLOCKED_UPSTREAM",
                    "catalogAuth": "basic-auth" if signed_in else "anonymous",
                    "anonymousStatus": anonymous.status_code if signed_in else None,
                    "challengeHeaderPresent": "basic" in challenge.lower(),
                    "catalogPath": urlsplit(args.catalog).path,
                    "unprefixedLibraryPath": urlsplit(library_url).path,
                    "libraryHttpStatus": response.status_code,
                    "libraryMediaType": media_type,
                }
            raise AssertionError(f"Unexpected response for the unprefixed link ({response.status_code}, {media_type})")

        library = client.fetch_feed(library_url)
        book = unique(library.entries, lambda entry: entry.title == args.title, "fixture book")
        cover_hash = None
        if args.verify_cover:
            cover = unique(book.links, lambda link: link.rel == "http://opds-spec.org/image", "cover link")
            cover_url = scoped_href(library_url, cover.href)
            if args.prefix and not urlsplit(cover_url).path.startswith(args.prefix + "/"):
                raise AssertionError("The cover address lost the application subpath")
            response = session.get(cover_url, timeout=12)
            response.raise_for_status()
            cover_hash = hashlib.sha256(response.content).hexdigest()
            if cover_hash != args.hashes[0]:
                raise AssertionError("The cover did not match the first chapter image")
        chapters_url = scoped_href(library_url, subsection(book).href)
        chapters = client.fetch_feed(chapters_url)
        chapter = unique(chapters.entries, lambda entry: entry.title.endswith(" " + args.chapter), "fixture chapter")
        chapter_url = scoped_href(chapters_url, subsection(chapter).href)
        chapter_details = client.fetch_feed(chapter_url)
        primary_entry = unique(chapter_details.entries, lambda entry: entry.id == chapter.id + ":metadata", "chapter details")
        stream = unique(primary_entry.links, lambda link: link.rel == PSE_STREAM, "chapter page stream")
        if "{pageNumber}" not in str(stream.href):
            raise AssertionError("The OPDS page stream did not expose its page-number template")
        page_paths = []
        page_hashes = []
        for page_number, expected_hash in enumerate(args.hashes):
            # Expand the emitted page-stream template and use the client's authenticated session.
            address = scoped_href(chapter_url, str(stream.href).replace("{pageNumber}", str(page_number)))
            response = session.get(address, timeout=12)
            response.raise_for_status()
            if not response.headers.get("Content-Type", "").lower().startswith("image/"):
                raise AssertionError(f"OPDS page {page_number} is not an image")
            digest = hashlib.sha256(response.content).hexdigest()
            if digest != expected_hash:
                raise AssertionError(f"OPDS page {page_number} differed from the seeded image bytes")
            page_paths.append(urlsplit(address).path)
            page_hashes.append(digest)

        paths = [urlsplit(address).path for address in (args.catalog, library_url, chapters_url, chapter_url)]
        if args.prefix and not all(item.startswith(args.prefix + "/") for item in paths + page_paths):
            raise AssertionError("An OPDS navigation or page link lost the required application subpath")
        return {
            "outcome": "PASS",
            "catalogAuth": "basic-auth" if signed_in else "anonymous",
            "anonymousStatus": anonymous.status_code if signed_in else None,
            "challengeHeaderPresent": "basic" in challenge.lower(),
            "feedPaths": paths,
            "pagePaths": page_paths,
            "pageHashes": page_hashes,
            "coverSha256": cover_hash,
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("catalog")
    parser.add_argument("title")
    parser.add_argument("chapter")
    parser.add_argument("hashes", nargs="+")
    parser.add_argument("--prefix", default="")
    parser.add_argument("--username")
    parser.add_argument("--verify-cover", action="store_true")
    arguments = parser.parse_args()
    try:
        print(json.dumps(navigate(arguments)))
    except OPDSClientError as error:
        raise SystemExit(f"Independent OPDS client could not complete the journey: {error}") from error
