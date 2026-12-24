/// <reference types="vite/client" />
/** The address of a file that keeps its name when its contents change: songs, sounds, indexes, pictures under `/ui/`.
 *
 * After a release the service worker of the release before can still be in charge of the new page. It answers from its own cache by the
 * full address, even when the page asks for a fresh copy, so an unchanged address gives the page a file of the old release. With the
 * number of the build in the address the old worker does not know the file and fetches it: page and files are of one release.
 *
 * Not needed for files with a hash in the name, or with `?rev=` from an index that came through here. Studio has no worker and no build
 * number; there the address stays as it is. */
export function releaseFile(path: string): string {
  const buildId = import.meta.env?.VITE_PWA_BUILD_ID;
  return buildId ? `${path}?build=${encodeURIComponent(buildId)}` : path;
}
