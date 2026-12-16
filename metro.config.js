const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Os modelos .task do MediaPipe são empacotados como assets do app e
// copiados para um arquivo local antes de abrir a câmera.
if (!config.resolver.assetExts.includes('task')) {
  config.resolver.assetExts.push('task');
}

module.exports = config;
