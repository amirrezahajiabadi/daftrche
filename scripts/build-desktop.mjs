/* Build the Windows desktop shell (Tauri / WebView2).
   Runs Tauri inside the Visual Studio MSVC environment so the Rust linker is
   the Microsoft one, not another `link.exe` that happens to be on PATH
   (Git Bash ships one). If the Windows SDK lives in a non-default place for a
   local build, set DAFTARCHE_WINSDK_ROOT to its `c` folder. */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const mode = process.argv[2] === 'dev' ? 'dev' : 'build';
const extraArgs = process.argv.slice(3);
const isWindows = process.platform === 'win32';
const tauri = path.join(ROOT, 'node_modules', '.bin', isWindows ? 'tauri.cmd' : 'tauri');

if (!fs.existsSync(tauri)) {
  console.error('❌ @tauri-apps/cli نصب نیست؛ اول npm install را اجرا کن.');
  process.exit(1);
}

if (!isWindows) {
  const res = spawnSync(tauri, [mode, ...extraArgs], { cwd: ROOT, stdio: 'inherit' });
  process.exit(res.status ?? 1);
}

// Find Visual Studio (any edition) with the C++ workload.
const vswhere = 'C:\\Program Files (x86)\\Microsoft Visual Studio\\Installer\\vswhere.exe';
let vcvars = '';
if (fs.existsSync(vswhere)) {
  const probe = spawnSync(vswhere, [
    '-latest', '-products', '*',
    '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
    '-property', 'installationPath',
  ], { encoding: 'utf8' });
  const install = (probe.stdout || '').trim().split(/\r?\n/)[0];
  if (install) {
    const candidate = path.join(install, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
    if (fs.existsSync(candidate)) vcvars = candidate;
  }
}
if (!vcvars) {
  console.error('❌ ابزار C++ ویژوال استودیو پیدا نشد. «Desktop development with C++» و Windows SDK را نصب کن.');
  process.exit(1);
}

// Optional local Windows SDK (headers + x64 libs + rc.exe), for machines where
// the SDK is unpacked outside Program Files\Windows Kits.
const sdkRoot = process.env.DAFTARCHE_WINSDK_ROOT || '';
const envLines = [];
if (sdkRoot && fs.existsSync(sdkRoot)) {
  const sdkRootWin = path.resolve(sdkRoot);
  const ver = fs.existsSync(path.join(sdkRootWin, 'Include', '10.0.26100.0')) ? '10.0.26100.0' : '';
  if (ver) {
    envLines.push(`set "PATH=${path.join(sdkRootWin, 'bin', ver, 'x64')};%PATH%"`);
    envLines.push(`set "INCLUDE=%INCLUDE%;${path.join(sdkRootWin, 'Include', ver, 'um')};${path.join(sdkRootWin, 'Include', ver, 'ucrt')};${path.join(sdkRootWin, 'Include', ver, 'shared')};${path.join(sdkRootWin, 'Include', ver, 'winrt')};${path.join(sdkRootWin, 'Include', ver, 'cppwinrt')}"`);
    envLines.push(`set "LIB=${path.join(sdkRootWin, 'um', 'x64')};${path.join(sdkRootWin, 'ucrt', 'x64')};%LIB%"`);
  }
}

const tauriCmd = `"${tauri}"`;
const argsLine = [mode, ...extraArgs].map(a => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');
const script = [
  '@echo off',
  // vcvars64.bat calls vswhere.exe by name; it lives in the Visual Studio Installer folder.
  `set "PATH=${path.dirname(vswhere)};%PATH%"`,
  `call "${vcvars}" >nul`,
  ...envLines,
  `cd /d "${ROOT}"`,
  `${tauriCmd} ${argsLine}`,
].join('\r\n');

const tmp = path.join(process.env.TEMP || process.env.TMP || ROOT, `daftarche-desktop-${process.pid}.cmd`);
fs.writeFileSync(tmp, script, 'utf8');
const res = spawnSync('cmd.exe', ['/d', '/s', '/c', tmp], { cwd: ROOT, stdio: 'inherit' });
try { fs.unlinkSync(tmp); } catch { /* temp file already gone */ }
process.exit(res.status ?? 1);
