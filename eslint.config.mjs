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
  rules: {
    'no-undef': 'error',
    // plain mistakes that pass unnoticed: a method written twice (the later one wins), code nobody reaches, a comparison that is always so
    ...Object.fromEntries(['no-dupe-class-members', 'no-dupe-keys', 'no-dupe-args', 'no-dupe-else-if', 'no-duplicate-case', 'no-const-assign', 'no-redeclare', 'no-unreachable', 'no-self-assign',
      'use-isnan', 'no-compare-neg-zero', 'no-func-assign', 'no-import-assign', 'no-setter-return', 'getter-return', 'no-this-before-super', 'constructor-super', 'no-sparse-arrays',
      'no-loss-of-precision', 'no-unsafe-negation', 'no-unsafe-finally', 'valid-typeof', 'no-fallthrough', 'no-shadow-restricted-names', 'for-direction', 'no-constant-condition', 'no-unused-private-class-members'].map((n) => [n, 'error'])),
  },
}, {
  // What makes the map: from the same seed the same map, always. No chance, no clock, nothing of the page
  files: ['js/field.js', 'js/field-{areas,comb,districts,floats,lamps,layers,lids,line,murals,patch,plates,signs,size,slides,world}.js', 'js/regions.js', 'js/rng.js', 'js/spaces/*.js'],
  rules: {
    'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: '同一個種子必須生出同一張地圖：用 rng.js 的 hash2 或 mulberry32。' }],
    'no-restricted-globals': ['error', ...['Date', 'performance', 'crypto', 'window', 'document', 'localStorage'].map((name) => ({ name, message: '地圖只能由種子決定，不看時間、頁面或存檔。' }))],
    'no-restricted-imports': ['error', { patterns: [{ group: ['three', 'three/*', '**/workbench/**', '/v1js/*'], message: '生成器不依賴畫面程式。' }] }],
  },
}];
