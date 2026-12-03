/**
 * Minimal glob matching for scenario ids: `*` matches any run of characters and `?` matches
 * exactly one. Matching is case-insensitive and must cover the whole id. Scenario ids never
 * contain path separators, so no other glob syntax is needed.
 */
export function globToRegExp(pattern: string): RegExp {
  const source = Array.from(pattern)
    .map((char) => {
      if (char === '*') return '.*';
      if (char === '?') return '.';
      return char.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
    })
    .join('');
  return new RegExp(`^${source}$`, 'i');
}

export function matchesAnyGlob(value: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => globToRegExp(pattern).test(value));
}
