import { SweepError } from './errors.js';

/*
 * A property value is either an actual value or a callable object.
 *
 * A callable object takes no arguments and returns the expected value. The
 * returned value is interpreted exactly as it would have been if it had been
 * given when the input object was built. Nothing is cached, so a callable
 * object is a way to ask for a value whenever it is needed.
 *
 * The only function that is never called here is the value of an `operation`
 * property, because an operation is a function by nature.
 */

const KEEP_AS_IS = new Set(['operation']);

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function resolveInner(value, active, key) {
  if (typeof value === 'function') {
    if (key !== undefined && KEEP_AS_IS.has(key)) return value;
    if (active.has(value)) {
      throw new SweepError('Callable values depend on each other in a cycle.');
    }
    active.add(value);
    try {
      return resolveInner(value(), active, key);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new SweepError('Callable values depend on each other in a cycle.');
      }
      throw error;
    } finally {
      active.delete(value);
    }
  }
  if (Array.isArray(value)) return value.map((item) => resolveInner(item, active));
  if (isPlainObject(value)) {
    const out = {};
    for (const name of Object.keys(value)) out[name] = resolveInner(value[name], active, name);
    return out;
  }
  return value;
}

/**
 * Calls every callable object found in the value, at any depth, and returns
 * the plain result. Arrays and plain objects are copied, and other objects
 * such as polycurve instances are kept as they are.
 */
export function resolve(value) {
  return resolveInner(value, new Set(), undefined);
}
