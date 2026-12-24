import {
  ArgumentsHost,
  Catch,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';

// Explicit transport failures only. Do not mask an integrity violation or an application error.
export function isDependencyOutage(error: unknown): boolean {
  if (!(error instanceof Error) || error instanceof HttpException) return false;
  const cause =
    'driverError' in error && error.driverError instanceof Error
      ? error.driverError
      : error;
  const code = 'code' in cause ? cause.code : undefined;
  return (
    (typeof code === 'string' &&
      /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|EHOSTUNREACH|ENETUNREACH|08000|08003|08006|57P0[123]|53300)$/.test(
        code,
      )) ||
    [
      'Connection terminated unexpectedly',
      'Connection terminated due to connection timeout',
      'timeout exceeded when trying to connect',
      'Connection terminated',
      'Socket closed unexpectedly',
    ].includes(cause.message)
  );
}

@Catch()
export class DependencyErrorFilter extends BaseExceptionFilter {
  override catch(error: unknown, host: ArgumentsHost) {
    if (!isDependencyOutage(error)) return super.catch(error, host);
    return super.catch(
      new ServiceUnavailableException({
        statusCode: 503,
        code: 'DEPENDENCY_UNAVAILABLE',
        message:
          'A szolgáltatás átmenetileg nem elérhető. Ellenőrizze a művelet eredményét.',
      }),
      host,
    );
  }
}
