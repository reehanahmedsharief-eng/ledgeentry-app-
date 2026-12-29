import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ledgeentry.ledgeentry',
  appName: 'LedgeEntry',
  webDir: 'dist',
  plugins: {
    CapacitorSQLite: {
      iosEncryption: 'ECC',
      iosKeychainService: 'com.ledgeentry.ledgeentry',
      androidEncryption: false,
      electronEncryption: false,
      electronRootFolder: '',
      electronWallet: '',
      electronWalletStorage: '',
      electronAppName: '',
    },
  },
};

export default config;
