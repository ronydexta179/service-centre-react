# Service Centre Mobile

Expo React Native application for iOS and Android.

## Setup

1. Copy `.env.example` to `.env.local`.
2. Set `EXPO_PUBLIC_API_URL` to the deployed Express API origin.
3. Set the Firebase Web App values. They are public client configuration; keep service-account credentials only on the server.
4. In Firebase Console, enable Email/Password authentication and add the project domains used for Expo and native builds.
5. Install and run:

```bash
cd mobile
npm install
npm start
```

For a device on the local network, set `EXPO_PUBLIC_API_URL` to your computer's reachable IP and ensure `server/.env` allows that origin or CORS mode for development.

## Platform builds

Install the Expo CLI and EAS CLI:

```bash
npm install -g eas-cli
eas login
eas build:configure
npm run build:android
npm run build:ios
npm run build:all
```

iOS production builds require an Apple Developer account and macOS is not required when using EAS.

## Included workflows

- Firebase email/password sign-in and account creation
- Persistent React Native authentication
- Dashboard summaries
- Service record search, create, edit, and delete
- Call search, create, edit, sorted-status update
- Home appliances, delivery notes, store repairs, and petty-cash register access
