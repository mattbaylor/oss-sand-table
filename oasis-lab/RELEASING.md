# An urgent release

For a fault that can't wait for the next version. It holds the last release and one fix, and none of the unfinished work on `main`.
Examples here go from v1.0.2 to v1.0.3.

**Until there is a file:**

- [ ] Can the fault hurt an arm or lock people out? Then first take the download off thrl.ing, and say on the release's page what to avoid.
- [ ] Make the fix on a branch from the release's tag: `git switch -c urgent-1.0.3 v1.0.2`. Only the fix, and a test that fails without it.
- [ ] `python3 oasis-lab/daily/daily.py urgent urgent-1.0.3`. It builds, runs the tests that protect the arm, and puts the file in `~/Downloads`. A failed one means no file: fix it and start again.
- [ ] **Matt loads that file on the real table** and does what its note says: at least Home, one drawing, and whatever showed the fault.
- [ ] Run the rest of the suite on the same source meanwhile: `harness/qemu/all.sh`.

**From there to the release:**

- [ ] Rebuild the pages on the branch if the fix touches them, and commit them: `oasis-lab/build.sh pages`.
- [ ] Push the branch. Under Actions, run "Build" on it, and wait until all of it is green.
- [ ] Write the notes: what was wrong, who is affected, what to do now, and what has and hasn't run on a real table.
- [ ] **Matt says yes to publishing.** Ask before the tag, not after: a tag can't be moved or used again, and it already publishes the emulated table's image.
- [ ] Tag the branch's last commit: `git tag v1.0.3 urgent-1.0.3 && git push origin v1.0.3`. GitHub builds a draft release from it.
- [ ] Check the draft: all files are there, and the checksum of `table-update.bin` fits. Put the notes in, then publish it.
- [ ] Matt loads the published `table-update.bin`, as any owner would.

**Afterwards:**

- [ ] Bring the fix to `main` with a pull request of its own, or the next version has the fault again.
- [ ] Put the new version on thrl.ing.
- [ ] The next daily build compares itself with the new release by itself. Check that its note names it.

An ordinary release goes the same way, from `main` instead of a branch, and with the whole suite passed.
