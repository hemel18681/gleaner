import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// The screen list in the plan and the design boards, as files. A missing one fails here.
const app = new URL('../app/', import.meta.url);
const has = (path: string) => existsSync(new URL(path, app));

const SCREENS = [
  '(app)/page.tsx', // Overview
  '(app)/scrapers/page.tsx',
  '(app)/scrapers/new/page.tsx',
  '(app)/scrapers/[id]/page.tsx',
  '(app)/scrapers/[id]/edit/page.tsx',
  '(app)/items/[id]/page.tsx',
  '(app)/changes/page.tsx',
  '(app)/runs/page.tsx',
  '(app)/runs/[id]/page.tsx',
  '(app)/alerts/page.tsx',
  'sign-in/page.tsx',
  'bot/page.tsx',
];
const SYSTEM = ['not-found.tsx', 'error.tsx', 'global-error.tsx', 'loading.tsx', '(app)/loading.tsx', 'icon.svg', 'apple-icon.tsx', 'manifest.ts'];

test('every screen in the plan has a page', () => {
  for (const s of SCREENS) assert.ok(has(s), `missing ${s}`);
});

test('the logo icon, loaders, 404 and error pages exist', () => {
  for (const s of SYSTEM) assert.ok(has(s), `missing ${s}`);
});

test('every client page sets its tab title', () => {
  for (const s of SCREENS.filter((p) => p !== 'bot/page.tsx')) {
    assert.match(readFileSync(new URL(s, app), 'utf8'), /useTitle\(/, `${s} has no tab title`);
  }
  assert.match(readFileSync(new URL('bot/page.tsx', app), 'utf8'), /metadata[\s\S]*?title:/);
});

test('the favicon is the same wheat mark as the logo', () => {
  const icon = readFileSync(new URL('icon.svg', app), 'utf8');
  const ui = readFileSync(new URL('../components/ui.tsx', app), 'utf8');
  assert.match(icon, /fill="#E9B949"/);
  for (const grain of ['rotate(-30 12.2 13)', 'rotate(30 19.8 13)', 'rotate(-30 12.2 19.5)', 'rotate(30 19.8 19.5)']) {
    assert.ok(icon.includes(grain) && ui.includes(grain), grain);
  }
});

// Version 2 screens: each has a page and a tab title.
const V2 = ['(app)/search/page.tsx', '(app)/settings/page.tsx', '(app)/team/page.tsx', '(app)/activity/page.tsx', 'forgot-password/page.tsx', 'reset-password/page.tsx', 'invite/[token]/page.tsx'];

test('every version 2 screen has a page and a tab title', () => {
  for (const s of V2) {
    assert.ok(has(s), `missing ${s}`);
    assert.match(readFileSync(new URL(s, app), 'utf8'), /useTitle\(/, `${s} has no tab title`);
  }
  assert.ok(has('welcome/page.tsx'));
  assert.match(readFileSync(new URL('welcome/page.tsx', app), 'utf8'), /metadata[\s\S]*?title:/);
});

test('no page uses the browser confirm box', () => {
  for (const s of [...SCREENS, ...V2]) assert.doesNotMatch(readFileSync(new URL(s, app), 'utf8'), /window\.confirm\(/, s);
});
