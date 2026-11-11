const jwt = require('jsonwebtoken');
const { previousSecret } = require('./secret-rotation');

function verify(token, currentSecret, options = {}) {
  const previous = previousSecret('JWT');
  const verificationOptions = { ...options, algorithms: ['HS256'] };
  try {
    return jwt.verify(token, currentSecret, verificationOptions);
  } catch (error) {
    if (!previous || error.name !== 'JsonWebTokenError' || error.message !== 'invalid signature') throw error;
    return jwt.verify(token, previous, verificationOptions);
  }
}

module.exports = { ...jwt, verify };
