'use strict';
// Is version a newer than version b?
const numbers = v =>
  String(v)
    .replace(/^v/, '')
    .split('.')
    .map(n => parseInt(n, 10) || 0);
function newer(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  const i = [0, 1, 2].find(n => (x[n] || 0) !== (y[n] || 0));
  return i !== undefined && (x[i] || 0) > (y[i] || 0);
}

module.exports = { newer };
