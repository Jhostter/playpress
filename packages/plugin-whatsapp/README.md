# @playpress/plugin-whatsapp

Official Playpress plugin for internal QA automation on WhatsApp Web (persisted QR login session + domain commands built on top of `UiClient`).

## Installation

```bash
npm install --save-dev playpress @playpress/plugin-whatsapp @playwright/test
```

## Configuration (`playpress.config.ts`)

```ts
import { defineConfig } from 'playpress';
import { whatsapp } from '@playpress/plugin-whatsapp';

export default defineConfig({
  testDir: './e2e',
  plugins: [whatsapp({ session: 'qa1' })],
});
```

## Usage

```bash
# Log in once by scanning the QR code (session is persisted locally)
npx playpress whatsapp login --session=qa1

# Run your tests
npx playpress test
```

> **Note:** Intended for internal QA/testing of your own flows, not bulk messaging or ToS circumvention.

## License

MIT
