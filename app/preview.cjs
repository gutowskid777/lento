// The isolated preview: its own name, its own ID, its own songs folder. It never touches the installed Lento.
//   cd app && npx electron-builder --mac --arm64 --config preview.cjs     -> dist/preview/mac-arm64/Lento Claude Preview.app
const { build } = require('./package.json');
module.exports = { ...build, appId: 'com.dylangutowski.lento.claude-preview', productName: 'Lento Claude Preview', directories: { output: '../dist/preview' }, extraMetadata: { name: 'lento-claude-preview', productName: 'Lento Claude Preview' }, publish: null };
