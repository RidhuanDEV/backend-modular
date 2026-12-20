import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";

// jsdom has no modal dialogs. These keep the attribute that the browser sets.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.open = true;
};
HTMLDialogElement.prototype.close = function close() {
  this.open = false;
  this.dispatchEvent(new Event("close"));
};
// @feature:notifications:start
// jsdom has no popovers either.
HTMLElement.prototype.hidePopover = () => undefined;
// @feature:notifications:end
vi.stubGlobal("scrollTo", () => undefined);

afterEach(() => {
  localStorage.clear();
});
