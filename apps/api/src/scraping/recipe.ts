import { load } from 'cheerio';
import { z } from 'zod';

/**
 * A recipe says what to read from a site: where to start, which element is one
 * item, which fields to take from it, and how to find the next page. Most sites need
 * only a recipe; a site that needs code gets an adapter that produces the same items.
 */

export const FIELD_TYPES = ['text', 'number', 'price', 'url', 'stock'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

function validSelector(selector: string): boolean {
  try {
    load('<html></html>')(selector);
    return true;
  } catch {
    return false;
  }
}

const selector = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(300, 'Use at most 300 characters')
  .refine(validSelector, 'Not a valid CSS selector');

const httpUrl = z
  .string()
  .trim()
  .url('Enter a full address starting with https://')
  .refine((v) => /^https?:\/\//i.test(v), 'Use an http or https address');

export const fieldSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/, 'Start with a letter; letters, digits and _ only, up to 40'),
  /** Empty means the item element itself. */
  selector: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || validSelector(v), 'Not a valid CSS selector'),
  /** Read this attribute instead of the text, such as href, src or content. */
  attr: z
    .string()
    .trim()
    .regex(/^[a-zA-Z_:][-a-zA-Z0-9_:.]{0,60}$/, 'Not a valid attribute name')
    .optional()
    .transform((v) => (v ? v : undefined)),
  type: z.enum(FIELD_TYPES).default('text'),
  /** Skip the item when this field is empty. */
  required: z.boolean().default(false),
  /** A change in this field is recorded as a change and can trigger alerts. */
  track: z.boolean().default(false),
});

export const recipeSchema = z
  .object({
    version: z.literal(1).default(1),
    startUrls: z.array(httpUrl).min(1, 'Add at least one start address').max(10, 'Use at most 10 start addresses'),
    itemSelector: selector,
    fields: z.array(fieldSchema).min(1, 'Add at least one field').max(30, 'Use at most 30 fields'),
    /** The field that identifies an item between runs, usually its link. */
    key: z.string().trim().min(1, 'Pick the field that identifies an item'),
    roles: z
      .object({
        title: z.string().optional(),
        price: z.string().optional(),
        stock: z.string().optional(),
        image: z.string().optional(),
      })
      .default({}),
    pagination: z
      .object({
        nextSelector: selector,
        maxPages: z.number().int().min(1).max(50).default(5),
      })
      .optional(),
    /** Used when a price shows no currency. */
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/, 'Use a three-letter code such as USD')
      .optional(),
  })
  .superRefine((r, ctx) => {
    const names = new Map<string, FieldType>();
    r.fields.forEach((f, i) => {
      if (names.has(f.name)) ctx.addIssue({ code: 'custom', path: ['fields', i, 'name'], message: 'Each field needs its own name' });
      names.set(f.name, f.type);
    });
    if (!names.has(r.key)) ctx.addIssue({ code: 'custom', path: ['key'], message: 'The key must be one of the fields' });
    const roleTypes: Record<string, FieldType[]> = { title: ['text'], price: ['price', 'number'], stock: ['stock'], image: ['url'] };
    for (const [role, field] of Object.entries(r.roles)) {
      if (!field) continue;
      const type = names.get(field);
      if (!type) ctx.addIssue({ code: 'custom', path: ['roles', role], message: 'Pick one of the fields' });
      else if (!roleTypes[role].includes(type)) {
        ctx.addIssue({ code: 'custom', path: ['roles', role], message: `The ${role} field must be of type ${roleTypes[role].join(' or ')}` });
      }
    }
  });

export type Recipe = z.infer<typeof recipeSchema>;
export type RecipeInput = z.input<typeof recipeSchema>;
export type RecipeField = z.infer<typeof fieldSchema>;
