// The farm plan: ten steps for one protocol, shared by the Node model and the dashboard.
//
// Every step is one string that opens with "[D{n} · ${cost} · {time} · {tx} tx]": the day the step
// falls on, what it costs, how long it takes, and how many transactions it needs. Step 10 is the
// ledger: it totals the capital, the gas, the active time and the transaction count of the whole plan.
// Nothing here reads the network and no protocol name is ever special-cased: the plan follows only
// from the protocol's own record (category, chains, TVL, age, 7-day change).

/** A whole-dollar figure with no trailing zeros: 9 stays "9", 1.25 stays "1.25". */
export function money(n) {
  return String(Math.round(n * 100) / 100);
}

/** The first chain a protocol names, or a neutral phrase. */
export function chainOf(protocol) {
  return protocol.chains.length > 0 ? protocol.chains[0] : 'its main chain';
}

/** The gas one transaction costs on a chain, in whole US dollars. */
export function gasPerTx(chain) {
  if (chain === 'Ethereum') return 9;
  if (chain === 'Arbitrum' || chain === 'Optimism' || chain === 'Base') return 1.25;
  if (chain === 'Solana') return 0.05;
  return 3;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
export function capitalFor(protocol) {
  if (protocol.tvl_usd >= 5_000_000_000) return 250;
  if (protocol.tvl_usd >= 1_000_000_000) return 150;
  if (protocol.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
export function holdDaysFor(ageDays) {
  if (ageDays === null || ageDays === undefined) return 30;
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

/** The protocol's family, from its category, in a fixed order: the first match wins. */
export function familyOf(protocol) {
  const c = (protocol.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'liquidity';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative')) return 'perpetuals';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('curator') || c.includes('allocator')) return 'vault';
  if (c.includes('stable')) return 'stablecoin';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('insurance')) return 'insurance';
  return 'deposit';
}

/** The setup action for a family, in words a farmer can follow. */
function actionFor(protocol, capital, chain) {
  const name = protocol.name;
  switch (familyOf(protocol)) {
    case 'lending':
      return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
    case 'liquidity':
      return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
    case 'bridge':
      return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
    case 'staking':
      return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
    case 'perpetuals':
      return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
    case 'prediction':
      return `Fund $${capital} with USDC and place one market position on ${name}.`;
    case 'vault':
      return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
    case 'stablecoin':
      return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
    case 'rwa':
      return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
    case 'insurance':
      return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
    default:
      return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  }
}

/** The weekly action's advice, in three bands of the protocol's own 7-day TVL change. */
export function weeklyAdvice(protocol, capital) {
  const g = protocol.change_7d;
  if (g === null || g === undefined) {
    return `Its 7-day TVL change is unreported, so add no new funds this week: just repeat the qualifying action, check the balance, and log the transaction.`;
  }
  if (g > 5) {
    return `Its TVL is up ${g}% over 7 days, so a small top-up of up to $${Math.round(capital / 5)} is defensible; otherwise repeat the qualifying action and log the transaction.`;
  }
  if (g < -5) {
    return `Its TVL is down ${Math.abs(g)}% over 7 days, so add no new funds this week: repeat the qualifying action only, and log the transaction.`;
  }
  return `Its TVL is roughly flat (${g}% over 7 days), so hold the position, repeat the qualifying action, and log the transaction.`;
}

/** One step's header: day, cost, time and transactions, in that order. */
function head(day, cost, time, tx) {
  return `[D${day} · $${money(cost)} · ${time} · ${tx} tx]`;
}

/**
 * A protocol's farm plan: ten steps, each an action with its day, cost, time and transaction count.
 * The ledger step totals the plan: 2 setup transactions plus one a week for the hold, every
 * transaction at the protocol's main-chain gas price.
 */
export function farmSteps(protocol, ageDays, change7d) {
  const chain = chainOf(protocol);
  const gas = gasPerTx(chain);
  const capital = capitalFor(protocol);
  const hold = holdDaysFor(ageDays);
  const mid = Math.max(8, Math.ceil(hold / 2));
  const weeks = Math.ceil(hold / 7);
  const txTotal = 2 + weeks;
  const gasTotal = txTotal * gas;
  const activeMinutes = 5 + 15 + 20 + 10 + 10 + 10 + 10 + 10 + 10 + 5;
  const record = { ...protocol, change_7d: change7d === undefined ? protocol.change_7d : change7d };
  const steps = [
    `${head(1, 0, '5 min', 0)} Use a fresh wallet that holds only the funds you plan to farm with ${protocol.name}, and keep its seed phrase offline.`,
    `${head(2, gas, '15 min', 1)} Buy $${capital} of USDC on ${chain} and send it to the fresh wallet, so the farm position starts from one clean address.`,
    `${head(3, capital, '20 min', 1)} ${actionFor(record, capital, chain)}`,
    `${head(7, gas, '10 min', 1)} Start the weekly cadence. ${weeklyAdvice(record, capital)}`,
    `${head(14, gas, '10 min', 1)} Second weekly check-in. ${weeklyAdvice(record, capital)}`,
    `${head(mid, 0, '10 min', 0)} Mid-hold review, day ${mid} of ${hold}: confirm the position is still open on ${chain}, the balance matches the farm log, and no new claim page has appeared.`,
    `${head(Math.max(15, hold - 7), gas, '10 min', 1)} Last weekly action before the hold ends. ${weeklyAdvice(record, capital)}`,
    `${head(hold, gas, '10 min', 1)} Claim day: open ${protocol.name}'s own points or rewards page from the link it publishes, and claim only there; never pay a third party to claim for you.`,
    `${head(hold + 1, 0, '10 min', 0)} Decide: extend the hold for another ${hold} days if the position still earns points, or unwind it in one exit transaction at $${money(gas)} of gas on ${chain}.`,
    `${head(hold + 1, gasTotal, `${activeMinutes} min`, txTotal)} Ledger for ${protocol.name}: $${capital} of capital held ${hold} days, ${txTotal} transactions (2 to set up plus 1 a week for ${weeks} weeks) at $${money(gas)} of gas on ${chain} totalling $${money(gasTotal)}, ${activeMinutes} minutes of active time across ${hold + 1} days.`,
  ];
  return steps.map((s) => {
    const t = s.trim();
    if (t.length > 600) return `${t.slice(0, 596)}...`;
    return t;
  });
}
