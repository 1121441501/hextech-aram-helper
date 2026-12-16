import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BUILD_DIR = path.join(ROOT, 'build-exe');
const RELEASE_DIR = path.join(ROOT, 'release');
const CLIENT_DIST = path.join(ROOT, 'client', 'dist');
const OVERLAY_EXE = path.join(BUILD_DIR, 'overlay.exe');
const DESKTOP_EXE = path.join(BUILD_DIR, 'desktop.exe');
const OCR_WORKER = path.join(ROOT, 'server', 'services', 'ocrWorker.ps1');

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: cmd.endsWith('.cmd'),
    ...opts,
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, base));
    } else if (entry.isFile()) {
      out.push({
        fullPath: full,
        relPath: path.relative(base, full).replace(/\\/g, '/'),
      });
    }
  }
  return out;
}

function needsRebuild(targetFile, sourceFiles) {
  if (!fs.existsSync(targetFile)) return true;
  const targetMtime = fs.statSync(targetFile).mtimeMs;
  for (const src of sourceFiles) {
    if (fs.existsSync(src) && fs.statSync(src).mtimeMs > targetMtime) {
      return true;
    }
  }
  return false;
}

/**
 * Patch Windows PE Optional Header Subsystem from CUI (3 = Console) to GUI (2 = Windowless),
 * so double-clicking the packaged .exe runs the backend silently in the background with ZERO console window.
 */
function patchExeToGuiSubsystem(exePath) {
  const buf = fs.readFileSync(exePath);
  const peOffset = buf.readUInt32LE(0x3c);
  if (buf.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error('Invalid PE header while patching GUI subsystem');
  }
  const optOffset = peOffset + 24;
  const magic = buf.readUInt16LE(optOffset);
  if (magic !== 0x020b && magic !== 0x010b) {
    throw new Error(`Unsupported PE Optional Header magic: 0x${magic.toString(16)}`);
  }
  const subsysOffset = optOffset + 68;
  const oldSubsys = buf.readUInt16LE(subsysOffset);
  buf.writeUInt16LE(2, subsysOffset); // IMAGE_SUBSYSTEM_WINDOWS_GUI
  buf.writeUInt32LE(0, optOffset + 64); // Clear PE CheckSum (ignored for user-mode EXEs)
  fs.writeFileSync(exePath, buf);
  console.log(`Patched PE Subsystem: ${oldSubsys} (Console) -> 2 (GUI/No-Console)`);
}

fs.mkdirSync(BUILD_DIR, { recursive: true });
fs.mkdirSync(RELEASE_DIR, { recursive: true });

// 1. Build frontend if needed
if (!fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
  console.log('=== Step 1: Building frontend ===');
  run('npm.cmd', ['run', 'build']);
}

// 2. Build overlay.exe if missing or overlay.py changed
if (needsRebuild(OVERLAY_EXE, [path.join(ROOT, 'overlay', 'overlay.py')])) {
  console.log('=== Step 2: Building standalone overlay.exe ===');
  const pyiWork = path.join(BUILD_DIR, 'pyi-work');
  fs.mkdirSync(pyiWork, { recursive: true });
  run('python', [
    '-m',
    'PyInstaller',
    '--onefile',
    '--noconsole',
    '--noupx',
    '--clean',
    '--name',
    'overlay',
    '--distpath',
    BUILD_DIR,
    '--workpath',
    pyiWork,
    '--specpath',
    pyiWork,
    '--exclude-module',
    'numpy',
    '--exclude-module',
    'pandas',
    '--exclude-module',
    'matplotlib',
    '--exclude-module',
    'scipy',
    '--exclude-module',
    'PyQt5',
    '--exclude-module',
    'PySide6',
    '--exclude-module',
    'PIL',
    path.join('overlay', 'overlay.py'),
  ]);
}

// 2b. Build standalone native desktop window + system tray exe (WebView2 + pystray)
if (needsRebuild(DESKTOP_EXE, [path.join(ROOT, 'desktop', 'desktop_app.py')])) {
  console.log('=== Step 2b: Building standalone desktop.exe (WebView2 + Tray) ===');
  const pyiDesktopWork = path.join(BUILD_DIR, 'pyi-desktop-work');
  fs.mkdirSync(pyiDesktopWork, { recursive: true });
  run('python', [
    '-m',
    'PyInstaller',
    '--onefile',
    '--noconsole',
    '--noupx',
    '--clean',
    '--name',
    'desktop',
    '--distpath',
    BUILD_DIR,
    '--workpath',
    pyiDesktopWork,
    '--specpath',
    pyiDesktopWork,
    '--collect-all',
    'webview',
    '--hidden-import',
    'pystray._win32',
    '--exclude-module',
    'numpy',
    '--exclude-module',
    'pandas',
    '--exclude-module',
    'matplotlib',
    '--exclude-module',
    'scipy',
    '--exclude-module',
    'PyQt5',
    '--exclude-module',
    'PySide6',
    path.join('desktop', 'desktop_app.py'),
  ]);
}

