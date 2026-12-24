import { Pool } from 'pg';
import { Module, Injectable } from '@nestjs/common';
import { createAgent, tool } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';
import { z } from 'zod';
import { INVENTORY_AGENT, InventoryController } from './inventory.controller.js';
import { postgres } from './postgres.js';
import { model, stock } from './offline.js';

@Injectable()
class Inventory {
  count(shop: string, sku: string) {
    return sku === 'red' ? (shop === 'east' ? 12 : 8) : 0;
  }
}

@Module({ providers: [Inventory], exports: [Inventory] })
class StockModule {}

function register(inventory: Inventory) {
  const url = process.env.DEMO_DATABASE_URL;
  const pool = url ? new Pool({ connectionString: url, allowExitOnIdle: true }) : undefined;
  const tools = {
    stock: tool({
      enabled: true,
      description: 'Look up stock by SKU',
      inputSchema: z.strictObject({ sku: z.string().min(1).max(40) }),
      outputSchema: stock,
      execute: ({ sku }, { context }: { context: { shop: string } }) => ({
        sku,
        count: inventory.count(context.shop, sku),
      }),
    }),
  };
  return {
    agent: createAgent({ model, tools }),
    storage(shop: string) {
      return pool ? postgres(pool, shop) : undefined;
    },
    mcp: createMcpServer({ name: 'inventory', version: '1.0.0', tools }),
  };
}
export type Services = ReturnType<typeof register>;

@Module({
  imports: [StockModule],
  providers: [{ provide: INVENTORY_AGENT, inject: [Inventory], useFactory: register }],
  controllers: [InventoryController],
})
export class InventoryModule {}
