import indexedCall from './tools/lint-indexed-call.mjs';

// An else that follows an unbraced `if` inside another unbraced `if` binds to the inner one,
// whatever the layout suggests. Covers the direct form and one loop in between.
const loop = ':matches(ForStatement, ForOfStatement, ForInStatement, WhileStatement).consequent';
const message = '外層 if 沒有大括號，這個 else 屬於內層 if。用大括號寫明它屬於哪一層。';

export default [{
  plugins: { kit: { rules: { 'indexed-call': indexedCall } } },
  rules: {
    'kit/indexed-call': 'warn',
    'no-restricted-syntax': ['warn',
      // An outer `if` with its own else is unambiguous.
      { selector: 'IfStatement[alternate=null] > IfStatement.consequent[alternate]', message },
      { selector: `IfStatement[alternate=null] > ${loop} > IfStatement.body[alternate]`, message },
    ],
  },
}];
