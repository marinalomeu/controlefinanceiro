// Acesso ao Postgres (Neon em produção, Postgres local nos testes) com o driver pg.
// Uma conexão por pedido, encerrada ao final. Nenhum SQL é montado com texto do cliente:
// valores vão sempre como parâmetros ($1, $2...) e nomes de coluna vêm de listas fixas.
import pg from 'pg';

export type Row = Record<string, unknown>;
export type Query = (text: string, values?: unknown[]) => Promise<Row[]>;

/** Erro do Postgres com o mínimo que o cliente pode ver. */
export interface DbError {
  code?: string;
  message?: string;
  constraint?: string;
}

function toSafeNumber(value: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`Valor numérico fora do limite seguro: ${value}`);
  return n;
}

// Centavos são bigint (e somas, numeric): viram number com checagem de limite.
// Datas e instantes ficam como o texto do Postgres ("AAAA-MM-DD"), sem conversão de fuso.
const PARSERS: Record<number, (value: string) => unknown> = {
  20: toSafeNumber, // int8
  1700: toSafeNumber, // numeric (somas de centavos)
  1082: (v) => v, // date
  1114: (v) => v, // timestamp
  1184: (v) => v, // timestamptz
};

const types = {
  getTypeParser(oid: number, format?: 'text' | 'binary') {
    return PARSERS[oid] ?? pg.types.getTypeParser(oid, format);
  },
};

export async function withConnection<T>(
  connectionString: string,
  fn: (query: Query) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString, types });
  await client.connect();
  try {
    return await fn(async (text, values) => (await client.query(text, values)).rows as Row[]);
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** Transação simples (sem identidade), usada só pelo login e pela configuração inicial. */
export async function transaction<T>(query: Query, fn: () => Promise<T>): Promise<T> {
  await query('begin');
  try {
    const result = await fn();
    await query('commit');
    return result;
  } catch (error) {
    await query('rollback').catch(() => undefined);
    throw error;
  }
}

/**
 * Transação em nome da usuária: o papel vira authenticated e auth.uid() devolve o id dela.
 * Daí em diante valem RLS, grants por coluna e triggers do banco. Tudo ou nada.
 */
export async function asUser<T>(query: Query, userId: string, fn: () => Promise<T>): Promise<T> {
  return transaction(query, async () => {
    await query(
      "select set_config('role', 'authenticated', true), set_config('request.jwt.claim.sub', $1, true)",
      [userId],
    );
    return fn();
  });
}
