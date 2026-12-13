/**
 * An error whose message is shown to the user and whose `status` the HTTP layer returns.
 * Errors without a status become 502 (AI routes) or 500 (other routes) in server.js.
 */
export function httpError(status, message, options) {
  return Object.assign(new Error(message, options), { status });
}
