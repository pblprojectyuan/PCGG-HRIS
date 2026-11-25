// Errors thrown by Identity services; routes map `.status` to the HTTP response.
function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

module.exports = { httpError };
