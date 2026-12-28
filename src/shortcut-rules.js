'use strict';
// Two held keys and one more, or a function key.
const HELD =
  /^((Control|Alt|Shift)\+){2,3}([A-Z0-9]|F([1-9]|1\d|2[0-4])|Left|Right|Up|Down|Space|PageUp|PageDown|Home|End|Insert|Delete|num\d)$/;
const FUNCTION = /^((Control|Alt|Shift)\+)*F([1-9]|1\d|2[0-4])$/;
function allowed(key) {
  if (typeof key !== 'string' || !(HELD.test(key) || FUNCTION.test(key))) return false;
  const parts = key.split('+');
  return new Set(parts).size === parts.length;
}

module.exports = { allowed };
