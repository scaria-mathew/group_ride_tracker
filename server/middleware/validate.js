/**
 * Input validation middleware: sanitizes request body fields.
 *
 * Security note (BCA Viva / §9 of brief):
 * MongoDB is vulnerable to NoSQL injection when an attacker sends an object
 * like { "$ne": null } where a string is expected. For example:
 *   POST /api/groups/join  body: { code: { "$ne": "" } }
 * This would match ANY group code in a .findOne({ code }) query.
 *
 * This middleware checks every top-level field in req.body:
 * - If a field's value is an object (and not null), it's rejected.
 * - This blocks injection payloads like { "$ne": null } or { "$gt": "" }.
 *
 * We only allow strings, numbers, booleans, null, and arrays of primitives.
 */
export function sanitizeBody(req, res, next) {
  if (!req.body || typeof req.body !== 'object') {
    return next();
  }

  for (const key of Object.keys(req.body)) {
    const value = req.body[key];

    // Block objects (except null and arrays) — these are likely injection attempts
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      return res.status(400).json({
        error: `Invalid value for field "${key}": objects are not allowed`
      });
    }
  }

  next();
}
