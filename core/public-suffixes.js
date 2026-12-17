import { publicSuffixRules } from './data/public-suffix-rules.js';

/** @type {Set<string> | undefined} */
let rules;

/** @param {string} hostname */
export function registrableDomain(hostname) {
  if (!hostname.includes('.') || hostname.startsWith('[') || /^(?:\d+\.){3}\d+$/.test(hostname)) {
    return hostname;
  }

  rules ??= new Set(publicSuffixRules.split('\n'));
  const labels = hostname.split('.');
  let suffixLength = 1;

  for (let index = 0; index < labels.length; index++) {
    const suffix = labels.slice(index).join('.');
    const length = labels.length - index;
    if (rules.has('!' + suffix)) {
      suffixLength = length - 1;
      break;
    }
    if (rules.has(suffix)) suffixLength = Math.max(suffixLength, length);
    if (index > 0 && rules.has('*.' + suffix)) suffixLength = Math.max(suffixLength, length + 1);
  }

  return labels.slice(-(suffixLength + 1)).join('.');
}
