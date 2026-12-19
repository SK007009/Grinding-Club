"""Retry answers that disagree with the published key."""
import concurrent.futures
from apply_reference_review import *
import review_with_references as review

def main():
    cp=read(CHECKPOINT); qs=review.load_questions()
    pending=[]
    for q in qs:
        r=cp["records"].get(q["id"],{})
        if not matches(q,r.get("derivedAnswer","")) or r.get("verdict")=="unresolved":
            if not q.get("bonus"):
                pending.append({**q,"draft":r.get("solution","")})
    groups={}
    for q in pending: groups.setdefault((q["paper"],q["subject"]),[]).append(q)
    batches=[v[i:i+2] for v in groups.values() for i in range(0,len(v),2)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        fs={pool.submit(review.run_batch,b,review.api_key()):b for b in batches}
        for f in concurrent.futures.as_completed(fs):
            b=fs[f]
            try:
                res=f.result();cp["usage"].append(res["usage"])
                byid={q["id"]:q for q in b}
                for r in res["results"]:
                    if matches(byid[r["id"]],r["derivedAnswer"]) and r["verdict"]!="unresolved":
                        cp["records"][r["id"]]=r
                write(CHECKPOINT,cp)
                print("Retried",[q["questionNumber"] for q in b],flush=True)
            except Exception as e:print("Failed",type(e).__name__,flush=True)
if __name__=="__main__":main()
