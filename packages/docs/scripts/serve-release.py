#!/usr/bin/env python3
"""Local HTTPS server for generated docs and repository-root releases."""

from __future__ import annotations

import argparse
from functools import partial
import http.server
from pathlib import Path
import ssl
from urllib.parse import urlsplit

SITE_BASE_PATH = "/node_cli_initializer"
CDN_DIRECTORIES = {"css", "font", "img", "js", "media"}


class ReleaseHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(
        self, *args, directory: str, release_directory: str, static_directory: str, **kwargs
    ) -> None:
        self.release_directory = release_directory
        self.static_directory = static_directory
        super().__init__(*args, directory=directory, **kwargs)

    def translate_path(self, path: str) -> str:
        request_path = urlsplit(path).path
        mapped_directory = None
        mapped_path = request_path
        if request_path == "/release" or request_path.startswith("/release/"):
            mapped_directory = self.release_directory
            mapped_path = request_path.removeprefix("/release") or "/"
        elif request_path == "/static" or request_path.startswith("/static/"):
            mapped_directory = self.static_directory
            mapped_path = request_path.removeprefix("/static") or "/"
        elif (
            request_path == "/install.sh"
            or request_path.lstrip("/").partition("/")[0] in CDN_DIRECTORIES
        ):
            mapped_directory = self.static_directory
        elif request_path == SITE_BASE_PATH or request_path.startswith(f"{SITE_BASE_PATH}/"):
            mapped_directory = self.directory
            mapped_path = request_path.removeprefix(SITE_BASE_PATH) or "/"
        if mapped_directory:
            directory = self.directory
            self.directory = mapped_directory
            try:
                translated = super().translate_path(mapped_path)
            finally:
                self.directory = directory
        else:
            translated = super().translate_path(path)
        clean_url_target = Path(f"{translated}.html")
        if (
            not request_path.endswith("/")
            and not Path(translated).exists()
            and clean_url_target.is_file()
        ):
            return str(clean_url_target)
        return translated


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", required=True)
    parser.add_argument("--release-directory", required=True)
    parser.add_argument("--static-directory", required=True)
    parser.add_argument("--port", type=int, default=8443)
    parser.add_argument("--cert", required=True)
    parser.add_argument("--key", required=True)
    args = parser.parse_args()
    handler = partial(
        ReleaseHandler,
        directory=args.directory,
        release_directory=args.release_directory,
        static_directory=args.static_directory,
    )
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(args.cert, args.key)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    print(f"https://localhost:{args.port}{SITE_BASE_PATH}/install.sh")
    print(f"https://localhost:{args.port}/install.sh")
    print(f"https://localhost:{args.port}/static/install.sh")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
