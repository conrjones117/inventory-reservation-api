
const { rateLimit } = require("express-rate-limit");

const reservationLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,

  standardHeaders: "draft-8",
  legacyHeaders: false,

  keyGenerator: (req) => req.auth.sub,

  message: {
    error: "Too many reservation requests",
    message: "Please wait before trying again"
  }
});

module.exports = reservationLimiter;
