const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// hermes chokes on supabase 2.106.1's default build, so use the commonjs one on ios/android
// can probably delete this after upgrading supabase
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if ((platform === 'ios' || platform === 'android') && moduleName.startsWith('@supabase/')) {
    return { type: 'sourceFile', filePath: require.resolve(moduleName) };
  }
  return context.resolveRequest(context, moduleName, platform);
};
module.exports = config;
