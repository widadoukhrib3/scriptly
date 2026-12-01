"""Scriptly development backend: static files plus a small SQLite JSON API."""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import mimetypes
import secrets
import sqlite3
import sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "scriptly.sqlite3"
COOKIE = "scriptly_session"


def db_connect():
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def initialize_database():
    with db_connect() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Question',
                helpful INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        """)


def password_hash(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 240_000)
    return f"{salt.hex()}:{derived.hex()}"


def password_matches(password: str, encoded: str) -> bool:
    try:
        salt_hex, expected = encoded.split(":", 1)
        candidate = password_hash(password, bytes.fromhex(salt_hex)).split(":", 1)[1]
        return hmac.compare_digest(candidate, expected)
    except (ValueError, TypeError):
        return False


def public_user(row: sqlite3.Row) -> dict:
    return {"id": row["id"], "name": row["name"], "email": row["email"]}


class ScriptlyServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class ScriptlyHandler(BaseHTTPRequestHandler):
    server_version = "ScriptlyDev/1.0"

    def log_message(self, fmt: str, *args) -> None:
        print(f"[{self.log_date_time_string()}] {self.client_address[0]} {fmt % args}", flush=True)

    def send_json(self, status: int, value: dict, headers: dict[str, str] | None = None) -> None:
        raw = json.dumps(value, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        if headers:
            for name, content in headers.items():
                self.send_header(name, content)
        self.end_headers()
        self.wfile.write(raw)

    def read_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("Invalid Content-Length") from exc
        if length < 0 or length > 32_000:
            raise ValueError("Request body must be under 32 KB")
        try:
            value = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("Request body must be valid JSON") from exc
        if not isinstance(value, dict):
            raise ValueError("JSON body must be an object")
        return value

    def current_user(self):
        token = None
        for part in self.headers.get("Cookie", "").split(";"):
            key, separator, value = part.strip().partition("=")
            if separator and key == COOKIE:
                token = value
                break
        if not token:
            return None
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        now = int(datetime.now(timezone.utc).timestamp())
        with db_connect() as db:
            row = db.execute("""SELECT users.id,users.name,users.email
                FROM sessions JOIN users ON users.id=sessions.user_id
                WHERE sessions.token_hash=? AND sessions.expires_at>?""", (token_hash, now)).fetchone()
        return public_user(row) if row else None

    def create_session(self, user: dict, status: int = 200) -> None:
        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        expiry = int(datetime.now(timezone.utc).timestamp()) + 7 * 24 * 60 * 60
        with db_connect() as db:
            db.execute("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)", (token_hash, user["id"], expiry))
        self.send_json(status, {"user": user}, {"Set-Cookie": f"{COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800"})

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if path == "/api/health":
            return self.send_json(200, {"ok": True, "service": "scriptly"})
        if path == "/api/me":
            return self.send_json(200, {"user": self.current_user()})
        if path == "/api/courses":
            return self.send_json(200, {"courses": [
                {"id": "javascript-foundations", "title": "JavaScript, from the ground up", "level": "Beginner", "lessons": 12},
                {"id": "browser", "title": "Make the web respond", "level": "Beginner", "lessons": 9},
                {"id": "async", "title": "Work with the real world", "level": "Intermediate", "lessons": 8}
            ]})
        if path == "/api/posts":
            with db_connect() as db:
                rows = db.execute("""SELECT posts.id,posts.title,posts.body,posts.category,
                    posts.helpful,posts.created_at,users.name
                    FROM posts JOIN users ON users.id=posts.user_id
                    ORDER BY posts.id DESC LIMIT 100""").fetchall()
            posts = []
            for row in rows:
                post = dict(row)
                post["created_at"] = post["created_at"] or ""
                posts.append(post)
            return self.send_json(200, {"posts": posts})
        return self.serve_file(path)

    def do_POST(self) -> None:
        path = urlsplit(self.path).path
        try:
            data = self.read_json()
            if path == "/api/signup":
                return self.signup(data)
            if path == "/api/login":
                return self.login(data)
            if path == "/api/logout":
                return self.logout()
            if path == "/api/posts":
                return self.create_post(data)
            return self.send_json(404, {"error": "API route not found"})
        except ValueError as exc:
            return self.send_json(400, {"error": str(exc)})
        except sqlite3.Error as exc:
            print(f"Database error: {exc}", file=sys.stderr, flush=True)
            return self.send_json(500, {"error": "Database error. Check the backend terminal."})

    def signup(self, data: dict) -> None:
        name = str(data.get("name", "")).strip()[:80]
        email = str(data.get("email", "")).strip().lower()[:254]
        password = str(data.get("password", ""))
        if not name:
            return self.send_json(400, {"error": "Enter your name."})
        if "@" not in email or "." not in email.rsplit("@", 1)[-1]:
            return self.send_json(400, {"error": "Enter a valid email address."})
        if len(password) < 8:
            return self.send_json(400, {"error": "Password must be at least 8 characters."})
        try:
            with db_connect() as db:
                cur = db.execute("INSERT INTO users(name,email,password_hash) VALUES(?,?,?)", (name, email, password_hash(password)))
                user = {"id": cur.lastrowid, "name": name, "email": email}
        except sqlite3.IntegrityError:
            return self.send_json(409, {"error": "An account with that email already exists."})
        self.create_session(user, 201)

    def login(self, data: dict) -> None:
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))
        with db_connect() as db:
            row = db.execute("SELECT * FROM users WHERE email=? COLLATE NOCASE", (email,)).fetchone()
        if row is None or not password_matches(password, row["password_hash"]):
            return self.send_json(401, {"error": "Email or password is incorrect."})
        self.create_session(public_user(row))

    def logout(self) -> None:
        user = self.current_user()
        if user:
            token = next((part.strip().partition("=")[2] for part in self.headers.get("Cookie", "").split(";") if part.strip().startswith(COOKIE + "=")), "")
            with db_connect() as db:
                db.execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(token.encode()).hexdigest(),))
        self.send_json(200, {"ok": True}, {"Set-Cookie": f"{COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"})

    def create_post(self, data: dict) -> None:
        user = self.current_user()
        if not user:
            return self.send_json(401, {"error": "Sign in to publish a post."})
        title = str(data.get("title", "")).strip()[:160]
        body = str(data.get("body", "")).strip()[:8000]
        category = str(data.get("category", "Question")).strip()[:40] or "Question"
        if not title or not body:
            return self.send_json(400, {"error": "A title and details are required."})
        with db_connect() as db:
            cur = db.execute("INSERT INTO posts(user_id,title,body,category) VALUES(?,?,?,?)", (user["id"], title, body, category))
            post_id = cur.lastrowid
        self.send_json(201, {"post": {"id": post_id, "title": title, "body": body, "category": category, "helpful": 0, "name": user["name"], "created_at": "just now"}})

    def serve_file(self, url_path: str) -> None:
        path = unquote(url_path)
        if path in ("", "/"):
            path = "/index.html"
        target = (ROOT / path.lstrip("/")).resolve()
        if not target.is_relative_to(ROOT) or not target.is_file():
            self.send_error(404, "File not found")
            return
        content = target.read_bytes()
        content_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if content_type.startswith("text/") or content_type in ("application/javascript", "application/json"):
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the Scriptly local development backend")
    parser.add_argument("--host", default="127.0.0.1", help="interface to bind (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="port to bind (default: 8000)")
    args = parser.parse_args()
    initialize_database()
    try:
        server = ScriptlyServer((args.host, args.port), ScriptlyHandler)
    except OSError as exc:
        print(f"Could not start Scriptly on {args.host}:{args.port}: {exc}", file=sys.stderr, flush=True)
        print("Check whether another app is using the port, then retry with: python server.py --port 8001", file=sys.stderr, flush=True)
        return 1
    print(f"Scriptly running at http://{args.host}:{args.port} (Ctrl+C to stop)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Scriptly", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
