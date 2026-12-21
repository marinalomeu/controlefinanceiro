// Converte erros da API/banco em mensagens em português, sem expor detalhes técnicos.

export class AppError extends Error {}

/** Erro devolvido pela API: código do Postgres (ex.: 23505) ou da própria API (ex.: SESSAO). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  const e = (error ?? {}) as { code?: string; message?: string };
  switch (e.code) {
    case 'P0001': // regra de negócio: mensagem já escrita em português no banco
      return e.message || 'Operação não permitida.';
    case 'P0002':
      return 'Registro não encontrado.';
    case '23505':
      return 'Já existe um registro com esses dados.';
    case '23503':
      return 'Vínculo inválido: verifique conta e categoria.';
    case '23514':
    case 'ENTRADA':
      return 'Dados inválidos: verifique os campos.';
    case '42501':
      return 'Sem permissão para esta operação.';
    case 'SESSAO':
      return 'Sessão expirada. Entre novamente.';
    default:
      return 'Não foi possível concluir. Verifique sua conexão e tente novamente.';
  }
}
