export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogContext = Record<string, unknown>;

const SEVERITY: Record<LogLevel, string> = {
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
};

/**
 * Structured single-line logs: Cloud Logging indexes `severity` and `message`,
 * and the remaining context stays queryable instead of being string-interpolated.
 */
export function log(level: LogLevel, message: string, context: LogContext = {}): void {
  const entry = JSON.stringify({ severity: SEVERITY[level], message, ...context });
  if (level === 'error') {
    console.error(entry);
    return;
  }
  if (level === 'warn') {
    console.warn(entry);
    return;
  }
  console.log(entry);
}

export const logger = {
  debug: (message: string, context?: LogContext) => log('debug', message, context),
  info: (message: string, context?: LogContext) => log('info', message, context),
  warn: (message: string, context?: LogContext) => log('warn', message, context),
  error: (message: string, context?: LogContext) => log('error', message, context),
};
