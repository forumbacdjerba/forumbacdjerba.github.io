// Step 1/4 — choose the bac section
import { SECTIONS, store, el, redirectIfClosed } from './common.js';

redirectIfClosed();

const grid = document.getElementById('sections');
const next = document.getElementById('next');
let picked = store.get('section');

function render() {
  grid.replaceChildren(...SECTIONS.map((s) =>
    el('button', {
      type: 'button',
      class: 'section-card',
      'aria-pressed': String(s.id === picked),
      onClick: () => {
        if (picked !== s.id) store.set('conferences', []); // new section = new choices
        picked = s.id;
        store.set('section', picked);
        render();
      },
    },
      el('span', { class: 'code' }, s.code),
      el('span', { class: 'label' }, s.label))
  ));
  next.setAttribute('aria-disabled', String(!picked));
}

render();
