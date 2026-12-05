
const crypto = require("node:crypto");

function requireAuth(req, res, next) {
  const authorization = req.get("Authorization");

  if (!authorization) {
    return res.status(401).json({
      error: "Missing authorization token"
    });
  }

  const match = /^Bearer ([^\s]+)$/i.exec(authorization);

  if (!match) {
    return res.status(401).json({
      error: "Invalid authorization format"
    });
  }

  const providedToken = match[1];
  const expectedToken = process.env.API_TOKEN;

  if (!expectedToken) {
    console.error("API_TOKEN is not configured");

    return res.status(500).json({
      error: "Authentication configuration error"
    });
  }

  const providedBuffer = Buffer.from(providedToken);
  const expectedBuffer = Buffer.from(expectedToken);

  const valid =
    providedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(
      providedBuffer,
      expectedBuffer
    );

  if (!valid) {
    return res.status(401).json({
      error: "Invalid authorization token"
    });
  }

  next();
}

module.exports = requireAuth;
