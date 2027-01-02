// STAGE 0, pure reckoning
// In which language the page speaks: ?lang=en or ?lang=zh, or what was chosen last, or Chinese for a browser that knows Chinese and English for any other.
//   t('{n} 公尺', { n: 3 })   what is said in Chinese, in the language of the page
//   EN                       is it English?  the walls (field-giants-mesh.js, field-murals-mesh.js) and the exit signs ask for this
//   speak('en')              the page begins again in the other; a game goes on from where it was last kept
//   speak.first = () => bool what is asked before that: false, and it stays as it is (field-game.js, where a game is not kept)
// Importing it puts the page as it stands into that language. Nothing of a world hangs on it: signs have names, and only who draws them reads the words.
import { ENGLISH, fill } from './field-english.js';
import { NAME_EN } from './field-art-en.js';

const KEY = 'field-lang', asked = new URLSearchParams(location.search).get('lang');
const kept = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const known = (v) => (v === 'en' || v === 'zh' ? v : null);
export const LANG = known(asked) ?? known(kept()) ?? ((navigator.languages ?? [navigator.language]).some((l) => /^zh/i.test(l)) ? 'zh' : 'en');
export const EN = LANG === 'en';

export function t(said, values) {
  return fill((EN && ENGLISH[said]) || said, values);
}
export function speak(lang) {
  if (speak.first && !speak.first()) return false;
  try { localStorage.setItem(KEY, lang); } catch { /* then it holds for this once */ }
  const to = new URL(location.href); to.searchParams.set('lang', lang); location.replace(to);
  return true;
}

const MARKS = { '（': ' (', '）': ')', '、': ', ', '・': ' · ', '：': ': ' };
/* global NodeFilter */
// the page itself: every text in it, and what it says to who cannot see it
function translate(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const n = walk.currentNode, said = n.data.trim(); if (ENGLISH[said]) n.data = n.data.replace(said, ENGLISH[said]); n.data = n.data.replace(/[（）、・：]/g, (c) => MARKS[c]); }
  for (const el of root.querySelectorAll('[aria-label]')) el.setAttribute('aria-label', t(el.getAttribute('aria-label')));
}
for (const el of document.querySelectorAll('[data-speak]')) { if (el.matches('select')) { el.value = LANG; el.addEventListener('change', () => { if (!speak(el.value)) el.value = LANG; }); } else { const other = EN ? ['zh', '中文'] : ['en', 'English']; [el.lang, el.textContent] = other; el.addEventListener('click', () => speak(other[0])); } }
if (EN) {
  document.documentElement.lang = 'en'; document.title = 'The Deep End';
  translate(document.body);
  const name = document.querySelector('#title h1'), words = NAME_EN.map(([w, h, d]) => `<svg viewBox="0 0 ${w} ${h}" style="--w:${w / h}" aria-hidden="true"><path d="${d}"/></svg>`);
  if (name) { name.setAttribute('aria-label', 'The Deep End'); name.innerHTML = `${words[0]}<span>${words.slice(1).join('')}</span>`; name.nextElementSibling.textContent = 'WATER DEPTH 1.2M — ∞'; }
}
