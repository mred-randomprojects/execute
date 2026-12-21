import { useState } from "react";
import type { RefObject } from "react";
import { NO_SPELLCHECK } from "../ui/noSpellcheck";

export function CaptureBar({
  inputRef,
  placeholder,
  onAdd,
  onArrowDown,
  onFocus,
  large = false,
}: {
  inputRef: RefObject<HTMLInputElement>;
  placeholder: string;
  onAdd: (raw: string) => void;
  onArrowDown: () => void;
  /** Fired when the input gains focus (keyboard jump, click, or "+"). */
  onFocus?: () => void;
  /** The phone's bar: a bigger target, and 16px text so iOS doesn't zoom on focus. */
  large?: boolean;
}) {
  const [value, setValue] = useState("");
  const submit = () => {
    const raw = value;
    setValue("");
    if (raw.trim() !== "") onAdd(raw);
  };

  return (
    // A form, so the phone keyboard's return key submits it: iOS and Android
    // don't always report it as an Enter keydown, and then it only hid the keyboard.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={`flex items-center gap-3 rounded border border-line bg-surface shadow-soft focus-within:border-line-strong ${
        large ? "rounded-lg px-4 py-3" : "px-3 py-2"
      }`}
    >
      <span className={`leading-none ${large ? "text-2xl text-accent" : "text-lg text-ink-faint"}`}>+</span>
      <input
        {...NO_SPELLCHECK}
        // The phone writes sentences: capital first letter, like any message.
        autoCapitalize={large ? "sentences" : "off"}
        ref={inputRef}
        value={value}
        onFocus={onFocus}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setValue("");
            inputRef.current?.blur();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            e.stopPropagation();
            inputRef.current?.blur();
            onArrowDown();
          }
        }}
        placeholder={placeholder}
        enterKeyHint={large ? "send" : "done"}
        className={`min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-faint ${large ? "text-[16px]" : "text-[14px]"}`}
      />
      {large ? (
        <button
          type="submit"
          aria-label="Add task"
          disabled={value.trim() === ""}
          // Keep the keyboard up: the tap shouldn't blur the field first.
          onPointerDown={(e) => e.preventDefault()}
          className="-my-2 -mr-2 grid h-10 w-10 shrink-0 place-items-center bg-accent text-[18px] text-bg disabled:bg-surface-2 disabled:text-ink-faint"
        >
          ↑
        </button>
      ) : (
        <span className="kbd hidden sm:inline">↵</span>
      )}
    </form>
  );
}
