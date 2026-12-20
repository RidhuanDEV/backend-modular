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


def with_role(call, boss, uid, member, name, *permissions):
    """Gives the member a new role and returns a fresh token, because a new role ends every session."""
    known = {item["name"]: item["id"] for item in call("permissions", token=boss)}
    role = call("roles", {"name": name}, boss, 201)["id"]
    call("roles/" + role + "/permissions", {"permissionIds": [known[item] for item in permissions]}, boss)
    old = call("auth/login", member)["token"]
    assert call("users/" + uid, {"roleId": role}, boss, method="PATCH")["role"]["name"] == name
    call("auth/me", token=old, status=401)
    return call("auth/login", member)["token"]


def verify_rbac(call, features, env, binary, boss, user, uid, member, default):
    known = {item["name"]: item["id"] for item in call("permissions", token=boss)}
    optional = {"manage_" + name for name in ("uploads", "notifications") if name in features}
    assert set(known) == {"manage_users", "manage_roles", "manage_permissions"} | optional
    assert call("auth/me", token=boss)["permissions"] == sorted(known)
    assert call("auth/me", token=user)["permissions"] == []
    for path in ("users", "roles", "permissions"):
        call(path, status=401)
        call(path, token=user, status=403)
    roles = {item["name"]: item for item in call("roles", token=boss)}
    assert set(roles) == {"admin", "user"} and roles["user"]["permissions"] == []
    assert [item["permission"] for item in roles["admin"]["permissions"]] == [
        {"id": known[name], "name": name} for name in sorted(known)]
    admin = roles["admin"]["id"]
    myself = call("auth/me", token=boss)["id"]

    # Roles
    for name, status in (("admin", 403), (" ", 400), ("n" * 65, 400)):
        call("roles", {"name": name}, boss, status)
    role = call("roles", {"name": " Role Editor "}, boss, 201)
    assert role["name"] == "Role Editor"
    role = role["id"]
    call("roles", {"name": "Role Editor"}, boss, 409)
    call("roles/" + admin, {"name": "root"}, boss, 403, method="PATCH")
    call("roles/" + admin, token=boss, status=403, method="DELETE")
    grants = "roles/" + role + "/permissions"
    for ids, status in (([], 400), ([known["manage_roles"]] * 2, 400), (["x"], 400), ([role], 404)):
        call(grants, {"permissionIds": ids}, boss, status)
    granted = call(grants, {"permissionIds": [known["manage_roles"]]}, boss)
    assert granted == call("roles/" + role, token=boss)
    assert granted["permissions"] == [{"permission": {"id": known["manage_roles"], "name": "manage_roles"}}]

    # A new role ends the session. The editor manages roles, but only within its own grants.
    call("users/" + uid, {"roleId": role}, boss, method="PATCH")
    call("auth/me", token=user, status=401)
    user = call("auth/login", member)["token"]
    assert call("auth/me", token=user)["permissions"] == ["manage_roles"]
    call("users", token=user, status=403)
    call(grants, {"permissionIds": [known["manage_users"]]}, user, 403)
    call("roles/" + admin + "/permissions", {"permissionIds": [known["manage_roles"]]}, user, 403)
    helper = call("roles", {"name": "Helper"}, user, 201)["id"]
    call("roles/" + helper + "/permissions", {"permissionIds": [known["manage_roles"]]}, user)

    # The last administrator cannot give up the permissions that manage access.
    call("roles/" + admin + "/permissions", {"permissionIds": [known["manage_roles"]]}, boss, 403)
    call("users/" + myself, {"roleId": role}, boss, 403, method="PATCH")
    call("users/" + myself, token=boss, status=403, method="DELETE")
    assert call("auth/me", token=boss)["permissions"] == sorted(known)

    # Permissions
    custom = call("permissions", {"name": "export_reports"}, boss, 201)["id"]
    call("permissions", {"name": "export_reports"}, boss, 409)
    assert "export_reports" in call("auth/me", token=boss)["permissions"]
    assert call("permissions/" + custom, {"name": "export_data"}, boss, method="PATCH")["name"] == "export_data"
    assert call("permissions/" + custom, token=boss) == {"id": custom, "name": "export_data"}
    call("permissions/" + known["manage_users"], {"name": "x"}, boss, 403, method="PATCH")
    call("permissions/" + known["manage_users"], token=boss, status=403, method="DELETE")
    call(grants, {"permissionIds": [known["manage_roles"], custom]}, boss)
    call("permissions/" + custom, token=boss, status=204, method="DELETE")
    assert call("auth/me", token=user)["permissions"] == ["manage_roles"]

    # Users
    for query in ("page=0", "limit=0", "limit=101", "page=9223372036854775807&limit=100", "unknown=1", "page=x",
                  "sortBy=password_hash", "orderBy=up", "fields=password_hash"):
        call("users?" + query, token=boss, status=400)
    account = {"email": " New.Person@Example.test ", "password": "six-66", "roleId": default}
    for broken, status in (({"roleId": "x"}, 400), ({"roleId": uid}, 404), ({"password": "x" * 73}, 400),
                           ({"email": member["email"]}, 409), ({"extra": 1}, 422)):
        call("users", {**account, **broken}, boss, status)
    created = call("users", account, boss, 201)
    assert created["email"] == "new.person@example.test" and created["role"]["name"] == "user"
    assert created == call("users/" + created["id"], token=boss) and "password" not in json.dumps(created)
    emails = [item["email"] for item in call("users?sortBy=email&orderBy=desc", token=boss)["data"]]
    assert emails == sorted(emails, reverse=True) and len(emails) == 3
    page = call("users?limit=2&page=2&sortBy=email", token=boss)
    assert page["meta"] == {"page": 2, "limit": 2, "totalItems": 3, "totalPages": 2,
                            "hasNextPage": False, "hasPrevPage": True}
    assert [item["email"] for item in page["data"]] == [emails[0]]
    assert call("users?search=NEW.&fields=id,email", token=boss)["data"] == [
        {"id": created["id"], "email": created["email"]}]
    for wildcard in ("%25", "_"):
        assert call("users?search=" + wildcard, token=boss)["data"] == []
    path = "users/" + created["id"]
    call(path, {"roleId": None}, boss, 422, method="PATCH")
    assert call(path, {"email": "renamed@example.test"}, boss, method="PATCH")["email"] == "renamed@example.test"
    login = {"email": "renamed@example.test", "password": account["password"]}
    token = call("auth/login", login)["token"]
    call(path, token=boss, status=204, method="DELETE")
    call("auth/me", token=token, status=401)
    call("auth/login", login, status=401)
    call(path, token=boss, status=404)
    call("users/invalid", token=boss, status=400)

    if "redis" in features:
        verify_shared_cache(call, env, binary, boss, user, grants, known)
        call(grants, {"permissionIds": [known["manage_roles"]]}, boss)
    call("roles/" + role, token=boss, status=409, method="DELETE")
    call("users/" + uid, {"roleId": default}, boss, method="PATCH")
    call("roles/" + role, token=boss, status=204, method="DELETE")
    return call("auth/login", member)["token"]


