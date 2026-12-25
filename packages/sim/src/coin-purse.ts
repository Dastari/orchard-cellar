export const BRONZE_PER_SILVER = 100n;
export const SILVER_PER_GOLD = 100n;
export const BRONZE_PER_GOLD = BRONZE_PER_SILVER * SILVER_PER_GOLD;

export interface CoinPurse {
  readonly gold: bigint;
  readonly silver: number;
  readonly bronze: number;
}

export function coinPurseFromBronze(balanceBronze: bigint): CoinPurse {
  const safe = balanceBronze < 0n ? 0n : balanceBronze;
  const gold = safe / BRONZE_PER_GOLD;
  const afterGold = safe % BRONZE_PER_GOLD;
  return {
    gold,
    silver: Number(afterGold / BRONZE_PER_SILVER),
    bronze: Number(afterGold % BRONZE_PER_SILVER),
  };
}

export function bronzeFromCoinPurse(purse: CoinPurse): bigint {
  if (purse.gold < 0n || !Number.isSafeInteger(purse.silver) || purse.silver < 0 || purse.silver >= Number(SILVER_PER_GOLD)
    || !Number.isSafeInteger(purse.bronze) || purse.bronze < 0 || purse.bronze >= Number(BRONZE_PER_SILVER)) {
    throw new Error('invalid_coin_purse');
  }
  return purse.gold * BRONZE_PER_GOLD + BigInt(purse.silver) * BRONZE_PER_SILVER + BigInt(purse.bronze);
}
