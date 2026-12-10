import { z } from 'zod';
import type { Size } from '../shared/size.js';

/**
 * Themes are a named axis of variants. The config describes how a theme is switched on and how
 * to prove it took effect; Viewev itself knows nothing about any design system. Phase 1 has one
 * way to apply a theme (a Storybook global). Further ways (a root attribute, a color scheme,
 * storage, a hook) are added as new keys of `apply`, not as changes to the core.
 */

const THEME_NAME = /^[a-z0-9][a-z0-9-]*$/;
const GLOBAL_NAME = /^[A-Za-z0-9_.]+$/;
const GLOBAL_VALUE = /^[A-Za-z0-9_.-]+$/;

/** Placeholder in `verify.selector` that is replaced with the theme's value. */
export const THEME_PLACEHOLDER = '{theme}';

const themeEntrySchema = z.union([
  z.string(),
  z
    .object({
      /** Used in scenario ids and reports, so it must be file-name safe. */
      name: z.string(),
      /** What the app is given to select the theme. Defaults to the name. */
      value: z.string().optional(),
    })
    .strict(),
]);

export const themesSchema = z
  .object({
    /**
     * The themes to capture every story in, for example ['white', 'g10', 'g90', 'g100'].
     * An entry is a name, or { name, value } when the value the app expects is not file-name safe.
     */
    values: z.array(themeEntrySchema).min(1),
    /** How a theme is switched on. */
    apply: z
      .object({
        /** Storybook global that selects the theme, for example "backgrounds.value". */
        storybookGlobal: z.string(),
      })
      .strict(),
    /**
     * Proves that a theme was applied. The selector must match in the page before the screenshot
     * is taken; "{theme}" is replaced with the theme's value, for example
     * 'html[data-carbon-theme="{theme}"]'. A scenario whose page never matches fails with an
     * error instead of passing in the wrong theme.
     */
    verify: z
      .object({ selector: z.string().min(1) })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((themes, context) => {
    if (!GLOBAL_NAME.test(themes.apply.storybookGlobal)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['apply', 'storybookGlobal'],
        message: 'global names may only use letters, digits, "." and "_"',
      });
    }

    const seen = new Set<string>();
    themes.values.forEach((entry, index) => {
      const { name, value } = normalizeEntry(entry);
      if (!THEME_NAME.test(name)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['values', index],
          message: `theme name "${name}" must use lowercase letters, digits and "-", and start with a letter or digit`,
        });
      }
      if (!GLOBAL_VALUE.test(value)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['values', index],
          message: `theme value "${value}" may only use letters, digits, ".", "_" and "-"`,
        });
      }
      if (seen.has(name)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['values', index],
          message: `Duplicate theme name "${name}".`,
        });
      }
      seen.add(name);
    });
  });

export type ThemesInput = z.input<typeof themesSchema>;
export type ThemesConfig = z.output<typeof themesSchema>;

interface ThemeEntry {
  readonly name: string;
  readonly value: string;
}

type EntryInput = string | { readonly name: string; readonly value?: string | undefined };

function normalizeEntry(entry: EntryInput): ThemeEntry {
  if (typeof entry === 'string') return { name: entry, value: entry };
  return { name: entry.name, value: entry.value ?? entry.name };
}

/** The names of the configured themes, in the order they were listed. */
export function themeNames(themes: ThemesConfig): string[] {
  return themes.values.map((entry) => normalizeEntry(entry).name);
}

/** What a variant of the `variants` option looks like before themes are applied. */
export interface ExplicitVariant {
  readonly name: string;
  readonly globals?: Readonly<Record<string, string>> | undefined;
  readonly viewport?: Size | undefined;
}

/**
 * A variant as the scenario provider receives it: one way of rendering every story. A theme is
 * a variant that also knows its theme name and how to verify that it was applied.
 */
export interface ResolvedVariant extends ExplicitVariant {
  readonly theme?: string | undefined;
  /** CSS selector that must match before the screenshot, with the theme already substituted. */
  readonly verifySelector?: string | undefined;
}

/** The first problem between `themes` and `variants`, if any. */
export function themeVariantConflict(
  themes: ThemesConfig,
  variants: readonly ExplicitVariant[],
): { index: number; global: string } | undefined {
  const global = themes.apply.storybookGlobal;
  const index = variants.findIndex((variant) => variant.globals?.[global] !== undefined);
  return index === -1 ? undefined : { index, global };
}

/**
 * Turns the `themes` and `variants` options into the single list of variants the rest of Viewev
 * works with. Without themes, the variants are returned as they are. With themes, every theme is
 * rendered once, or once per explicit variant (a viewport, say), so ids look like
 * "button--primary@g100" or "button--primary@g100@sm".
 */
export function resolveVariants(
  themes: ThemesConfig | undefined,
  variants: readonly ExplicitVariant[],
): ResolvedVariant[] {
  if (themes === undefined) return [...variants];

  const global = themes.apply.storybookGlobal;
  const others: ReadonlyArray<ExplicitVariant | undefined> =
    variants.length > 0 ? variants : [undefined];

  return themes.values.map(normalizeEntry).flatMap((theme) =>
    others.map((other): ResolvedVariant => ({
      name: other === undefined ? theme.name : `${theme.name}@${other.name}`,
      globals: { ...other?.globals, [global]: theme.value },
      theme: theme.name,
      ...(other?.viewport !== undefined ? { viewport: other.viewport } : {}),
      ...(themes.verify !== undefined
        ? { verifySelector: themes.verify.selector.replaceAll(THEME_PLACEHOLDER, theme.value) }
        : {}),
    })),
  );
}