def verify_shared_cache(call, env, binary, boss, user, grants, known):
    """A second instance shares the access cache and must follow changes made here."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        other = sock.getsockname()[1]
    with running([binary], dict(env, APP_PORT=str(other))):
        def elsewhere(status):
            for _ in range(80):
                try:
                    socket.create_connection(("127.0.0.1", other), timeout=1).close()
                    break
                except OSError:
                    time.sleep(0.1)
            request = Request(f"http://127.0.0.1:{other}/api/roles", headers={"Authorization": "Bearer " + user})
            try:
                with urlopen(request, timeout=8) as response:
                    found = response.status
            except HTTPError as error:
                found = error.code
            assert found == status, ("second instance", found, status)
        elsewhere(200)
        elsewhere(200)
        call(grants, {"permissionIds": [known["manage_users"]]}, boss)
        elsewhere(403)
        call(grants, {"permissionIds": [known["manage_roles"]]}, boss)
        elsewhere(200)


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
               APP_ENV="test", RATE_LIMIT_MAX="100000", SMTP_HOST="127.0.0.1", SMTP_FROM="from@example.test",
               SMTP_SINK="sink@example.test", SMTP_ENABLED="true" if "SMTP_PORT" in os.environ else "false")
    if "uploads" in features and metadata["storage"]=="local":
        folder = Path.cwd() / ("fixture-" + secrets.token_hex(8))
        folder.mkdir(mode=0o700)
        env["UPLOAD_DIR"] = str(folder)
    admin = {"email": "admin@example.test", "password": secrets.token_hex(24)}
    member = {"email": "member@example.test", "password": secrets.token_hex(24)}
    background = {k: v for k, v in env.items() if not k.startswith(("JWT_", "REDIS_", "S3_", "UPLOAD_", "OTEL_", "APP_PORT", "RATE_"))}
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
        user = call("auth/login", member)["token"]
        boss = call("auth/login", admin)["token"]
        call("auth/me", status=401)
        profile = call("auth/me", token=user)
        assert (profile["id"], profile["email"], profile["roleId"]) == (uid, member["email"], registered["roleId"])
        call("auth/register", dict(member, email="short@example.test", password="five5"), status=400)
        if "rbac" in features:
            user = verify_rbac(call, features, env, binary, boss, user, uid, member, registered["roleId"])
        else:
            call("roles", token=boss, status=404)
            assert "permissions" not in profile
        if "uploads" in features:
            headers = {"Content-Type": "multipart/form-data; boundary=fixture"}
            def upload(blob, token, status, kind="image/png", name="a.png"):
                part = f'Content-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {kind}'
                return call("upload", b"--fixture\r\n" + part.encode() + b"\r\n\r\n" + blob + b"\r\n--fixture--\r\n",
                            token, status, headers)
            upload(image(), "", 401)
            if "rbac" in features:
                upload(image(), user, 403)
                user = with_role(call, boss, uid, member, "uploader", "manage_uploads")
            upload(image()[:20], user, 400)
            upload(image(), user, 400, "application/pdf")
            upload(image(), user, 400, "text/html")
            upload(b"%PDF-" + bytes(11 * 1024 * 1024), user, 413, "application/pdf")
            document = upload(b"%PDF-1.7 fixture", user, 201, "application/pdf", "C:/reports/May.pdf")
            assert (document["originalName"], document["mimeType"], document["size"]) == ("May.pdf", "application/pdf", 16)
            assert abs(datetime.fromisoformat(document["createdAt"]).timestamp() - time.time()) < 60
            assert call("upload/" + document["id"], token=user) == document
            assert upload(image(), user, 201)["size"] == len(image())
            # Administrators may read any file. Without rbac there is no such exception.
            call("upload/" + document["id"], token=boss, status=200 if "rbac" in features else 404)
        else:
            call("upload/missing", token=boss, status=404)
        if "notifications" in features:
            mail = "email-worker" in features
            payload = dict(recipientId=uid, title="Approval", body="Requested", sendEmail=mail)
            call("notifications", payload, user, 403)
            call("notifications", dict(payload, title="a\nb"), boss, 400)
            key = call("notifications", payload, boss, 201)["id"]
            for broken in ({"title": "t" * 161}, {"body": "b" * 4001}, {"title": " "}, {"recipientId": "x"}):
                call("notifications", dict(payload, **broken), boss, 400)
            call("notifications", dict(payload, sendEmail=None), boss, 422)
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
            for number in range(51):
                last = call("notifications", dict(payload, title=f"Number {number}", sendEmail=False), boss, 201)
            assert last["emailStatus"] == "NOT_REQUESTED"
            inbox = call("notifications", token=user)
            assert len(inbox) == 50 and inbox[0] == last
            older = call("notifications?cursor=" + inbox[-1]["id"], token=user)
            assert [item["title"] for item in older] == ["Number 0", "Approval"]
            call("notifications?cursor=x", token=user, status=400)
            call("notifications?cursor=" + last["id"], token=boss, status=400)

            def events(count, after=None):
                resume = {"Last-Event-ID": after} if after else {}
                req = Request(origin + "/api/notifications/stream", headers={"Authorization": "Bearer " + user, **resume})
                with urlopen(req, timeout=6) as stream:
                    assert stream.headers["X-Accel-Buffering"] == "no"
                    assert "no-transform" in stream.headers["Cache-Control"]
                    found = []
                    while len(found) < count:
                        name, event, body, end = (stream.readline().decode().strip() for _ in range(4))
                        item = json.loads(body.removeprefix("data: "))
                        assert (name, event, end) == ("id: " + item["id"], "event: notification", "")
                        found.append(item["title"])
                    return found
            # Without a cursor the stream starts with unread items, so the read one is left out.
            assert events(51) == [f"Number {number}" for number in range(51)]
            assert events(1, inbox[1]["id"]) == ["Number 50"]
            call("notifications/stream", token=user, status=400, headers={"Last-Event-ID": "x"})
            if mail:
                expected = "SENT" if env["SMTP_ENABLED"] == "true" else "FAILED"
                with running([binary, "worker"], background) as worker:
                    for _ in range(40):
                        assert worker.poll() is None
                        if call(receipt, token=user, method="PATCH")["emailStatus"] == expected:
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
        session = call("auth/login", member)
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
