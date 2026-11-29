// The single farm-plan implementation for token-radar-01.
//
// Shared by the Node program (lib/model.ts imports it as a module) and by the dashboard
// page (loaded as a plain script before app.js, as window.FARM), so the board and the page can never
// disagree about a protocol's plan. Every step is derived from the
// protocol's own record -- its category, its chains, its TVL and its age --
// never from a hand-written list of protocol names.
//
// Each step is one string in the shape
//   "<action> Cost: <cost>. Time: <time>."
// trimmed to 20..600 characters. The plan says a protocol "records no
// token", never that it has none, and it never invents a TVL or names a
// token for the protocol.

/** Capital for one farm position, from the protocol's own TVL. */
function capitalFor(tvlUsd) {
  if (tvlUsd >= 5_000_000_000) return 250;
  if (tvlUsd >= 1_000_000_000) return 150;
  if (tvlUsd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age in days (null = unknown). */
function holdDaysFor(ageDays) {
  if (ageDays === null || ageDays === undefined) return 30;
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

/** What one transaction on this chain costs, in the plan's own words. */
function gasNote(chain) {
  if (chain === 'Ethereum') return 'about $6-12 of gas';
  if (chain === 'Arbitrum' || chain === 'Optimism' || chain === 'Base') return 'about $0.50-2 of gas';
  if (chain === 'Solana') return 'a few cents of SOL';
  return 'a few dollars of gas';
}

/**
 * The category's one action: what the reader actually does with the
 * capital on the protocol's first chain. Families are matched by exact
 * category first, then by a distinctive word, so a Yield Aggregator is
 * never mistaken for a plain Yield pool and a Liquid Restaking pool is
 * never mistaken for plain staking.
 */
function actionFor(category, name, chain, capital) {
  const c = (category ?? '').toLowerCase();
  if (c === 'lending' || c === 'cdp' || c === 'cdp manager' || c === 'uncollateralized lending'
    || c === 'collateral management' || c === 'collateral markets') {
    return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and keep both positions open`;
  }
  if (c === 'yield aggregator' || c === 'farm' || c === 'leveraged farming') {
    return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and hold the vault shares`;
  }
  if (c === 'dexs' || c === 'yield') {
    return `Provide $${capital} of liquidity to ${name} on ${chain} in its main pool and keep the position open`;
  }
  if (c === 'bridge' || c === 'cross chain bridge' || c === 'canonical bridge') {
    return `Bridge $${capital} of USDC through ${name} onto ${chain} and use the bridged funds in its app`;
  }
  if (c === 'liquid staking' || c === 'liquid restaking' || c === 'restaking'
    || c === 'staking pool' || c === 'restaked btc') {
    return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token`;
  }
  if (c === 'derivatives' || c === 'basis trading' || c === 'interest rate derivatives'
    || c === 'options' || c === 'options vault') {
    return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged position`;
  }
  if (c === 'prediction market') {
    return `Fund $${capital} on ${name} on ${chain} and place one position in an active market`;
  }
  if (c === 'rwa') {
    return `Mint $${capital} of the yield-bearing asset ${name} issues on ${chain} and hold it`;
  }
  if (c === 'risk curators') {
    return `Deposit $${capital} into a curated ${name} vault on ${chain} and keep the vault shares`;
  }
  if (c === 'onchain capital allocator') {
    return `Allocate $${capital} through a ${name} vault on ${chain} and keep the allocation open`;
  }
  if (c === 'liquidity manager') {
    return `Deposit $${capital} into a managed liquidity position run by ${name} on ${chain}`;
  }
  if (c === 'launchpad') {
    return `Commit $${capital} to a launch allocation through ${name} on ${chain} and follow its vesting schedule`;
  }
  if (c === 'stablecoin issuer' || c === 'algo-stables'
    || c === 'dual-token stablecoin' || c === 'stablecoin wrapper') {
    return `Mint or deposit $${capital} of the stable asset ${name} issues on ${chain} and hold it`;
  }
  if (c === 'insurance') {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active`;
  }
  if (c === 'synthetics') {
    return `Deposit $${capital} of collateral on ${name} on ${chain} and mint a small synthetic position`;
  }
  if (c === 'payments' || c === 'crypto card issuer') {
    return `Fund $${capital} into your ${name} payments balance on ${chain} and make one real payment with it`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open`;
}

/** How funds get onto the protocol's first chain. */
function fundingStep(chain, capital) {
  if (chain === 'Ethereum') {
    return {
      text: `Buy $${capital} of USDC on an exchange you already use, then withdraw it to your fresh wallet on Ethereum`,
      cost: 'the exchange withdrawal fee, plus about $6-12 of gas',
      time: '20 minutes',
    };
  }
  if (chain === 'Solana') {
    return {
      text: `Buy $${capital} of USDC and a little SOL for fees on an exchange you already use, then withdraw both to your fresh wallet on Solana`,
      cost: 'the exchange withdrawal fee, plus a few cents of SOL',
      time: '20 minutes',
    };
  }
  return {
    text: `Bridge $${capital} of USDC from Ethereum to ${chain} with a bridge you already trust, sending it to your fresh wallet`,
    cost: 'the bridge fee, plus a few dollars of gas',
    time: '20 minutes',
  };
}

/** One step as its final string, kept inside the 20..600 character gate. */
function formatStep(step) {
  let text = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (text.length > 600) {
    const suffix = ` Cost: ${step.cost}. Time: ${step.time}.`;
    const keep = Math.max(20, 600 - suffix.length - 3);
    text = `${step.text.slice(0, keep).trimEnd()}...${suffix}`;
  }
  if (text.length < 20) text = `${text} Keep the position open and check the protocol's own page.`;
  return text.trim();
}

/**
 * Seven farm steps for one protocol.
 * p = { name, category, chains, tvl_usd, age_days (number|null) }.
 */
function farmSteps(p) {
  const name = p.name;
  const chain = Array.isArray(p.chains) && p.chains.length > 0 ? p.chains[0] : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(p.age_days);
  const gas = gasNote(chain);
  const funding = fundingStep(chain, capital);
  const steps = [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and write its seed phrase on paper and keep it offline',
      cost: 'nothing to set up',
      time: '5 minutes',
    },
    {
      text: `${actionFor(p.category, name, chain, capital)}.`,
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    funding,
    {
      text: 'Make one qualifying action each week, such as a deposit, a swap, a borrow or a vote in the protocol',
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: 'Before you withdraw, open the protocol\'s own published points or rewards link and claim only from that link, and never pay to claim',
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it cleanly',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
  return steps.map(formatStep);
}

if (typeof window !== 'undefined') {
  window.FARM = { farmSteps };
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { farmSteps };
}
