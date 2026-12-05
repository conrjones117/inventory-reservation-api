
const crypto = require("crypto");

function requestLogger(req, res, next) {
  const startTime = process.hrtime.bigint();

  // Give every incoming request a unique identifier
  const requestId = crypto.randomUUID();

  req.requestId = requestId;

  // Return the ID to the API client
  res.setHeader("X-Request-ID", requestId);

  // Log after Express finishes sending the response
  res.on("finish", () => {
    const elapsedNs =
      process.hrtime.bigint() - startTime;

    const durationMs =
      Number(elapsedNs) / 1_000_000;

    const log = {
      timestamp: new Date().toISOString(),
      level: res.statusCode >= 500
        ? "error"
        : res.statusCode >= 400
          ? "warn"
          : "info",
      requestId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: Number(durationMs.toFixed(2))
    };

    console.log(JSON.stringify(log));
  });

  next();
}

module.exports = requestLogger;
