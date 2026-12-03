/** The public composer API sets the draft. Web integration is only used for the hint and Tab. */
const selector = "textarea[data-composer-input]";

interface Field {
  disabled: boolean;
  readOnly: boolean;
  getClientRects(): { length: number };
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

interface NativeEvent {
  target: unknown;
  key?: string;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  repeat?: boolean;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

interface Fiber {
  return: Fiber | null;
  alternate: Fiber | null;
  memoizedProps: Record<string, unknown> | null;
}

declare const document: {
  body: object;
  activeElement: unknown;
  hasFocus(): boolean;
  querySelectorAll(selector: string): ArrayLike<Field>;
  addEventListener(type: string, fn: (event: NativeEvent) => void, capture: boolean): void;
  removeEventListener(type: string, fn: (event: NativeEvent) => void, capture: boolean): void;
};
declare const MutationObserver: new (notify: () => void) => {
  observe(target: object, options: {
    subtree: boolean; childList: boolean; attributes: boolean; attributeFilter: string[];
  }): void;
  disconnect(): void;
};
declare const requestAnimationFrame: (fn: () => void) => number;
declare const cancelAnimationFrame: (id: number) => void;

interface HintOptions {
  agentId: string;
  text: string;
  tabLabel: string;
  setInline(shown: boolean): void;
  insert(): boolean;
}

export function connectTabHint(options: HintOptions): () => void {
  if (typeof document === "undefined" || !document.body) return () => {};
  const hint = options.text + "  [" + options.tabLabel + "]";
  const originals = new Map<Field, string | null>();
  let frame: number | undefined;
  let heldField: Field | undefined;
  let repeatTimer: ReturnType<typeof setTimeout> | undefined;

  function restore(field: Field): void {
    const original = originals.get(field);
    originals.delete(field);
    if (field.getAttribute("placeholder") !== hint) return;
    if (original == null) field.removeAttribute("placeholder");
    else field.setAttribute("placeholder", original);
  }

  function sync(): void {
    frame = undefined;
    const matching = new Set<Field>();
    for (const field of Array.from(document.querySelectorAll(selector))) {
      if (field.disabled || field.readOnly || !field.getClientRects().length ||
        agentIdOf(field) !== options.agentId) continue;
      matching.add(field);
      const placeholder = field.getAttribute("placeholder");
      if (placeholder !== hint) {
        originals.set(field, placeholder);
        field.setAttribute("placeholder", hint);
      }
    }
    for (const field of originals.keys()) if (!matching.has(field)) restore(field);
    options.setInline(matching.size > 0);
  }

  function schedule(): void {
    if (frame === undefined) frame = requestAnimationFrame(sync);
  }

  function stopRepeating(): void {
    if (repeatTimer !== undefined) clearTimeout(repeatTimer);
    repeatTimer = undefined;
    heldField = undefined;
  }

  function isFocusedComposer(field: Field): boolean {
    return originals.has(field) && field === document.activeElement && !field.disabled && !field.readOnly &&
      agentIdOf(field) === options.agentId;
  }

  function repeat(): void {
    if (!heldField || !document.hasFocus() || !isFocusedComposer(heldField) || !options.insert()) {
      stopRepeating();
      return;
    }
    repeatTimer = setTimeout(repeat, 180);
  }

  function onKey(event: NativeEvent): void {
    if (
      event.key !== "Tab" || event.defaultPrevented || event.isComposing ||
      event.shiftKey || event.ctrlKey || event.metaKey || event.altKey
    ) {
      stopRepeating();
      return;
    }
    const field = event.target as Field;
    if (!isFocusedComposer(field)) return;
    if (event.repeat) {
      if (heldField !== field) return;
    } else {
      stopRepeating();
      if (!options.insert()) return;
      heldField = field;
      repeatTimer = setTimeout(repeat, 450);
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onKeyUp(event: NativeEvent): void {
    if (event.key === "Tab") stopRepeating();
  }

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ["placeholder", "style", "disabled", "readonly", "class"],
  });
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("keyup", onKeyUp, true);
  document.addEventListener("blur", stopRepeating, true);
  sync();
  return () => {
    stopRepeating();
    observer.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("keyup", onKeyUp, true);
    document.removeEventListener("blur", stopRepeating, true);
    for (const field of originals.keys()) restore(field);
    options.setInline(false);
  };
}

function agentIdOf(field: Field): string | null {
  const key = Object.keys(field).find((name) => name.startsWith("__reactFiber$"));
  if (!key) return null;
  const fibers = field as unknown as Record<string, Fiber | null>;
  for (let node = fibers[key]; node; node = node.return) {
    const props = node.memoizedProps;
    if (typeof props?.agentId !== "string" || !("workspaceId" in props)) continue;
    const alternate = node.alternate?.memoizedProps;
    return !alternate || alternate.agentId === props.agentId ? props.agentId : null;
  }
  return null;
}
