import { BACKUP_SCHEMA_VERSION, type BackupPayload } from '../types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const COLLECTIONS = [
  'subjects',
  'chapters',
  'questions',
  'attempts',
  'reciteEvents',
  'papers',
  'sessions',
  'settings',
] as const;

/** Validate the outer shape of a backup before touching the database. */
export function validateBackupPayload(value: unknown): BackupPayload {
  if (!isRecord(value)) throw new Error('备份文件格式不正确。');
  if (value.app !== 'final-sprint') throw new Error('这不是「大学生期末刷刷计划」的备份文件。');
  if (value.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error(`不支持的备份版本：${String(value.schemaVersion)}。当前仅支持版本 ${BACKUP_SCHEMA_VERSION}。`);
  }
  if (!isRecord(value.data)) throw new Error('备份文件缺少 data 数据区。');
  for (const key of COLLECTIONS) {
    if (!Array.isArray(value.data[key])) throw new Error(`备份文件缺少 ${key} 数据。`);
  }
  if (!Array.isArray(value.data.questions)) throw new Error('备份文件缺少题目数据。');
  return value as unknown as BackupPayload;
}

export function parseBackupJson(text: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('无法解析 JSON，请确认选择的是完整的备份文件。');
  }
  return validateBackupPayload(parsed);
}
