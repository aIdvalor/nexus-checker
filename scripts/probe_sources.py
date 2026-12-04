"""Probe official state DOR pages: robots.txt-respecting, records HTTP status and whether
the threshold amount string appears in the page text. Output: scripts/probe-results.json"""
import json, re, sys, urllib.request, urllib.robotparser, urllib.parse, concurrent.futures as cf
UA = "nexus-checker-source-check/0.1 (+https://github.com/aIdvalor)"
cands = json.load(open(sys.argv[1]))
amounts = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else {}
robots = {}
def allowed(url):
    p = urllib.parse.urlparse(url); base = f"{p.scheme}://{p.netloc}"
    if base not in robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            req = urllib.request.Request(base + "/robots.txt", headers={"User-Agent": UA})
            rp.parse(urllib.request.urlopen(req, timeout=15).read().decode("utf-8", "ignore").splitlines())
        except Exception:
            rp.parse([])
        robots[base] = rp
    return robots[base].can_fetch(UA, url)
def fetch(url):
    if not allowed(url): return {"url": url, "status": "robots_disallow"}
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/pdf"})
        r = urllib.request.urlopen(req, timeout=25)
        body = r.read(3_000_000)
        ctype = r.headers.get("content-type", "")
        if "pdf" in ctype:
            import subprocess, tempfile
            with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
                f.write(body); f.flush()
                text = subprocess.run(["pdftotext", f.name, "-"], capture_output=True, text=True).stdout
        else:
            text = re.sub(r"<[^>]+>", " ", body.decode("utf-8", "ignore"))
        return {"url": url, "final_url": r.geturl(), "status": r.status, "text": re.sub(r"\s+", " ", text)}
    except urllib.error.HTTPError as e:
        return {"url": url, "status": e.code}
    except Exception as e:
        return {"url": url, "status": "error:" + type(e).__name__}
def probe(code):
    out = []
    for u in cands[code]:
        r = fetch(u); text = r.pop("text", "")
        amt = amounts.get(code)
        if amt:
            pat = "{:,}".format(amt)
            r["amount_found"] = pat in text or (str(amt // 1000) + ",000") in text
        r["has_economic_nexus_words"] = bool(re.search(r"remote seller|economic nexus|remote retailer|marketplace", text, re.I))
        out.append(r)
        if r.get("status") == 200 and r.get("amount_found"): break
    return code, out
with cf.ThreadPoolExecutor(8) as ex:
    res = dict(ex.map(probe, cands))
json.dump(res, open("scripts/probe-results.json", "w"), indent=1)
for c, rs in sorted(res.items()):
    print(c, [(r["status"], r.get("amount_found")) for r in rs])
