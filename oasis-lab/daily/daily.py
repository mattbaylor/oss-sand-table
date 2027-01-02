#!/usr/bin/env python3
# Copyright (C) 2026 Matt Baylor
# SPDX-License-Identifier: GPL-3.0-only
"""A tested update file of work that isn't released yet, to try on a real table. README.md beside this file says more.
  daily.py                            main plus the branches in next.md. Does nothing when none of that changed since the last file
  daily.py urgent <branch|commit>...  the last release plus one fix, and nothing else
  --again   build and test even if nothing changed        --plan   only say what would go in: no build, no test
It never talks to a table, and never pushes, tags or publishes. Needs git, gh, Docker, Node, a C compiler and uv.
DAILY_DIR (else ~/sand-table-daily) holds next.md, the last results and the builds. HAND_OVER (else ~/Downloads) is where the file and its note go."""
import datetime, fcntl, hashlib, json, os, pathlib, re, shutil, subprocess, sys, time
HERE = pathlib.Path(__file__).resolve().parent; REPO = HERE.parents[1]
DIR = pathlib.Path(os.environ.get("DAILY_DIR", "~/sand-table-daily")).expanduser(); HAND = pathlib.Path(os.environ.get("HAND_OVER", "~/Downloads")).expanduser()
IDF = "espressif/idf:v5.5.7@sha256:aa17bee083eb2dddc80b9e42303da1b37c2339cec539fcb38ebf32c5c3e5cafe"; PAGE_PORT = 8279
GITHUB = "mattbaylor/oss-sand-table"; TODAY = datetime.date.today().isoformat()
# What goes into the file. The packed pages are left out: they are made from the rest
PARTS = ["oasis-lab/firmware", "oasis-lab/page", "oasis-lab/format", "oasis-lab/build.sh", "thrl-converter", "site/public/icon.svg"]
ARM = ["first-start", "setup-good", "setup-stop", "setup-sensor0", "setup-sensor1", "setup-blind", "setup-recover", "setup-again-cut-last", "setup-late-45-430", "setup-pushed", "setup-jam0-100", "setup-jam1-300",
       "home-rest", "home-cut", "home-lost", "home-far", "home-save", "power-cut", "swap"]
WORDS = {"first-start": "first start and sign-in", "swap": "from the release to this build and back: settings and the arm's place", "power-cut": "power cut while it draws", "setup-good": "the whole first setup", "setup-blind": "setup with a sensor the elbow doesn't switch",
         "setup-sensor0": "setup with a dead sensor", "setup-sensor1": "setup with a stuck sensor", "geometry": "the arm's geometry", "decisions": "the setup's decisions, on made-up tables", "page": "the page in a real browser",
         "setup-slip-3": "setup with a wrong third answer", "setup-slip-8": "setup with a wrong eighth answer", "setup-no-further": "setup, and a no to going on", "setup-lost-no": "setup of a table that lost its arm's place, with the circles",
         "setup-lost-blind": "the same with a dead sensor and a yes each time", "setup-lost-untapped": "the same, and nobody taps", "setup-lost-far": "setup of a table that lost its place, from further out", "log": "the table's log", "home-rest": "homing from rest, and with a sensor that fails", "home-cut": "homing after a power cut while it draws", "home-save": "a power cut while a file is saved", "home-lost": "homing when the place is lost or old", "home-far": "homing from far away, and with a stuck motor"}

