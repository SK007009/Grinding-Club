"""Summarize scanned eSaral reference pages for question matching."""
import base64, concurrent.futures, json, sys, time, urllib.error, urllib.request
from pathlib import Path
from generate_solutions import api_key, read, write
from gemini_transport import post_json

PATH=Path("reports/esaral-scan-index.json")
def run(path,key):
    prompt=("Read this eSaral reference page. For every numbered question whose text appears "
            "on this page, provide a brief distinguishing description, answer if visible, "
            "and the mathematical or conceptual method if visible. Do not copy prose. "
            "Keep printed question numbers. Mark incomplete items. Return JSON items.")
    schema={"type":"OBJECT","properties":{"items":{"type":"ARRAY","items":{"type":"OBJECT",
        "properties":{k:{"type":"STRING"} for k in ["number","description","answer","method"]},
        "required":["number","description","answer","method"]}}},"required":["items"]}
    payload={"contents":[{"parts":[{"text":prompt},{"inlineData":{"mimeType":"image/jpeg",
        "data":base64.b64encode(path.read_bytes()).decode()}}]}],
        "generationConfig":{"temperature":0.1,"maxOutputTokens":4096,"responseMimeType":"application/json","responseSchema":schema}}
    url="https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"
    for attempt in range(4):
        try:
            data=post_json(url,payload,key)
            text="".join(p.get("text","") for p in data["candidates"][0]["content"]["parts"] if not p.get("thought"))
            return {"items":json.loads(text)["items"],"usage":data.get("usageMetadata",{})}
        except (urllib.error.URLError,TimeoutError,ValueError):
            if attempt==3: raise
            time.sleep(2**attempt)
def main():
    records=read(PATH) if PATH.exists() else {}
    pages=list(Path("tmp/esaral-reference").glob("2024-29-*-page*.jpg"))
    key=api_key()
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures={pool.submit(run,p,key):p for p in pages if p.name not in records}
        for f in concurrent.futures.as_completed(futures):
            p=futures[f]
            try:
                records[p.name]=f.result()
                write(PATH,records)
                print("Indexed",p.name,flush=True)
            except Exception as e: print("Failed",p.name,type(e).__name__,flush=True)
if __name__=="__main__": main()
