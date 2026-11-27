/** Keep unchanged HUD/panel values out of the DOM mutation path. */
export function setDomValue(element, property, value) {
  if (element[property] !== value) element[property] = value;
}
