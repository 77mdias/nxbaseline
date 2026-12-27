const ALLOWED = ["evento", "rota", "codigo", "duracao_ms", "arena_id", "evento_id", "resultado"] as const;

type LogFields = { evento: string } & Partial<Record<(typeof ALLOWED)[number], string | number>>;

/**
 * One JSON line with allowed fields only: never a body, name, contact, document or key.
 * The filter runs at runtime too, because a spread object gets past the type.
 */
export function log(fields: LogFields): void {
  console.log(JSON.stringify(fields, [...ALLOWED]));
}
