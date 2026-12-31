# Contributing

Bug reports, fixes and drawings are welcome. One person looks after this in spare time, so an answer can take a while.
For anything big, open an issue first, so you don't build something that won't be merged.

Anyone may send a pull request. For now, Matt ([@mattbaylor](https://github.com/mattbaylor)) reviews, approves and merges all of them.
Would you like to help more, for example by reviewing? Say so in an issue or in your pull request.

Found a security problem? Don't open an issue. See [SECURITY.md](SECURITY.md).

## Sending a change

1. Fork the repository and make a branch from `main`.
2. Make one change per pull request, and say what you tried it on: tests only, the emulated table, or a real one.
3. Run the tests that touch your change. The "Building" part of the [README](README.md) has the commands.
4. If you changed the firmware, we suggest you run it on the [emulated table](oasis-lab/emulated-table/README.md) before a real one, also with something broken: a stuck motor, a dead sensor.
   It takes one command, and it has already shown us an arm that folded past its catch when a motor stuck. A real table would have found out the hard way.
5. If you changed the table's page or the editor, build them again and commit `app.html.gz` and `editor.html.gz` too.
6. Open the pull request. The checks start after the maintainer approves the run, so expect them to wait.

Never commit a flash backup, a log from a table that was set up, or a `local.env`: they hold keys and passwords.
A change to motion, homing or current can break an arm. Say so clearly in the pull request, even if you're unsure.

## License of what you send

You keep your copyright. By sending a change you agree that it is under the same license as the files it changes, and that you have the right to send it:
GPLv3 with the permission in [LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md) for most files. The README's "License" part lists the others.
Name the source and license of anything you didn't write yourself.

## Stacked pull requests

A stack is a row of small pull requests where each one builds on the one below. Use it when a change needs another one that isn't merged yet.
A change that stands alone goes straight on `main`, not in a stack.

Stacks need branches in this repository, so they are for people who can push here. From a fork, send one pull request at a time,
or one pull request with a clear commit for each step.

You need GitHub's command line, `gh` 2.90 or newer, and its extension:

```bash
gh extension install github/gh-stack
```

| To | Run |
|---|---|
| Start a stack from `main` | `gh stack init first-branch` |
| Add the next change on top | `gh stack add next-branch` |
| Push everything and open the pull requests | `gh stack submit` |
| Join pull requests that are already open, bottom first | `gh stack link 10 11 12` |
| Catch up after `main` or a lower branch changed | `gh stack sync`, or `gh stack rebase` and `gh stack push` if there are conflicts |
| See the stack | `gh stack view` |

- **Merge from the bottom up.** Merging one also merges everything below it. GitHub then moves the rest onto `main` by itself.
- **Squash is the normal way to merge**, so each pull request becomes one commit on `main` with the pull request's title. Use rebase when the separate commits are worth keeping. Merge commits are turned off.
- A sync or rebase rewrites the branches. If two people work in one stack, agree on it before you run either.

More: [GitHub's page on stacked pull requests](https://docs.github.com/en/pull-requests/reference/stacked-pull-requests).
