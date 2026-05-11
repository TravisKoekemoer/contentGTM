import { appendFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { paths } from './config.js';

mkdirSync(paths.logs, { recursive: true });

const logFile = join(paths.logs, `run-${new Date().toISOString().slice(0, 10)}.log`);

function write(level, msg) {
  const line = `[${new Date().toISOString()}] [${level}] ${msg}`;
  console.log(line);
  appendFileSync(logFile, line + '\n');
}

export const log = {
  info: (msg) => write('INFO', msg),
  warn: (msg) => write('WARN', msg),
  error: (msg) => write('ERROR', msg),
};
