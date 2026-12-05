import { z } from 'zod';
import { ExitCode, ViewevError } from '../../shared/errors.js';

/*
 * Reads Storybook's generated index (index.json, or stories.json from older versions).
 * Only documented, stable fields are used; everything else is ignored.
 */

const entrySchema = z
  .object({
    id: z.string().min(1),
    title: z.string(),
    name: z.string(),
    /** Absent in very old indexes, where every entry is a story. */
    type: z.string().optional(),
    subtype: z.string().optional(),
    tags: z.array(z.string()).optional(),
    importPath: z.string().min(1).optional(),
  })
  .passthrough();

const indexSchema = z
  .object({
    entries: z.record(entrySchema).optional(),
    stories: z.record(entrySchema).optional(),
  })
  .passthrough();

export type StorybookEntry = z.infer<typeof entrySchema>;

export function parseStorybookIndex(json: unknown, source: string): StorybookEntry[] {
  const parsed = indexSchema.safeParse(json);
  const entries = parsed.success ? (parsed.data.entries ?? parsed.data.stories) : undefined;
  if (entries === undefined) {
    const detail = parsed.success ? 'it has neither "entries" nor "stories"' : parsed.error.message;
    throw new ViewevError(
      `${source} is not a Storybook index (${detail}). Storybook 6.4 or later is required.`,
      ExitCode.ExecutionError,
    );
  }
  // Sorted so discovery order never depends on how Storybook happened to write the file.
  return Object.values(entries).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
