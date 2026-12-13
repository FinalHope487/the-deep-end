import indexedCall from './tools/lint-indexed-call.mjs';

export default [{
  plugins: { kit: { rules: { 'indexed-call': indexedCall } } },
  rules: { 'kit/indexed-call': 'warn' },
}];
