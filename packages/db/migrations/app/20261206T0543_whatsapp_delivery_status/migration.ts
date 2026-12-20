#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0f6a23ee58e789bcf6b9e74b20c2faf9a6227a6c3aa17be2dee85b4077ba5174/contract';
import startContract from '../../snapshots/0f6a23ee58e789bcf6b9e74b20c2faf9a6227a6c3aa17be2dee85b4077ba5174/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f1db3d1dd0a6f03fc2669e6e0a3ac6a1d2e261e46edabb0e9579d75e1b893a66/contract';
import endContract from '../../snapshots/f1db3d1dd0a6f03fc2669e6e0a3ac6a1d2e261e46edabb0e9579d75e1b893a66/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'messages',
        column: col('delivery_status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'messages',
        constraint: 'messages_delivery_status_check_a9a8c469',
        expression: "\"delivery_status\" IN ('sent', 'delivered', 'read', 'failed')",
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
