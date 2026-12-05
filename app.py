import json
import os
import shutil

from flask import Flask, jsonify, render_template, request, send_from_directory

import show_model

ROOT = os.path.dirname(os.path.abspath(__file__))
MAX_SHOW_BYTES = 1024 * 1024  # 1 MB


def create_app(show_file=None, media_dir=None):
    app = Flask(__name__)
    app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
    app.config["MAX_CONTENT_LENGTH"] = MAX_SHOW_BYTES
    app.config["SHOW_FILE"] = show_file or os.environ.get("VIZ_SHOW_FILE") or os.path.join(ROOT, "show.json")
    app.config["MEDIA_DIR"] = media_dir or os.environ.get("VIZ_MEDIA_DIR") or os.path.join(ROOT, "media")

    @app.route("/")
    def index():
        return render_template("index.html")

    @app.route("/regia")
    def regia():
        return render_template("regia.html")

    @app.route("/editor")
    def editor():
        return render_template("editor.html")

    def media_name_ok(name):
        """Only visible, top-level regular files."""
        if not name or name.startswith(".") or "/" in name or "\\" in name:
            return False
        return os.path.isfile(os.path.join(app.config["MEDIA_DIR"], name))

    @app.route("/media/<path:name>")
    def media(name):
        if not media_name_ok(name):
            return jsonify({"error": "file non trovato"}), 404
        # conditional=True enables Range requests (206) needed by <video>/<audio>.
        return send_from_directory(app.config["MEDIA_DIR"], name, conditional=True)

    @app.route("/api/media")
    def api_media():
        try:
            names = sorted(os.listdir(app.config["MEDIA_DIR"]))
        except OSError:
            names = []
        files = []
        for name in names:
            kind = show_model.kind_of(name)
            if kind and media_name_ok(name):
                size = os.path.getsize(os.path.join(app.config["MEDIA_DIR"], name))
                files.append({"name": name, "kind": kind, "size": size})
        return jsonify({"files": files})

    @app.route("/api/show", methods=["GET"])
    def get_show():
        path = app.config["SHOW_FILE"]
        if not os.path.exists(path):
            return jsonify({"version": 1, "title": "", "events": []})
        try:
            with open(path, "r", encoding="utf-8") as f:
                return jsonify(json.load(f))
        except (OSError, ValueError) as e:
            return jsonify({"error": "show.json non leggibile: %s" % e}), 500

    @app.route("/api/show", methods=["PUT"])
    def put_show():
        # Bodies above MAX_CONTENT_LENGTH raise 413 (handled below).
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"errors": [{"index": -1, "id": None,
                                        "errors": ["il corpo deve essere un oggetto JSON"]}]}), 400
        errors = show_model.validate_show(data)
        if errors:
            return jsonify({"errors": errors}), 400
        show = show_model.normalize_show(data)

        # Missing media files are warnings, not errors.
        warnings = []
        for i, ev in enumerate(show["events"]):
            for f in show_model.media_files(ev):
                if not os.path.isfile(os.path.join(app.config["MEDIA_DIR"], f)):
                    warnings.append("evento %d (%s): file non trovato: %s" % (i + 1, ev["id"], f))

        # Atomic save: tmp file in the same dir, keep previous version as .bak.
        path = app.config["SHOW_FILE"]
        tmp = path + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(show, f, indent=2, ensure_ascii=False)
                f.flush()
                os.fsync(f.fileno())
            if os.path.exists(path):
                shutil.copy2(path, path + ".bak")
            os.replace(tmp, path)
        except OSError as e:
            return jsonify({"error": "salvataggio fallito: %s" % e}), 500
        return jsonify({"ok": True, "warnings": warnings})

    @app.errorhandler(413)
    def too_large(_e):
        return jsonify({"error": "show troppo grande (max 1 MB)"}), 413

    return app


app = create_app()

if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", 8000))
    app.run(host=host, port=port, threaded=True, debug=False)
