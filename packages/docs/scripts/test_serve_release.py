import runpy
import tempfile
import unittest
from pathlib import Path


SCRIPT_PATH = Path(__file__).with_name("serve-release.py")
ReleaseHandler = runpy.run_path(SCRIPT_PATH, run_name="serve_release")["ReleaseHandler"]


class ReleaseHandlerTest(unittest.TestCase):
    def test_maps_deployment_base_and_clean_urls(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            webserver = root / "webserver"
            static = root / "static"
            release = root / "release"
            (webserver / "guide").mkdir(parents=True)
            (webserver / "img").mkdir()
            (static / "css").mkdir(parents=True)
            (static / "js").mkdir()
            release.mkdir()
            for relative_path in [
                "index.html",
                "guide/install.html",
                "img/terminal.svg",
                "install.sh",
            ]:
                (webserver / relative_path).write_text("fixture")
            for relative_path in ["css/vp-icons.css", "js/app.js", "install.sh"]:
                (static / relative_path).write_text("fixture")

            handler = ReleaseHandler.__new__(ReleaseHandler)
            handler.directory = str(webserver)
            handler.static_directory = str(static)
            handler.release_directory = str(release)

            cases = {
                "/node_cli_initializer/index.html": "index.html",
                "/node_cli_initializer/guide/install": "guide/install.html",
                "/node_cli_initializer/img/terminal.svg": "img/terminal.svg",
                "/node_cli_initializer/install.sh": "install.sh",
            }
            for request_path, relative_path in cases.items():
                with self.subTest(request_path=request_path):
                    self.assertEqual(
                        Path(handler.translate_path(request_path)), webserver / relative_path
                    )

            cdn_cases = {
                "/css/vp-icons.css": "css/vp-icons.css",
                "/js/app.js": "js/app.js",
                "/install.sh": "install.sh",
                "/static/css/vp-icons.css": "css/vp-icons.css",
            }
            for request_path, relative_path in cdn_cases.items():
                with self.subTest(request_path=request_path):
                    self.assertEqual(
                        Path(handler.translate_path(request_path)), static / relative_path
                    )


if __name__ == "__main__":
    unittest.main()
