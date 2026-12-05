
const ApiError = require("./api-error");

function classifyDatabaseError(error) {
  const temporaryCodes = new Set([
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "08000",
    "08001",
    "08003",
    "08006",
    "57P01",
    "57P02",
    "57P03",
    "53300",
    "55P03",
    "57014",
    "40001",
    "40P01"
  ]);

  if (temporaryCodes.has(error.code)) {
    return new ApiError(
      503,
      "DATABASE_UNAVAILABLE",
      "Database is temporarily unavailable"
    );
  }

  return new ApiError(
    500,
    "DATABASE_ERROR",
    "An unexpected database error occurred"
  );
}

module.exports = classifyDatabaseError;
