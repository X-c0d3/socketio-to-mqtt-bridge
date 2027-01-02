import { EventEmitter } from 'events';
import { format, stripVTControlCharacters } from 'util';

export type LogLevel = 'info' | 'warn' | 'error';
export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  text: string;
}

const MAX_ENTRIES = 1000;
const MAX_TEXT_LENGTH = 4000;
let getSecrets: () => string[] = () => [];
// Values that must never appear in the logs.
export const registerSecrets = (read: () => string[]): void => {
  getSecrets = read;
};

export const redactSecrets = (text: string): string => {
  let result = text
    .replace(/bot\d+:[\w-]+/g, 'bot[REDACTED]')
    .replace(/Bearer\s+[\w.~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[\w-]+\.[\w-]+(\.[\w-]+)?/g, '[REDACTED]');
  for (const secret of getSecrets()) {
    if (secret.length >= 6) result = result.split(secret).join('[REDACTED]');
  }
  return result;
};

// Kept in memory only, to avoid wearing out the SD card.
export class LogBuffer extends EventEmitter {
  private entries: LogEntry[] = [];
  private nextId = 1;

  constructor() {
    super();
    this.setMaxListeners(0);
  }

  add(level: LogLevel, args: unknown[]): void {
    const text = redactSecrets(stripVTControlCharacters(format(...args))).slice(0, MAX_TEXT_LENGTH);
    const entry = { id: this.nextId++, time: Date.now(), level, text };
    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.shift();
    this.emit('entry', entry);
  }

  // Ids keep increasing, so open pages continue without gaps or duplicates.
  clear(): void {
    this.entries = [];
  }

  since(id: number): LogEntry[] {
    return this.entries.filter((entry) => entry.id > id);
  }
}

export const logBuffer = new LogBuffer();

export const captureConsole = (): void => {
  const levels: [('log' | 'info' | 'warn' | 'error'), LogLevel][] = [['log', 'info'], ['info', 'info'], ['warn', 'warn'], ['error', 'error']];
  for (const [method, level] of levels) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      original(...args);
      logBuffer.add(level, args);
    };
  }
};
