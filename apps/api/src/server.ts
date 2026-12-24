// Entry point for Vercel's NestJS preset, which looks for a file in src/ that imports @nestjs/core.
// main.ts builds the app through setup.ts, so it doesn't import it directly. Docker still runs dist/main.js.
import '@nestjs/core';
import './main';
