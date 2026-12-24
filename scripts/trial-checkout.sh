# shellcheck shell=bash
# What a throwaway world and its players are built from. The trial scripts source this file.
#
# It reads `root`, the checkout, and `deps`, an installed node_modules. It works in the current directory, which has to be
# the trial's own: `packages`, `scripts` and `node_modules` in it are made anew every time.
#
# It takes every package there is, without a list of names, so that a new package cannot break a trial.

# trial_checkout <commit>   everything as that commit has it
# trial_checkout checkout   everything as it lies in the checkout, changes without a commit too
trial_checkout() {
  local dep package
  # Of the pictures and sounds only what the code reads.
  local -a parts=(package.json scripts packages ':(exclude)packages/assets') assets=(packages/assets/package.json packages/assets/content ':(glob)packages/assets/props/*.json')
  if [[ -e .git || $(pwd -P) == "$(cd "${root:?}" && pwd -P)" ]]; then
    echo trial_checkout_needs_its_own_directory >&2
    return 1
  fi
  rm -rf -- packages scripts node_modules
  mkdir -p packages scripts node_modules/@orchard
  if [[ $1 == checkout ]]; then
    (cd "$root" && { git ls-files -z --cached --others --exclude-standard -- "${parts[@]}"; git ls-files -z --cached --others --exclude-standard -- "${assets[@]}"; } | tar --null --ignore-failed-read -T - -c) | tar -x || return
  else
    git -C "$root" archive "$1" -- "${parts[@]}" | tar -x || return
    git -C "$root" archive "$1" -- "${assets[@]}" | tar -x || return
  fi
  # The host builds this package as it is; a test in it would pull in the test runner.
  find packages/world/src -name '*.test.ts' -delete
  for dep in "${deps:?}"/*; do
    [[ ${dep##*/} == @orchard ]] || ln -s "$dep" node_modules/
  done
  for package in packages/*/; do
    package=${package%/}
    ln -s "$PWD/$package" node_modules/@orchard/
  done
}
