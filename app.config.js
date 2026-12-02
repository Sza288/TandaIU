const fs = require('node:fs');
const path = require('node:path');

// Determine which google‑services.json to use.
// • In local development we keep the file at the project root.
// • In an EAS build we rely on a File Environment Variable named
//   GOOGLE_SERVICES_JSON which EAS injects as an absolute path.
const googleServicesFile = process.env.GOOGLE_SERVICES_JSON
  ? process.env.GOOGLE_SERVICES_JSON
  : './google-services.json';
const resolvedGoogleServicesPath = path.resolve(__dirname, googleServicesFile);
const hasGoogleServicesFile = fs.existsSync(resolvedGoogleServicesPath);
const isStrictBuild =
  process.env.EAS_BUILD === 'true'
  || process.env.CI === 'true'
  || process.env.NODE_ENV === 'production';

if (!hasGoogleServicesFile) {
  const message =
    `[app.config.js] google-services.json tidak ditemukan di "${resolvedGoogleServicesPath}". ` +
    'Push notification FCM Android tidak akan berfungsi. Sediakan file ./google-services.json atau env GOOGLE_SERVICES_JSON.';
  if (isStrictBuild) {
    throw new Error(message);
  }
  console.warn(message);
}

module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    ...(hasGoogleServicesFile ? { googleServicesFile } : {}),
  },
  plugins: [
    ...(config.plugins ?? []),
    [
      'expo-notifications',
      {
        defaultChannel: 'default',
      },
    ],
    [
      'react-native-maps',
      {
        androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY,
      },
    ],
    'expo-sharing',
  ],
});
