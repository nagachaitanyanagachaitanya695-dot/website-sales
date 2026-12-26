'use strict';
// Older Android phones may run a browser engine from 2020. Fill in the one DOM method they lack.
if (!Element.prototype.replaceChildren) {
  Element.prototype.replaceChildren = function replaceChildren(...nodes) {
    while (this.lastChild) this.removeChild(this.lastChild);
    this.append(...nodes);
  };
}