// 3. Bundle backend into single CJS file with esbuild JS API
console.log('=== Step 3: Bundling backend with esbuild ===');
const esbuildModuleUrl = new URL('../client/node_modules/esbuild/lib/main.js', import.meta.url);
const esbuild = await import(esbuildModuleUrl.href);
const serverBundle = path.join(BUILD_DIR, 'server.cjs');
await esbuild.build({
  entryPoints: [path.join(ROOT, 'server', 'index.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: serverBundle,
  define: {
    'import.meta.url': JSON.stringify('file:///sea-bundle.js'),
  },
});

// 4. Prepare embedded SEA assets manifest
console.log('=== Step 4: Preparing SEA assets & config ===');
const hash = crypto.createHash('sha256');
const assets = {};
const manifestFiles = [];

function registerAsset(assetKey, relPath, filePath) {
  assets[assetKey] = filePath;
  manifestFiles.push({ assetKey, relPath });
  hash.update(relPath);
  hash.update(fs.readFileSync(filePath));
}

registerAsset('ocrWorker.ps1', 'ocrWorker.ps1', OCR_WORKER);
registerAsset('bootMatcher.cs', 'bootMatcher.cs', path.join(ROOT, 'server', 'services', 'bootMatcher.cs'));
registerAsset('overlay.exe', 'overlay.exe', OVERLAY_EXE);
registerAsset('desktop.exe', 'desktop.exe', DESKTOP_EXE);

for (const f of walkFiles(CLIENT_DIST)) {
  registerAsset(`client/${f.relPath}`, `client/${f.relPath}`, f.fullPath);
}

const buildId = hash.digest('hex').slice(0, 12);
const manifestPath = path.join(BUILD_DIR, 'manifest.json');
fs.writeFileSync(
  manifestPath,
  JSON.stringify({ buildId, files: manifestFiles }, null, 2),
  'utf8'
);
assets['manifest.json'] = manifestPath;

const seaBlob = path.join(BUILD_DIR, 'sea-prep.blob');
const seaConfigPath = path.join(BUILD_DIR, 'sea-config.json');
fs.writeFileSync(
  seaConfigPath,
  JSON.stringify(
    {
      main: serverBundle,
      output: seaBlob,
      disableExperimentalSEAWarning: true,
      useCodeCache: false,
      assets,
    },
    null,
    2
  ),
  'utf8'
);

// 5. Generate SEA blob
console.log('=== Step 5: Generating Node.js SEA blob ===');
run(process.execPath, ['--experimental-sea-config', seaConfigPath]);

// 6. Copy node.exe and inject SEA blob with postject
console.log('=== Step 6: Injecting SEA blob into executable ===');
const stagingExe = path.join(BUILD_DIR, 'HextechARAMHelper.exe');
fs.copyFileSync(process.execPath, stagingExe);

// Remove Windows Authenticode signature if present (required by Node SEA docs on Windows)
try {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `$sig = Get-AuthenticodeSignature '${stagingExe}'; Write-Host "Signature status: $($sig.Status)"`,
    ],
    { stdio: 'inherit' }
  );
} catch {
  // informational only
}

run('npx.cmd', [
  '--yes',
  'postject',
  stagingExe,
  'NODE_SEA_BLOB',
  seaBlob,
  '--sentinel-fuse',
  'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
]);

// 6b. Switch PE Subsystem to Windows GUI (2) so the EXE runs silently in background without a console window
console.log('=== Step 6b: Patching EXE to GUI subsystem (hide console window) ===');
patchExeToGuiSubsystem(stagingExe);

// 7. Copy final release EXE
const finalExe = path.join(RELEASE_DIR, '海克斯大乱斗助手.exe');
fs.copyFileSync(stagingExe, finalExe);
const sizeMB = (fs.statSync(finalExe).size / (1024 * 1024)).toFixed(1);
console.log(`==================================================`);
console.log(`  打包完成！`);
console.log(`  输出文件: ${finalExe} (${sizeMB} MB)`);
console.log(`  构建哈希: ${buildId}`);
console.log(`==================================================`);
