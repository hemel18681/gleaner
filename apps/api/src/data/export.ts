/**
 * CSV for spreadsheets. Values that start with = + - @ (or a tab/return) are
 * prefixed with ' so Excel and Google Sheets show them as text instead of running
 * them as formulas: scraped text is written by strangers.
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !(typeof value === 'number')) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  // A byte order mark so Excel opens UTF-8 (prices in £, € and ৳) correctly.
  return `﻿${lines.join('\r\n')}\r\n`;
}
