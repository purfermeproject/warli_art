const { HttpError } = require('../util');

// Small declarative validator for form input. Returns cleaned values or throws 400.
function clean(input, spec) {
  const out = {};
  const errors = [];
  for (const [key, rule] of Object.entries(spec)) {
    let v = input[key];
    if (typeof v === 'string') v = v.trim();
    if (v === '' || v === undefined || v === null) {
      if (rule.required) errors.push(`${rule.label || key} is required.`);
      if (key in input || rule.default !== undefined) out[key] = rule.default ?? null;
      continue;
    }
    if (rule.type === 'int' || rule.type === 'money') {
      const n = Number(String(v).replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(n)) { errors.push(`${rule.label || key} must be a number.`); continue; }
      v = Math.round(n);
    } else if (rule.type === 'num') {
      v = Number(v);
      if (!Number.isFinite(v)) { errors.push(`${rule.label || key} must be a number.`); continue; }
    } else if (rule.type === 'bool') {
      v = v === true || v === 'on' || v === '1' || v === 1 ? 1 : 0;
    } else if (rule.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) { errors.push(`${rule.label || key} must be a date (YYYY-MM-DD).`); continue; }
    } else {
      v = String(v);
      if (rule.max && v.length > rule.max) errors.push(`${rule.label || key} is too long.`);
      if (rule.pattern && !rule.pattern.test(v)) errors.push(rule.patternMsg || `${rule.label || key} is not valid.`);
    }
    if (rule.min !== undefined && v < rule.min) errors.push(`${rule.label || key} must be at least ${rule.min}.`);
    if (rule.max !== undefined && typeof v === 'number' && v > rule.max) errors.push(`${rule.label || key} must be at most ${rule.max}.`);
    if (rule.oneOf && !rule.oneOf.includes(v)) errors.push(`${rule.label || key} must be one of: ${rule.oneOf.join(', ')}.`);
    out[key] = v;
  }
  if (errors.length) {
    const e = new HttpError(400, errors.join(' '));
    e.errors = errors;
    throw e;
  }
  return out;
}

module.exports = { clean };
