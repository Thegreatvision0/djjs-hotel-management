import { HttpError } from "../utils/http.js";

export function notFoundHandler(req, _res, next) {
  next(new HttpError(404, `Route not found: ${req.method} ${req.path}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message || "Something went wrong";

  if (err.name === "ValidationError") {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(", ");
  } else if (err.name === "CastError") {
    status = 400;
    message = `Invalid ${err.path}`;
  } else if (err.code === 11000) {
    status = 409;
    message = `Duplicate value for ${Object.keys(err.keyValue || {}).join(", ")}`;
  } else if (err.name === "VersionError") {
    status = 409;
    message = "This record was changed by someone else at the same moment. Reload and try again.";
  } else if (err.type === "entity.parse.failed") {
    status = 400;
    message = "Request body is not valid JSON";
  }

  if (status >= 500) {
    console.error(err);
    // Never send internal error text (stack details, driver messages) to the browser.
    message = "Something went wrong on the server. Please try again.";
  }
  res.status(status).json({ message, details: status >= 500 ? undefined : err.details });
}
