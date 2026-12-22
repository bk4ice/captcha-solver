// 框架感知自动填写：native setter + InputEvent + React _valueTracker 修补。

const nativeInputSetter = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  "value",
)?.set;

function setNativeValue(input: HTMLInputElement, value: string) {
  if (!nativeInputSetter) {
    input.value = value;
    return;
  }
  const prev = input.value;
  nativeInputSetter.call(input, value);
  // React 15+ 的 _valueTracker：把 tracker 设成旧值，React 才会认为发生了变更
  const tracker = (
    input as HTMLInputElement & { _valueTracker?: { setValue(v: string): void } }
  )._valueTracker;
  if (tracker && prev !== value) tracker.setValue(prev);
}

function dispatchInputEvents(input: HTMLInputElement) {
  input.dispatchEvent(
    new InputEvent("input", { inputType: "insertText", bubbles: true }),
  );
  input.dispatchEvent(new Event("change", { bubbles: true }));
  // Vue v-model 对 IME 合成事件敏感（借鉴 Mieru-OCR）：
  // 部分 Vue 组件在 compositionend 才同步值
  if (Object.keys(input).some((k) => k.startsWith("__vue")) || input.hasAttribute("v-model")) {
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    input.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: input.value }),
    );
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function rand(min: number, max: number) {
  return Math.floor(min + Math.random() * (max - min));
}

export interface FillOptions {
  mode: "typewriter" | "instant";
  intervalMs: number;
  preserveFocus: boolean;
}

export async function fillInput(
  input: HTMLInputElement,
  text: string,
  opts: FillOptions,
): Promise<void> {
  const hadFocus = document.activeElement === input;
  // 记录用户正在输入的元素：OCR 完成时若用户正在用户名框打字，
  // 填完要把焦点还回去（借鉴 Mieru-OCR 的 previouslyActive）
  const previouslyActive =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!hadFocus) input.focus();

  if (opts.mode === "instant") {
    setNativeValue(input, text);
    dispatchInputEvents(input);
  } else {
    setNativeValue(input, "");
    for (const ch of text) {
      setNativeValue(input, input.value + ch);
      dispatchInputEvents(input);
      await sleep(Math.max(30, rand(opts.intervalMs * 0.5, opts.intervalMs * 1.5)));
    }
  }

  input.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
  if (
    opts.preserveFocus &&
    previouslyActive &&
    previouslyActive !== input &&
    document.activeElement !== previouslyActive
  ) {
    try {
      previouslyActive.focus({ preventScroll: true });
    } catch {
      // 元素可能已被移除
    }
  } else if (opts.preserveFocus && hadFocus) {
    input.focus();
  }
}
