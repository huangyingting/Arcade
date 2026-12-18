export interface DynamicVariable {
  key: string;
  defaultValue: string;
  label?: string;
}

export function interpolateVariables(
  template: string,
  variables: DynamicVariable[],
  overrides: Record<string, string>,
): string {
  if (!template || !template.includes('{{')) return template;
  const defaults = new Map(variables.map((v) => [v.key.toLowerCase(), v.defaultValue]));
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]{1,40})\s*\}\}/g, (_match, rawKey: string) => {
    const lower = rawKey.toLowerCase();
    const supplied = overrides[rawKey] ?? overrides[lower];
    if (typeof supplied === 'string' && supplied.trim()) return supplied.trim().slice(0, 120);
    return defaults.get(lower) ?? '';
  });
}
