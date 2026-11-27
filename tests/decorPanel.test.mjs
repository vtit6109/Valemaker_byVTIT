import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGameUI } from '../src/ui/gameUI.js';
import { createPanelManager } from '../src/ui/panel.js';
import { FarmState } from '../src/systems/farming/farmState.ts';
import { getDecor } from '../src/systems/decor/data.ts';

function dom() {
  const nodes = new Map(), listeners = new Map(), doc = { activeElement: null };
  class Element {
    constructor(tag = 'div') {
      this.tag = tag; this.children = []; this.attributes = {}; this.classes = new Set(); this.value = '';
      this.hidden = false; this.disabled = false; this.tabIndex = 0;
      this.classList = { contains: name => this.classes.has(name), toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name) };
    }
    set className(value) { this.classes = new Set(value.split(' ')); }
    appendChild(node) { node.parent = this; this.children.push(node); return node; }
    append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(type, cb) { this[type] = cb; }
    get options() { return this.children; }
    get selectedOptions() { return this.children.filter(node => node.value === this.value); }
    getClientRects() { return this.hidden || (this.parent && !this.parent.getClientRects().length) ? [] : [{}]; }
    querySelector(selector) { return selector === '[data-panel-close]' ? this.close : null; }
    querySelectorAll() {
      const descendants = this.children.flatMap(node => [node, ...(node.querySelectorAll?.() ?? [])]);
      return descendants.filter(node => ['button', 'select', 'input'].includes(node.tag) && !node.disabled);
    }
    dispatchEvent(event) { this[`on${event.type}`]?.(event); }
    focus() { if (this.getClientRects().length) { doc.activeElement?.onblur?.(); doc.activeElement = this; this.onfocus?.(); } }
    blur() { if (doc.activeElement === this) doc.activeElement = null; }
  }
  doc.createElement = tag => new Element(tag);
  doc.createTextNode = text => ({ textContent: text });
  doc.getElementById = id => {
    if (id == null) return null;
    if (!nodes.has(id)) nodes.set(id, new Element(id === 'itemSel' ? 'select' : 'div'));
    return nodes.get(id);
  };
  doc.querySelectorAll = () => [];
  doc.querySelector = selector => doc.getElementById(selector.includes('[data-t="12"]') ? 'feedButton' : 'sprinklerButton');
  const $ = doc.getElementById;
  for (const id of ['itemPanel', 'inventoryPanel', 'processingPanel', 'seedPanel', 'marketPanel', 'questPanel', 'settingsPanel']) {
    $(id).hidden = true; $(id).close = new Element('button'); $(id).appendChild($(id).close);
  }
  $('itemPanel').append($('itemTabs'), $('itemGrid'), $('itemSel')); $('itemSel').hidden = true;
  return { doc, $, listeners, win: { addEventListener: (name, cb) => listeners.set(name, cb), removeEventListener: name => listeners.delete(name) } };
}

test('T-086 chỉ hiện công trình được giữ và chọn Giếng được', () => {
  const previousDoc = globalThis.document, previousWindow = globalThis.window, env = dom();
  globalThis.document = env.doc; globalThis.window = env.win;
  const { $, doc } = env;
  const panels = createPanelManager(() => {});
  try {
    const read = file => JSON.parse(readFileSync(new URL(`../public/assets/data/${file}`, import.meta.url), 'utf8')).items;
    const items = [...read('items.json'), ...read('decor.json'), ...read('furniture.json')];
    for (const item of items) { const option = doc.createElement('option'); option.value = item.id; option.textContent = item.name; $('itemSel').appendChild(option); }
    const ui = createGameUI(panels); ui.buildItems(items); ui.updateItems(new FarmState(1800000000000, 1000));
    assert.deepEqual($('itemTabs').children.map(tab => tab.textContent), ['Công trình']);
    assert.equal($('itemGrid').children.length, 1);
    assert.match($('itemGrid').children[0].children[1].children[0].textContent, /Giếng/);
    $('itemGrid').children[0].onclick(); assert.equal($('itemSel').value, 'bld_gieng_1x1');
  } finally { panels.dispose(); globalThis.document = previousDoc; globalThis.window = previousWindow; }
});
