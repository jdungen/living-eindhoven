import type Database from 'better-sqlite3';
export function pruning(db: Database.Database, frameHours: number, eventDays: number, now?: number): Generator<number>;
