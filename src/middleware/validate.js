const { validationResult } = require('express-validator');
const { ValidationError } = require('../utils/errors');

/**
 * Middleware to check express-validator results.
 * Place after your validation chain: router.post('/', [...validators], validate, controller)
 */
function validate(req, _res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const messages = errors.array().map((e) => e.msg);
    return next(new ValidationError('Validation failed', messages));
  }
  next();
}

module.exports = validate;
