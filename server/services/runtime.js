import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as sea from 'node:sea';
import { fileURLToPath } from 'node:url';

const IS_SEA = typeof sea.isSea === 'function' && sea.isSea();

function resolveDevProjectRoot() {
  if (typeof __dirname === 'string') {
    return path.resolve(__dirname, '..', '..');
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
}

function resolveSeaDataDir() {
  const base = process.env.LOCALAPPDATA || os.homedir();
  const dir = path.join(base, 'HextechARAMHelper');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function extractSeaAssets(dataDir) {
  const manifestRaw = sea.getAsset('manifest.json', 'utf8');
  const manifest = JSON.parse(manifestRaw);
  const buildId = manifest.buildId || 'default';
  const runtimeRoot = path.join(dataDir, 'runtime');
  const runtimeDir = path.join(runtimeRoot, buildId);
  const readyFile = path.join(runtimeDir, '.ready');

  if (!fs.existsSync(readyFile)) {
    fs.mkdirSync(runtimeDir, { recursive: true });
    for (const entry of manifest.files || []) {
      const destPath = path.join(runtimeDir, entry.relPath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      const rawBuf = sea.getRawAsset(entry.assetKey);
      fs.writeFileSync(destPath, new Uint8Array(rawBuf));
    }
    fs.writeFileSync(readyFile, buildId, 'utf8');

    // Best-effort cleanup of older build runtime folders
    try {
      for (const name of fs.readdirSync(runtimeRoot)) {
        if (name !== buildId) {
          fs.rmSync(path.join(runtimeRoot, name), { recursive: true, force: true });
        }
      }
    } catch {
      // ignore locked old files
    }
  }

  return runtimeDir;
}

function createRuntimePaths() {
  if (!IS_SEA) {
    const projectRoot = resolveDevProjectRoot();
    const serverDir = path.join(projectRoot, 'server');
    return {
      isSea: false,
      dataDir: serverDir,
      cacheDir: path.join(serverDir, 'cache'),
      configFile: path.join(serverDir, 'config.json'),
      clientDistDir: path.join(projectRoot, 'client', 'dist'),
      ocrWorkerScript: path.join(serverDir, 'services', 'ocrWorker.ps1'),
      overlayCommand: 'python',
      overlayArgs: ['-u', path.join(projectRoot, 'overlay', 'overlay.py')],
      desktopCommand: 'python',
      desktopArgs: ['-u', path.join(projectRoot, 'desktop', 'desktop_app.py')],
    };
  }

  const dataDir = resolveSeaDataDir();
  const runtimeDir = extractSeaAssets(dataDir);
  return {
    isSea: true,
    dataDir,
    cacheDir: path.join(dataDir, 'cache'),
    configFile: path.join(dataDir, 'config.json'),
    clientDistDir: path.join(runtimeDir, 'client'),
    ocrWorkerScript: path.join(runtimeDir, 'ocrWorker.ps1'),
    overlayCommand: path.join(runtimeDir, 'overlay.exe'),
    overlayArgs: [],
    desktopCommand: path.join(runtimeDir, 'desktop.exe'),
    desktopArgs: [],
  };
}

export const runtime = createRuntimePaths();
