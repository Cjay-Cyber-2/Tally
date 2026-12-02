'use strict';
/**
 * The public address of this site, used to build the links inside QR codes.
 * PUBLIC_ORIGIN wins when set; otherwise the request's own scheme and host are
 * used (Express trusts the first proxy, so Render's HTTPS is reported as https).
 * No configuration is needed on Render.
 */
function publicOrigin(req) {
  const fixed = process.env.PUBLIC_ORIGIN;
  if (fixed) return fixed.replace(/\/+$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

module.exports = { publicOrigin };
