import { installGlobal, required, type CleanupScope } from './fixtures.ts';

export class MockElement extends EventTarget {
  id = '';
  value = '';
  title = '';
  src = '';
  textContent = '';
  disabled = false;
  checked = false;
  hidden = false;
  open = false;
  returnValue = '';
  validationMessage = '';
  parentNode: MockElement | null = null;
  options: HTMLOptionElement[] = [];
  onclick?: (event: Event) => void;
  'aria-current'?: string;
  'aria-pressed'?: string;
  'aria-expanded'?: string;
  'aria-label'?: string;
  focus() {}
  closest() {
    return null;
  }
  setCustomValidity(message: string) {
    this.validationMessage = message;
  }
  reportValidity() {}
  children: MockElement[] = [];
  dataset: Record<string, string> = {};
  style = { setProperty() {} };
  className = '';
  classList = {
    add: (name: string) => this.classList.toggle(name, true),
    toggle: (name: string, enabled: boolean) => {
      const names = new Set(this.className.split(' ').filter(Boolean));
      if (enabled) names.add(name);
      else names.delete(name);
      this.className = [...names].join(' ');
    },
  };

  get firstElementChild(): MockElement | null {
    return this.children[0] ?? null;
  }
  setAttribute(name: string, value: string) {
    Reflect.set(this, name, value);
  }
  removeAttribute(name: string) {
    Reflect.deleteProperty(this, name);
  }
  appendChild(node: MockElement | string) {
    this.insertBefore(node, null);
    return node;
  }
  append(...items: (MockElement | string)[]) {
    for (const node of items) this.appendChild(node);
  }
  prepend(...items: (MockElement | string)[]) {
    for (const node of items.reverse()) this.insertBefore(node, this.firstElementChild);
  }
  insertBefore(node: MockElement | string, next: MockElement | null) {
    if (typeof node === 'string') {
      this.textContent = next ? node + this.textContent : this.textContent + node;
      return;
    }
    if (node === next) return;
    node.remove();
    const index = next === null ? this.children.length : this.children.indexOf(next);
    if (index < 0) throw new Error('Missing reference child');
    this.children.splice(index, 0, node);
    node.parentNode = this;
  }
  before(...items: (MockElement | string)[]) {
    for (const node of items) required(this.parentNode).insertBefore(node, this);
  }
  after(node: MockElement) {
    const parent = required(this.parentNode);
    const siblings = parent.children;
    parent.insertBefore(node, siblings[siblings.indexOf(this) + 1] ?? null);
  }
  remove() {
    if (!this.parentNode) return;
    const { children } = this.parentNode;
    children.splice(children.indexOf(this), 1);
    this.parentNode = null;
  }
  replaceChildren(...items: (MockElement | string)[]) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...items);
  }
  replaceWith(node: MockElement) {
    this.before(node);
    this.remove();
  }
  contains(node: MockElement): boolean {
    return node === this || this.children.some((item) => item.contains(node));
  }
  querySelectorAll(selector: string): MockElement[] {
    const [name = '', attr] = selector.slice(1).split('[');
    const matches = [];
    for (const child of this.children) {
      if (child.className.split(' ').includes(name) && (!attr || Reflect.get(child, attr.slice(0, -1))))
        matches.push(child);
      matches.push(...child.querySelectorAll(selector));
    }
    return matches;
  }
  find(selector: string) {
    return required(this.querySelector(selector));
  }
  querySelector(selector: string): MockElement | null {
    for (const child of this.children) {
      if (child.className.split(' ').includes(selector.slice(1))) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
  scrollIntoView() {}
  showModal() {
    this.open = true;
  }
  close(value?: string) {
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

export function mockElement(element: HTMLElement): MockElement {
  if (!(element instanceof MockElement)) throw new Error('Expected mock DOM');
  return element;
}

export function mockDocument(t: CleanupScope) {
  const elements = new Map<string, MockElement>();
  const get = (id: string) => {
    const element = elements.get(id) ?? new MockElement();
    elements.set(id, element);
    return element;
  };
  const doc = Object.assign(new EventTarget(), {
    created: 0,
    body: get('body'),
    createElement() {
      this.created++;
      return new MockElement();
    },
    createDocumentFragment() {
      return new MockElement();
    },
    getElementById: get,
  });
  installGlobal(t, 'document', doc);
  installGlobal(t, 'Option', function (label: string, value: string) {
    return Object.assign(new MockElement(), { textContent: label, value });
  });
  return Object.assign(get, { doc });
}
