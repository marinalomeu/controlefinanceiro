// Converte erros do banco/PostgREST em mensagens em português, sem expor detalhes técnicos.

interface DbError {
  code?: string;
  message?: string;
}

export class AppError extends Error {}

export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  const e = (error ?? {}) as DbError;
  switch (e.code) {
    case 'P0001': // regra de negócio: mensagem já escrita em português no banco
      return e.message ?? 'Operação não permitida.';
    case 'P0002':
      return 'Registro não encontrado.';
    case '23505':
      return 'Já existe um registro com esses dados.';
    case '23503':
      return 'Vínculo inválido: verifique conta e categoria.';
    case '23514':
      return 'Dados inválidos: verifique os campos.';
    case '42501':
      return 'Sem permissão para esta operação.';
    case 'PGRST301':
      return 'Sessão expirada. Entre novamente.';
    default:
      return 'Não foi possível concluir. Verifique sua conexão e tente novamente.';
  }
}
