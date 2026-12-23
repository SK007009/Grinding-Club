import io, json, os, subprocess, tempfile, urllib.error

def post_json(url, payload, key, timeout=150):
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
            raise urllib.error.URLError("HTTPS transport failed")
        body, _, status = result.stdout.rpartition(b"\n")
        code = int(status)
        if code >= 400:
            raise urllib.error.HTTPError(url, code, "Gemini HTTP " + str(code), None, io.BytesIO(body))
        return json.loads(body)
    finally:
        os.unlink(path)
