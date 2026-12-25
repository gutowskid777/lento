// After signing, store the finished app with macOS's own file compression. Every file reads back byte for byte the same and
// the signature stays valid; it only takes less room on disk (773 MB became 566 MB). To keep that when copying the app,
// copy it with:  ditto --noclone --hfsCompression <from> <to>
const { execFileSync } = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
exports.default = async ({ appOutDir, packager, electronPlatformName }) => {
  if (electronPlatformName !== 'darwin') return;
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`), small = app + '.small';
  try { execFileSync('/usr/bin/ditto', ['--noclone', '--hfsCompression', app, small]); execFileSync('/usr/bin/codesign', ['--verify', '--deep', small]); } catch (e) { console.warn('  - left uncompressed:', e.message.split('\n')[0]); return; }
  fs.rmSync(app, { recursive: true }); fs.renameSync(small, app);
};
