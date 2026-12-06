import test from 'node:test';
import assert from 'node:assert/strict';
import { createPagePicker } from '../src/page-picker.js';

test('mouse picker toggles text and images and resets on article navigation', () => {
  const listeners = {};
  const body = { append() {} };
  const element = () => ({
    parentElement: body, isConnected: true, remove() {}, setAttribute() {},
    classList: { add() {}, remove() {}, toggle() {} },
  });
  const paragraph = element(), image = element(), ignored = element();
  const nodes = new Map([['p', paragraph], ['img', image]]);
  const document = {
    body, createElement: element,
    addEventListener(name, handler) { listeners[name] = handler; },
  };
  const picker = createPagePicker(document, { nodes, getElement: id => nodes.get(id) });
  const article = { key: '/p/1', blocks: [{ id: 'p', kind: 'paragraph', text: '正文' }], images: [{ id: 'img' }] };
  const click = target => {
    let prevented = false;
    listeners.click({ target, preventDefault() { prevented = true; }, stopImmediatePropagation() {} });
    return prevented;
  };
  picker.sync(article);
  picker.start();
  assert.equal(click(ignored), false);
  assert.equal(click(paragraph), true);
  assert.equal(click(image), true);
  assert.deepEqual(picker.finish(article), { text: '正文', imageIds: ['img'] });
  picker.start();
  click(paragraph);
  click(paragraph);
  assert.equal(picker.finish(article), null);
  picker.start();
  click(image);
  assert.equal(picker.finish({ ...article, key: '/p/2' }), null);
});
