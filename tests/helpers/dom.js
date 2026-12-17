class Element extends EventTarget {
  children = [];
  dataset = {};
  style = { setProperty() {} };
  className = '';
  classList = {
    add: name => this.classList.toggle(name, true),
    toggle: (name, enabled) => {
      const names = new Set(this.className.split(' ').filter(Boolean));
      if (enabled) names.add(name);
      else names.delete(name);
      this.className = [...names].join(' ');
    },
  };

  get firstElementChild() { return this.children[0] ?? null; }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  appendChild(node) { this.insertBefore(node, null); return node; }
  append(...items) { for (const node of items) this.appendChild(node); }
  prepend(...items) { for (const node of items.reverse()) this.insertBefore(node, this.firstElementChild); }
  insertBefore(node, next) {
    if (typeof node === 'string') return;
    if (node === next) return;
    node.remove();
    const index = next === null ? this.children.length : this.children.indexOf(next);
    if (index < 0) throw new Error('Missing reference child');
    this.children.splice(index, 0, node);
    node.parentNode = this;
  }
  before(...items) { for (const node of items) this.parentNode.insertBefore(node, this); }
  after(node) {
    const siblings = this.parentNode.children;
    this.parentNode.insertBefore(node, siblings[siblings.indexOf(this) + 1] ?? null);
  }
  remove() {
    if (!this.parentNode) return;
    const { children } = this.parentNode;
    children.splice(children.indexOf(this), 1);
    this.parentNode = null;
  }
  replaceChildren(...items) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...items);
  }
  replaceWith(node) { this.before(node); this.remove(); }
  contains(node) { return node === this || this.children.some(item => item.contains(node)); }
  querySelectorAll(selector) {
    const [name, attr] = selector.slice(1).split('[');
    const matches = [];
    for (const child of this.children) {
      if (child.className.split(' ').includes(name) && (!attr || child[attr.slice(0, -1)])) matches.push(child);
      matches.push(...child.querySelectorAll(selector));
    }
    return matches;
  }
  querySelector(selector) {
    for (const child of this.children) {
      if (child.className.split(' ').includes(selector.slice(1))) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
  scrollIntoView() {}
  showModal() { this.open = true; }
  close(value) {
    if (!this.open) return;
    this.open = false;
    if (value !== undefined) this.returnValue = value;
    this.dispatchEvent(new Event('close'));
  }
  click() {
    if (this.disabled) return;
    const event = new Event('click');
    this.dispatchEvent(event);
    this.onclick?.(event);
  }
}

export function mockDocument(t) {
  const elements = new Map();
  globalThis.document = {
    created: 0,
    createElement() { this.created++; return new Element(); },
    createDocumentFragment() { return new Element(); },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
  };
  t.after(() => { delete globalThis.document; });
  return document.getElementById;
}
