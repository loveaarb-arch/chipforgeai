import { money, type Scenario, type Policy, defaultPolicy } from "./domain";

export function forecast(s: Scenario, policy: Policy = defaultPolicy) {
  return [1, 100, 10_000].map((users, i) => {
    // Cumulative consumption determines paid input, not another monthly grant.
    const cumulative = s.inputPerUserPerMonth * s.cycleMonth;
    const previous = s.inputPerUserPerMonth * (s.cycleMonth - 1);
    const requiredExtra = Math.max(0, cumulative - 50_000) - Math.max(0, previous - 50_000);
    return [false, true].map(buyExtra => {
      // A no-purchase forecast must stop at remaining included input.
      const includedThisMonth = Math.max(0, Math.min(s.inputPerUserPerMonth, 50_000 - previous));
      const paidInput = buyExtra ? requiredExtra + 1000 : 0;
      let input = includedThisMonth + paidInput;
      const outputPrevious = s.outputPerUserPerMonth * (s.cycleMonth - 1);
      let output = Math.max(0, Math.min(s.outputPerUserPerMonth, (policy.outputTokensPerCycle ?? 0) - outputPrevious));
      const inputCost = BigInt(input) * BigInt(s.inputCentsPerMillion) * 10n;
      const outputCost = BigInt(output) * BigInt(s.outputCentsPerMillion) * 10n;
      const allowance = BigInt(policy.monthlyAiBudgetCentsPerUser ?? 0) * 10_000_000n;
      const demandCost = inputCost + outputCost;
      // No credit purchase means no unfunded overage. This proportional
      // approximation is a forecast, not a simulation of conservative reservations.
      if (!buyExtra && demandCost > allowance) {
        input = Number(BigInt(input) * allowance / demandCost);
        output = Number(BigInt(output) * allowance / demandCost);
      }
      const perUserAi = BigInt(input) * BigInt(s.inputCentsPerMillion) * 10n +
        BigInt(output) * BigInt(s.outputCentsPerMillion) * 10n;
      const overageRevenue = buyExtra && perUserAi > allowance ? (perUserAi - allowance) * 2n : 0n;
      const extraBuilds = buyExtra ? Math.max(0, s.buildsPerUserPerMonth - (policy.buildsPerMonth ?? 0)) : 0;
      const builds = Math.min(s.buildsPerUserPerMonth, policy.buildsPerMonth ?? 0) + extraBuilds;
      const n = BigInt(users);
      const inputPacks = Math.ceil(paidInput / 100);
      const buildPacks = Math.ceil(extraBuilds / 2);
      const processingPack = 5_990_000_000n;
      const processingPacks = (overageRevenue + processingPack - 1n) / processingPack;
      const revenue = n * (BigInt(s.subscriptionCents) * 10_000_000n + BigInt(inputPacks) * 5_990_000_000n +
        BigInt(buildPacks) * 1_990_000_000n + processingPacks * processingPack);
      const apple = revenue * BigInt(s.applePercent) / 100n;
      const ai = n * perUserAi;
      const unitsMillis = BigInt(builds) * BigInt(Math.min(s.secondsPerBuild, 300)) *
        (18n * BigInt(s.cpuMillis) + 2n * BigInt(s.ramMiB) * 1000n / 1024n);
      const compute = unitsMillis * BigInt(s.computeCentsPerMillionUnits) / 100n;
      const storage = BigInt(s.storageMiBPerUser) * BigInt(s.storageMilliCentsPerGiB) * 10_000n / 1024n;
      const transfer = BigInt(s.transferMiBPerUser) * BigInt(s.transferCentsPerGiB) * 10_000_000n / 1024n;
      const fpga = n * (compute + storage + transfer);
      const gross = ai + fpga + BigInt(s.sharedCents[i]!) * 10_000_000n;
      const credit = BigInt(s.availableCreditCents) * 10_000_000n;
      const replit = gross > credit ? gross - credit : 0n;
      return { users, scenario: buyExtra ? "Required extra input plus 1,000 tokens; extra builds and AI overage funded" : "No extra purchases; included token, build and AI-cost allowances only",
        cycleMonth: s.cycleMonth, inputTokens: input * users,
        outputTokens: output * users, paidInputTokens: paidInput * users,
        builds: builds * users, revenue: money(revenue), apple: money(apple),
        ai: money(ai), fpga: money(fpga), replit: money(replit), remaining: money(revenue - apple - replit) };
    });
  }).flat();
}
