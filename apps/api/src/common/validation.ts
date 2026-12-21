import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z, ZodTypeAny } from 'zod';

/** Parses a request body or query with a zod schema and returns a 400 listing every problem. */
export function parse<S extends ZodTypeAny>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw new BadRequestException({
      message: 'Some fields need attention',
      fields: Object.fromEntries(result.error.issues.map((i) => [i.path.join('.') || '_', i.message])),
    });
  }
  return result.data;
}

export const uuid = z.string().uuid('Not a valid id');
export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(200, 'Use at most 200 characters');
export const nameSchema = z.string().trim().min(1, 'Required').max(80, 'Use at most 80 characters');
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An id from the address. A malformed one is a page that doesn't exist (404), not a form mistake (400). */
export function idParam(id: string, what: string): string {
  if (!UUID_RE.test(id ?? '')) throw new NotFoundException(`No such ${what}`);
  return id.toLowerCase();
}

/** An IANA time zone the runtime knows, such as Asia/Dhaka. */
export const timeZoneSchema = z.string().trim().max(64).refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Pick a time zone from the list');
export const currencySchema = z.string().regex(/^[A-Z]{3}$/, 'Use a three-letter code such as USD');
