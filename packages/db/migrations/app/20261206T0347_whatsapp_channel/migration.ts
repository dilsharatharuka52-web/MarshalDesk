#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0f6a23ee58e789bcf6b9e74b20c2faf9a6227a6c3aa17be2dee85b4077ba5174/contract';
import endContract from '../../snapshots/0f6a23ee58e789bcf6b9e74b20c2faf9a6227a6c3aa17be2dee85b4077ba5174/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/b759717b02b8c792c5847b3548a557441861ec4a6ba83f65a527fd9c1ec8adc5/contract';
import startContract from '../../snapshots/b759717b02b8c792c5847b3548a557441861ec4a6ba83f65a527fd9c1ec8adc5/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'channel_connections',
        columns: [
          col('access_token', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('display_phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('external_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('provider', 'text', {
            notNull: true,
            default: lit('whatsapp_cloud'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-temporal@1' },
          }),
          col('waba_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('workspace_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'channel_connections_provider_check_a503c89e',
            '"provider" IN (\'whatsapp_cloud\')',
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'conversations',
        column: col('channel', 'text', {
          notNull: true,
          default: lit('widget'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'messages',
        column: col('external_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'visitors',
        column: col('channel', 'text', {
          notNull: true,
          default: lit('widget'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'visitors',
        column: col('external_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'channel_connections',
        constraint: 'channel_connections_external_id_key',
        columns: ['external_id'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'conversations',
        constraint: 'conversations_channel_check_23e291c8',
        expression: "\"channel\" IN ('widget', 'whatsapp')",
      }),
      this.addUnique({
        schema: 'public',
        table: 'messages',
        constraint: 'messages_external_id_key',
        columns: ['external_id'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'visitors',
        constraint: 'visitors_channel_check_23e291c8',
        expression: "\"channel\" IN ('widget', 'whatsapp')",
      }),
      this.addUnique({
        schema: 'public',
        table: 'visitors',
        constraint: 'visitors_workspace_id_channel_external_id_key',
        columns: ['workspace_id', 'channel', 'external_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'channel_connections',
        index: 'channel_connections_workspace_id_idx_90a9f461',
        columns: ['workspace_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'channel_connections',
        foreignKey: {
          name: 'channel_connections_workspace_id_fkey',
          columns: ['workspace_id'],
          references: { schema: 'public', table: 'workspaces', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
