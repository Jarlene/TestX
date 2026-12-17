export interface CreateElementOptions {
  readonly className?: string;
  readonly text?: string;
  readonly children?: readonly Node[];
}

export function createEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  options?: CreateElementOptions,
): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (options?.className !== undefined) {
    element.className = options.className;
  }
  if (options?.text !== undefined) {
    element.textContent = options.text;
  }
  if (options?.children) {
    appendChildren(element, options.children);
  }
  return element;
}

export function setText(el: Element, text: string): void {
  el.textContent = text;
}

export function appendChildren(parent: Element, children: readonly Node[]): void {
  for (const child of children) {
    parent.appendChild(child);
  }
}

export function on(target: EventTarget, type: string, listener: EventListener): () => void {
  target.addEventListener(type, listener);
  return () => target.removeEventListener(type, listener);
}

export function off(target: EventTarget, type: string, listener: EventListener): void {
  target.removeEventListener(type, listener);
}
