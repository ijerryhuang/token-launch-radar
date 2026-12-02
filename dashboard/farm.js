// A protocol's farm plan: eight steps, each an action with a cost and a time.
//
// The plan is derived from the protocol's own record (category, chains, TVL, age, 7-day TVL change),
// never from a hand-written list of names, and never invents a TVL or a token name: every protocol
// on the board records no token, so the plan watches the protocol's own points page for a claim
// instead of naming anything to claim.
//
// Gas is one number everywhere in the plan, per chain: ETH $9, L2 $1.25, Solana $0.05, anything
// else $3 a transaction. The weekly step's gas and the final ledger step's total gas use that same
// figure, so the two never disagree (an earlier version wrote a flat "about $2 of gas a week"
// in the weekly step while the ledger totalled a different per-chain figure).
//
// One module for both sides: Node imports it through module.exports, the dashboard page reads it
// off window.FARM. No imports, no network, no state.

(function (root) {
  'use strict';

  /**
   * A farm step: the action, what it costs, and how long it takes.
   * @typedef {{ text: string, cost: string, time: string }} FarmStep
   */

  /** The first chain a protocol names, or a neutral phrase. */
  function chainOf(p) {
    return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain';
  }

  /** How much capital one farm position needs, from the protocol's own TVL. */
  function capitalFor(p) {
    if (p.tvl_usd >= 5000000000) return 250;
    if (p.tvl_usd >= 1000000000) return 150;
    if (p.tvl_usd >= 100000000) return 100;
    return 50;
  }

  /** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }

  /** One transaction's gas in dollars on a chain: the plan's single gas figure. */
  function gasPerTx(chain) {
    if (chain === 'Ethereum') return 9;
    if (chain === 'Arbitrum' || chain === 'Optimism' || chain === 'Base') return 1.25;
    if (chain === 'Solana') return 0.05;
    return 3;
  }

  /** A dollar amount without trailing zeroes: 45, 12.5, 0.45. */
  function money(n) {
    return String(Math.round(n * 100) / 100);
  }

  /** The gas note for one transaction on a chain, in the same dollars the ledger totals. */
  function gasNoteFor(chain) {
    return 'about $' + money(gasPerTx(chain)) + ' of gas on ' + chain;
  }

  /**
   * The protocol's family, from its category: one word the setup action and the weekly action both
   * follow, so the two steps never disagree about what the protocol is.
   */
  function familyOf(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'lending';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0) return 'vault';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0) return 'liquidity';
    if (c.indexOf('bridge') >= 0) return 'bridge';
    if (c.indexOf('liquid staking') >= 0 || c.indexOf('restak') >= 0 || c.indexOf('staking') >= 0) return 'staking';
    if (c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0 || c.indexOf('option') >= 0) return 'derivatives';
    if (c.indexOf('prediction') >= 0) return 'prediction';
    if (c.indexOf('rwa') >= 0) return 'rwa';
    if (c.indexOf('curator') >= 0) return 'curator';
    if (c.indexOf('allocator') >= 0) return 'allocator';
    if (c.indexOf('liquidity manager') >= 0) return 'liquidity-manager';
    if (c.indexOf('launchpad') >= 0) return 'launchpad';
    if (c.indexOf('stable') >= 0) return 'stablecoin';
    if (c.indexOf('insurance') >= 0) return 'insurance';
    if (c.indexOf('synthetic') >= 0) return 'synthetics';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'payments';
    return 'default';
  }

  /** The category's one setup action, in the words a farmer can follow. */
  function actionFor(p, capital, chain) {
    var name = p.name;
    var family = familyOf(p);
    if (family === 'lending') return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', then borrow a small amount against it and keep both sides open.';
    if (family === 'vault') return 'Deposit $' + capital + ' of USDC into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (family === 'liquidity') return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (family === 'bridge') return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (family === 'staking') return 'Stake $' + capital + " of the chain's staking asset through " + name + ' on ' + chain + ' and keep the receipt.';
    if (family === 'derivatives') return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (family === 'prediction') return 'Fund $' + capital + ' and place one market position on ' + name + ' on ' + chain + '.';
    if (family === 'rwa') return 'Mint $' + capital + ' of the protocol\'s yield asset on ' + chain + ' and hold it.';
    if (family === 'curator') return 'Deposit $' + capital + ' into a curated ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (family === 'allocator') return 'Allocate $' + capital + ' through ' + name + ' on ' + chain + ' and keep the allocation open.';
    if (family === 'liquidity-manager') return 'Deposit $' + capital + ' into a managed ' + name + ' position on ' + chain + ' and keep it open.';
    if (family === 'launchpad') return 'Take part in a ' + name + ' launch on ' + chain + ' with $' + capital + ' and keep the allocation.';
    if (family === 'stablecoin') return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (family === 'insurance') return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (family === 'synthetics') return 'Deposit $' + capital + ' of collateral on ' + name + ' and mint a small synthetic position on ' + chain + '.';
    if (family === 'payments') return 'Top up $' + capital + ' on ' + name + ' and make one real payment with it.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }

  /**
   * The weekly action, by family, with the 7-day TVL trend's say on new funds: a rising TVL allows
   * a small top-up, a falling one means holding the position without adding funds, and anything else
   * stays neutral.
   */
  function weeklyFor(p, change7d) {
    var name = p.name;
    var family = familyOf(p);
    var action;
    if (family === 'lending') action = 'Repay a little of the borrow on ' + name + ', then supply it back, and record the transaction.';
    else if (family === 'liquidity') action = 'Check the ' + name + " position's range and rebalance only if it has drifted out of range.";
    else if (family === 'vault') action = 'Compound the ' + name + ' vault: claim any rewards and deposit them back into the vault.';
    else if (family === 'rwa' || family === 'stablecoin') action = 'Check the balance on ' + name + ' and mint or redeem a small amount to keep the position active.';
    else if (family === 'bridge') action = 'Bridge a small amount back across ' + name + ' to keep the route active.';
    else if (family === 'derivatives') action = 'Roll the hedge on ' + name + ': close the expiring leg and open a fresh small one.';
    else if (family === 'staking') action = 'Check the receipt balance on ' + name + ' and add a small top-up if the position is still open.';
    else if (family === 'prediction') action = 'Settle any finished position on ' + name + ', or open one new small position.';
    else if (family === 'launchpad') action = "Check " + name + "'s launch schedule for the next issuance date.";
    else if (family === 'insurance') action = 'Check the ' + name + " policy's renewal date and keep the cover in force.";
    else if (family === 'payments') action = 'Make one real payment with ' + name + ' so the account stays active.';
    else action = 'Do one qualifying action on ' + name + ' this week, such as a deposit, a borrow, a swap or a vote.';
    if (typeof change7d === 'number' && Number.isFinite(change7d)) {
      if (change7d > 10) action += ' TVL is rising, so a small top-up is reasonable.';
      else if (change7d < -15) action += ' TVL is falling, so add no new funds and just keep the position active.';
    }
    return action;
  }

  /** How to get funds onto the protocol's first chain. */
  function onRampFor(chain) {
    if (chain === 'Ethereum') return 'Buy USDC on an exchange and withdraw it to the fresh wallet on Ethereum.';
    if (chain === 'Solana') return 'Buy USDC and a little SOL on an exchange and withdraw both to the fresh wallet on Solana.';
    return 'Bridge USDC from Ethereum to ' + chain + ' for the fresh wallet.';
  }

  /** What getting funds onto the chain costs. */
  function onRampCostFor(chain) {
    if (chain === 'Ethereum' || chain === 'Solana') return 'the withdrawal fee, plus gas';
    return 'the bridge fee, plus gas';
  }

  /**
   * A step as one string: its action, then its cost and time, within the gate's 20..600 characters.
   * A step past 600 characters is cut in its action, keeping the cost and time suffix whole; a step
   * under 20 characters gains a sentence.
   */
  function stepText(step) {
    var suffix = ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    var text = step.text;
    if (text.length + suffix.length > 600) {
      var keep = 600 - suffix.length - 3;
      text = keep > 0 ? text.slice(0, keep) + '...' : text;
    }
    var s = text + suffix;
    if (s.length > 600) s = s.slice(0, 597) + '...';
    if (s.length < 20) s = s + ' Hold the position and check the protocol\'s own page.';
    return s;
  }

  /**
   * A protocol's farm plan: eight steps, each an action with a cost and a time, as one string per
   * step ("<action> Cost: <cost>. Time: <time>."). The plan is derived from the protocol's own
   * record (category, chains, TVL, age, 7-day TVL change), never from a hand-written list of names.
   *
   * Gas: every step that spends gas prices one transaction at gasPerTx(chain), and the final
   * ledger step totals (setup + on-ramp + one transaction per week of the hold) at that same
   * figure, so the weekly step and the ledger always agree.
   *
   * @param {object} p the protocol's snapshot entry (or a board row: slug, name, category, chains,
   *   tvl_usd, change_7d, age_days are what the plan reads)
   * @param {number|null} [age] the protocol's age in days; when omitted, the record's age_days is
   *   used when it carries one, else the age is unknown
   * @param {number|null} [change7d] the protocol's 7-day TVL change in per cent; when omitted, the
   *   record's change_7d is used
   * @returns {string[]} the eight steps, in order
   */
  function farmSteps(p, age, change7d) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var ageDays = age;
    if (ageDays === undefined || ageDays === null) {
      ageDays = typeof p.age_days === 'number' ? p.age_days : null;
    }
    var hold = holdDaysFor(ageDays);
    var category = p.category === null || p.category === undefined ? null : p.category;
    var claimText = category === null
      ? 'Before you withdraw, open ' + p.name + "'s own points page on " + chain + ' and claim only from the official link it publishes. The protocol records no token yet, so never pay to claim.'
      : 'Before you withdraw, open ' + p.name + "'s own points page for its " + category + ' program on ' + chain + ' and claim only from the official link it publishes. The protocol records no token yet, so never pay to claim.';
    var weekly = Math.ceil(hold / 7);
    var txs = 1 + 1 + weekly;
    var perTx = gasPerTx(chain);
    var totalGas = txs * perTx;
    var steps = [
      {
        text: 'Use a fresh wallet that holds only the funds you plan to farm, and write its seed phrase on paper and keep it offline.',
        cost: 'nothing to set up',
        time: '5 minutes',
      },
      {
        text: actionFor(p, capital, chain),
        cost: '$' + capital + ' of capital and ' + gasNoteFor(chain),
        time: '15 minutes to set up',
      },
      {
        text: onRampFor(chain),
        cost: onRampCostFor(chain),
        time: '20 minutes',
      },
      {
        text: weeklyFor(p, change7d === undefined ? (typeof p.change_7d === 'number' ? p.change_7d : null) : change7d),
        cost: 'about $' + money(perTx) + ' of gas a week',
        time: '10 minutes a week',
      },
      {
        text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.',
        cost: 'the $' + capital + ' stays in the position',
        time: hold + ' days',
      },
      {
        text: claimText,
        cost: 'no fee to check, and never pay to claim',
        time: '10 minutes',
      },
      {
        text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.',
        cost: 'nothing but the log',
        time: '5 minutes',
      },
      {
        text: 'Plan total: about $' + capital + ' of capital (stays in the position) plus about $' + money(totalGas) + ' in gas across ' + txs + ' transactions over ' + hold + ' days.',
        cost: 'about $' + money(totalGas) + ' in gas',
        time: hold + ' days from funding to claim',
      },
    ];
    return steps.map(stepText);
  }

  var FARM = {
    farmSteps: farmSteps,
    stepText: stepText,
    capitalFor: capitalFor,
    holdDaysFor: holdDaysFor,
    gasPerTx: gasPerTx,
    actionFor: actionFor,
    weeklyFor: weeklyFor,
    familyOf: familyOf,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FARM;
    module.exports.farmSteps = farmSteps;
    module.exports.stepText = stepText;
    module.exports.capitalFor = capitalFor;
    module.exports.holdDaysFor = holdDaysFor;
    module.exports.gasPerTx = gasPerTx;
    module.exports.actionFor = actionFor;
    module.exports.weeklyFor = weeklyFor;
    module.exports.familyOf = familyOf;
    module.exports.FARM = FARM;
  }
  if (typeof root !== 'undefined' && root !== null) root.FARM = FARM;
})(typeof window !== 'undefined' ? window : globalThis);
