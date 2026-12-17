/** @import { PopupElements } from './element-types.js' */

/**
 * Look up a required control in app.html. Dynamic elements use normal DOM queries.
 * @template {keyof PopupElements} K
 * @param {K} id
 * @returns {PopupElements[K]}
 */
export function byId(id) {
  return /** @type {PopupElements[K]} */ (document.getElementById(id));
}
