const path = require('node:path');
const {getDefaultConfig} = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
// Shared funnel contract/tracker/preferences are dependency-free TypeScript.
// Metro must watch their parent directory; retain nested package resolution for Expo.
config.watchFolders = [path.resolve(__dirname, '..')];
module.exports = config;
