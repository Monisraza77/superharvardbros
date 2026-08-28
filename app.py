"""
super harvard bros - backend

flask serves the game plus a couple of api routes.
scores go into sqlite (data/leaderboard.db), which gets created
automatically the first time you run the app.

run it:
    pip install -r requirements.txt
    python app.py
"""

import os
import re
import sqlite3
from pathlib import Path

from flask import Flask, g, jsonify, render_template, request

# basic app setup
BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "data" / "leaderboard.db"
PORT = int(os.environ.get("PORT", 5000))

app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False

# sqlite helpers
def get_db():
    """open the db (creates it if missing)"""
    if "db" not in g:
        DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        g.db = conn
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    """make the scores table if it's not there"""
    db = get_db()
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS scores (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            name       TEXT    NOT NULL,
            score      INTEGER NOT NULL,
            coins      INTEGER NOT NULL DEFAULT 0,
            level      INTEGER NOT NULL DEFAULT 1,
            created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
        )
        """
    )
    db.commit()


# routes
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/health")
def health():
    return jsonify({"ok": True, "game": "Super Harvard Bros.", "status": "admitted"})


@app.route("/api/scores", methods=["GET"])
def get_scores():
    """top scores"""
    init_db()
    limit = min(int(request.args.get("limit", 10)), 50)
    rows = get_db().execute(
        """
        SELECT name, score, coins, level, created_at
        FROM scores
        ORDER BY score DESC, coins DESC, id ASC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    return jsonify({"scores": [dict(r) for r in rows]})


@app.route("/api/scores", methods=["POST"])
def post_score():
    """save a score"""
    init_db()
    data = request.get_json(silent=True) or {}

    name = re.sub(r"\s+", " ", str(data.get("name", "")).strip())[:20]
    if not name:
        return jsonify({"ok": False, "error": "Name is required."}), 400

    try:
        score = max(0, min(int(data.get("score", 0)), 99_999_999))
        coins = max(0, min(int(data.get("coins", 0)), 999_999))
        level = max(1, min(int(data.get("level", 1)), 3))
    except (TypeError, ValueError):
        return jsonify({"ok": False, "error": "Invalid numeric fields."}), 400

    cur = get_db().execute(
        "INSERT INTO scores (name, score, coins, level) VALUES (?, ?, ?, ?)",
        (name, score, coins, level),
    )
    get_db().commit()
    return jsonify({"ok": True, "id": cur.lastrowid})


# run it
if __name__ == "__main__":
    with app.app_context():
        init_db()
    print("super harvard bros -> http://localhost:" + str(PORT))
    print("(db file: " + str(DB_PATH) + ", auto created on first run)")
    app.run(host="0.0.0.0", port=PORT, debug=False)
