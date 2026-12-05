
const jwt = require("jsonwebtoken");

function requireJwtAuth(req, res, next) {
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

  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is not configured");
    return res.status(500).json({
      error: "Authentication configuration error"
    });
  }

  try {
    const decoded = jwt.verify(
      match[1],
      process.env.JWT_SECRET,
      {
        algorithms: ["HS256"],
        issuer: "inventory-api-auth",
        audience: "inventory-api"
      }
    );

    const scopes = decoded.scope?.split(" ") ?? [];

    if (!scopes.includes("reservations:create")) {
      return res.status(403).json({
        error: "Insufficient permissions"
      });
    }

    req.auth = decoded;
    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({
        error: "Access token expired"
      });
    }

    return res.status(401).json({
      error: "Invalid access token"
    });
  }
}

module.exports = requireJwtAuth;
