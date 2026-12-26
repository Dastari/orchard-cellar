/* This file is generated from validated Orchard lifecycle source. Do not edit. */
import { defineItemOnUse, defineItemOnUseHandlers, type AnyHandlerRegistration } from '@orchard/sim';

export const AUTHORED_LIFECYCLE_BUNDLE_SHA256 = "378457dccf7c50fdb4176fb39d631a0af7d12ef8fe06ed0307ca21c73d9491af" as const;

export const AUTHORED_ITEM_LIFECYCLE_REGISTRATIONS: readonly AnyHandlerRegistration[] = Object.freeze([
  ...defineItemOnUseHandlers({
    itemId: "item:alchemy_bench",
    id: "item:alchemy_bench.place",
    prompt: "PLACE ALCHEMY BENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:alchemy_bench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:anvil",
    id: "item:anvil.place",
    prompt: "PLACE ANVIL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:anvil', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:apple",
    id: "item:apple.on_use",
    prompt: "EAT APPLE",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:apple_seed",
    id: "item.apple-seed.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:apprentice_bookbinders_press",
    id: "item:apprentice_bookbinders_press.place",
    prompt: "PLACE APPRENTICE'S BOOKBINDING PRESS",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:apprentice_bookbinders_press', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:arming_sword",
    id: "item:arming_sword.on_use",
    prompt: "USE ARMING SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:ash_staff",
    id: "item:ash_staff.repair_at_anvil",
    prompt: "REPAIR ASH STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:ash_wand",
    id: "item:ash_wand.repair_at_anvil",
    prompt: "REPAIR ASH WAND",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:axe",
    id: "item:axe.world_tool",
    prompt: "USE AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:axe_moon",
    id: "item:axe_moon.world_tool",
    prompt: "USE MOON AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:barn",
    id: "item:barn.place",
    prompt: "PLACE BARN",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:barn', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:barrel",
    id: "item:barrel.place",
    prompt: "PLACE BARREL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:barrel', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bearded_axe",
    id: "item:bearded_axe.on_use",
    prompt: "USE BEARDED AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:beehive",
    id: "item:beehive.place",
    prompt: "PLACE BEEHIVE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:beehive', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:beetroot",
    id: "item:beetroot.on_use",
    prompt: "EAT BEETROOT",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:beetroot_seeds",
    id: "item.beetroot-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:boat",
    id: "item:boat.place",
    prompt: "LAUNCH BOAT",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnNpc: { definitionId: 'npc:boat', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bob_fast_strawberry_seeds",
    id: "item.bob-fast-strawberry-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bookbinders_bench",
    id: "item:bookbinders_bench.place",
    prompt: "PLACE BOOKBINDER'S BENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:bookbinders_bench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bow",
    id: "item:bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bow_horn",
    id: "item:bow_horn.on_use",
    prompt: "USE HORN BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bow_long",
    id: "item:bow_long.on_use",
    prompt: "USE LONG BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bow_short",
    id: "item:bow_short.on_use",
    prompt: "USE SHORT BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bow_vine",
    id: "item:bow_vine.on_use",
    prompt: "USE VINE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:braided_whip",
    id: "item:braided_whip.on_use",
    prompt: "USE BRAIDED WHIP",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bread_oven",
    id: "item:bread_oven.place",
    prompt: "PLACE BREAD OVEN",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:bread_oven', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:broadsword",
    id: "item:broadsword.on_use",
    prompt: "USE BROADSWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bronze_daggers",
    id: "item:bronze_daggers.on_use",
    prompt: "USE BRONZE DAGGERS",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bronze_great_axe",
    id: "item:bronze_great_axe.on_use",
    prompt: "USE BRONZE GREAT AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bronze_great_sword",
    id: "item:bronze_great_sword.on_use",
    prompt: "USE BRONZE GREAT SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bronze_pickaxe",
    id: "item:bronze_pickaxe.world_tool",
    prompt: "USE BRONZE PICKAXE",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:broom",
    id: "item:broom.on_use",
    prompt: "USE BROOM",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:bucket",
    id: "item:bucket.on_use",
    prompt: "WATER",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:cabbage",
    id: "item:cabbage.on_use",
    prompt: "EAT CABBAGE",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cabbage_seeds",
    id: "item.cabbage-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:camp_cooking_fire",
    id: "item:camp_cooking_fire.place",
    prompt: "PLACE CAMP COOKING FIRE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:camp_cooking_fire', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:campfire",
    id: "item:campfire.place",
    prompt: "PLACE CAMPFIRE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:campfire', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:can_copper",
    id: "item:can_copper.on_use",
    prompt: "WATER",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:carrot",
    id: "item:carrot.on_use",
    prompt: "EAT CARROT",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:carrot_seeds",
    id: "item.carrot-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cauldron",
    id: "item:cauldron.place",
    prompt: "PLACE CAULDRON",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:cauldron', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:cellar_supper",
    id: "item:cellar_supper.on_use",
    prompt: "EAT CELLAR SUPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:chain_whip",
    id: "item:chain_whip.on_use",
    prompt: "USE CHAIN WHIP",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:cherry",
    id: "item:cherry.on_use",
    prompt: "EAT CHERRIES",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cherry_seed",
    id: "item.cherry-seed.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:chest",
    id: "item:chest.place",
    prompt: "PLACE CHEST",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:chest', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cinder_crossbow",
    id: "item:cinder_crossbow.on_use",
    prompt: "USE CINDER CROSSBOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cinder_great_sword",
    id: "item:cinder_great_sword.on_use",
    prompt: "USE CINDER GREAT SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cinder_hammer",
    id: "item:cinder_hammer.on_use",
    prompt: "USE CINDER HAMMER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cinder_mace",
    id: "item:cinder_mace.on_use",
    prompt: "USE CINDER MACE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:club",
    id: "item:club.on_use",
    prompt: "USE CLUB",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:comet_bow",
    id: "item:comet_bow.on_use",
    prompt: "USE COMET BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:compost",
    id: "item:compost.on_use",
    prompt: "COMPOST CROP (+25% GROWTH, ONCE PER PLANTING)",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else {
        context.emit({ compostCrop: targetTile });
        context.item.consume();
        context.emit({ statistic: { kind: 'compost_applied' } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:cooked_beef",
    id: "item:cooked_beef.on_use",
    prompt: "EAT COOKED BEEF",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:cooked_chicken",
    id: "item:cooked_chicken.on_use",
    prompt: "EAT ROAST CHICKEN",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:cooked_fish",
    id: "item:cooked_fish.on_use",
    prompt: "EAT COOKED FISH",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:cooked_mutton",
    id: "item:cooked_mutton.on_use",
    prompt: "EAT ROAST MUTTON",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:cooked_pork",
    id: "item:cooked_pork.on_use",
    prompt: "EAT ROAST PORK",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cooking_fire",
    id: "item:cooking_fire.place",
    prompt: "PLACE COOKING FIRE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:cooking_fire', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:coop",
    id: "item:coop.place",
    prompt: "PLACE COOP",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:coop', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:copper_axe",
    id: "item:copper_axe.world_tool",
    prompt: "USE COPPER AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:copper_bow",
    id: "item:copper_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:copper_hoe",
    id: "item:copper_hoe.on_use",
    prompt: "USE COPPER HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:copper_pickaxe",
    id: "item:copper_pickaxe.world_tool",
    prompt: "USE COPPER PICKAXE",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:copper_shovel",
    id: "item:copper_shovel.on_use",
    prompt: "USE SHOVEL",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:copper_sword",
    id: "item:copper_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:corn",
    id: "item:corn.on_use",
    prompt: "EAT CORN",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:corn_seeds",
    id: "item.corn-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cranberry_seeds",
    id: "item.cranberry-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:crescent_axe",
    id: "item:crescent_axe.on_use",
    prompt: "USE CRESCENT AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:crossbow_heavy",
    id: "item:crossbow_heavy.on_use",
    prompt: "USE HEAVY CROSSBOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:crossbow_light",
    id: "item:crossbow_light.on_use",
    prompt: "USE LIGHT CROSSBOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:crucible",
    id: "item:crucible.place",
    prompt: "PLACE CRUCIBLE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:crucible', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:crystal_bed",
    id: "item:crystal_bed.place",
    prompt: "PLACE CRYSTAL BED",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:crystal_bed', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:cucumber",
    id: "item:cucumber.on_use",
    prompt: "EAT CUCUMBER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:cucumber_seeds",
    id: "item.cucumber-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:date_seed",
    id: "item.date-seed.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:dawn_sword",
    id: "item:dawn_sword.on_use",
    prompt: "USE DAWN SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:dirk",
    id: "item:dirk.on_use",
    prompt: "USE BRONZE DIRK",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:double_axe",
    id: "item:double_axe.on_use",
    prompt: "USE DOUBLE AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:dye_vats",
    id: "item:dye_vats.place",
    prompt: "PLACE DYE VATS",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:dye_vats', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:ember_great_axe",
    id: "item:ember_great_axe.on_use",
    prompt: "USE EMBER GREAT AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:ember_whip",
    id: "item:ember_whip.on_use",
    prompt: "USE EMBER WHIP",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fang_daggers",
    id: "item:fang_daggers.on_use",
    prompt: "USE FANG DAGGERS",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:farm_sign",
    id: "item:farm_sign.place",
    prompt: "PLACE FARM SIGN",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:farm_sign', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:farmhand_hut",
    id: "item:farmhand_hut.place",
    prompt: "PLACE FARMHAND'S HUT",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:farmhand_hut', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:feathered_spear",
    id: "item:feathered_spear.on_use",
    prompt: "USE FEATHERED SPEAR",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fence",
    id: "item:fence.place",
    prompt: "PLACE FENCE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:fence', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fence_gate",
    id: "item:fence_gate.place",
    prompt: "PLACE FENCE GATE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:fence_gate', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fermentation_cask",
    id: "item:fermentation_cask.place",
    prompt: "PLACE FERMENTATION CASK",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:fermentation_cask', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fireleaf_seeds",
    id: "item.fireleaf-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  defineItemOnUse({
    itemId: "item:fishing_handbook",
    id: "item:fishing_handbook.on_use",
    prompt: "READ",
    run(context) {
      const recipes = ['recipe:fishing_rod', 'process:cook_fish'];
      for (const recipe of recipes) {
        if (!context.player.findRecipe(recipe)) context.player.giveRecipe(recipe);
      }
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fishing_rod",
    id: "item:fishing_rod.on_use",
    prompt: "FISH",
    triggers: ["useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)
          || target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'useAt') {
        if (context.event.actionId === 'cast') {
          const targetTile = context.tile;
          if (targetTile === undefined) context.block('fishing_requires_water');
          else context.emit({ fishing: { action: 'cast', poolId: context.event.targetId, at: targetTile } });
        } else if (context.event.actionId === 'reel') context.emit({ fishing: { action: 'reel' } });
        else context.pass();
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fishing_smack",
    id: "item:fishing_smack.place",
    prompt: "LAUNCH SMACK",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnNpc: { definitionId: 'npc:fishing_smack', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:flamberge",
    id: "item:flamberge.on_use",
    prompt: "USE FLAMBERGE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:flanged_mace",
    id: "item:flanged_mace.on_use",
    prompt: "USE FLANGED MACE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fleshing_beam",
    id: "item:fleshing_beam.place",
    prompt: "PLACE FLESHING BEAM",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:fleshing_beam', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:forge_hearth",
    id: "item:forge_hearth.place",
    prompt: "PLACE FORGE HEARTH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:forge_hearth', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:frost_axe",
    id: "item:frost_axe.on_use",
    prompt: "USE FROST AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:frost_spear",
    id: "item:frost_spear.on_use",
    prompt: "USE FROST SPEAR",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:fruit_press",
    id: "item:fruit_press.place",
    prompt: "PLACE FRUIT PRESS",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:fruit_press', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:frying_pan",
    id: "item:frying_pan.on_use",
    prompt: "USE FRYING PAN",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:furnace",
    id: "item:furnace.place",
    prompt: "PLACE FURNACE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:furnace', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_bench",
    id: "item:garden_bench.place",
    prompt: "PLACE STONE BENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_bench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_bench_side",
    id: "item:garden_bench_side.place",
    prompt: "PLACE STONE BENCH, FROM THE SIDE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_bench_side', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_gate",
    id: "item:garden_gate.place",
    prompt: "PLACE GARDEN GATE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_gate', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_low_wall",
    id: "item:garden_low_wall.place",
    prompt: "PLACE LOW GARDEN WALL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_low_wall', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_pavilion",
    id: "item:garden_pavilion.place",
    prompt: "PLACE PAVILION",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_pavilion', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_rose_arch_red",
    id: "item:garden_rose_arch_red.place",
    prompt: "PLACE RED ROSE ARCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_rose_arch_red', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_rose_arch_white",
    id: "item:garden_rose_arch_white.place",
    prompt: "PLACE WHITE ROSE ARCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_rose_arch_white', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_urn",
    id: "item:garden_urn.place",
    prompt: "PLACE STONE URN",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_urn', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garden_wall",
    id: "item:garden_wall.place",
    prompt: "PLACE GARDEN WALL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:garden_wall', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:garlic",
    id: "item:garlic.on_use",
    prompt: "EAT GARLIC",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:garlic_seeds",
    id: "item.garlic-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:glass_rapier",
    id: "item:glass_rapier.on_use",
    prompt: "USE GLASS RAPIER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:gold_axe",
    id: "item:gold_axe.world_tool",
    prompt: "USE GOLD AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:gold_bow",
    id: "item:gold_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:gold_hoe",
    id: "item:gold_hoe.on_use",
    prompt: "USE GOLD HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:gold_pickaxe",
    id: "item:gold_pickaxe.world_tool",
    prompt: "USE GOLD PICKAXE",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:gold_shovel",
    id: "item:gold_shovel.on_use",
    prompt: "USE SHOVEL",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:gold_sword",
    id: "item:gold_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:golden_vine_cutting",
    id: "item.golden-vine-cutting.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  defineItemOnUse({
    itemId: "item:grape",
    id: "item:grape.on_use",
    prompt: "EAT GRAPES",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:grape_seeds",
    id: "item.grape-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:graveroot_seeds",
    id: "item.graveroot-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  defineItemOnUse({
    itemId: "item:green_pepper",
    id: "item:green_pepper.on_use",
    prompt: "EAT GREEN PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:green_pepper_seeds",
    id: "item.green-pepper-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:greenhouse",
    id: "item:greenhouse.place",
    prompt: "PLACE GREENHOUSE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:greenhouse', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:halberd",
    id: "item:halberd.on_use",
    prompt: "USE HALBERD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hammer",
    id: "item:hammer.repair_at_anvil",
    prompt: "REPAIR IRON HAMMER (5 COPPER)",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hand_loom",
    id: "item:hand_loom.place",
    prompt: "PLACE HAND LOOM",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:hand_loom', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hatchet",
    id: "item:hatchet.world_tool",
    prompt: "USE COPPER HATCHET",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hay_rack",
    id: "item:hay_rack.place",
    prompt: "PLACE HAY RACK",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:hay_rack', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_common_bow",
    id: "item:hearth_common_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_common_sword",
    id: "item:hearth_common_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_epic_bow",
    id: "item:hearth_epic_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_epic_sword",
    id: "item:hearth_epic_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_legendary_bow",
    id: "item:hearth_legendary_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_legendary_sword",
    id: "item:hearth_legendary_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_rare_bow",
    id: "item:hearth_rare_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_rare_sword",
    id: "item:hearth_rare_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_uncommon_bow",
    id: "item:hearth_uncommon_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hearth_uncommon_sword",
    id: "item:hearth_uncommon_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hedge",
    id: "item:hedge.place",
    prompt: "PLACE HEDGE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:hedge', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hitching_rail",
    id: "item:hitching_rail.place",
    prompt: "PLACE HITCHING RAIL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:hitching_rail', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hoe",
    id: "item:hoe.on_use",
    prompt: "USE HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hoe_claw",
    id: "item:hoe_claw.on_use",
    prompt: "USE CLAW HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hoe_swan",
    id: "item:hoe_swan.on_use",
    prompt: "USE SWAN HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:homestead_deed",
    id: "item:homestead_deed.place",
    prompt: "ESTABLISH HOMESTEAD",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ foundHomestead: { at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:honeycomb",
    id: "item:honeycomb.on_use",
    prompt: "EAT HONEYCOMB",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:hot_pepper",
    id: "item:hot_pepper.on_use",
    prompt: "EAT HOT PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hot_pepper_seeds",
    id: "item.hot-pepper-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:hunting_spear",
    id: "item:hunting_spear.on_use",
    prompt: "USE HUNTING SPEAR",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_axe",
    id: "item:iron_axe.world_tool",
    prompt: "USE IRON AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_bow",
    id: "item:iron_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_great_sword",
    id: "item:iron_great_sword.on_use",
    prompt: "USE IRON GREAT SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_hoe",
    id: "item:iron_hoe.on_use",
    prompt: "USE IRON HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_pickaxe",
    id: "item:iron_pickaxe.world_tool",
    prompt: "USE IRON PICKAXE",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_shod_staff",
    id: "item:iron_shod_staff.on_use",
    prompt: "USE IRON-SHOD STAFF",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_shovel",
    id: "item:iron_shovel.on_use",
    prompt: "USE SHOVEL",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:iron_sledge",
    id: "item:iron_sledge.on_use",
    prompt: "USE IRON SLEDGE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:janes_gardening_book",
    id: "item:janes_gardening_book.on_use",
    prompt: "READ",
    run(context) {
      const recipes = ['recipe:barrel', 'recipe:fermentation_cask', 'recipe:fruit_press', 'recipe:orchard_tea', 'recipe:planks', 'recipe:workbench'];
      for (const recipe of recipes) {
        if (!context.player.findRecipe(recipe)) context.player.giveRecipe(recipe);
      }
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:jewellers_bench",
    id: "item:jewellers_bench.place",
    prompt: "PLACE JEWELLER'S BENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:jewellers_bench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:joiners_bench",
    id: "item:joiners_bench.place",
    prompt: "PLACE JOINER'S BENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:joiners_bench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:knife_belt",
    id: "item:knife_belt.on_use",
    prompt: "USE IRON THROWING KNIVES",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:kris",
    id: "item:kris.on_use",
    prompt: "USE SILVER KRIS",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:ladle",
    id: "item:ladle.on_use",
    prompt: "USE LADLE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:lantern",
    id: "item:lantern.equipment_use",
    prompt: "TOGGLE LANTERN",
    triggers: ["equipmentUse","worldItemUse"] as const,
    run(context) {
      const lit = context.item.snapshot.state?.lit !== false;
      context.emit({ toggleState: 'lit' });
      context.emit({ setLight: { enabled: !lit } });
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:lantern_paper",
    id: "item:lantern_paper.equipment_use",
    prompt: "TOGGLE PAPER LANTERN",
    triggers: ["equipmentUse","worldItemUse"] as const,
    run(context) {
      const lit = context.item.snapshot.state?.lit !== false;
      context.emit({ toggleState: 'lit' });
      context.emit({ setLight: { enabled: !lit } });
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:leaf_blade",
    id: "item:leaf_blade.on_use",
    prompt: "USE LEAF BLADE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:leather_knife",
    id: "item:leather_knife.on_use",
    prompt: "USE LEATHER KNIFE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:leather_whip",
    id: "item:leather_whip.on_use",
    prompt: "USE LEATHER WHIP",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:leek",
    id: "item:leek.on_use",
    prompt: "EAT LEEK",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:leek_seeds",
    id: "item.leek-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:long_ash_bow",
    id: "item:long_ash_bow.on_use",
    prompt: "USE LONG ASH BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:long_yew_bow",
    id: "item:long_yew_bow.on_use",
    prompt: "USE LONG YEW BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:mail_cutter",
    id: "item:mail_cutter.place",
    prompt: "LAUNCH CUTTER",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnNpc: { definitionId: 'npc:mail_cutter', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:mailbox",
    id: "item:mailbox.place",
    prompt: "PLACE MAILBOX",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:mailbox', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:mailbox_blue",
    id: "item:mailbox_blue.place",
    prompt: "PLACE BLUE MAILBOX",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:mailbox_blue', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:mailbox_green",
    id: "item:mailbox_green.place",
    prompt: "PLACE GREEN MAILBOX",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:mailbox_green', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:mailbox_red",
    id: "item:mailbox_red.place",
    prompt: "PLACE RED MAILBOX",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:mailbox_red', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:marlow_book",
    id: "item:marlow_book.on_use",
    prompt: "READ",
    run(context) {
      const recipes = ['recipe:amethyst_ore', 'recipe:arrows', 'recipe:backpack', 'recipe:boat', 'recipe:camp_cooking_fire', 'recipe:campfire', 'recipe:chest', 'recipe:cooking_fire', 'recipe:copper_ore', 'recipe:emerald_ore', 'recipe:fence', 'recipe:fence_gate', 'recipe:fishing_rod', 'recipe:furnace', 'recipe:gold_ore', 'recipe:iron_ore', 'recipe:planks', 'recipe:ruby_ore', 'recipe:sapphire_ore', 'recipe:sign', 'recipe:standing_torch', 'recipe:sticks', 'recipe:stone', 'recipe:string', 'recipe:topaz_ore', 'recipe:torch', 'recipe:watch', 'recipe:workbench'];
      for (const recipe of recipes) {
        if (!context.player.findRecipe(recipe)) context.player.giveRecipe(recipe);
      }
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:mixing_tub",
    id: "item:mixing_tub.place",
    prompt: "PLACE MIXING TUB",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:mixing_tub', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moon_dagger",
    id: "item:moon_dagger.on_use",
    prompt: "USE MOON DAGGER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moon_halberd",
    id: "item:moon_halberd.on_use",
    prompt: "USE MOON HALBERD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moon_silver_bow",
    id: "item:moon_silver_bow.on_use",
    prompt: "USE MOON SILVER BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moon_silver_dagger",
    id: "item:moon_silver_dagger.on_use",
    prompt: "USE MOON SILVER DAGGER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moon_silver_staff",
    id: "item:moon_silver_staff.on_use",
    prompt: "USE MOON SILVER STAFF",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moonlit_great_sword",
    id: "item:moonlit_great_sword.on_use",
    prompt: "USE MOONLIT GREAT SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moonwort_seeds",
    id: "item.moonwort-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:morning_star",
    id: "item:morning_star.on_use",
    prompt: "USE MORNING STAR",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:moth_bow",
    id: "item:moth_bow.on_use",
    prompt: "USE MOTH BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:nest_box",
    id: "item:nest_box.place",
    prompt: "PLACE NEST BOX",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:nest_box', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:oak_maul",
    id: "item:oak_maul.on_use",
    prompt: "USE BOUND OAK MAUL",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:old_stone_low_wall",
    id: "item:old_stone_low_wall.place",
    prompt: "PLACE LOW OLD STONE WALL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:old_stone_low_wall', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:old_stone_wall",
    id: "item:old_stone_wall.place",
    prompt: "PLACE TALL OLD STONE WALL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:old_stone_wall', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:onion",
    id: "item:onion.on_use",
    prompt: "EAT ONION",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:onion_seeds",
    id: "item.onion-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:orchard_sloop",
    id: "item:orchard_sloop.place",
    prompt: "LAUNCH SLOOP",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnNpc: { definitionId: 'npc:orchard_sloop', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:orchard_tea",
    id: "item:orchard_tea.on_use",
    prompt: "DRINK ORCHARD TEA",
    run(context) {
      context.item.applyEffect('orchard_tea');
      context.item.consume();
      context.emit({ statistic: 'orchard_tea_consumed' });
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:ore_mortar",
    id: "item:ore_mortar.place",
    prompt: "PLACE ORE MORTAR",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:ore_mortar', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:pantry_lunch",
    id: "item:pantry_lunch.on_use",
    prompt: "EAT PANTRY LUNCH",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:parrying_dagger",
    id: "item:parrying_dagger.on_use",
    prompt: "USE PARRYING DAGGER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:parsley",
    id: "item:parsley.on_use",
    prompt: "EAT PARSLEY",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:parsley_seeds",
    id: "item.parsley-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  defineItemOnUse({
    itemId: "item:peach",
    id: "item:peach.on_use",
    prompt: "EAT PEACH",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:peach_seed",
    id: "item.peach-seed.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  defineItemOnUse({
    itemId: "item:pear",
    id: "item:pear.on_use",
    prompt: "EAT PEAR",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pear_seed",
    id: "item.pear-seed.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pick_smith",
    id: "item:pick_smith.world_tool",
    prompt: "USE SMITH'S PICK",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pick_sun",
    id: "item:pick_sun.world_tool",
    prompt: "USE SUN PICK",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pickaxe",
    id: "item:pickaxe.world_tool",
    prompt: "USE PICKAXE",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pitchfork",
    id: "item:pitchfork.on_use",
    prompt: "USE PITCHFORK",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:potato",
    id: "item:potato.on_use",
    prompt: "EAT POTATO",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:potato_seeds",
    id: "item.potato-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_beetroot",
    id: "item:preserved_beetroot.on_use",
    prompt: "EAT PRESERVED BEETROOT",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_cabbage",
    id: "item:preserved_cabbage.on_use",
    prompt: "EAT PRESERVED CABBAGE",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_carrot",
    id: "item:preserved_carrot.on_use",
    prompt: "EAT PRESERVED CARROT",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_corn",
    id: "item:preserved_corn.on_use",
    prompt: "EAT PRESERVED CORN",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_cucumber",
    id: "item:preserved_cucumber.on_use",
    prompt: "EAT PRESERVED CUCUMBER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_garlic",
    id: "item:preserved_garlic.on_use",
    prompt: "EAT PRESERVED GARLIC",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_grape",
    id: "item:preserved_grape.on_use",
    prompt: "EAT PRESERVED GRAPES",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_green_pepper",
    id: "item:preserved_green_pepper.on_use",
    prompt: "EAT PRESERVED GREEN PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_hot_pepper",
    id: "item:preserved_hot_pepper.on_use",
    prompt: "EAT PRESERVED HOT PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_leek",
    id: "item:preserved_leek.on_use",
    prompt: "EAT PRESERVED LEEK",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_onion",
    id: "item:preserved_onion.on_use",
    prompt: "EAT PRESERVED ONION",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_parsley",
    id: "item:preserved_parsley.on_use",
    prompt: "EAT PRESERVED PARSLEY",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_potato",
    id: "item:preserved_potato.on_use",
    prompt: "EAT PRESERVED POTATO",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_pumpkin",
    id: "item:preserved_pumpkin.on_use",
    prompt: "EAT PRESERVED PUMPKIN",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_red_pepper",
    id: "item:preserved_red_pepper.on_use",
    prompt: "EAT PRESERVED RED PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_strawberry",
    id: "item:preserved_strawberry.on_use",
    prompt: "EAT PRESERVED STRAWBERRY",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_sunflower",
    id: "item:preserved_sunflower.on_use",
    prompt: "EAT PRESERVED SUNFLOWER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_tomato",
    id: "item:preserved_tomato.on_use",
    prompt: "EAT PRESERVED TOMATO",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_turnip",
    id: "item:preserved_turnip.on_use",
    prompt: "EAT PRESERVED TURNIP",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_watermelon",
    id: "item:preserved_watermelon.on_use",
    prompt: "EAT PRESERVED WATERMELON",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_wheat",
    id: "item:preserved_wheat.on_use",
    prompt: "EAT PRESERVED WHEAT",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:preserved_yellow_pepper",
    id: "item:preserved_yellow_pepper.on_use",
    prompt: "EAT PRESERVED YELLOW PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else if (context.player.snapshot.vitals.hunger >= 10_000) context.block('hunger_full');
      else {
        context.item.consume();
        context.player.restoreHunger(restored);
        context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:prickly_pear_seeds",
    id: "item.prickly-pear-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pruning_shears",
    id: "item:pruning_shears.on_use",
    prompt: "REPAIR PRUNING SHEARS",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pry_bar",
    id: "item:pry_bar.on_use",
    prompt: "REPAIR PRY BAR",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:pumpkin",
    id: "item:pumpkin.on_use",
    prompt: "EAT PUMPKIN",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:pumpkin_seeds",
    id: "item.pumpkin-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:quarterstaff",
    id: "item:quarterstaff.on_use",
    prompt: "USE ASH QUARTERSTAFF",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:quench_trough",
    id: "item:quench_trough.place",
    prompt: "PLACE QUENCH TROUGH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:quench_trough', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:quern",
    id: "item:quern.place",
    prompt: "PLACE QUERN",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:quern', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:ram_hammer",
    id: "item:ram_hammer.on_use",
    prompt: "USE RAM'S HEAD HAMMER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:rapier",
    id: "item:rapier.on_use",
    prompt: "USE RAPIER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:raven_crossbow",
    id: "item:raven_crossbow.on_use",
    prompt: "USE RAVEN CROSSBOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:recurve_bow",
    id: "item:recurve_bow.on_use",
    prompt: "USE RECURVE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:red_pepper",
    id: "item:red_pepper.on_use",
    prompt: "EAT RED PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:red_pepper_seeds",
    id: "item.red-pepper-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:red_vine_cutting",
    id: "item.red-vine-cutting.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:rice_seeds",
    id: "item.rice-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:rider_bow",
    id: "item:rider_bow.on_use",
    prompt: "USE RIDER'S BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:rod_reel",
    id: "item:rod_reel.on_use",
    prompt: "FISH",
    triggers: ["useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)
          || target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'useAt') {
        if (context.event.actionId === 'cast') {
          const targetTile = context.tile;
          if (targetTile === undefined) context.block('fishing_requires_water');
          else context.emit({ fishing: { action: 'cast', poolId: context.event.targetId, at: targetTile } });
        } else if (context.event.actionId === 'reel') context.emit({ fishing: { action: 'reel' } });
        else context.pass();
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:rye_seeds",
    id: "item.rye-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sabre",
    id: "item:sabre.on_use",
    prompt: "USE SABRE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:saddlers_bench",
    id: "item:saddlers_bench.place",
    prompt: "PLACE SADDLER'S BENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:saddlers_bench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:saffron_seeds",
    id: "item.saffron-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sawbench",
    id: "item:sawbench.place",
    prompt: "PLACE SAWBENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:sawbench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:scaled_axe",
    id: "item:scaled_axe.on_use",
    prompt: "USE SCALED AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:scaled_bow",
    id: "item:scaled_bow.on_use",
    prompt: "USE SCALED BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:scaled_great_axe",
    id: "item:scaled_great_axe.on_use",
    prompt: "USE SCALED GREAT AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:scaled_halberd",
    id: "item:scaled_halberd.on_use",
    prompt: "USE SCALED HALBERD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:scaled_whip",
    id: "item:scaled_whip.on_use",
    prompt: "USE SCALED WHIP",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:scythe",
    id: "item:scythe.on_use",
    prompt: "USE SCYTHE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:serpent_staff",
    id: "item:serpent_staff.on_use",
    prompt: "USE SERPENT STAFF",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:shed",
    id: "item:shed.place",
    prompt: "PLACE ESTATE SHED",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:shed', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sheep_shears",
    id: "item:sheep_shears.on_use",
    prompt: "REPAIR SHEEP SHEARS",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:short_sword",
    id: "item:short_sword.on_use",
    prompt: "USE BRONZE SHORT SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:shovel",
    id: "item:shovel.on_use",
    prompt: "USE SHOVEL",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:shovel_round",
    id: "item:shovel_round.on_use",
    prompt: "USE ROUND SHOVEL",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sickle",
    id: "item:sickle.on_use",
    prompt: "USE SICKLE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sieve",
    id: "item:sieve.place",
    prompt: "PLACE SIEVE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:sieve', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sign",
    id: "item:sign.place",
    prompt: "PLACE SIGN",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:sign', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silo",
    id: "item:silo.place",
    prompt: "PLACE SILO",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:silo', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silver_axe",
    id: "item:silver_axe.world_tool",
    prompt: "USE SILVER AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silver_bow",
    id: "item:silver_bow.on_use",
    prompt: "USE BOW",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silver_hoe",
    id: "item:silver_hoe.on_use",
    prompt: "USE SILVER HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silver_knife_belt",
    id: "item:silver_knife_belt.on_use",
    prompt: "USE SILVER THROWING KNIVES",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silver_pickaxe",
    id: "item:silver_pickaxe.world_tool",
    prompt: "USE SILVER PICKAXE",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silver_shovel",
    id: "item:silver_shovel.on_use",
    prompt: "USE SHOVEL",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:silver_sword",
    id: "item:silver_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sling",
    id: "item:sling.on_use",
    prompt: "USE SLING",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:smallsword",
    id: "item:smallsword.on_use",
    prompt: "USE SMALLSWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:spade_tulip",
    id: "item:spade_tulip.on_use",
    prompt: "USE TULIP SPADE",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:spell_book",
    id: "item:spell_book.repair_at_anvil",
    prompt: "REPAIR SPELL BOOK",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:spinning_wheel",
    id: "item:spinning_wheel.place",
    prompt: "PLACE SPINNING WHEEL",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:spinning_wheel', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sprinkler",
    id: "item:sprinkler.place",
    prompt: "PLACE SPRINKLER",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:sprinkler', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_brazier",
    id: "item:staff_brazier.repair_at_anvil",
    prompt: "REPAIR BRAZIER STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_crook",
    id: "item:staff_crook.repair_at_anvil",
    prompt: "REPAIR SHEPHERD'S CROOK",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_crystal",
    id: "item:staff_crystal.repair_at_anvil",
    prompt: "REPAIR CRYSTAL STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_orb",
    id: "item:staff_orb.repair_at_anvil",
    prompt: "REPAIR ORB STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_ringed",
    id: "item:staff_ringed.repair_at_anvil",
    prompt: "REPAIR RINGED STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_star",
    id: "item:staff_star.repair_at_anvil",
    prompt: "REPAIR STAR STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_storm",
    id: "item:staff_storm.repair_at_anvil",
    prompt: "REPAIR STORM STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:staff_winged",
    id: "item:staff_winged.repair_at_anvil",
    prompt: "REPAIR WINGED STAFF",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:standing_torch",
    id: "item:standing_torch.place",
    prompt: "PLACE STANDING TORCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:standing_torch', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:star_daggers",
    id: "item:star_daggers.on_use",
    prompt: "USE STAR DAGGERS",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:star_knife_belt",
    id: "item:star_knife_belt.on_use",
    prompt: "USE STAR THROWING KNIVES",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:steam_box",
    id: "item:steam_box.place",
    prompt: "PLACE STEAM BOX",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:steam_box', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:steel_axe",
    id: "item:steel_axe.world_tool",
    prompt: "USE STEEL AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:steel_daggers",
    id: "item:steel_daggers.on_use",
    prompt: "USE STEEL DAGGERS",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:steel_spear",
    id: "item:steel_spear.on_use",
    prompt: "USE LONG STEEL SPEAR",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:stiletto",
    id: "item:stiletto.on_use",
    prompt: "USE STILETTO",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:stone_axe",
    id: "item:stone_axe.world_tool",
    prompt: "USE STONE AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else if (target.definitionId === 'object:chest') {
          context.emit({ worldTool: { action: 'target' } });
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:stone_hoe",
    id: "item:stone_hoe.on_use",
    prompt: "USE STONE HOE",
    triggers: ["secondary","useWith","place"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: context.event.actionId === 'restore' ? 'restore' : 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:stone_pickaxe",
    id: "item:stone_pickaxe.world_tool",
    prompt: "USE STONE PICKAXE",
    triggers: ["secondary","useWith","useAt"] as const,
    run(context) {
      if (context.event.type === 'secondary') context.emit({ worldTool: { action: 'swing' } });
      else if (context.event.type === 'useAt') {
        const targetTile = context.tile;
        if (context.event.actionId !== 'dig_cellar' || targetTile === undefined) context.pass();
        else context.emit({ worldTool: { action: 'digCellar', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        const target = context.snapshot.target;
        if (target === undefined || !('entityType' in target)) context.pass();
        else if (target.definitionId === 'object:anvil') {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        } else context.emit({ worldTool: { action: 'target' } });
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:stone_shovel",
    id: "item:stone_shovel.on_use",
    prompt: "USE SHOVEL",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('dig_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:stone_sword",
    id: "item:stone_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:storm_glass_daggers",
    id: "item:storm_glass_daggers.on_use",
    prompt: "USE STORM GLASS DAGGERS",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:storm_glass_knife_belt",
    id: "item:storm_glass_knife_belt.on_use",
    prompt: "USE STORM GLASS THROWING KNIVES",
    triggers: ["useWith","aimedUse"] as const,
    run(context) {
      if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else if (context.event.type === 'aimedUse') {
        if (context.event.phase === 'begin') context.emit({ bowAction: { phase: 'begin' } });
        else if (context.event.phase === 'cancel') {
          context.emit({ bowAction: { phase: 'cancel', chargeMs: context.event.chargeMs } });
        } else {
          context.emit({ bowAction: {
            phase: 'fire',
            aimX: context.event.aimX,
            aimY: context.event.aimY,
            chargeMs: context.event.chargeMs,
          } });
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:storm_glass_rapier",
    id: "item:storm_glass_rapier.on_use",
    prompt: "USE STORM GLASS RAPIER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:storm_glass_spear",
    id: "item:storm_glass_spear.on_use",
    prompt: "USE STORM GLASS SPEAR",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:storm_glass_sword",
    id: "item:storm_glass_sword.on_use",
    prompt: "USE STORM GLASS SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:storm_pole",
    id: "item:storm_pole.on_use",
    prompt: "USE STORM POLE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:strawberry",
    id: "item:strawberry.on_use",
    prompt: "EAT STRAWBERRY",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:strawberry_seeds",
    id: "item.strawberry-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sun_mace",
    id: "item:sun_mace.on_use",
    prompt: "USE SUN MACE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sunflower_seeds",
    id: "item.sunflower-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:sword",
    id: "item:sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:tailors_table",
    id: "item:tailors_table.place",
    prompt: "PLACE TAILOR'S TABLE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:tailors_table', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:tanning_vat",
    id: "item:tanning_vat.place",
    prompt: "PLACE TANNING VAT",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:tanning_vat', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:thunder_hammer",
    id: "item:thunder_hammer.on_use",
    prompt: "USE THUNDER HAMMER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:tomahawk",
    id: "item:tomahawk.on_use",
    prompt: "USE TOMAHAWK",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:tomato",
    id: "item:tomato.on_use",
    prompt: "EAT TOMATO",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:tomato_seeds",
    id: "item.tomato-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:torch",
    id: "item:torch.equipment_use",
    prompt: "TOGGLE TORCH",
    triggers: ["equipmentUse","worldItemUse"] as const,
    run(context) {
      const lit = context.item.snapshot.state?.lit !== false;
      context.emit({ toggleState: 'lit' });
      context.emit({ setLight: { enabled: !lit } });
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:torch_cage",
    id: "item:torch_cage.equipment_use",
    prompt: "TOGGLE CAGE TORCH",
    triggers: ["equipmentUse","worldItemUse"] as const,
    run(context) {
      const lit = context.item.snapshot.state?.lit !== false;
      context.emit({ toggleState: 'lit' });
      context.emit({ setLight: { enabled: !lit } });
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:trading_ketch",
    id: "item:trading_ketch.place",
    prompt: "LAUNCH KETCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnNpc: { definitionId: 'npc:trading_ketch', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:treading_tub",
    id: "item:treading_tub.place",
    prompt: "PLACE TREADING TUB",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:treading_tub', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:treadle_lathe",
    id: "item:treadle_lathe.place",
    prompt: "PLACE TREADLE LATHE",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:treadle_lathe', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:trident",
    id: "item:trident.on_use",
    prompt: "USE TRIDENT",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:turnip",
    id: "item:turnip.on_use",
    prompt: "EAT TURNIP",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:turnip_seeds",
    id: "item.turnip-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:union_sign",
    id: "item:union_sign.place",
    prompt: "PLACE UNION SIGN",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:union_sign', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:valerian_seeds",
    id: "item.valerian-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wand_bone",
    id: "item:wand_bone.repair_at_anvil",
    prompt: "REPAIR BONE WAND",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wand_crystal",
    id: "item:wand_crystal.repair_at_anvil",
    prompt: "REPAIR CRYSTAL WAND",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wand_ember",
    id: "item:wand_ember.repair_at_anvil",
    prompt: "REPAIR EMBER WAND",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wand_moon",
    id: "item:wand_moon.repair_at_anvil",
    prompt: "REPAIR MOON WAND",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wand_spiral",
    id: "item:wand_spiral.repair_at_anvil",
    prompt: "REPAIR SPIRAL WAND",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wand_star",
    id: "item:wand_star.repair_at_anvil",
    prompt: "REPAIR STAR WAND",
    triggers: ["useWith"] as const,
    run(context) {
      if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
        || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
      else {
        const maximum = context.item.snapshot.state?.repairMaximum;
        const material = context.item.snapshot.state?.repairMaterial;
        const cost = context.item.snapshot.state?.repairCostBronze;
        const durability = context.item.snapshot.durability;
        if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
        else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
        else {
          context.player.consumeItem(material);
          context.emit({ chargeBronze: cost });
          context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:war_bill",
    id: "item:war_bill.on_use",
    prompt: "USE GILDED WAR BILL",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:war_hammer",
    id: "item:war_hammer.on_use",
    prompt: "USE WAR HAMMER",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:watering_can",
    id: "item:watering_can.on_use",
    prompt: "WATER",
    triggers: ["useWith","place"] as const,
    run(context) {
      if (context.event.type === 'place') {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('farm_tile_required');
        else context.emit({ farmTool: { action: 'use', at: targetTile } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  defineItemOnUse({
    itemId: "item:watermelon",
    id: "item:watermelon.on_use",
    prompt: "EAT WATERMELON",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:watermelon_seeds",
    id: "item.watermelon-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wheat_seeds",
    id: "item.wheat-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:white_vine_cutting",
    id: "item.white-vine-cutting.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:winged_axe",
    id: "item:winged_axe.on_use",
    prompt: "USE WINGED AXE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:winged_mace",
    id: "item:winged_mace.on_use",
    prompt: "USE WINGED MACE",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:wooden_sword",
    id: "item:wooden_sword.on_use",
    prompt: "USE SWORD",
    triggers: ["secondary","useWith"] as const,
    run(context) {
      if (context.event.type === 'secondary') {
        context.emit({ worldTool: { action: 'swing' } });
      } else if (context.event.type === 'useWith') {
        if (context.snapshot.target === undefined || !('entityType' in context.snapshot.target)
          || context.snapshot.target.definitionId !== 'object:anvil') context.pass();
        else {
          const maximum = context.item.snapshot.state?.repairMaximum;
          const material = context.item.snapshot.state?.repairMaterial;
          const cost = context.item.snapshot.state?.repairCostBronze;
          const durability = context.item.snapshot.durability;
          if (typeof maximum !== 'number' || typeof material !== 'string' || typeof cost !== 'number') context.block('wrong_tool');
          else if (durability === undefined || durability >= maximum) context.block('tool_not_damaged');
          else {
            context.player.consumeItem(material);
            context.emit({ chargeBronze: cost });
            context.item.repair();
            context.emit({ statistic: { kind: 'tools_repaired', subject: context.item.snapshot.kind } });
          }
        }
      } else context.pass();
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:workbench",
    id: "item:workbench.place",
    prompt: "PLACE WORKBENCH",
    triggers: ["place"] as const,
    run(context) {
      if (context.event.type !== 'place') context.block('placement_tile_required');
      else {
        const targetTile = context.tile;
        if (targetTile === undefined) context.block('placement_tile_required');
        else {
          context.emit({ spawnObject: { definitionId: 'object:workbench', at: targetTile } });
          context.item.consume();
        }
      }
    },
  }),
  defineItemOnUse({
    itemId: "item:yellow_pepper",
    id: "item:yellow_pepper.on_use",
    prompt: "EAT YELLOW PEPPER",
    run(context) {
      const restored = context.item.snapshot.state?.foodRestoreCenti;
      if (typeof restored !== 'number') context.block('item_food_state_unavailable');
      else {
        const fruit = context.item.snapshot.state?.fruit === true;
        if (context.player.snapshot.vitals.hunger >= 10_000 && !fruit) context.block('hunger_full');
        else {
          context.item.consume();
          context.player.restoreHunger(restored);
          context.emit({ statistic: { kind: 'food_eaten', subject: context.item.snapshot.kind } });
          if (fruit) context.item.applyEffect('fruitful_energy');
        }
      }
    },
  }),
  ...defineItemOnUseHandlers({
    itemId: "item:yellow_pepper_seeds",
    id: "item.yellow-pepper-seeds.on-use",
    prompt: "PLANT SEEDS",
    triggers: ["place"] as const,
    run(context) {
      const targetTile = context.tile;
      if (targetTile === undefined) context.block('farm_tile_required');
      else context.emit({ plantSeed: targetTile });
      context.item.consume();
    },
  })
]);

export const AUTHORED_ITEM_LIFECYCLE_METADATA = Object.freeze([
  Object.freeze({"itemId":"item:alchemy_bench","event":"onUse","id":"item:alchemy_bench.place","prompt":"PLACE ALCHEMY BENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:anvil","event":"onUse","id":"item:anvil.place","prompt":"PLACE ANVIL","triggers":["place"]}),
  Object.freeze({"itemId":"item:apple","event":"onUse","id":"item:apple.on_use","prompt":"EAT APPLE","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:apple_seed","event":"onUse","id":"item.apple-seed.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:apprentice_bookbinders_press","event":"onUse","id":"item:apprentice_bookbinders_press.place","prompt":"PLACE APPRENTICE'S BOOKBINDING PRESS","triggers":["place"]}),
  Object.freeze({"itemId":"item:arming_sword","event":"onUse","id":"item:arming_sword.on_use","prompt":"USE ARMING SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:ash_staff","event":"onUse","id":"item:ash_staff.repair_at_anvil","prompt":"REPAIR ASH STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:ash_wand","event":"onUse","id":"item:ash_wand.repair_at_anvil","prompt":"REPAIR ASH WAND","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:axe","event":"onUse","id":"item:axe.world_tool","prompt":"USE AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:axe_moon","event":"onUse","id":"item:axe_moon.world_tool","prompt":"USE MOON AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:barn","event":"onUse","id":"item:barn.place","prompt":"PLACE BARN","triggers":["place"]}),
  Object.freeze({"itemId":"item:barrel","event":"onUse","id":"item:barrel.place","prompt":"PLACE BARREL","triggers":["place"]}),
  Object.freeze({"itemId":"item:bearded_axe","event":"onUse","id":"item:bearded_axe.on_use","prompt":"USE BEARDED AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:beehive","event":"onUse","id":"item:beehive.place","prompt":"PLACE BEEHIVE","triggers":["place"]}),
  Object.freeze({"itemId":"item:beetroot","event":"onUse","id":"item:beetroot.on_use","prompt":"EAT BEETROOT","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:beetroot_seeds","event":"onUse","id":"item.beetroot-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:boat","event":"onUse","id":"item:boat.place","prompt":"LAUNCH BOAT","triggers":["place"]}),
  Object.freeze({"itemId":"item:bob_fast_strawberry_seeds","event":"onUse","id":"item.bob-fast-strawberry-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:bookbinders_bench","event":"onUse","id":"item:bookbinders_bench.place","prompt":"PLACE BOOKBINDER'S BENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:bow","event":"onUse","id":"item:bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:bow_horn","event":"onUse","id":"item:bow_horn.on_use","prompt":"USE HORN BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:bow_long","event":"onUse","id":"item:bow_long.on_use","prompt":"USE LONG BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:bow_short","event":"onUse","id":"item:bow_short.on_use","prompt":"USE SHORT BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:bow_vine","event":"onUse","id":"item:bow_vine.on_use","prompt":"USE VINE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:braided_whip","event":"onUse","id":"item:braided_whip.on_use","prompt":"USE BRAIDED WHIP","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:bread_oven","event":"onUse","id":"item:bread_oven.place","prompt":"PLACE BREAD OVEN","triggers":["place"]}),
  Object.freeze({"itemId":"item:broadsword","event":"onUse","id":"item:broadsword.on_use","prompt":"USE BROADSWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:bronze_daggers","event":"onUse","id":"item:bronze_daggers.on_use","prompt":"USE BRONZE DAGGERS","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:bronze_great_axe","event":"onUse","id":"item:bronze_great_axe.on_use","prompt":"USE BRONZE GREAT AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:bronze_great_sword","event":"onUse","id":"item:bronze_great_sword.on_use","prompt":"USE BRONZE GREAT SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:bronze_pickaxe","event":"onUse","id":"item:bronze_pickaxe.world_tool","prompt":"USE BRONZE PICKAXE","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:broom","event":"onUse","id":"item:broom.on_use","prompt":"USE BROOM","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:bucket","event":"onUse","id":"item:bucket.on_use","prompt":"WATER","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:cabbage","event":"onUse","id":"item:cabbage.on_use","prompt":"EAT CABBAGE","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cabbage_seeds","event":"onUse","id":"item.cabbage-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:camp_cooking_fire","event":"onUse","id":"item:camp_cooking_fire.place","prompt":"PLACE CAMP COOKING FIRE","triggers":["place"]}),
  Object.freeze({"itemId":"item:campfire","event":"onUse","id":"item:campfire.place","prompt":"PLACE CAMPFIRE","triggers":["place"]}),
  Object.freeze({"itemId":"item:can_copper","event":"onUse","id":"item:can_copper.on_use","prompt":"WATER","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:carrot","event":"onUse","id":"item:carrot.on_use","prompt":"EAT CARROT","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:carrot_seeds","event":"onUse","id":"item.carrot-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:cauldron","event":"onUse","id":"item:cauldron.place","prompt":"PLACE CAULDRON","triggers":["place"]}),
  Object.freeze({"itemId":"item:cellar_supper","event":"onUse","id":"item:cellar_supper.on_use","prompt":"EAT CELLAR SUPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:chain_whip","event":"onUse","id":"item:chain_whip.on_use","prompt":"USE CHAIN WHIP","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:cherry","event":"onUse","id":"item:cherry.on_use","prompt":"EAT CHERRIES","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cherry_seed","event":"onUse","id":"item.cherry-seed.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:chest","event":"onUse","id":"item:chest.place","prompt":"PLACE CHEST","triggers":["place"]}),
  Object.freeze({"itemId":"item:cinder_crossbow","event":"onUse","id":"item:cinder_crossbow.on_use","prompt":"USE CINDER CROSSBOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:cinder_great_sword","event":"onUse","id":"item:cinder_great_sword.on_use","prompt":"USE CINDER GREAT SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:cinder_hammer","event":"onUse","id":"item:cinder_hammer.on_use","prompt":"USE CINDER HAMMER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:cinder_mace","event":"onUse","id":"item:cinder_mace.on_use","prompt":"USE CINDER MACE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:club","event":"onUse","id":"item:club.on_use","prompt":"USE CLUB","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:comet_bow","event":"onUse","id":"item:comet_bow.on_use","prompt":"USE COMET BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:compost","event":"onUse","id":"item:compost.on_use","prompt":"COMPOST CROP (+25% GROWTH, ONCE PER PLANTING)","triggers":["place"]}),
  Object.freeze({"itemId":"item:cooked_beef","event":"onUse","id":"item:cooked_beef.on_use","prompt":"EAT COOKED BEEF","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cooked_chicken","event":"onUse","id":"item:cooked_chicken.on_use","prompt":"EAT ROAST CHICKEN","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cooked_fish","event":"onUse","id":"item:cooked_fish.on_use","prompt":"EAT COOKED FISH","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cooked_mutton","event":"onUse","id":"item:cooked_mutton.on_use","prompt":"EAT ROAST MUTTON","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cooked_pork","event":"onUse","id":"item:cooked_pork.on_use","prompt":"EAT ROAST PORK","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cooking_fire","event":"onUse","id":"item:cooking_fire.place","prompt":"PLACE COOKING FIRE","triggers":["place"]}),
  Object.freeze({"itemId":"item:coop","event":"onUse","id":"item:coop.place","prompt":"PLACE COOP","triggers":["place"]}),
  Object.freeze({"itemId":"item:copper_axe","event":"onUse","id":"item:copper_axe.world_tool","prompt":"USE COPPER AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:copper_bow","event":"onUse","id":"item:copper_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:copper_hoe","event":"onUse","id":"item:copper_hoe.on_use","prompt":"USE COPPER HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:copper_pickaxe","event":"onUse","id":"item:copper_pickaxe.world_tool","prompt":"USE COPPER PICKAXE","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:copper_shovel","event":"onUse","id":"item:copper_shovel.on_use","prompt":"USE SHOVEL","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:copper_sword","event":"onUse","id":"item:copper_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:corn","event":"onUse","id":"item:corn.on_use","prompt":"EAT CORN","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:corn_seeds","event":"onUse","id":"item.corn-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:cranberry_seeds","event":"onUse","id":"item.cranberry-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:crescent_axe","event":"onUse","id":"item:crescent_axe.on_use","prompt":"USE CRESCENT AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:crossbow_heavy","event":"onUse","id":"item:crossbow_heavy.on_use","prompt":"USE HEAVY CROSSBOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:crossbow_light","event":"onUse","id":"item:crossbow_light.on_use","prompt":"USE LIGHT CROSSBOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:crucible","event":"onUse","id":"item:crucible.place","prompt":"PLACE CRUCIBLE","triggers":["place"]}),
  Object.freeze({"itemId":"item:crystal_bed","event":"onUse","id":"item:crystal_bed.place","prompt":"PLACE CRYSTAL BED","triggers":["place"]}),
  Object.freeze({"itemId":"item:cucumber","event":"onUse","id":"item:cucumber.on_use","prompt":"EAT CUCUMBER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:cucumber_seeds","event":"onUse","id":"item.cucumber-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:date_seed","event":"onUse","id":"item.date-seed.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:dawn_sword","event":"onUse","id":"item:dawn_sword.on_use","prompt":"USE DAWN SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:dirk","event":"onUse","id":"item:dirk.on_use","prompt":"USE BRONZE DIRK","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:double_axe","event":"onUse","id":"item:double_axe.on_use","prompt":"USE DOUBLE AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:dye_vats","event":"onUse","id":"item:dye_vats.place","prompt":"PLACE DYE VATS","triggers":["place"]}),
  Object.freeze({"itemId":"item:ember_great_axe","event":"onUse","id":"item:ember_great_axe.on_use","prompt":"USE EMBER GREAT AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:ember_whip","event":"onUse","id":"item:ember_whip.on_use","prompt":"USE EMBER WHIP","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:fang_daggers","event":"onUse","id":"item:fang_daggers.on_use","prompt":"USE FANG DAGGERS","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:farm_sign","event":"onUse","id":"item:farm_sign.place","prompt":"PLACE FARM SIGN","triggers":["place"]}),
  Object.freeze({"itemId":"item:farmhand_hut","event":"onUse","id":"item:farmhand_hut.place","prompt":"PLACE FARMHAND'S HUT","triggers":["place"]}),
  Object.freeze({"itemId":"item:feathered_spear","event":"onUse","id":"item:feathered_spear.on_use","prompt":"USE FEATHERED SPEAR","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:fence","event":"onUse","id":"item:fence.place","prompt":"PLACE FENCE","triggers":["place"]}),
  Object.freeze({"itemId":"item:fence_gate","event":"onUse","id":"item:fence_gate.place","prompt":"PLACE FENCE GATE","triggers":["place"]}),
  Object.freeze({"itemId":"item:fermentation_cask","event":"onUse","id":"item:fermentation_cask.place","prompt":"PLACE FERMENTATION CASK","triggers":["place"]}),
  Object.freeze({"itemId":"item:fireleaf_seeds","event":"onUse","id":"item.fireleaf-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:fishing_handbook","event":"onUse","id":"item:fishing_handbook.on_use","prompt":"READ","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:fishing_rod","event":"onUse","id":"item:fishing_rod.on_use","prompt":"FISH","triggers":["useWith","useAt"]}),
  Object.freeze({"itemId":"item:fishing_smack","event":"onUse","id":"item:fishing_smack.place","prompt":"LAUNCH SMACK","triggers":["place"]}),
  Object.freeze({"itemId":"item:flamberge","event":"onUse","id":"item:flamberge.on_use","prompt":"USE FLAMBERGE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:flanged_mace","event":"onUse","id":"item:flanged_mace.on_use","prompt":"USE FLANGED MACE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:fleshing_beam","event":"onUse","id":"item:fleshing_beam.place","prompt":"PLACE FLESHING BEAM","triggers":["place"]}),
  Object.freeze({"itemId":"item:forge_hearth","event":"onUse","id":"item:forge_hearth.place","prompt":"PLACE FORGE HEARTH","triggers":["place"]}),
  Object.freeze({"itemId":"item:frost_axe","event":"onUse","id":"item:frost_axe.on_use","prompt":"USE FROST AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:frost_spear","event":"onUse","id":"item:frost_spear.on_use","prompt":"USE FROST SPEAR","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:fruit_press","event":"onUse","id":"item:fruit_press.place","prompt":"PLACE FRUIT PRESS","triggers":["place"]}),
  Object.freeze({"itemId":"item:frying_pan","event":"onUse","id":"item:frying_pan.on_use","prompt":"USE FRYING PAN","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:furnace","event":"onUse","id":"item:furnace.place","prompt":"PLACE FURNACE","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_bench","event":"onUse","id":"item:garden_bench.place","prompt":"PLACE STONE BENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_bench_side","event":"onUse","id":"item:garden_bench_side.place","prompt":"PLACE STONE BENCH, FROM THE SIDE","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_gate","event":"onUse","id":"item:garden_gate.place","prompt":"PLACE GARDEN GATE","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_low_wall","event":"onUse","id":"item:garden_low_wall.place","prompt":"PLACE LOW GARDEN WALL","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_pavilion","event":"onUse","id":"item:garden_pavilion.place","prompt":"PLACE PAVILION","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_rose_arch_red","event":"onUse","id":"item:garden_rose_arch_red.place","prompt":"PLACE RED ROSE ARCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_rose_arch_white","event":"onUse","id":"item:garden_rose_arch_white.place","prompt":"PLACE WHITE ROSE ARCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_urn","event":"onUse","id":"item:garden_urn.place","prompt":"PLACE STONE URN","triggers":["place"]}),
  Object.freeze({"itemId":"item:garden_wall","event":"onUse","id":"item:garden_wall.place","prompt":"PLACE GARDEN WALL","triggers":["place"]}),
  Object.freeze({"itemId":"item:garlic","event":"onUse","id":"item:garlic.on_use","prompt":"EAT GARLIC","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:garlic_seeds","event":"onUse","id":"item.garlic-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:glass_rapier","event":"onUse","id":"item:glass_rapier.on_use","prompt":"USE GLASS RAPIER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:gold_axe","event":"onUse","id":"item:gold_axe.world_tool","prompt":"USE GOLD AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:gold_bow","event":"onUse","id":"item:gold_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:gold_hoe","event":"onUse","id":"item:gold_hoe.on_use","prompt":"USE GOLD HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:gold_pickaxe","event":"onUse","id":"item:gold_pickaxe.world_tool","prompt":"USE GOLD PICKAXE","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:gold_shovel","event":"onUse","id":"item:gold_shovel.on_use","prompt":"USE SHOVEL","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:gold_sword","event":"onUse","id":"item:gold_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:golden_vine_cutting","event":"onUse","id":"item.golden-vine-cutting.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:grape","event":"onUse","id":"item:grape.on_use","prompt":"EAT GRAPES","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:grape_seeds","event":"onUse","id":"item.grape-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:graveroot_seeds","event":"onUse","id":"item.graveroot-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:green_pepper","event":"onUse","id":"item:green_pepper.on_use","prompt":"EAT GREEN PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:green_pepper_seeds","event":"onUse","id":"item.green-pepper-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:greenhouse","event":"onUse","id":"item:greenhouse.place","prompt":"PLACE GREENHOUSE","triggers":["place"]}),
  Object.freeze({"itemId":"item:halberd","event":"onUse","id":"item:halberd.on_use","prompt":"USE HALBERD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:hammer","event":"onUse","id":"item:hammer.repair_at_anvil","prompt":"REPAIR IRON HAMMER (5 COPPER)","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:hand_loom","event":"onUse","id":"item:hand_loom.place","prompt":"PLACE HAND LOOM","triggers":["place"]}),
  Object.freeze({"itemId":"item:hatchet","event":"onUse","id":"item:hatchet.world_tool","prompt":"USE COPPER HATCHET","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:hay_rack","event":"onUse","id":"item:hay_rack.place","prompt":"PLACE HAY RACK","triggers":["place"]}),
  Object.freeze({"itemId":"item:hearth_common_bow","event":"onUse","id":"item:hearth_common_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:hearth_common_sword","event":"onUse","id":"item:hearth_common_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:hearth_epic_bow","event":"onUse","id":"item:hearth_epic_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:hearth_epic_sword","event":"onUse","id":"item:hearth_epic_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:hearth_legendary_bow","event":"onUse","id":"item:hearth_legendary_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:hearth_legendary_sword","event":"onUse","id":"item:hearth_legendary_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:hearth_rare_bow","event":"onUse","id":"item:hearth_rare_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:hearth_rare_sword","event":"onUse","id":"item:hearth_rare_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:hearth_uncommon_bow","event":"onUse","id":"item:hearth_uncommon_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:hearth_uncommon_sword","event":"onUse","id":"item:hearth_uncommon_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:hedge","event":"onUse","id":"item:hedge.place","prompt":"PLACE HEDGE","triggers":["place"]}),
  Object.freeze({"itemId":"item:hitching_rail","event":"onUse","id":"item:hitching_rail.place","prompt":"PLACE HITCHING RAIL","triggers":["place"]}),
  Object.freeze({"itemId":"item:hoe","event":"onUse","id":"item:hoe.on_use","prompt":"USE HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:hoe_claw","event":"onUse","id":"item:hoe_claw.on_use","prompt":"USE CLAW HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:hoe_swan","event":"onUse","id":"item:hoe_swan.on_use","prompt":"USE SWAN HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:homestead_deed","event":"onUse","id":"item:homestead_deed.place","prompt":"ESTABLISH HOMESTEAD","triggers":["place"]}),
  Object.freeze({"itemId":"item:honeycomb","event":"onUse","id":"item:honeycomb.on_use","prompt":"EAT HONEYCOMB","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:hot_pepper","event":"onUse","id":"item:hot_pepper.on_use","prompt":"EAT HOT PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:hot_pepper_seeds","event":"onUse","id":"item.hot-pepper-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:hunting_spear","event":"onUse","id":"item:hunting_spear.on_use","prompt":"USE HUNTING SPEAR","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:iron_axe","event":"onUse","id":"item:iron_axe.world_tool","prompt":"USE IRON AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:iron_bow","event":"onUse","id":"item:iron_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:iron_great_sword","event":"onUse","id":"item:iron_great_sword.on_use","prompt":"USE IRON GREAT SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:iron_hoe","event":"onUse","id":"item:iron_hoe.on_use","prompt":"USE IRON HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:iron_pickaxe","event":"onUse","id":"item:iron_pickaxe.world_tool","prompt":"USE IRON PICKAXE","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:iron_shod_staff","event":"onUse","id":"item:iron_shod_staff.on_use","prompt":"USE IRON-SHOD STAFF","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:iron_shovel","event":"onUse","id":"item:iron_shovel.on_use","prompt":"USE SHOVEL","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:iron_sledge","event":"onUse","id":"item:iron_sledge.on_use","prompt":"USE IRON SLEDGE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:janes_gardening_book","event":"onUse","id":"item:janes_gardening_book.on_use","prompt":"READ","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:jewellers_bench","event":"onUse","id":"item:jewellers_bench.place","prompt":"PLACE JEWELLER'S BENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:joiners_bench","event":"onUse","id":"item:joiners_bench.place","prompt":"PLACE JOINER'S BENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:knife_belt","event":"onUse","id":"item:knife_belt.on_use","prompt":"USE IRON THROWING KNIVES","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:kris","event":"onUse","id":"item:kris.on_use","prompt":"USE SILVER KRIS","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:ladle","event":"onUse","id":"item:ladle.on_use","prompt":"USE LADLE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:lantern","event":"onUse","id":"item:lantern.equipment_use","prompt":"TOGGLE LANTERN","triggers":["equipmentUse","worldItemUse"]}),
  Object.freeze({"itemId":"item:lantern_paper","event":"onUse","id":"item:lantern_paper.equipment_use","prompt":"TOGGLE PAPER LANTERN","triggers":["equipmentUse","worldItemUse"]}),
  Object.freeze({"itemId":"item:leaf_blade","event":"onUse","id":"item:leaf_blade.on_use","prompt":"USE LEAF BLADE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:leather_knife","event":"onUse","id":"item:leather_knife.on_use","prompt":"USE LEATHER KNIFE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:leather_whip","event":"onUse","id":"item:leather_whip.on_use","prompt":"USE LEATHER WHIP","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:leek","event":"onUse","id":"item:leek.on_use","prompt":"EAT LEEK","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:leek_seeds","event":"onUse","id":"item.leek-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:long_ash_bow","event":"onUse","id":"item:long_ash_bow.on_use","prompt":"USE LONG ASH BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:long_yew_bow","event":"onUse","id":"item:long_yew_bow.on_use","prompt":"USE LONG YEW BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:mail_cutter","event":"onUse","id":"item:mail_cutter.place","prompt":"LAUNCH CUTTER","triggers":["place"]}),
  Object.freeze({"itemId":"item:mailbox","event":"onUse","id":"item:mailbox.place","prompt":"PLACE MAILBOX","triggers":["place"]}),
  Object.freeze({"itemId":"item:mailbox_blue","event":"onUse","id":"item:mailbox_blue.place","prompt":"PLACE BLUE MAILBOX","triggers":["place"]}),
  Object.freeze({"itemId":"item:mailbox_green","event":"onUse","id":"item:mailbox_green.place","prompt":"PLACE GREEN MAILBOX","triggers":["place"]}),
  Object.freeze({"itemId":"item:mailbox_red","event":"onUse","id":"item:mailbox_red.place","prompt":"PLACE RED MAILBOX","triggers":["place"]}),
  Object.freeze({"itemId":"item:marlow_book","event":"onUse","id":"item:marlow_book.on_use","prompt":"READ","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:mixing_tub","event":"onUse","id":"item:mixing_tub.place","prompt":"PLACE MIXING TUB","triggers":["place"]}),
  Object.freeze({"itemId":"item:moon_dagger","event":"onUse","id":"item:moon_dagger.on_use","prompt":"USE MOON DAGGER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:moon_halberd","event":"onUse","id":"item:moon_halberd.on_use","prompt":"USE MOON HALBERD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:moon_silver_bow","event":"onUse","id":"item:moon_silver_bow.on_use","prompt":"USE MOON SILVER BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:moon_silver_dagger","event":"onUse","id":"item:moon_silver_dagger.on_use","prompt":"USE MOON SILVER DAGGER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:moon_silver_staff","event":"onUse","id":"item:moon_silver_staff.on_use","prompt":"USE MOON SILVER STAFF","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:moonlit_great_sword","event":"onUse","id":"item:moonlit_great_sword.on_use","prompt":"USE MOONLIT GREAT SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:moonwort_seeds","event":"onUse","id":"item.moonwort-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:morning_star","event":"onUse","id":"item:morning_star.on_use","prompt":"USE MORNING STAR","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:moth_bow","event":"onUse","id":"item:moth_bow.on_use","prompt":"USE MOTH BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:nest_box","event":"onUse","id":"item:nest_box.place","prompt":"PLACE NEST BOX","triggers":["place"]}),
  Object.freeze({"itemId":"item:oak_maul","event":"onUse","id":"item:oak_maul.on_use","prompt":"USE BOUND OAK MAUL","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:old_stone_low_wall","event":"onUse","id":"item:old_stone_low_wall.place","prompt":"PLACE LOW OLD STONE WALL","triggers":["place"]}),
  Object.freeze({"itemId":"item:old_stone_wall","event":"onUse","id":"item:old_stone_wall.place","prompt":"PLACE TALL OLD STONE WALL","triggers":["place"]}),
  Object.freeze({"itemId":"item:onion","event":"onUse","id":"item:onion.on_use","prompt":"EAT ONION","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:onion_seeds","event":"onUse","id":"item.onion-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:orchard_sloop","event":"onUse","id":"item:orchard_sloop.place","prompt":"LAUNCH SLOOP","triggers":["place"]}),
  Object.freeze({"itemId":"item:orchard_tea","event":"onUse","id":"item:orchard_tea.on_use","prompt":"DRINK ORCHARD TEA","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:ore_mortar","event":"onUse","id":"item:ore_mortar.place","prompt":"PLACE ORE MORTAR","triggers":["place"]}),
  Object.freeze({"itemId":"item:pantry_lunch","event":"onUse","id":"item:pantry_lunch.on_use","prompt":"EAT PANTRY LUNCH","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:parrying_dagger","event":"onUse","id":"item:parrying_dagger.on_use","prompt":"USE PARRYING DAGGER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:parsley","event":"onUse","id":"item:parsley.on_use","prompt":"EAT PARSLEY","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:parsley_seeds","event":"onUse","id":"item.parsley-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:peach","event":"onUse","id":"item:peach.on_use","prompt":"EAT PEACH","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:peach_seed","event":"onUse","id":"item.peach-seed.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:pear","event":"onUse","id":"item:pear.on_use","prompt":"EAT PEAR","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:pear_seed","event":"onUse","id":"item.pear-seed.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:pick_smith","event":"onUse","id":"item:pick_smith.world_tool","prompt":"USE SMITH'S PICK","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:pick_sun","event":"onUse","id":"item:pick_sun.world_tool","prompt":"USE SUN PICK","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:pickaxe","event":"onUse","id":"item:pickaxe.world_tool","prompt":"USE PICKAXE","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:pitchfork","event":"onUse","id":"item:pitchfork.on_use","prompt":"USE PITCHFORK","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:potato","event":"onUse","id":"item:potato.on_use","prompt":"EAT POTATO","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:potato_seeds","event":"onUse","id":"item.potato-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:preserved_beetroot","event":"onUse","id":"item:preserved_beetroot.on_use","prompt":"EAT PRESERVED BEETROOT","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_cabbage","event":"onUse","id":"item:preserved_cabbage.on_use","prompt":"EAT PRESERVED CABBAGE","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_carrot","event":"onUse","id":"item:preserved_carrot.on_use","prompt":"EAT PRESERVED CARROT","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_corn","event":"onUse","id":"item:preserved_corn.on_use","prompt":"EAT PRESERVED CORN","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_cucumber","event":"onUse","id":"item:preserved_cucumber.on_use","prompt":"EAT PRESERVED CUCUMBER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_garlic","event":"onUse","id":"item:preserved_garlic.on_use","prompt":"EAT PRESERVED GARLIC","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_grape","event":"onUse","id":"item:preserved_grape.on_use","prompt":"EAT PRESERVED GRAPES","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_green_pepper","event":"onUse","id":"item:preserved_green_pepper.on_use","prompt":"EAT PRESERVED GREEN PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_hot_pepper","event":"onUse","id":"item:preserved_hot_pepper.on_use","prompt":"EAT PRESERVED HOT PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_leek","event":"onUse","id":"item:preserved_leek.on_use","prompt":"EAT PRESERVED LEEK","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_onion","event":"onUse","id":"item:preserved_onion.on_use","prompt":"EAT PRESERVED ONION","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_parsley","event":"onUse","id":"item:preserved_parsley.on_use","prompt":"EAT PRESERVED PARSLEY","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_potato","event":"onUse","id":"item:preserved_potato.on_use","prompt":"EAT PRESERVED POTATO","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_pumpkin","event":"onUse","id":"item:preserved_pumpkin.on_use","prompt":"EAT PRESERVED PUMPKIN","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_red_pepper","event":"onUse","id":"item:preserved_red_pepper.on_use","prompt":"EAT PRESERVED RED PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_strawberry","event":"onUse","id":"item:preserved_strawberry.on_use","prompt":"EAT PRESERVED STRAWBERRY","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_sunflower","event":"onUse","id":"item:preserved_sunflower.on_use","prompt":"EAT PRESERVED SUNFLOWER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_tomato","event":"onUse","id":"item:preserved_tomato.on_use","prompt":"EAT PRESERVED TOMATO","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_turnip","event":"onUse","id":"item:preserved_turnip.on_use","prompt":"EAT PRESERVED TURNIP","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_watermelon","event":"onUse","id":"item:preserved_watermelon.on_use","prompt":"EAT PRESERVED WATERMELON","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_wheat","event":"onUse","id":"item:preserved_wheat.on_use","prompt":"EAT PRESERVED WHEAT","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:preserved_yellow_pepper","event":"onUse","id":"item:preserved_yellow_pepper.on_use","prompt":"EAT PRESERVED YELLOW PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:prickly_pear_seeds","event":"onUse","id":"item.prickly-pear-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:pruning_shears","event":"onUse","id":"item:pruning_shears.on_use","prompt":"REPAIR PRUNING SHEARS","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:pry_bar","event":"onUse","id":"item:pry_bar.on_use","prompt":"REPAIR PRY BAR","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:pumpkin","event":"onUse","id":"item:pumpkin.on_use","prompt":"EAT PUMPKIN","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:pumpkin_seeds","event":"onUse","id":"item.pumpkin-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:quarterstaff","event":"onUse","id":"item:quarterstaff.on_use","prompt":"USE ASH QUARTERSTAFF","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:quench_trough","event":"onUse","id":"item:quench_trough.place","prompt":"PLACE QUENCH TROUGH","triggers":["place"]}),
  Object.freeze({"itemId":"item:quern","event":"onUse","id":"item:quern.place","prompt":"PLACE QUERN","triggers":["place"]}),
  Object.freeze({"itemId":"item:ram_hammer","event":"onUse","id":"item:ram_hammer.on_use","prompt":"USE RAM'S HEAD HAMMER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:rapier","event":"onUse","id":"item:rapier.on_use","prompt":"USE RAPIER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:raven_crossbow","event":"onUse","id":"item:raven_crossbow.on_use","prompt":"USE RAVEN CROSSBOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:recurve_bow","event":"onUse","id":"item:recurve_bow.on_use","prompt":"USE RECURVE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:red_pepper","event":"onUse","id":"item:red_pepper.on_use","prompt":"EAT RED PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:red_pepper_seeds","event":"onUse","id":"item.red-pepper-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:red_vine_cutting","event":"onUse","id":"item.red-vine-cutting.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:rice_seeds","event":"onUse","id":"item.rice-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:rider_bow","event":"onUse","id":"item:rider_bow.on_use","prompt":"USE RIDER'S BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:rod_reel","event":"onUse","id":"item:rod_reel.on_use","prompt":"FISH","triggers":["useWith","useAt"]}),
  Object.freeze({"itemId":"item:rye_seeds","event":"onUse","id":"item.rye-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:sabre","event":"onUse","id":"item:sabre.on_use","prompt":"USE SABRE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:saddlers_bench","event":"onUse","id":"item:saddlers_bench.place","prompt":"PLACE SADDLER'S BENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:saffron_seeds","event":"onUse","id":"item.saffron-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:sawbench","event":"onUse","id":"item:sawbench.place","prompt":"PLACE SAWBENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:scaled_axe","event":"onUse","id":"item:scaled_axe.on_use","prompt":"USE SCALED AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:scaled_bow","event":"onUse","id":"item:scaled_bow.on_use","prompt":"USE SCALED BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:scaled_great_axe","event":"onUse","id":"item:scaled_great_axe.on_use","prompt":"USE SCALED GREAT AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:scaled_halberd","event":"onUse","id":"item:scaled_halberd.on_use","prompt":"USE SCALED HALBERD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:scaled_whip","event":"onUse","id":"item:scaled_whip.on_use","prompt":"USE SCALED WHIP","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:scythe","event":"onUse","id":"item:scythe.on_use","prompt":"USE SCYTHE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:serpent_staff","event":"onUse","id":"item:serpent_staff.on_use","prompt":"USE SERPENT STAFF","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:shed","event":"onUse","id":"item:shed.place","prompt":"PLACE ESTATE SHED","triggers":["place"]}),
  Object.freeze({"itemId":"item:sheep_shears","event":"onUse","id":"item:sheep_shears.on_use","prompt":"REPAIR SHEEP SHEARS","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:short_sword","event":"onUse","id":"item:short_sword.on_use","prompt":"USE BRONZE SHORT SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:shovel","event":"onUse","id":"item:shovel.on_use","prompt":"USE SHOVEL","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:shovel_round","event":"onUse","id":"item:shovel_round.on_use","prompt":"USE ROUND SHOVEL","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:sickle","event":"onUse","id":"item:sickle.on_use","prompt":"USE SICKLE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:sieve","event":"onUse","id":"item:sieve.place","prompt":"PLACE SIEVE","triggers":["place"]}),
  Object.freeze({"itemId":"item:sign","event":"onUse","id":"item:sign.place","prompt":"PLACE SIGN","triggers":["place"]}),
  Object.freeze({"itemId":"item:silo","event":"onUse","id":"item:silo.place","prompt":"PLACE SILO","triggers":["place"]}),
  Object.freeze({"itemId":"item:silver_axe","event":"onUse","id":"item:silver_axe.world_tool","prompt":"USE SILVER AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:silver_bow","event":"onUse","id":"item:silver_bow.on_use","prompt":"USE BOW","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:silver_hoe","event":"onUse","id":"item:silver_hoe.on_use","prompt":"USE SILVER HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:silver_knife_belt","event":"onUse","id":"item:silver_knife_belt.on_use","prompt":"USE SILVER THROWING KNIVES","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:silver_pickaxe","event":"onUse","id":"item:silver_pickaxe.world_tool","prompt":"USE SILVER PICKAXE","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:silver_shovel","event":"onUse","id":"item:silver_shovel.on_use","prompt":"USE SHOVEL","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:silver_sword","event":"onUse","id":"item:silver_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:sling","event":"onUse","id":"item:sling.on_use","prompt":"USE SLING","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:smallsword","event":"onUse","id":"item:smallsword.on_use","prompt":"USE SMALLSWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:spade_tulip","event":"onUse","id":"item:spade_tulip.on_use","prompt":"USE TULIP SPADE","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:spell_book","event":"onUse","id":"item:spell_book.repair_at_anvil","prompt":"REPAIR SPELL BOOK","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:spinning_wheel","event":"onUse","id":"item:spinning_wheel.place","prompt":"PLACE SPINNING WHEEL","triggers":["place"]}),
  Object.freeze({"itemId":"item:sprinkler","event":"onUse","id":"item:sprinkler.place","prompt":"PLACE SPRINKLER","triggers":["place"]}),
  Object.freeze({"itemId":"item:staff_brazier","event":"onUse","id":"item:staff_brazier.repair_at_anvil","prompt":"REPAIR BRAZIER STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:staff_crook","event":"onUse","id":"item:staff_crook.repair_at_anvil","prompt":"REPAIR SHEPHERD'S CROOK","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:staff_crystal","event":"onUse","id":"item:staff_crystal.repair_at_anvil","prompt":"REPAIR CRYSTAL STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:staff_orb","event":"onUse","id":"item:staff_orb.repair_at_anvil","prompt":"REPAIR ORB STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:staff_ringed","event":"onUse","id":"item:staff_ringed.repair_at_anvil","prompt":"REPAIR RINGED STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:staff_star","event":"onUse","id":"item:staff_star.repair_at_anvil","prompt":"REPAIR STAR STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:staff_storm","event":"onUse","id":"item:staff_storm.repair_at_anvil","prompt":"REPAIR STORM STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:staff_winged","event":"onUse","id":"item:staff_winged.repair_at_anvil","prompt":"REPAIR WINGED STAFF","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:standing_torch","event":"onUse","id":"item:standing_torch.place","prompt":"PLACE STANDING TORCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:star_daggers","event":"onUse","id":"item:star_daggers.on_use","prompt":"USE STAR DAGGERS","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:star_knife_belt","event":"onUse","id":"item:star_knife_belt.on_use","prompt":"USE STAR THROWING KNIVES","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:steam_box","event":"onUse","id":"item:steam_box.place","prompt":"PLACE STEAM BOX","triggers":["place"]}),
  Object.freeze({"itemId":"item:steel_axe","event":"onUse","id":"item:steel_axe.world_tool","prompt":"USE STEEL AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:steel_daggers","event":"onUse","id":"item:steel_daggers.on_use","prompt":"USE STEEL DAGGERS","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:steel_spear","event":"onUse","id":"item:steel_spear.on_use","prompt":"USE LONG STEEL SPEAR","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:stiletto","event":"onUse","id":"item:stiletto.on_use","prompt":"USE STILETTO","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:stone_axe","event":"onUse","id":"item:stone_axe.world_tool","prompt":"USE STONE AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:stone_hoe","event":"onUse","id":"item:stone_hoe.on_use","prompt":"USE STONE HOE","triggers":["secondary","useWith","place"]}),
  Object.freeze({"itemId":"item:stone_pickaxe","event":"onUse","id":"item:stone_pickaxe.world_tool","prompt":"USE STONE PICKAXE","triggers":["secondary","useWith","useAt"]}),
  Object.freeze({"itemId":"item:stone_shovel","event":"onUse","id":"item:stone_shovel.on_use","prompt":"USE SHOVEL","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:stone_sword","event":"onUse","id":"item:stone_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:storm_glass_daggers","event":"onUse","id":"item:storm_glass_daggers.on_use","prompt":"USE STORM GLASS DAGGERS","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:storm_glass_knife_belt","event":"onUse","id":"item:storm_glass_knife_belt.on_use","prompt":"USE STORM GLASS THROWING KNIVES","triggers":["useWith","aimedUse"]}),
  Object.freeze({"itemId":"item:storm_glass_rapier","event":"onUse","id":"item:storm_glass_rapier.on_use","prompt":"USE STORM GLASS RAPIER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:storm_glass_spear","event":"onUse","id":"item:storm_glass_spear.on_use","prompt":"USE STORM GLASS SPEAR","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:storm_glass_sword","event":"onUse","id":"item:storm_glass_sword.on_use","prompt":"USE STORM GLASS SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:storm_pole","event":"onUse","id":"item:storm_pole.on_use","prompt":"USE STORM POLE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:strawberry","event":"onUse","id":"item:strawberry.on_use","prompt":"EAT STRAWBERRY","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:strawberry_seeds","event":"onUse","id":"item.strawberry-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:sun_mace","event":"onUse","id":"item:sun_mace.on_use","prompt":"USE SUN MACE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:sunflower_seeds","event":"onUse","id":"item.sunflower-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:sword","event":"onUse","id":"item:sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:tailors_table","event":"onUse","id":"item:tailors_table.place","prompt":"PLACE TAILOR'S TABLE","triggers":["place"]}),
  Object.freeze({"itemId":"item:tanning_vat","event":"onUse","id":"item:tanning_vat.place","prompt":"PLACE TANNING VAT","triggers":["place"]}),
  Object.freeze({"itemId":"item:thunder_hammer","event":"onUse","id":"item:thunder_hammer.on_use","prompt":"USE THUNDER HAMMER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:tomahawk","event":"onUse","id":"item:tomahawk.on_use","prompt":"USE TOMAHAWK","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:tomato","event":"onUse","id":"item:tomato.on_use","prompt":"EAT TOMATO","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:tomato_seeds","event":"onUse","id":"item.tomato-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:torch","event":"onUse","id":"item:torch.equipment_use","prompt":"TOGGLE TORCH","triggers":["equipmentUse","worldItemUse"]}),
  Object.freeze({"itemId":"item:torch_cage","event":"onUse","id":"item:torch_cage.equipment_use","prompt":"TOGGLE CAGE TORCH","triggers":["equipmentUse","worldItemUse"]}),
  Object.freeze({"itemId":"item:trading_ketch","event":"onUse","id":"item:trading_ketch.place","prompt":"LAUNCH KETCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:treading_tub","event":"onUse","id":"item:treading_tub.place","prompt":"PLACE TREADING TUB","triggers":["place"]}),
  Object.freeze({"itemId":"item:treadle_lathe","event":"onUse","id":"item:treadle_lathe.place","prompt":"PLACE TREADLE LATHE","triggers":["place"]}),
  Object.freeze({"itemId":"item:trident","event":"onUse","id":"item:trident.on_use","prompt":"USE TRIDENT","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:turnip","event":"onUse","id":"item:turnip.on_use","prompt":"EAT TURNIP","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:turnip_seeds","event":"onUse","id":"item.turnip-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:union_sign","event":"onUse","id":"item:union_sign.place","prompt":"PLACE UNION SIGN","triggers":["place"]}),
  Object.freeze({"itemId":"item:valerian_seeds","event":"onUse","id":"item.valerian-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:wand_bone","event":"onUse","id":"item:wand_bone.repair_at_anvil","prompt":"REPAIR BONE WAND","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:wand_crystal","event":"onUse","id":"item:wand_crystal.repair_at_anvil","prompt":"REPAIR CRYSTAL WAND","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:wand_ember","event":"onUse","id":"item:wand_ember.repair_at_anvil","prompt":"REPAIR EMBER WAND","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:wand_moon","event":"onUse","id":"item:wand_moon.repair_at_anvil","prompt":"REPAIR MOON WAND","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:wand_spiral","event":"onUse","id":"item:wand_spiral.repair_at_anvil","prompt":"REPAIR SPIRAL WAND","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:wand_star","event":"onUse","id":"item:wand_star.repair_at_anvil","prompt":"REPAIR STAR WAND","triggers":["useWith"]}),
  Object.freeze({"itemId":"item:war_bill","event":"onUse","id":"item:war_bill.on_use","prompt":"USE GILDED WAR BILL","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:war_hammer","event":"onUse","id":"item:war_hammer.on_use","prompt":"USE WAR HAMMER","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:watering_can","event":"onUse","id":"item:watering_can.on_use","prompt":"WATER","triggers":["useWith","place"]}),
  Object.freeze({"itemId":"item:watermelon","event":"onUse","id":"item:watermelon.on_use","prompt":"EAT WATERMELON","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:watermelon_seeds","event":"onUse","id":"item.watermelon-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:wheat_seeds","event":"onUse","id":"item.wheat-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:white_vine_cutting","event":"onUse","id":"item.white-vine-cutting.on-use","prompt":"PLANT SEEDS","triggers":["place"]}),
  Object.freeze({"itemId":"item:winged_axe","event":"onUse","id":"item:winged_axe.on_use","prompt":"USE WINGED AXE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:winged_mace","event":"onUse","id":"item:winged_mace.on_use","prompt":"USE WINGED MACE","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:wooden_sword","event":"onUse","id":"item:wooden_sword.on_use","prompt":"USE SWORD","triggers":["secondary","useWith"]}),
  Object.freeze({"itemId":"item:workbench","event":"onUse","id":"item:workbench.place","prompt":"PLACE WORKBENCH","triggers":["place"]}),
  Object.freeze({"itemId":"item:yellow_pepper","event":"onUse","id":"item:yellow_pepper.on_use","prompt":"EAT YELLOW PEPPER","triggers":["secondary"]}),
  Object.freeze({"itemId":"item:yellow_pepper_seeds","event":"onUse","id":"item.yellow-pepper-seeds.on-use","prompt":"PLANT SEEDS","triggers":["place"]})
] as const);
