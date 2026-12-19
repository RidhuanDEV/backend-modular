"""Exercise a freshly generated Rust app against a disposable database."""
import json
import os
import secrets
import socket
import struct
import subprocess
import sys
import time
import zlib
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


@contextmanager
def running(command, env):
    proc = subprocess.Popen(command, env=env)
    try:
        yield proc
    finally:
        proc.terminate()
        try:
            assert proc.wait(timeout=28) == 0
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
            raise


def image():
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress(bytes(4))) + chunk(b"IEND", b""))


def verify(binary):
    if not __debug__ or os.environ.get("RUST_DISPOSABLE_DB") != "yes":
        raise RuntimeError("requires an isolated disposable database")
    metadata = json.loads(Path("backend-template.json").read_text())
    features = set(metadata["features"])
    assert metadata["databaseProvider"] == os.environ["DB_PROVIDER"]
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    env = dict(os.environ, APP_PORT=str(port), JWT_SECRET=secrets.token_hex(32),
               APP_ENV="test", SMTP_HOST="127.0.0.1", SMTP_FROM="from@example.test",
               SMTP_SINK="sink@example.test", SMTP_ENABLED="true" if "SMTP_PORT" in os.environ else "false")
    if "uploads" in features and metadata["storage"]=="local":
        folder = Path.cwd() / ("fixture-" + secrets.token_hex(8))
        folder.mkdir(mode=0o700)
        env["UPLOAD_DIR"] = str(folder)
    admin = {"email": "admin@example.test", "password": secrets.token_hex(24)}
    member = {"email": "member@example.test", "password": secrets.token_hex(24)}
    background = {k: v for k, v in env.items() if not k.startswith(("JWT_", "REDIS_", "S3_", "UPLOAD_", "OTEL_", "APP_PORT"))}
    if "auth" in features:
        invalid = "PlaceHolder-" + secrets.token_hex(24)
        rejected = subprocess.run([binary], env=dict(env, APP_ENV="production", JWT_SECRET=invalid),
                                  capture_output=True, timeout=15)
        assert rejected.returncode != 0 and b"configure a random JWT_SECRET" in rejected.stderr
        assert invalid.encode() not in rejected.stdout + rejected.stderr
    for _ in range(2):
        subprocess.run([binary, "migrate"], env=env, timeout=30, check=True)
        if "auth" in features:
            subprocess.run([binary, "seed"], env=dict(background, ADMIN_EMAIL=admin["email"],
                           ADMIN_PASSWORD=admin["password"]), timeout=15, check=True)

    def call(path, body=None, token="", status=200, headers=None, method=None):
        h = dict(headers or {})
        if token:
            h["Authorization"] = "Bearer " + token
        if isinstance(body, dict):
            h["Content-Type"] = "application/json"
            body = json.dumps(body).encode()
        try:
            result = urlopen(Request(origin + "/api/" + path, data=body, headers=h, method=method), timeout=8)
        except HTTPError as exc:
            result = exc
        with result:
            assert result.status == status, (path, result.status, status)
            if status == 204:
                return None
            document = json.load(result)
            if status >= 400:
                assert document["success"] is False and document["message"], path
                return None
            assert document.get("success") is True or path.startswith("catalog/"), path
            return document if path.startswith("users?") else document.get("data")

    with running([binary], env) as server:
        for _ in range(80):
            assert server.poll() is None
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=1):
                    break
            except OSError:
                time.sleep(0.1)
        call("catalog/1")
        call("catalog/1")
        if "auth" not in features:
            call("auth/login", admin, status=404)
            return
        call("auth/register", dict(member, role="admin"), status=422)
        call("auth/login", b"{", status=400, headers={"Content-Type": "application/json"})
        call("unknown", status=404)
        call("auth/login", status=405)
        registered = call("auth/register", member, status=201)
        uid = registered["id"]
        assert registered["email"] == member["email"]
        call("auth/register", member, status=409)
        call("auth/login", dict(member, password=secrets.token_hex(24)), status=401)
        session = call("auth/login", member)
        user = session["token"]
        boss = call("auth/login", admin)["token"]
        call("auth/me", status=401)
        profile = call("auth/me", token=user)
        assert (profile["id"], profile["email"], profile["roleId"]) == (uid, member["email"], registered["roleId"])
        if "rbac" in features:
            call("roles", token=user, status=403)
            roles = call("roles", token=boss)
            call("roles", {"name":"admin"}, boss, 400)
            call("roles", {"name":"auditor"}, user, 403)
            role = call("roles", {"name":"auditor"}, boss, 201)["id"]
            permission = next(item["id"] for item in call("permissions", token=boss) if item["name"] == "roles.read")
            call("roles/" + role + "/permissions", {"permissionIds":[permission]}, boss, 204)
            call("users/" + uid, {"roleId":roles[0]["id"]}, boss, 403, method="PATCH")
            call("users/" + uid, {"roleId":role}, boss, 204, method="PATCH")
            assert call("roles/" + role, token=user)["name"] == "auditor"
            call("users", status=401)
            call("users?page=1", token=user, status=403)
            call("users/" + uid, token=user, status=403)
            for query in ("page=0", "limit=0", "limit=101", "page=9223372036854775807&limit=100", "unknown=1", "page=x"):
                call("users?" + query, token=boss, status=400)
            listed = call("users?limit=1&page=2", token=boss)
            assert listed["meta"] == {"page": 2, "limit": 1, "totalItems": 2, "totalPages": 2,
                                      "hasNextPage": False, "hasPrevPage": True}
            assert [item["email"] for item in listed["data"]] == [member["email"]]
            assert call("users?search=MEMBER", token=boss)["data"] == listed["data"]
            for wildcard in ("%25", "_"):
                assert call("users?search=" + wildcard, token=boss)["data"] == []
            account = call("users/" + uid, token=boss)
            assert account == listed["data"][0] and "password" not in json.dumps(account)
            assert account["roleId"] == role == account["role"]["id"]
            assert account["role"]["permissions"] == [{"id": permission, "name": "roles.read"}]
            call("users/" + role, token=boss, status=404)
            call("users/invalid", token=boss, status=400)
            call("roles/" + role, {"name":"viewer"}, boss, method="PATCH")
            call("roles/" + role, token=boss, status=409, method="DELETE")
            call("roles/" + role + "/permissions", {"permissionIds":[]}, boss, 204)
            call("roles", token=user, status=403)
            call("users/" + uid, {"roleId":roles[1]["id"]}, boss, 204, method="PATCH")
            call("roles/" + role, token=boss, status=204, method="DELETE")
            assert ("notifications.send" in roles[0]["permissions"]) == ("notifications" in features)
        else:
            call("roles", token=boss, status=404)
        if "uploads" in features:
            headers = {"Content-Type": "multipart/form-data; boundary=fixture"}
            def upload(blob, token, status):
                return call("upload", b'--fixture\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n'
                            + blob + b"\r\n--fixture--\r\n", token, status, headers)
            upload(image(), "", 401)
            upload(image()[:20], user, 400)
            key = upload(image(), user, 201)["id"]
            assert call("upload/" + key, token=user)["size"] == len(image())
            call("upload/" + key, token=boss, status=404)
        else:
            call("upload/missing", token=boss, status=404)
        if "notifications" in features:
            mail = "email-worker" in features
            payload = dict(recipientId=uid, title="Approval", body="Requested", sendEmail=mail)
            call("notifications", payload, user, 403)
            call("notifications", dict(payload, title="a\nb"), boss, 400)
            key = call("notifications", payload, boss, 201)["id"]
            assert call("notifications", token=boss) == []
            unread = call("notifications", token=user)[0]
            assert unread["id"] == key and unread["recipientId"] == uid and unread["readAt"] is None
            assert abs(datetime.fromisoformat(unread["createdAt"]).timestamp() - time.time()) < 60
            receipt = "notifications/" + key + "/read"
            call(receipt, status=401, method="PATCH")
            call(receipt, token=boss, status=404, method="PATCH")
            call("notifications/invalid/read", token=user, status=400, method="PATCH")
            assert call("notifications", token=user)[0]["readAt"] is None
            first = call(receipt, token=user, method="PATCH")
            assert abs(datetime.fromisoformat(first["readAt"]).timestamp() - time.time()) < 60
            time.sleep(1.1)
            assert call(receipt, token=user, method="PATCH") == first
            req = Request(origin + "/api/notifications/stream", headers={"Authorization": "Bearer " + user})
            with urlopen(req, timeout=6) as stream:
                assert stream.headers["X-Accel-Buffering"] == "no"
                assert "no-transform" in stream.headers["Cache-Control"]
                assert key.encode() in stream.readline() + stream.readline()
            if mail:
                expected = "SENT" if env["SMTP_ENABLED"] == "true" else "FAILED"
                with running([binary, "worker"], background) as worker:
                    for _ in range(40):
                        assert worker.poll() is None
                        if call("notifications", token=user)[0]["emailStatus"] == expected:
                            break
                        time.sleep(0.25)
                    else:
                        raise TimeoutError("worker failed to update delivery status")
        else:
            call("notifications", token=user, status=404)
        browser = {"X-Requested-With": "XMLHttpRequest", "Content-Type": "application/json"}
        login = Request(origin + "/api/auth/login", data=json.dumps(member).encode(), headers=browser)
        with urlopen(login, timeout=8) as response:
            cookie = response.headers["Set-Cookie"]
            assert all(value in cookie for value in ("HttpOnly", "Secure", "SameSite=Strict"))
            assert "refreshToken" not in json.load(response)["data"]
        headers = {"Cookie": cookie.split(";")[0]}
        call("auth/refresh", {}, status=403, headers=headers)
        call("auth/refresh", {}, headers={**headers, **browser})
        current = {"refreshToken": session["refreshToken"]}
        rotated = call("auth/refresh", current)
        def attempt(body):
            request = Request(origin + "/api/auth/refresh", data=json.dumps(body).encode(),
                              headers={"Content-Type": "application/json"})
            try:
                with urlopen(request, timeout=8) as response:
                    return json.load(response)["data"]
            except HTTPError as error:
                assert error.code == 401
                return None

        with ThreadPoolExecutor(max_workers=2) as pool:
            replay, successor = pool.map(attempt, [current, {"refreshToken": rotated["refreshToken"]}])
        assert replay is None
        if successor is not None:
            call("auth/refresh", {"refreshToken": successor["refreshToken"]}, status=401)
        call("auth/me", token=rotated["token"], status=401)
        call("auth/refresh", {"refreshToken": rotated["refreshToken"]}, status=401)
        session = call("auth/login", member)
        call("auth/logout", {"refreshToken": session["refreshToken"]}, status=204)
        call("auth/me", token=session["token"], status=401)
    print("PASS", metadata["databaseProvider"], sorted(features))


if __name__ == "__main__":
    verify(sys.argv[1])
