'use strict';
/**
 * Error codes (spec Section 9). Every API failure is reported as
 *   { "error": "<CODE>", "message": "<human readable>" }
 * Messages are plain-language and never expose security detail such as
 * distances, thresholds or which credential field was wrong.
 */

const CODES = {
  UNAUTHENTICATED: [401, 'Please sign in to continue.'],
  DEVICE_NOT_BOUND: [401, 'This account is registered to a different device. Ask your lecturer or the department to reset it.'],
  FORBIDDEN_ROLE: [403, 'You do not have permission to do that.'],
  INVALID_INPUT: [400, 'The request could not be processed. Please try again.'],
  TOKEN_NOT_FOUND: [400, 'That code is not valid. Scan the current code on the screen.'],
  TOKEN_EXPIRED: [400, 'That code has expired. Scan the current code on the screen.'],
  CLAIM_EXPIRED: [400, 'Your scan was held for a few minutes and has now run out. Scan the code on the screen again.'],
  SESSION_CLOSED: [400, 'This attendance session has closed.'],
  INVALID_VENUE: [400, 'The venue location or radius is not valid.'],
  NOT_ENROLLED: [403, 'You are not enrolled in this course.'],
  ACCURACY_INSUFFICIENT: [403, 'Your location reading is not precise enough. Move near a window or wait a moment and try again.'],
  LOCATION_NOT_VERIFIED: [403, 'We could not confirm you are in the lecture venue.'],
  ALREADY_RECORDED: [409, 'Your attendance is already recorded for this session.'],
  RELAY_DISABLED: [403, 'Relay codes are not in use for this session.'],
  GRANT_EXPIRED: [400, 'That relay code has expired. Ask for a fresh one.'],
  GRANT_CONSUMED: [409, 'That relay code has already been used. Ask for a fresh one.'],
  RELAY_DEPTH_EXCEEDED: [403, 'This relay chain is too long. Scan a code closer to the lecturer.'],
  RELAY_FANOUT_EXCEEDED: [403, 'You have used all your relay codes for this session.'],
  PEER_DISTANCE_EXCEEDED: [403, 'You need to be next to the person showing the code.'],
  RELAY_RADIUS_EXCEEDED: [403, 'You are too far from the lecturer to use a relay code. Move closer.'],
  ISSUER_MOVED: [403, 'You have moved from where your attendance was recorded. Return to your seat to share a code.'],
  NOT_YET_VERIFIED: [403, 'Your own attendance must be recorded before you can share a code.'],
  // Account recovery (Section 7.4). These never say whether an account exists.
  RECOVERY_ANSWER_INCORRECT: [401, 'That answer does not match. Check your spelling and try again.'],
  RECOVERY_THROTTLED: [429, 'Too many attempts. Wait about fifteen minutes, then try again.'],
  RECOVERY_TICKET_INVALID: [400, 'This reset has expired or has already been used. Start again.'],
  // Supporting codes for routes outside the attendance pipeline.
  NOT_FOUND: [404, 'Not found.'],
  CONFLICT: [409, 'That record already exists.'],
  RELEASE_CONFIRMATION_REQUIRED: [409, 'This student has already had several device resets this semester. Confirm to continue.'],
  INTERNAL_ERROR: [500, 'Something went wrong. Please try again.'],
};

class ApiError extends Error {
  constructor(code, message, extra) {
    const def = CODES[code];
    if (!def) throw new Error(`Unknown error code ${code}`);
    super(message || def[1]);
    this.code = code;
    this.status = def[0];
    this.extra = extra;
  }
}

function fail(code, message, extra) {
  throw new ApiError(code, message, extra);
}

module.exports = { ApiError, fail, CODES };
