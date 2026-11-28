// Shared statistics (no deps): chi-square SRM test, normal CDF, planned split shares.
// Used by results.js (exposures vs planned split), guard.js (guardrail breach probability)
// and the paywall skill's revenue.js.
'use strict';

function lnGamma(z) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z, t = x + 5.5; t -= (x + 0.5) * Math.log(t);
  let s = 1.000000000190015; for (const c of g) s += c / ++y;
  return -t + Math.log(2.5066282746310005 * s / x);
}
// Regularized upper incomplete gamma Q(a, x) (series / continued fraction).
function gammaQ(a, x) {
  if (x <= 0) return 1;
  if (x < a + 1) { let sum = 1 / a, d = sum, ap = a; for (let i = 0; i < 200; i++) { d *= x / ++ap; sum += d; if (Math.abs(d) < Math.abs(sum) * 1e-12) break; } return 1 - sum * Math.exp(-x + a * Math.log(x) - lnGamma(a)); }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 200; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-12) break; }
  return Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}
// Chi-square goodness-of-fit p-value: observed counts vs expected proportions (sum to 1).
function srmPValue(counts, props) {
  const N = counts.reduce((x, y) => x + y, 0);
  if (!N || counts.length < 2) return 1;
  const chi = counts.reduce((acc, c, i) => acc + (c - N * props[i]) ** 2 / (N * props[i]), 0);
  return gammaQ((counts.length - 1) / 2, chi / 2);
}
// Planned share per arm. split = treatment percentages in `variants` order; control gets the remainder.
// Missing/mismatched split -> equal shares.
function plannedShares(arms, control, variants, split) {
  const ok = Array.isArray(split) && split.length === (variants || []).length;
  return arms.map((k) => {
    if (!ok) return 1 / arms.length;
    const i = variants.indexOf(k);
    return (i >= 0 ? split[i] : 100 - split.reduce((x, y) => x + y, 0)) / 100;
  }).map((p, _, all) => p / all.reduce((x, y) => x + y, 0));
}
// Standard normal CDF (Abramowitz-Stegun 7.1.26 erf, |err| < 1.5e-7).
function normCdf(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

module.exports = { lnGamma, gammaQ, srmPValue, plannedShares, normCdf };
