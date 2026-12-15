import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { chmodSync, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';

/** @typedef {import('node:fs').Stats} Stats */
/** @typedef {{ trustedRoot: string, label: string, finalType?: 'file' | 'directory', finalMode?: number, allowWritableFinalDirectory?: boolean, privateDirectories?: string[] }} PathOptions */
/** @typedef {PathOptions & { finalMode: number }} OpenFileOptions */

/** @param {string} root @param {string} path */
function beneath(root, path) {
  const rel = relative(root, path);
  return rel === '' || rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** @param {Stats} a @param {Stats} b */
function sameIdentity(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

/** @param {Stats} st @param {string} label @param {number | undefined} expectedMode */
function assertOwner(st, label, expectedMode) {
  const uid = process.getuid?.();
  if (typeof uid !== 'number' || st.uid !== uid) throw new Error(`${label} is not owned by uid ${uid}`);
  if (expectedMode === undefined || (st.mode & 0o777) !== expectedMode) {
    throw new Error(`${label} mode must be ${expectedMode?.toString(8) ?? 'specified'}`);
  }
}

/** @param {number} fd @param {number} size @param {string} label */
function readOpenBytes(fd, size, label) {
  if (size > 8 * 1024 * 1024) throw new Error(`${label} exceeds the 8 MiB metadata limit`);
  const bytes = Buffer.alloc(size);
  const count = readSync(fd, bytes, 0, size, 0);
  if (count !== size) throw new Error(`${label} changed size while being read`);
  return bytes;
}

/** @param {string} path @param {PathOptions} options */
export function assertSafePath(path, { trustedRoot, label, finalType, finalMode, allowWritableFinalDirectory = false, privateDirectories = [] }) {
  if (!isAbsolute(path)) throw new Error(`${label} path must be absolute`);
  const root = realpathSync(trustedRoot);
  if (!beneath(root, path)) throw new Error(`${label} must be below the trusted home directory`);
  const parts = relative(root, path).split(sep).filter(Boolean);
  let current = root;
  const rootStat = lstatSync(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error('trusted home must be a real directory');
  if (process.getuid?.() !== rootStat.uid) throw new Error('trusted home is not owned by the current user');
  if ((rootStat.mode & 0o022) !== 0) throw new Error('trusted home is writable by group or other users');
  for (let i = 0; i < parts.length; i++) {
    current = `${current}${sep}${parts[i]}`;
    const st = lstatSync(current);
    if (st.isSymbolicLink()) throw new Error(`${label} path contains a symbolic link: ${current}`);
    const isFinal = i === parts.length - 1;
    if (isFinal && finalType === 'file') {
      if (!st.isFile()) throw new Error(`${label} must be a regular file`);
      assertOwner(st, label, finalMode);
    } else {
      if (!st.isDirectory()) throw new Error(`${label} parent must be a directory`);
      if (st.uid !== process.getuid?.()) throw new Error(`${label} parent is not owned by the current user`);
      if ((st.mode & 0o022) !== 0 && !(isFinal && finalType === 'directory' && allowWritableFinalDirectory)) {
        throw new Error(`${label} parent is writable by group or other users`);
      }
      if (privateDirectories.includes(current)) assertOwner(st, `${label} directory`, 0o700);
    }
  }
  if (realpathSync(path) !== path) throw new Error(`${label} path is not canonical`);
  return path;
}

/** @param {string} path @param {PathOptions} options */
export function createPrivateDirectory(path, { trustedRoot, label, privateDirectories = [path] }) {
  const root = realpathSync(trustedRoot);
  if (!isAbsolute(path) || !beneath(root, path) || path === root) throw new Error(`${label} must be an absolute path below the trusted home`);
  const rootStat = lstatSync(root);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory() || rootStat.uid !== process.getuid?.() || (rootStat.mode & 0o022) !== 0) {
    throw new Error('trusted home must be a current-user-owned directory that is not writable by group or other users');
  }
  const parts = relative(root, path).split(sep).filter(Boolean);
  let current = root;
  for (const part of parts) {
    current = `${current}${sep}${part}`;
    try { mkdirSync(current, { mode: 0o700 }); } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : undefined;
      if (code !== 'EEXIST') throw error;
    }
    const st = lstatSync(current);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${label} path contains a non-directory or symbolic link`);
    if (st.uid !== process.getuid?.()) throw new Error(`${label} path is not owned by the current user`);
    if ((st.mode & 0o022) !== 0) throw new Error(`${label} parent is writable by group or other users`);
    if (privateDirectories.includes(current)) assertOwner(st, `${label} directory`, 0o700);
  }
  if (realpathSync(path) !== path) throw new Error(`${label} path is not canonical`);
  return path;
}

/** @param {string} path @param {PathOptions} options */
export function securePrivateDirectoryMode(path, { trustedRoot, label, privateDirectories = [] }) {
  try {
    assertSafePath(path, { trustedRoot, label, finalType: 'directory', allowWritableFinalDirectory: true, privateDirectories });
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
    createPrivateDirectory(path, { trustedRoot, label, privateDirectories: [...privateDirectories, path] });
    return path;
  }
  const st = lstatSync(path);
  if (st.isSymbolicLink() || !st.isDirectory() || st.uid !== process.getuid?.()) throw new Error(`${label} is not an owner-controlled directory`);
  chmodSync(path, 0o700);
  assertSafePath(path, { trustedRoot, label, finalType: 'directory', privateDirectories: [...privateDirectories, path] });
  return path;
}

/** @param {string} path @param {OpenFileOptions} options */
export function openPrivateFile(path, options) {
  assertSafePath(path, { ...options, finalType: 'file' });
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new Error(`${options.label} is not a regular open file`);
    assertOwner(st, options.label, options.finalMode);
    const pathStat = lstatSync(path);
    if (!sameIdentity(st, pathStat) || pathStat.isSymbolicLink()) throw new Error(`${options.label} path changed while opening`);
    const bytes = readOpenBytes(fd, st.size, options.label);
    const after = fstatSync(fd);
    if (!sameIdentity(st, after) || st.size !== after.size || st.mtimeMs !== after.mtimeMs || st.ctimeMs !== after.ctimeMs) {
      throw new Error(`${options.label} changed while being read`);
    }
    return {
      fd,
      path,
      identity: { dev: st.dev, ino: st.ino, size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs },
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  } catch (error) {
    closeFile(fd);
    throw error;
  }
}

/** @param {number} fd */
function closeFile(fd) {
  try { closeSync(fd); } catch { /* best-effort cleanup after a failed open */ }
}

/** @param {ReturnType<typeof openPrivateFile>} record @param {OpenFileOptions} options */
export function verifyOpenFile(record, options) {
  assertSafePath(record.path, { ...options, finalType: 'file' });
  const opened = fstatSync(record.fd);
  const currentPath = lstatSync(record.path);
  if (currentPath.isSymbolicLink() || !sameIdentity(opened, currentPath) || opened.dev !== record.identity.dev || opened.ino !== record.identity.ino) {
    throw new Error(`${options.label} custody changed during acceptance`);
  }
  if (opened.size !== record.identity.size || opened.mtimeMs !== record.identity.mtimeMs || opened.ctimeMs !== record.identity.ctimeMs) {
    throw new Error(`${options.label} file metadata changed during acceptance`);
  }
  assertOwner(opened, options.label, options.finalMode);
  const bytes = readOpenBytes(record.fd, opened.size, options.label);
  const after = fstatSync(record.fd);
  if (opened.size !== after.size || opened.mtimeMs !== after.mtimeMs || opened.ctimeMs !== after.ctimeMs) throw new Error(`${options.label} changed during acceptance`);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== record.sha256) throw new Error(`${options.label} bytes changed during acceptance`);
}

/** @param {ReturnType<typeof openPrivateFile>} record */
export function closePrivateFile(record) {
  closeSync(record.fd);
}
