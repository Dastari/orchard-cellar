#!/usr/bin/env bash
# The archive of the world data: how it is packed, proven and found again.
#
#   pack   PARENT DIRECTORY ARCHIVE   packs PARENT/DIRECTORY with zstd, unpacks it again, compares every file with
#                                     the original, and only then gives the archive its name. Until then it is
#                                     ARCHIVE.partial, which nothing accepts as a backup.
#   compare PARENT DIRECTORY ARCHIVE  the same proof by itself, for an archive that exists.
#   locate BACKUP_DIRECTORY           prints the path of the one world archive in a backup, checked against its
#                                     SHA256SUMS. Reads today's .tar.zst and the .tar.gz of earlier backups.
#   guard  ARCHIVE                    refuses an archive with an unsafe path, a link or a special file.
#
# Unpacking needs no word about the packing: GNU tar knows both from the file ("tar -xf").
set -euo pipefail

usage() {
  printf 'Usage: %s pack|compare /parent directory /archive.tar.zst | locate /backup-directory | guard /archive\n' "$0" >&2
  exit 64
}

fail() { printf '%s\n' "$2" >&2; exit "$1"; }

pack() {
  local parent=$1 directory=$2 archive=$3 threads=${WORLD_BACKUP_ZSTD_THREADS:-4} partial=$3.partial odd
  [[ "$parent" = /* && "$archive" = /* && "$archive" = *.tar.zst ]] || usage
  [[ "$directory" =~ ^[A-Za-z0-9._-]+$ && "$directory" != . && "$directory" != .. ]] || usage
  [[ "$threads" =~ ^[1-9][0-9]?$ ]] || fail 64 'WORLD_BACKUP_ZSTD_THREADS must be between 1 and 99.'
  [[ -d "$parent/$directory" && ! -L "$parent/$directory" ]] || fail 66 "Missing directory to pack: $parent/$directory"
  [[ ! -e "$archive" && ! -e "$partial" ]] || fail 73 "Refusing to overwrite existing archive: $archive"
  command -v zstd >/dev/null || fail 69 'zstd is required to pack the world backup.'
  # A restore accepts directories and regular files only, so anything else must stop the backup, not the restore.
  # Sockets hold no data, and tar leaves them out by itself.
  odd=$(cd "$parent" && find "$directory" -xdev ! -type d ! -type f ! -type s -print -quit)
  [[ -z "$odd" ]] || fail 65 "World data contains a link or special file: $odd"

  umask 077
  # SpaceTimeDB's data tree can contain multiple directory entries for the same inode. GNU tar otherwise records
  # later entries as hard-link members, which a restore refuses.
  tar --one-file-system --hard-dereference -C "$parent" -cf - "$directory" \
    | zstd -q -3 "-T$threads" --check -o "$partial"
  compare "$parent" "$directory" "$partial" \
    || fail 65 "The packed world does not match its original; $partial is not a backup."
  mv "$partial" "$archive"
}

# One pass over the archive: tar unpacks each member and compares it with the file it came from, and names it. The
# names must be exactly the files of the original, since tar alone does not notice a file that was never packed.
# Every step is joined with "&&": the caller asks "|| fail", and there "set -e" does not stop a failing step.
compare() {
  local parent=$1 directory=$2 archive=$3 work status=1
  work=$(mktemp -d "${TMPDIR:-/tmp}/orchard-world-archive.XXXXXX") || return 1
  (cd "$parent" && find "$directory" -xdev \( -type d -printf '%p/\n' \) -o \( -type f -printf '%p\n' \)) \
    | LC_ALL=C sort > "$work/original" \
    && zstd -q -dc "$archive" \
      | tar --compare --verbose --quoting-style=literal -C "$parent" -f - > "$work/compared" \
    && LC_ALL=C sort -o "$work/compared" "$work/compared" \
    && cmp -s "$work/original" "$work/compared" \
    && status=0
  if [[ "$status" -ne 0 && -f "$work/compared" ]]; then
    LC_ALL=C sort "$work/compared" | LC_ALL=C comm -3 "$work/original" - | sed -n 1,5p >&2
  fi
  rm -f -- "$work/original" "$work/compared"
  rmdir -- "$work"
  return "$status"
}

locate() {
  local backup=$1 name found=''
  [[ "$backup" = /* && -d "$backup" ]] || usage
  for name in spacetime-data.tar.zst spacetime-data.tar.gz; do
    [[ -e "$backup/$name" || -L "$backup/$name" ]] || continue
    [[ -z "$found" ]] || fail 65 'Backup holds two world archives.'
    found=$name
  done
  [[ -n "$found" && -f "$backup/$found" && ! -L "$backup/$found" && -f "$backup/SHA256SUMS" && -f "$backup/MANIFEST" ]] \
    || fail 66 'Backup archive, checksum, or manifest is missing.'
  if [[ "$(wc -l < "$backup/SHA256SUMS")" -ne 1 ]] \
    || ! grep -Eq "^[0-9a-f]{64}  ${found//./\\.}\$" "$backup/SHA256SUMS"; then
    fail 65 'Backup checksum manifest is not the expected single archive entry.'
  fi
  (cd "$backup" && sha256sum -c SHA256SUMS >/dev/null) || fail 65 'Backup archive does not match its checksum.'
  printf '%s\n' "$backup/$found"
}

# Reads the archive once; one that cannot be read to its end is refused as well.
guard() {
  [[ "$1" = /* && -f "$1" ]] || usage
  tar --numeric-owner -tvf "$1" | awk '
    $1 !~ /^[d-]/ { bad = 1; next }
    { name = $0; sub(/^[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ /, "", name) }
    name ~ /(^|\/)\.\.($|\/)/ || name ~ /^\// { bad = 1 }
    END { exit bad || NR == 0 }
  ' || fail 65 'Backup archive is unreadable or contains an unsafe path, a link or a special file.'
}

case "${1:-}" in
  pack) [[ $# -eq 4 ]] || usage; pack "$2" "$3" "$4" ;;
  compare)
    [[ $# -eq 4 && "$2" = /* && "$4" = /* && -f "$4" ]] || usage
    compare "$2" "$3" "$4" || fail 65 'The packed world does not match its original.' ;;
  locate) [[ $# -eq 2 ]] || usage; locate "$2" ;;
  guard) [[ $# -eq 2 ]] || usage; guard "$2" ;;
  *) usage ;;
esac
