import { chown, mkdir } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

const DEFAULT_VOLUME_ROOT = "/var/lib/arithmos";
const NODE_UID = 1000;
const NODE_GID = 1000;

export async function prepareExplorerStorage({
  dataDir,
  volumeRoot = DEFAULT_VOLUME_ROOT,
  uid = NODE_UID,
  gid = NODE_GID,
  fsApi = { mkdir, chown },
  runtime = process,
} = {}) {
  if (typeof runtime.getuid !== "function" || runtime.getuid() !== 0) return false;

  const root = resolve(volumeRoot);
  const directory = resolve(dataDir);
  const relativeDirectory = relative(root, directory);
  if (
    relativeDirectory === ".." ||
    relativeDirectory.startsWith(`..${sep}`) ||
    isAbsolute(relativeDirectory)
  ) {
    throw new Error(`Explorer data directory must be inside ${root}.`);
  }

  await fsApi.mkdir(root, { recursive: true });
  await fsApi.chown(root, uid, gid);
  await fsApi.mkdir(directory, { recursive: true });
  await fsApi.chown(directory, uid, gid);

  runtime.setgid(gid);
  runtime.setuid(uid);
  return true;
}
