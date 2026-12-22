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
}, {
  // the page of the field world: a name nobody has defined stops the picture for good
  files: ['js/field*.js', 'js/spaces/*.js', 'workbench/js/field-*.js', 'workbench/field-*.mjs'],
  languageOptions: {
    globals: Object.fromEntries(['window', 'document', 'location', 'navigator', 'performance', 'console', 'localStorage', 'sessionStorage', 'matchMedia', 'getComputedStyle', 'innerWidth', 'innerHeight', 'devicePixelRatio',
      'addEventListener', 'removeEventListener', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'structuredClone', 'fetch',
      'URL', 'URLSearchParams', 'Worker', 'MessageChannel', 'Blob', 'Image', 'Option', 'Element', 'HTMLElement', 'Event', 'ResizeObserver', 'self', 'postMessage', 'onmessage', 'process', 'Buffer'].map((n) => [n, 'readonly'])),
  },
  rules: { 'no-undef': 'error' },
}];
