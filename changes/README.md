# Changes that wait for the next release

Put what your branch changes for players or authors into a file of its own here, named after the branch:
`changes/<branch-name>.md`, with one or more `- ` lines in the style of `CHANGELOG.md`.

Do not edit `CHANGELOG.md` in a feature branch. Two branches that add a line at the same place conflict, and every
conflict costs a new merge and a whole new CI run.

The release branch moves all lines from here to the new heading in `CHANGELOG.md` and deletes the files.