class Stop(Exception): pass
def sh(*a, cwd=None, ok=False, log=None, env=None, secs=None):
    """Run it and give back what it said. ok: failing is fine."""
    try: r = subprocess.run([str(x) for x in a], cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace", env={**os.environ, **(env or {})}, timeout=secs)
    except subprocess.TimeoutExpired: raise Stop(f"{' '.join(map(str, a[:3]))} took longer than {secs // 60} minutes")
    if log: pathlib.Path(log).write_text(r.stdout)
    if r.returncode and not ok: raise Stop(f"{' '.join(map(str, a[:4]))} failed: " + " | ".join(r.stdout.strip().splitlines()[-6:])[-900:])
    return r.stdout.strip() if not r.returncode else None
def git(*a, **k): return sh("git", *a, **{"cwd": WORK, **k})
def say(*a): print(time.strftime("%H:%M"), *a, flush=True)

def planned():
    """next.md: a line `Version: 1.1`, then for each branch a heading with its name and the lines New:, Try: and Known: under it."""
    f = DIR / "next.md"; text = re.sub(r"<!--.*?-->", "", f.read_text(), flags=re.S) if f.exists() else ""; v = re.search(r"(?m)^Version: *(\S+)", text); out = []
    for part in re.split(r"(?m)^## +", text)[1:]:
        name, _, rest = part.partition("\n"); out.append({"branch": name.strip(), **{k.lower(): " ".join(x.split()) for k, x in re.findall(r"(?ms)^(New|Try|Known): *(.*?)(?=^(?:New|Try|Known):|\Z)", rest)}})
    return v[1] if v else "next", out
def released():
    """The last published release: its tag, and its update file, checked against the release's checksums."""
    tag = sh("gh", "release", "view", "-R", GITHUB, "--json", "tagName", "-q", ".tagName"); d = DIR / "releases" / tag; d.mkdir(parents=True, exist_ok=True); f = d / "table-update.bin"; sums = d / "SHA256SUMS-table.txt"
    if not f.exists() or not sums.exists(): sh("gh", "release", "download", tag, "-R", GITHUB, "-D", d, "--clobber", "-p", "table-update.bin", "-p", sums.name)
    want = next((l.split()[0] for l in sums.read_text().splitlines() if l.endswith("table-update.bin")), None)
    if want != hashlib.sha256(f.read_bytes()).hexdigest(): f.unlink(); raise Stop(f"the update file of {tag} doesn't match its checksum")
    return tag, f
def ref(name):
    """What GitHub has comes first, then a branch or commit of this computer."""
    for r in ("refs/remotes/origin/" + name, "refs/heads/" + name, name):
        if c := git("rev-parse", "--verify", "-q", r + "^{commit}", ok=True): return c
    raise Stop(f"there is no branch or commit {name}")
CLASH = re.compile(r"^<<<<<<< [^\n]*\n(.*?)^=======\n(.*?)^>>>>>>> [^\n]*\n", re.M | re.S)
def settle(how):
    """After a merge or a pick that stopped: conflicts only in the packed pages don't count, because they are built again.
    For others a person may have written down what belongs there: clashes/<name>.settled beside the .clash file that this makes. Else take it back."""
    c = (git("diff", "--name-only", "--diff-filter=U") or "").split(); any_ = bool(c)
    for x in [x for x in c if not x.endswith(".html.gz")]:
        git("checkout", "--conflict=merge", "--", x); f = WORK / x; t = f.read_text(errors="replace") if f.exists() else ""; spots = CLASH.findall(t); open_ = not spots
        for ours, theirs in spots:
            k = DIR / "clashes" / hashlib.sha256(f"{ours}=======\n{theirs}".encode()).hexdigest()[:16]
            if k.with_suffix(".settled").exists(): t = t.replace(next(m[0] for m in CLASH.finditer(t) if m.groups() == (ours, theirs)), k.with_suffix(".settled").read_text(), 1)
            else: open_ = True; k.parent.mkdir(exist_ok=True); k.with_suffix(".clash").write_text(f"{x}\n<<<<<<<\n{ours}=======\n{theirs}>>>>>>>\n"); say(f"{x} clashes: {k}.clash")
        if not open_: f.write_text(t); git("add", "--", x); c.remove(x)
    if any_ and all(x.endswith(".html.gz") for x in c): c and (git("checkout", "--theirs", "--", *c), git("add", "--", *c)); git("-c", "core.editor=true", how, "--continue"); return True
    git(how, "--abort", ok=True); return False
def mark(): return hashlib.sha256("\n".join(l for l in git("ls-tree", "-r", "HEAD", "--", *PARTS).splitlines() if not l.endswith(".html.gz")).encode()).hexdigest()[:16]

def assemble(urgent, tag, next_):
    """Put the source together in WORK. Gives back what went in, and what was left out and why."""
    WORK.parent.mkdir(parents=True, exist_ok=True); sh("git", "fetch", "-q", "--tags", "--prune", "origin", cwd=REPO); sh("git", "worktree", "prune", cwd=REPO)
    if not WORK.exists(): sh("git", "worktree", "add", "-q", "--detach", WORK, tag, cwd=REPO)
    for how in ("merge", "cherry-pick"): git(how, "--abort", ok=True)
    git("reset", "-q", "--hard"); git("checkout", "-q", "-B", "urgent" if urgent else "daily", tag if urgent else "origin/main"); into, out = [], []
    if urgent:
        base = git("rev-parse", tag + "^{commit}")
        for name in urgent:
            c = ref(name); branch = not re.fullmatch(r"[0-9a-f]{7,40}", name)
            if branch and git("merge-base", base, c) != base: raise Stop(f"{name} doesn't start from {tag}")
            more = git("rev-list", "--reverse", f"{base}..{c}").split() if branch else [c]
            if branch and len(more) != len(git("rev-list", "--no-merges", f"{base}..{c}").split()): raise Stop(f"{name} has merges in it. Name the commits of the fix instead")
            on_main = set(git("rev-list", f"{base}..origin/main").split())
            if branch and on_main & set(more): raise Stop(f"{name} also brings work from main that isn't released. Name the commits of the fix instead")
            for x in more:
                if git("cherry-pick", x, ok=True) is None and not settle("cherry-pick"): raise Stop(f"{x[:9]} doesn't fit on {tag}: make the fix on a branch from {tag}")
                into.append({"branch": x[:9], "sha": x, "new": git("log", "-1", "--format=%s", x)})
        return into, out
    heads = {m["number"]: m["headRefOid"] for m in json.loads(sh("gh", "pr", "list", "-R", GITHUB, "--state", "merged", "--limit", "30", "--json", "number,headRefOid") or "[]")}
    if miss := [n for n, h in heads.items() if git("cat-file", "-e", h, ok=True) is None]: git("fetch", "-q", "origin", *[f"refs/pull/{n}/head" for n in miss], ok=True)
    inside = lambda a, b: git("merge-base", "--is-ancestor", a, b, ok=True) is not None
    for e in next_:
        merged = [m["headRefOid"] for m in json.loads(sh("gh", "pr", "list", "-R", GITHUB, "--state", "merged", "--head", e["branch"], "--json", "headRefOid") or "[]")]
        try: c = ref(e["branch"])
        except Stop as x:       # GitHub deletes a branch once it is merged
            if merged: into.append({**e, "sha": merged[0], "in_main": True})
            else: out.append((e["branch"], str(x)))
            continue
        if inside(c, "HEAD") or c in merged: into.append({**e, "sha": c, "in_main": True}); continue
        # Built on a pull request that was squashed into main since: only what came after the part they share counts, or that part would meet itself
        on = {b for h in heads.values() if (b := git("merge-base", h, c, ok=True)) and not inside(b, "origin/main")}; on = [b for b in on if not any(b != o and inside(b, o) for o in on)]
        if on: c1 = git("commit-tree", c + "^{tree}", "-p", on[0], "-m", f"Daily build: {e['branch']}"); fits = git("cherry-pick", c1, ok=True) is not None or settle("cherry-pick")
        else: fits = git("merge", "--no-ff", "-q", "-m", f"Daily build: {e['branch']}", c, ok=True) is not None or settle("merge")
        if not fits: out.append((e["branch"], "it doesn't fit together with what went in before it")); continue
        into.append({**e, "sha": c})
    return into, out

def build(src, what, version, out):
    say("building", what, version); out.mkdir(parents=True, exist_ok=True)
    sh("docker", "run", "--rm", "-v", f"{src}:/w", "-v", f"{out}:/out", "-w", "/w", "-e", f"OASIS_VERSION={version}", "-e", "OUT=/out", IDF, "bash", "oasis-lab/build.sh", what, log=out / f"{what}.log", secs=3600)
def old_emulator(tag):
    """The release's program for the emulated table, for the swap test. Built once for each release."""
    d = DIR / "releases" / tag
    if not (d / "emulator" / "fw-update.bin").exists():
        src = d / "src"; shutil.rmtree(src, ignore_errors=True); src.mkdir(parents=True); t = d / "src.tar"; git("archive", "-o", t, tag, "oasis-lab"); sh("tar", "-xf", t, "-C", src); t.unlink(); build(src, "emulator", tag, d / "emulator"); shutil.rmtree(src)
    return d / "emulator"
def older(tag):
    """The releases before the last one, whole, for upgrade_test.py: people who skipped one go from there straight to this build."""
    to = DIR / "older"; to.mkdir(exist_ok=True); tags = [x["tagName"] for x in json.loads(sh("gh", "release", "list", "-R", GITHUB, "--exclude-drafts", "--limit", "4", "--json", "tagName"))]
    for f in to.glob("*.bin"): f.stem in tags and f.stem != tag or f.unlink()
    for t in tags:
        if t != tag and not (to / f"{t}.bin").exists(): shutil.copy(old_emulator(t) / "fw.bin", to / f"{t}.bin")
    return to
def quick_tests(run):
    """What needs no emulator, as on GitHub."""
    fw = WORK / "oasis-lab/firmware"; res = {}
    for name, srcs in (("geometry", ["test_kin.c", "main/kin.c"]), ("decisions", ["test_setup.c", "main/setup.c"])):
        exe = run / name; good = sh("cc", "-O2", "-Imain", "-o", exe, *srcs, "-lm", cwd=fw, ok=True) is not None and sh(exe, cwd=fw, ok=True, log=run / f"{name}.txt", secs=3600) is not None; res[name] = ("ok" if good else "FAIL", 1)
    return res
def emulated(run, old, tag):
    """The harness, in a container. Gives back {test: (ok or FAIL, tries)}; a test that never ran counts as failed."""
    say("getting the emulator ready"); sh("docker", "build", "-q", "-f", "oasis-lab/emulated-table/Dockerfile", "--target", "qemu", "-t", "sand-table-daily-qemu", ".", cwd=WORK, secs=3600); sh("docker", "build", "-q", "-t", "sand-table-daily", HERE, secs=1800)
    kept = DIR / "ready.bin"
    if kept.exists(): shutil.copy(kept, run / "ready.bin")
    name = f"sand-table-{WORK.name}"; sh("docker", "rm", "-f", name, ok=True); say("testing on emulated tables; this is the long part")
    sh("docker", "run", "-d", "--name", name, "--init", "-p", f"127.0.0.1:{PAGE_PORT}:18270", "-v", f"{WORK}/oasis-lab:/src:ro", "-v", f"{HERE}:/daily:ro", "-v", f"{old}:/release:ro", "-v", f"{older(tag)}:/older:ro", "-v", f"{run}:/fr", "sand-table-daily", "bash", "/daily/lanes.sh")
    end = time.time() + 4 * 3600; seen = 0; res = {}
    def news():
        nonlocal seen
        l = (run / "results").read_text().splitlines() if (run / "results").exists() else []
        for x in l[seen:]: n, _, r, s, tries = x.split("|"); res[n] = (r, int(tries)); say(f"  {n}: {r}, {int(s) // 60} min{', second try' if tries == '2' else ''}")
        seen = len(l)
    up = lambda: sh("docker", "inspect", "-f", "{{.State.Running}}", name, ok=True) == "true"
    try:
        while up() and not (run / "page-ready").exists() and time.time() < end: time.sleep(5); news()
        news()
        if (run / "page-ready").exists():
            good = sh("uv", "run", "--with", "playwright", "python", WORK / "oasis-lab/harness/qemu/page_test.py", PAGE_PORT, run / "fw-update.bin", ok=True, log=run / "log/page.txt", secs=900) is not None
            if good and (more := WORK / "oasis-lab/harness/qemu/settings_page_test.py").exists():
                good = sh("uv", "run", "--with", "playwright", "python", more, PAGE_PORT, ok=True, log=run / "log/settings.txt", secs=600) is not None; (run / "log/page.txt").open("a").write((run / "log/settings.txt").read_text())
            t = (run / "log/page.txt").read_text(); res["page"] = ("ok" if good and "RESULT page PASS" in t and "\nFAIL" not in "\n" + t else "FAIL", 1); say("  page:", res["page"][0])
    except Stop as x: res["page"] = ("FAIL", 1); say(x)
    finally: (run / "page-done").touch(); sh("docker", "rm", "-f", name, ok=True)
    if not kept.exists() and res.get("setup-good", ("",))[0] == "ok": shutil.copy(run / "fresh/ready.bin", kept)
    also = (run / "also").read_text().split() if (run / "also").exists() else []
    return {**{n: ("FAIL", 0) for n in [*ARM, *also, "page"]}, **res}

def words(n): return WORDS.get(n) or (f"from {n[8:]} straight to this build" if n.startswith("upgrade-") else n)
def whys(run, n, tries):
    """The checks that failed in the last of these tries, in the test's own words."""
    f = run / "log" / (f"{n}.txt" if n == "page" else f"{n}-{tries}.txt"); return [x[6:].strip()[:160] for x in f.read_text(errors="replace").splitlines() if x.startswith("FAIL")][:4] if f.exists() else []
def note(run, title, file, into, out, last, tag, rel, res, subjects, version):
    """What Matt reads in the morning."""
    fresh = [e for e in into if last.get("heads", {}).get(e["branch"]) != e["sha"]]; L = [title, ""]
    if file: L += [f"File: {file.name}", f"On the table's page: Settings, Version. It then says it runs {version}.", ""]
    L += ["NEW SINCE THE LAST FILE"]
    for e in fresh:
        L.append(f"- {e.get('new') or e['branch']}")
        if (was := last.get("heads", {}).get(e["branch"])) and (s := git("log", "--no-merges", "--format=%s", f"{was}..{e['sha']}", ok=True)): L += [f"    {x}" for x in s.splitlines()[:8]]
    L += [f"- {s}" for s in subjects] + ([] if fresh or subjects else ["- Nothing new by name, but the source changed."])
    L += ["", "TO TRY"] + ([f"- {e['try']}" for e in into if e.get("try") and not (e.get("in_main") and e not in fresh)] or ["- Home, and one drawing."])
    L += ["", "KNOWN NOT TO WORK"] + ([f"- {e['known']}" for e in into if e.get("known")] or ["- Nothing that we know of."]) + [f"- Left out today: {b}, because {why}." for b, why in out]
    bad = [n for n, r in res.items() if r[0] != "ok"]; twice = [n for n, r in res.items() if r[0] == "ok" and r[1] > 1]
    L += ["", "TESTS, ALL ON EMULATED TABLES", f"- {len(res) - len(bad)} of {len(res)} passed."] + [x for n in bad for x in (f"- FAILED: {words(n)}.", *(f"    not so: {w}" for w in whys(run, n, res[n][1])))] + [x for n in twice for x in (f"- Passed only on the second try: {words(n)}.", *(f"    the first time not so: {w}" for w in whys(run, n, 1)))]
    L += ["", "GOING BACK", f"- Load {rel} (version {tag[1:]}, the last release) the same way. Your settings, your drawings and the arm's place stay." if res.get("swap", ("",))[0] == "ok" else f"- The last release is {rel}. Going back to it failed in the test today."]
    return "\n".join(L) + "\n"

def main(a):
    global WORK
    again, plan = "--again" in a, "--plan" in a; a = [x for x in a if not x.startswith("--")]; urgent = a[1:] if a[:1] == ["urgent"] else []
    if a and not urgent: raise SystemExit(__doc__)
    WORK = DIR / ("urgent" if urgent else "daily"); DIR.mkdir(parents=True, exist_ok=True); lock = open(DIR / "lock", "w")
    try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError: raise Stop("another build is running")
    tag, relfile = released(); next_version, next_ = planned(); state = DIR / "last.json"; last = json.loads(state.read_text()) if state.exists() and not urgent else {}
    into, out = assemble(urgent, tag, next_); m = mark()
    x = [int(n) for n in re.findall(r"\d+", tag)]; version = f"{x[0]}.{x[1]}.{x[2] + 1}-try.{time.strftime('%m%d%H%M')}" if urgent else f"{next_version}-daily.{TODAY.replace('-', '')}"     # 31 characters at most
    main_now = git("rev-parse", "origin/main"); since = last.get("main") or git("rev-parse", tag + "^{commit}")
    n = 2; first = version
    while not urgent and (HAND / f"sand-table-{TODAY}-{version}.bin").exists(): version = f"{first}.{n}"; n += 1        # a second one on the same day has a name of its own
    subjects = [] if urgent else (git("log", "--no-merges", "--format=%s", f"{since}..{main_now}", "--", *PARTS, ok=True) or "").splitlines()
    say(("The last release, " + tag + ", plus:") if urgent else "main, plus:", ", ".join(e["branch"] for e in into if not e.get("in_main")) or "nothing"); [say("Left out:", b, "because", why) for b, why in out]
    # Against the last file, or the release if there has been none since
    git("checkout", "-q", "--detach", tag); release_mark = mark(); git("checkout", "-q", "urgent" if urgent else "daily")
    if m == last.get("mark") and last.get("release") == tag and not again: print(f"Nothing changed since the last run ({last['date']}), so there is no new file." + ("" if last.get("good") else f" That run gave no file, because this failed: {', '.join(last.get('bad', []))}.")); return 0
    if m == release_mark and not again: print(f"Nothing is ready beyond version {tag[1:]}, which is released, so there is no new file."); return 0
    if plan: print("Would build", version); return 0
    run = DIR / "runs" / f"{TODAY}-{time.strftime('%H%M%S')}"; run.mkdir(parents=True)
    for old in sorted((DIR / "runs").iterdir())[:-7]: shutil.rmtree(old)
    say("building the pages"); sh(WORK / "oasis-lab/build.sh", "pages", cwd=WORK, log=run / "pages.log", secs=1200)
    if git("status", "--porcelain"): git("add", "-A", "oasis-lab/firmware/main"); git("commit", "-q", "-m", "The pages, built from this source", ok=True)
    old = old_emulator(tag); build(WORK, "emulator", version, run); build(WORK, "table", version, run / "table")
    res = {**quick_tests(run), **emulated(run, old, tag)}; bad = [n for n, r in res.items() if r[0] != "ok"]; stops = [n for n in bad if n not in ("page", "log")]
    name = f"sand-table-{TODAY}-{version}"; file = HAND / f"{name}.bin" if not stops else None; back = HAND / f"sand-table-released-{tag[1:]}.bin"
    if file: shutil.copy(run / "table/table-update.bin", file); back.exists() or shutil.copy(relfile, back)
    title = f"Sand table, {'urgent fix' if urgent else 'daily build'} {version}" + ("" if file else ": NO FILE TODAY. A test that protects the arm or the way back failed")
    text = note(run, title, file, into, out, last, tag, back.name if file else f"{relfile}", res, subjects, version); (run / "note.txt").write_text(text); (HAND / f"{name}.txt").write_text(text)
    if not urgent:
        keep = {"heads": {e["branch"]: e["sha"] for e in into}, "main": main_now} if file else {k: last[k] for k in ("heads", "main") if k in last}        # what is new counts from the last file Matt got
        state.write_text(json.dumps({"mark": m, "release": tag, "date": TODAY, "good": bool(file), "bad": stops, **keep}, indent=1))
    for p in [*run.glob("*.tmp"), *run.glob("*trace.jsonl"), *run.glob("fresh/*"), *(x for x in run.glob("*.bin"))]: p.is_file() and p.unlink()
    print("\n" + text + f"\nLogs: {run}"); return 0 if file else 1
if __name__ == "__main__":
    try: sys.exit(main(sys.argv[1:]))
    except Stop as x: print("NO FILE:", x); sys.exit(2)
