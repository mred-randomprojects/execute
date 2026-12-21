import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Tell React it's running in a test "act" environment so state updates triggered
// outside fireEvent (e.g. store calls wrapped in act()) are handled correctly.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

afterEach(cleanup);

// jsdom has no PointerEvent, so fireEvent.pointer* dropped clientX/pointerId.
// A MouseEvent with a pointerId is all the swipe code reads.
if (typeof window !== "undefined" && window.PointerEvent === undefined) {
  class PointerEventShim extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "touch";
    }
  }
  Object.defineProperty(window, "PointerEvent", { value: PointerEventShim, configurable: true });
}
