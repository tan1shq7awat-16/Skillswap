#!/usr/bin/env python3
"""Assemble the single-file SkillSwap app into /scratch/output/index.html."""
import datetime as dt
import os
import shutil

WORK = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = "/scratch/output"
OUT = os.path.join(OUT_DIR, "index.html")

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
now = dt.datetime.now(IST)
stamp = now.strftime("%d %b %Y, %H:%M IST") + " · v1.0"


def read(name):
    with open(os.path.join(WORK, name), encoding="utf-8") as f:
        return f.read()


html = read("template.html")
for token, name in (("__STYLES__", "styles.css"), ("__LOGIC__", "logic.js"), ("__APP__", "app.js")):
    body = read(name)
    if "</script" in body:
        raise SystemExit("refusing to inline %s: contains </script" % name)
    html = html.replace(token, body)
html = html.replace("__BUILD__", stamp)

os.makedirs(OUT_DIR, exist_ok=True)
tmp = os.path.join(WORK, "index.html")
with open(tmp, "w", encoding="utf-8") as f:
    f.write(html)
shutil.copyfile(tmp, OUT)
print("built", OUT, len(html), "bytes ·", stamp)
