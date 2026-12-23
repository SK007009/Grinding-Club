from solve_remaining_pipeline import read,save,publish
from pathlib import Path
log=read("reports/remaining-pipeline-groq.json")
for item in read("src/data/hostedPyq.json"):
    p=item["paperId"]
    for q in read("public"+item["questionPath"])["questions"]:
        r=log["records"].get(q["id"])
        if r and r.get("accepted"):
            publish(p,q,r["solution"],"Groq-assisted draft. Independent review recommended.")
