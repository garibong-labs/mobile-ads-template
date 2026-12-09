import type { CapacitorConfig } from '@capacitor/cli';

// The web bundle is built by `npm run build:ios`; never point webDir at a dev server.
const config: CapacitorConfig = {
  appId: 'org.example.mobileadstemplate',
  appName: 'Ads Template',
  webDir: '.local-build/ios/web',
  ios: { contentInset: 'never', scrollEnabled: true, allowsLinkPreview: false },
};

export default config;
