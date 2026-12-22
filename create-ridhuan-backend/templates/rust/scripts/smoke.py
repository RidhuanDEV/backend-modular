"""Exercise a disposable database and a loopback-only binary."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4


def verify(binary):
    provider = os.environ["DB_PROVIDER"]
    assert provider in ("mysql", "postgresql")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = {**os.environ, "APP_PORT": str(port)}
    wrong = {**env, "DB_PROVIDER": "mysql" if provider == "postgresql" else "postgresql"}
    assert subprocess.run([binary, "migrate"], env=wrong, timeout=10).returncode != 0
    for _ in range(2):
        subprocess.run([binary, "migrate"], env=env, check=True, timeout=30)
    server = subprocess.Popen([binary], env=env)
    try:
        for _ in range(100):
            assert server.poll() is None
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=1):
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise TimeoutError("server did not bind")
        spec = json.loads(Path("docs/openapi.json").read_text())
        missing = {"success": False, "message": "Not Found", "error": "not_found"}
        for path, status, expected in (
            ("/health", 200, {"status": "ok"}),
            ("/live", 200, {"status": "ok"}),
            ("/ready", 200, {"status": "ok"}),
            ("/api/catalog/1", 200, {"id": 1, "title": "Sample"}),
            ("/api/catalog/2", 404, missing),
            ("/api/catalog/99", 404, missing),
        ):
            operation = spec["paths"]["/api/catalog/{id}" if path.startswith("/api/") else path]["get"]
            assert operation["security"] == [] and str(status) in operation["responses"]
            request_id = str(uuid4())
            request = Request(f"http://127.0.0.1:{port}{path}", headers={"X-Request-ID": request_id})
            try:
                response = urlopen(request, timeout=8)
            except HTTPError as error:
                response = error
            with response:
                assert response.status == status and json.load(response) == expected
                assert response.headers["x-request-id"] == request_id
        with urlopen(f"http://127.0.0.1:{port}/docs/openapi.json", timeout=8) as response:
            assert json.load(response) == spec
        with urlopen(f"http://127.0.0.1:{port}/docs", timeout=8) as response:
            assert b"swagger-ui" in response.read()
        for method, path, code in [("POST", "/api/catalog/1", 405), ("GET", "/missing", 404)]:
            try:
                urlopen(Request(f"http://127.0.0.1:{port}{path}", method=method), timeout=8)
            except HTTPError as error:
                assert error.code == code
                assert json.load(error)["success"] is False
            else:
                raise AssertionError("unexpected public route")
    finally:
        server.terminate()
        try:
            assert server.wait(timeout=18) == 0
        except subprocess.TimeoutExpired:
            server.kill()
            server.wait(timeout=5)
            raise
    with socket.socket() as sock:
        assert sock.connect_ex(("127.0.0.1", port)) != 0
    print(provider, "migration replay, HTTP, OpenAPI and SIGTERM passed")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("run without Python optimization")
    verify(sys.argv[1])
