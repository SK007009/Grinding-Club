"""Send Gemini JSON through the system HTTPS client on Windows."""
import json
import os
import subprocess
import tempfile
import urllib.error

def post_json(url, payload, key, timeout=150):
    # The key is passed to curl over stdin and never written to disk.
    config = ('url = "' + url + '"\nheader = "Content-Type: application/json"\n'
              + 'header = "x-goog-api-key: ' + key + '"\n')
    fd, path = tempfile.mkstemp(suffix=".json", dir="tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        result = subprocess.run(
            ["curl.exe", "--silent", "--show-error", "--max-time", str(timeout),
             "--config", "-", "--data-binary", "@" + path, "--write-out", "\n%{http_code}"],
            input=config.encode(), capture_output=True, timeout=timeout+10)
        if result.returncode:
            raise urllib.error.URLError("HTTPS client failed with code " + str(result.returncode) + ": " + result.stderr.decode(errors="replace")[:160])
        body, _, status = result.stdout.rpartition(b"\n")
        code = int(status)
        if code >= 400:
            raise urllib.error.HTTPError(url, code, "Gemini HTTP " + str(code), None, None)
        return json.loads(body)
    finally:
        os.unlink(path)
